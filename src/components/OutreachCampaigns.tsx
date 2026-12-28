import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  Mail,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Reply,
  Send,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from './ToastProvider';
import type {
  Application,
  Candidate,
  OutreachCampaign,
  OutreachTemplate,
} from '../../shared/types.ts';

interface OutreachCampaignsProps {
  candidates: Candidate[];
  applications: Application[];
  onDispatched?: () => void;
}

interface CampaignMetrics {
  totalSent: number;
  totalOpened: number;
  totalReplied: number;
  totalFollowUps: number;
  openRate: number;
  replyRate: number;
}

const MERGE_TAGS = [
  '{{candidateName}}',
  '{{jobTitle}}',
  '{{location}}',
  '{{matchScore}}',
  '{{stage}}',
  '{{companyName}}',
];

const STATUS_STYLES: Record<string, string> = {
  queued: 'bg-[#F3F8FB] text-[#526872] border-[#DCE7EE]',
  sent: 'bg-[#0095D9]/12 text-[#00699B] border-[#0095D9]/35',
  opened: 'bg-[#F5C018]/18 text-[#8E6B00] border-[#F5C018]/45',
  replied: 'bg-[#39B54A]/14 text-[#1E7E30] border-[#39B54A]/35',
  bounced: 'bg-[#E02D30]/12 text-[#B21F22] border-[#E02D30]/35',
};

function previewMerge(text: string, cand?: Candidate, app?: Application) {
  return text
    .replace(/\{\{\s*candidateName\s*\}\}/g, cand?.name || 'Pranav Kulkarni')
    .replace(/\{\{\s*jobTitle\s*\}\}/g, app?.jobTitle || 'Senior Full Stack Engineer')
    .replace(/\{\{\s*location\s*\}\}/g, cand?.location || 'Bengaluru')
    .replace(/\{\{\s*matchScore\s*\}\}/g, String(app?.matching?.matchPercentage ?? 88))
    .replace(/\{\{\s*stage\s*\}\}/g, (app?.stage || 'shortlisted').replace('_', ' '))
    .replace(/\{\{\s*companyName\s*\}\}/g, 'Nakshatara IT Solutions');
}

export const OutreachCampaigns: React.FC<OutreachCampaignsProps> = ({
  candidates,
  applications,
  onDispatched,
}) => {
  const { apiFetch } = useAuth();
  const { pipelineRevision } = useRealtime();
  const { notify } = useToast();

  const [subTab, setSubTab] = useState<'campaigns' | 'compose' | 'templates'>('campaigns');
  const [campaigns, setCampaigns] = useState<OutreachCampaign[]>([]);
  const [templates, setTemplates] = useState<OutreachTemplate[]>([]);
  const [metrics, setMetrics] = useState<CampaignMetrics>({
    totalSent: 0,
    totalOpened: 0,
    totalReplied: 0,
    totalFollowUps: 0,
    openRate: 0,
    replyRate: 0,
  });
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [busy, setBusy] = useState(false);

  // Composer state
  const [campaignName, setCampaignName] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [selectedCandIds, setSelectedCandIds] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [subject, setSubject] = useState('Exciting {{jobTitle}} opportunity at {{companyName}}');
  const [body, setBody] = useState(
    'Hi {{candidateName}},\n\nWe reviewed your profile ({{matchScore}}% match) and would love to discuss our {{jobTitle}} role in {{location}}.\n\nReply if you are open to a quick 20-minute chat this week.\n\nBest regards,\n{{companyName}} Recruiting'
  );
  const [followUpEnabled, setFollowUpEnabled] = useState(true);
  const [followUpTrigger, setFollowUpTrigger] = useState<'no_open_after_hours' | 'no_reply_after_hours'>('no_reply_after_hours');
  const [followUpDelayHours, setFollowUpDelayHours] = useState(48);
  const [followUpSubject, setFollowUpSubject] = useState('Following up: {{jobTitle}} at {{companyName}}');
  const [followUpBody, setFollowUpBody] = useState(
    'Hi {{candidateName}},\n\nJust bumping my earlier message about {{jobTitle}}. Let us know if you would like to connect!\n\nBest,\n{{companyName}}'
  );
  const [aiGoal, setAiGoal] = useState('Invite shortlisted engineers to a fast-track technical intro call');
  const [aiTone, setAiTone] = useState<'executive' | 'warm' | 'concise' | 'technical'>('warm');
  const [aiDrafting, setAiDrafting] = useState(false);

  // Template studio state
  const [tplForm, setTplForm] = useState<{
    id?: string;
    name: string;
    category: OutreachTemplate['category'];
    subject: string;
    body: string;
  }>({
    name: '',
    category: 'initial_outreach',
    subject: '',
    body: '',
  });

  const loadCampaigns = useCallback(async () => {
    try {
      const res = await apiFetch<{
        campaigns: OutreachCampaign[];
        templates: OutreachTemplate[];
        metrics: CampaignMetrics;
      }>('/api/hr/campaigns');
      setCampaigns(res.campaigns);
      setTemplates(res.templates);
      setMetrics(res.metrics);
      if (!selectedCampaignId && res.campaigns[0]) {
        setSelectedCampaignId(res.campaigns[0].id);
      }
    } catch (err) {
      notify('Unable to load outreach campaigns', 'error', (err as Error).message);
    }
  }, [apiFetch, notify, selectedCampaignId]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  useEffect(() => {
    if (pipelineRevision > 0) {
      void loadCampaigns();
    }
  }, [pipelineRevision, loadCampaigns]);

  const audienceCandidates = useMemo(() => {
    if (stageFilter === 'all') return candidates;
    const ids = new Set(applications.filter((a) => a.stage === stageFilter).map((a) => a.candidateId));
    return candidates.filter((c) => ids.has(c.id));
  }, [applications, candidates, stageFilter]);

  useEffect(() => {
    if (selectedCandIds.length === 0 && audienceCandidates.length > 0) {
      setSelectedCandIds(audienceCandidates.map((c) => c.id));
    }
  }, [audienceCandidates, selectedCandIds.length]);

  const activeCampaign = campaigns.find((c) => c.id === selectedCampaignId) || campaigns[0] || null;

  const chartData = useMemo(
    () =>
      campaigns.slice(0, 6).map((c) => {
        const sent = c.recipients.length || 1;
        const opened = c.recipients.filter((r) => r.status === 'opened' || r.status === 'replied' || r.openedAt).length;
        const replied = c.recipients.filter((r) => r.status === 'replied' || r.repliedAt).length;
        return {
          name: c.name.length > 18 ? `${c.name.slice(0, 18)}…` : c.name,
          openRate: Math.round((opened / sent) * 100),
          replyRate: Math.round((replied / sent) * 100),
        };
      }),
    [campaigns]
  );

  const handleApplyTemplate = (id: string) => {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setSubject(t.subject);
    setBody(t.body);
  };

  const handleAiDraft = async () => {
    setAiDrafting(true);
    try {
      const res = await apiFetch<{
        draft: { subject: string; body: string; followUpSubject: string; followUpBody: string };
      }>('/api/hr/campaigns/draft-template', {
        method: 'POST',
        body: JSON.stringify({ goal: aiGoal, tone: aiTone }),
      });
      setSubject(res.draft.subject);
      setBody(res.draft.body);
      setFollowUpSubject(res.draft.followUpSubject);
      setFollowUpBody(res.draft.followUpBody);
      notify('AI outreach sequence drafted', 'success');
    } catch (err) {
      notify('AI writer failed', 'error', (err as Error).message);
    } finally {
      setAiDrafting(false);
    }
  };

  const handleLaunchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCandIds.length === 0) {
      notify('Select at least one recipient', 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ campaign: OutreachCampaign }>('/api/hr/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: campaignName.trim() || `Outreach Batch (${new Date().toLocaleDateString()})`,
          templateId: templateId || undefined,
          subject,
          body,
          targetStage: stageFilter,
          candidateIds: selectedCandIds,
          followUpRule: {
            enabled: followUpEnabled,
            trigger: followUpTrigger,
            delayHours: Number(followUpDelayHours) || 48,
            subject: followUpSubject,
            body: followUpBody,
          },
        }),
      });
      setSelectedCampaignId(res.campaign.id);
      setCampaignName('');
      setSubTab('campaigns');
      notify('Bulk outreach launched', 'success', `Dispatched to ${res.campaign.recipients.length} candidate(s).`);
      void loadCampaigns();
      onDispatched?.();
    } catch (err) {
      notify('Launch failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRunFollowUps = async (campaignId: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ triggeredCount: number }>(`/api/hr/campaigns/${campaignId}/run-followups`, {
        method: 'POST',
      });
      notify(
        res.triggeredCount > 0 ? `Sent ${res.triggeredCount} follow-up(s)` : 'No recipients eligible yet',
        res.triggeredCount > 0 ? 'success' : 'info'
      );
      void loadCampaigns();
      onDispatched?.();
    } catch (err) {
      notify('Follow-up run failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRecordEvent = async (campaignId: string, trackingToken: string, eventType: 'opened' | 'replied') => {
    try {
      await apiFetch(`/api/hr/campaigns/${campaignId}/record-event`, {
        method: 'POST',
        body: JSON.stringify({ trackingToken, eventType }),
      });
      notify(`Logged ${eventType} event`, 'success');
      void loadCampaigns();
    } catch (err) {
      notify('Unable to record event', 'error', (err as Error).message);
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/hr/campaigns/templates', {
        method: 'POST',
        body: JSON.stringify(tplForm),
      });
      notify(tplForm.id ? 'Template updated' : 'Template created', 'success');
      setTplForm({ name: '', category: 'initial_outreach', subject: '', body: '' });
      void loadCampaigns();
    } catch (err) {
      notify('Unable to save template', 'error', (err as Error).message);
    }
  };

  const previewCand = candidates.find((c) => c.id === selectedCandIds[0]) || candidates[0];
  const previewApp = previewCand ? applications.find((a) => a.candidateId === previewCand.id) : undefined;

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Emails Dispatched', val: metrics.totalSent, sub: `${campaigns.length} active campaign(s)`, color: 'text-[#072D3C]' },
          { label: 'Open Rate', val: `${metrics.openRate}%`, sub: `${metrics.totalOpened} verified opens`, color: 'text-[#0095D9]' },
          { label: 'Reply Rate', val: `${metrics.replyRate}%`, sub: `${metrics.totalReplied} candidate replies`, color: 'text-[#39B54A]' },
          { label: 'Follow-Ups Sent', val: metrics.totalFollowUps, sub: 'Automated sequence nudges', color: 'text-[#A67806]' },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white rounded-2xl border border-[#DCE7EE] p-5">
            <p className="text-xs font-medium text-[#526872]">{kpi.label}</p>
            <p className={`font-mono text-3xl font-extrabold tabular-nums mt-1 ${kpi.color}`}>{kpi.val}</p>
            <p className="text-[11px] text-[#526872] mt-1">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Sub-tab bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-white border border-[#DCE7EE] p-1">
          {[
            { id: 'campaigns', label: 'Campaigns & Tracking', icon: Eye },
            { id: 'compose', label: 'New Bulk Campaign', icon: Send },
            { id: 'templates', label: 'Template Studio', icon: Mail },
          ].map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id as typeof subTab)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  active ? 'bg-[#063B47] text-white' : 'text-[#526872] hover:text-[#063B47]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => void loadCampaigns()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#DCE7EE] text-xs font-medium text-[#526872] hover:text-[#063B47]"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh Metrics
        </button>
      </div>

      {/* TAB 1: CAMPAIGNS & TRACKING */}
      {subTab === 'campaigns' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Campaign list + Open/Reply chart */}
          <div className="xl:col-span-5 space-y-5">
            <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5">
              <h3 className="text-sm font-bold text-[#063B47] mb-3">Open vs Reply Rate (%)</h3>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#526872' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#526872' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="openRate" name="Open Rate %" fill="#0095D9" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="replyRate" name="Reply Rate %" fill="#39B54A" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#DCE7EE] p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-[#063B47] px-1">Active &amp; Past Campaigns</h3>
              {campaigns.map((c) => {
                const sent = c.recipients.length;
                const opened = c.recipients.filter((r) => r.openedAt || r.status === 'opened' || r.status === 'replied').length;
                const replied = c.recipients.filter((r) => r.repliedAt || r.status === 'replied').length;
                const selected = activeCampaign?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCampaignId(c.id)}
                    className={`w-full text-left rounded-xl border p-3.5 transition-colors space-y-1.5 ${
                      selected ? 'bg-[#E7F3F8] border-[#063B47]' : 'bg-[#F4F8FA]/60 border-[#E7F0F5] hover:border-[#0D6472]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#063B47] truncate">{c.name}</span>
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                        c.status === 'active' ? 'bg-[#39B54A]/14 text-[#1E7E30] border-[#39B54A]/35' : 'bg-[#F3F8FB] text-[#526872] border-[#DCE7EE]'
                      }`}>
                        {c.status}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-[#526872]">
                      {sent} sent · {opened} opened · {replied} replied
                    </p>
                    {c.followUpRule.enabled && (
                      <p className="text-[10px] text-[#0D6472] inline-flex items-center gap-1 font-medium">
                        <Zap className="w-3 h-3" /> Follow-up: {c.followUpRule.trigger === 'no_open_after_hours' ? 'No open' : 'No reply'} after {c.followUpRule.delayHours}h
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Active Campaign Detail & Per-Recipient Tracking */}
          <div className="xl:col-span-7 bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-4">
            {!activeCampaign ? (
              <p className="text-sm text-[#526872] py-12 text-center">Launch a campaign to inspect live open/reply tracking.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#E7F0F5]">
                  <div>
                    <h3 className="text-base font-bold text-[#063B47]">{activeCampaign.name}</h3>
                    <p className="text-xs text-[#526872] mt-0.5">
                      Created by {activeCampaign.createdByName} · {new Date(activeCampaign.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const next = activeCampaign.status === 'active' ? 'paused' : 'active';
                        await apiFetch(`/api/hr/campaigns/${activeCampaign.id}/status`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: next }),
                        });
                        void loadCampaigns();
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47] hover:bg-[#F3F8FB]"
                    >
                      {activeCampaign.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      {activeCampaign.status === 'active' ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      disabled={busy || !activeCampaign.followUpRule.enabled}
                      onClick={() => void handleRunFollowUps(activeCampaign.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#072D3C] hover:bg-[#0D6472] text-white text-xs font-semibold disabled:opacity-45"
                    >
                      <Zap className="w-3.5 h-3.5 text-[#F5C018]" /> Run Follow-Up Trigger
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-wider text-[#526872] border-b border-[#E7F0F5]">
                        <th className="py-2 pr-3">Recipient</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Follow-Ups</th>
                        <th className="py-2 text-right">Tracking Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7F0F5]">
                      {activeCampaign.recipients.map((r) => {
                        const pixelUrl = `${window.location.origin}/api/outreach/open/${r.trackingToken}.png`;
                        return (
                          <tr key={r.trackingToken}>
                            <td className="py-3 pr-3">
                              <p className="font-semibold text-[#063B47]">{r.candidateName}</p>
                              <p className="font-mono text-[10px] text-[#526872]">{r.email}</p>
                            </td>
                            <td className="py-3 pr-3">
                              <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${STATUS_STYLES[r.status] || STATUS_STYLES.sent}`}>
                                {r.status}
                              </span>
                            </td>
                            <td className="py-3 pr-3 font-mono text-[#526872]">
                              {r.followUpCount > 0 ? `${r.followUpCount} sent` : '—'}
                            </td>
                            <td className="py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  title="Copy 1x1 open tracking pixel URL"
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(pixelUrl);
                                      notify('Tracking pixel URL copied', 'success');
                                    } catch {
                                      notify('Copy unavailable', 'warning');
                                    }
                                  }}
                                  className="px-2 py-1 rounded border border-[#DCE7EE] text-[10px] font-semibold text-[#526872] hover:text-[#063B47] inline-flex items-center gap-1"
                                >
                                  <Copy className="w-3 h-3" /> Pixel
                                </button>
                                <button
                                  type="button"
                                  disabled={r.status === 'opened' || r.status === 'replied'}
                                  onClick={() => void handleRecordEvent(activeCampaign.id, r.trackingToken, 'opened')}
                                  className="px-2 py-1 rounded bg-[#F5C018]/20 text-[#8E6B00] text-[10px] font-bold disabled:opacity-35 inline-flex items-center gap-1"
                                >
                                  <Eye className="w-3 h-3" /> Open
                                </button>
                                <button
                                  type="button"
                                  disabled={r.status === 'replied'}
                                  onClick={() => void handleRecordEvent(activeCampaign.id, r.trackingToken, 'replied')}
                                  className="px-2 py-1 rounded bg-[#39B54A]/18 text-[#1E7E30] text-[10px] font-bold disabled:opacity-35 inline-flex items-center gap-1"
                                >
                                  <Reply className="w-3 h-3" /> Reply
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: NEW BULK CAMPAIGN COMPOSER */}
      {subTab === 'compose' && (
        <form onSubmit={handleLaunchCampaign} className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-7 bg-white rounded-2xl border border-[#DCE7EE] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#063B47]">Campaign Sequence &amp; Merge Tags</h3>
              <select
                value={templateId}
                onChange={(e) => handleApplyTemplate(e.target.value)}
                className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-1.5 text-xs text-[#063B47]"
              >
                <option value="">Load saved template...</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>

            {/* AI Template Writer */}
            <div className="rounded-xl bg-[#072D3C] text-white p-4 space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#F5C018] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> AI Sequence Writer
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={aiGoal}
                  onChange={(e) => setAiGoal(e.target.value)}
                  placeholder="Describe your outreach goal..."
                  className="flex-1 rounded-lg bg-[#0B3C4E] border border-[#0D6472] px-3 py-1.5 text-xs text-white"
                />
                <select
                  value={aiTone}
                  onChange={(e) => setAiTone(e.target.value as typeof aiTone)}
                  className="rounded-lg bg-[#0B3C4E] border border-[#0D6472] px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="warm">Warm</option>
                  <option value="executive">Executive</option>
                  <option value="concise">Concise</option>
                  <option value="technical">Technical</option>
                </select>
                <button
                  type="button"
                  disabled={aiDrafting}
                  onClick={() => void handleAiDraft()}
                  className="px-3.5 py-1.5 rounded-lg bg-[#0095D9] hover:bg-[#007BB3] text-white text-xs font-bold disabled:opacity-50"
                >
                  {aiDrafting ? 'Writing...' : 'Write with AI'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                placeholder="Campaign name (e.g. Q1 Python Drive)"
                className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs text-[#063B47]"
              />
              <input
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject line with {{mergeTags}}"
                className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs text-[#063B47]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {MERGE_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setBody((b) => `${b} ${tag}`)}
                  className="px-2 py-0.5 rounded bg-[#E7F3F8] text-[#0D6472] font-mono text-[10px] font-semibold hover:bg-[#D5EBF4]"
                >
                  + {tag}
                </button>
              ))}
            </div>

            <textarea
              required
              rows={6}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2.5 text-xs text-[#063B47] font-mono"
            />

            {/* Follow-up trigger block */}
            <div className="rounded-xl border border-[#DCE7EE] bg-[#F4F8FA] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#063B47] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={followUpEnabled}
                    onChange={(e) => setFollowUpEnabled(e.target.checked)}
                    className="accent-[#063B47]"
                  />
                  Automated Follow-Up Trigger
                </label>
                {followUpEnabled && (
                  <div className="flex items-center gap-2 text-xs">
                    <select
                      value={followUpTrigger}
                      onChange={(e) => setFollowUpTrigger(e.target.value as typeof followUpTrigger)}
                      className="rounded-lg bg-white border border-[#DCE7EE] px-2 py-1 text-xs"
                    >
                      <option value="no_reply_after_hours">If no reply</option>
                      <option value="no_open_after_hours">If not opened</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={followUpDelayHours}
                      onChange={(e) => setFollowUpDelayHours(Number(e.target.value))}
                      className="w-16 rounded-lg bg-white border border-[#DCE7EE] px-2 py-1 text-xs font-mono"
                    />
                    <span className="text-[#526872]">hrs</span>
                  </div>
                )}
              </div>
              {followUpEnabled && (
                <div className="space-y-2">
                  <input
                    value={followUpSubject}
                    onChange={(e) => setFollowUpSubject(e.target.value)}
                    placeholder="Follow-up subject"
                    className="w-full rounded-lg bg-white border border-[#DCE7EE] px-3 py-1.5 text-xs"
                  />
                  <textarea
                    rows={3}
                    value={followUpBody}
                    onChange={(e) => setFollowUpBody(e.target.value)}
                    className="w-full rounded-lg bg-white border border-[#DCE7EE] px-3 py-1.5 text-xs font-mono"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={busy || selectedCandIds.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-bold disabled:opacity-45"
            >
              <Send className="w-4 h-4" /> Dispatch to {selectedCandIds.length} Candidate(s)
            </button>
          </div>

          {/* Right: Audience selector + Live Preview */}
          <div className="xl:col-span-5 space-y-5">
            <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#063B47]">Target Audience</h3>
                <select
                  value={stageFilter}
                  onChange={(e) => {
                    const next = e.target.value;
                    setStageFilter(next);
                    const ids = next === 'all'
                      ? candidates.map((c) => c.id)
                      : candidates
                          .filter((c) => applications.some((a) => a.candidateId === c.id && a.stage === next))
                          .map((c) => c.id);
                    setSelectedCandIds(ids);
                  }}
                  className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-2.5 py-1 text-xs"
                >
                  <option value="all">All Stages</option>
                  <option value="new">New</option>
                  <option value="screened">Screened</option>
                  <option value="shortlisted">Shortlisted</option>
                  <option value="interview">Interview</option>
                </select>
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-[#E7F0F5]">
                {audienceCandidates.map((c) => {
                  const checked = selectedCandIds.includes(c.id);
                  return (
                    <label key={c.id} className="flex items-center gap-2.5 py-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedCandIds((prev) =>
                            prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                          )
                        }
                        className="accent-[#063B47]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-[#063B47] truncate">{c.name}</p>
                        <p className="font-mono text-[10px] text-[#526872] truncate">{c.email}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0D6472] inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#39B54A]" /> Live Personalized Preview
              </p>
              <p className="text-xs font-bold text-[#063B47]">{previewMerge(subject, previewCand, previewApp)}</p>
              <p className="text-xs text-[#364F59] whitespace-pre-wrap leading-relaxed bg-[#F4F8FA] rounded-xl p-3 border border-[#E7F0F5]">
                {previewMerge(body, previewCand, previewApp)}
              </p>
            </div>
          </div>
        </form>
      )}

      {/* TAB 3: TEMPLATE STUDIO */}
      {subTab === 'templates' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-5 space-y-3">
            {templates.map((t) => (
              <div key={t.id} className="bg-white rounded-2xl border border-[#DCE7EE] p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[#063B47]">{t.name}</h4>
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-[#0D6472]">{t.category.replace(/_/g, ' ')}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setTplForm({ id: t.id, name: t.name, category: t.category, subject: t.subject, body: t.body })}
                      className="px-2 py-1 rounded text-[11px] font-semibold text-[#063B47] hover:bg-[#F3F8FB]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/hr/campaigns/templates/${t.id}`, { method: 'DELETE' });
                        notify('Template deleted', 'success');
                        void loadCampaigns();
                      }}
                      className="p-1 rounded text-[#526872] hover:text-[#E02D30]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs font-medium text-[#364F59]">{t.subject}</p>
                <p className="text-[11px] text-[#526872] line-clamp-2">{t.body}</p>
              </div>
            ))}
          </div>

          <form onSubmit={handleSaveTemplate} className="xl:col-span-7 bg-white rounded-2xl border border-[#DCE7EE] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#063B47]">{tplForm.id ? 'Edit Template' : 'Create Reusable Template'}</h3>
              {tplForm.id && (
                <button
                  type="button"
                  onClick={() => setTplForm({ name: '', category: 'initial_outreach', subject: '', body: '' })}
                  className="text-xs text-[#0D6472] hover:underline"
                >
                  New template
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="Template name"
                value={tplForm.name}
                onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })}
                className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs"
              />
              <select
                value={tplForm.category}
                onChange={(e) => setTplForm({ ...tplForm, category: e.target.value as OutreachTemplate['category'] })}
                className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs"
              >
                <option value="initial_outreach">Initial Outreach</option>
                <option value="interview_nudge">Interview Nudge</option>
                <option value="follow_up">Follow-Up</option>
                <option value="talent_pool">Talent Pool</option>
                <option value="offer_check_in">Offer Check-In</option>
              </select>
            </div>
            <input
              required
              placeholder="Subject line with {{mergeTags}}"
              value={tplForm.subject}
              onChange={(e) => setTplForm({ ...tplForm, subject: e.target.value })}
              className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs"
            />
            <textarea
              required
              rows={7}
              placeholder="Email body using {{candidateName}}, {{jobTitle}}, {{matchScore}}, {{location}}, {{stage}}, {{companyName}}"
              value={tplForm.body}
              onChange={(e) => setTplForm({ ...tplForm, body: e.target.value })}
              className="w-full rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2.5 text-xs font-mono"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" /> {tplForm.id ? 'Update Template' : 'Save Template'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
