import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  PauseCircle,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Workflow,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import { ErrorState, LoadingSkeleton } from './StateViews';
import type {
  AgentOrchestrationRun,
  EcosystemAgentDefinition,
  RequirementAiExtraction,
} from '../../shared/types.ts';

interface AgentsPayload {
  agents: EcosystemAgentDefinition[];
  runs: AgentOrchestrationRun[];
  requirements: { id: string; title: string }[];
  candidates: { id: string; title: string }[];
}

interface IntegrationStatusItem {
  name: string;
  status: string;
  detail: string;
}

export const AgentOrchestrationCenter: React.FC = () => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [data, setData] = useState<AgentsPayload | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationStatusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'orchestrator' | 'registry' | 'jd_agent' | 'integrations'>('orchestrator');

  const [orchForm, setOrchForm] = useState({
    workflowName: 'Requirement → Bench → Policy Gate → Human Approval',
    targetType: 'client_requirement' as 'client_requirement' | 'candidate',
    targetId: '',
  });
  const [decisionNote, setDecisionNote] = useState('');

  // AI Requirement Intelligence Agent
  const [jdDraft, setJdDraft] = useState({ clientName: 'Apex Financial Cloud Corp.', clientCountry: 'United States', rawJd: '' });
  const [jdAnalysis, setJdAnalysis] = useState<RequirementAiExtraction | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [agentsRes, statusRes] = await Promise.all([
        apiFetch<AgentsPayload>('/api/ecosystem/agents'),
        apiFetch<{ integrations: IntegrationStatusItem[] }>('/api/ecosystem/status'),
      ]);
      setData(agentsRes);
      setIntegrations(statusRes.integrations);
      setOrchForm((prev) => ({
        ...prev,
        targetId: prev.targetId || agentsRes.requirements[0]?.id || '',
      }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) return <LoadingSkeleton rows={6} />;
  if (error || !data) return <ErrorState message={error || 'Unable to load Agent Orchestration Center.'} onRetry={() => void load()} />;

  const handleToggleAgent = async (id: string) => {
    try {
      await apiFetch(`/api/ecosystem/agents/${id}/toggle`, { method: 'PATCH' });
      await load();
    } catch (err) {
      notify('Toggle failed', 'error', (err as Error).message);
    }
  };

  const handleRunOrchestrator = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/ecosystem/agents/orchestrate', {
        method: 'POST',
        body: JSON.stringify(orchForm),
      });
      notify('Multi-agent pipeline executed', 'success', 'Held at human approval checkpoint.');
      await load();
    } catch (err) {
      notify('Pipeline execution failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRunDecision = async (runId: string, decision: 'approve' | 'hold') => {
    setBusy(true);
    try {
      await apiFetch(`/api/ecosystem/agents/runs/${runId}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          note: decisionNote.trim() || `Reviewer recorded ${decision} decision.`,
        }),
      });
      setDecisionNote('');
      notify(`Workflow ${decision === 'approve' ? 'approved' : 'held'}`, 'success');
      await load();
    } catch (err) {
      notify('Decision failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAnalyzeJd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setJdAnalysis(null);
    try {
      const res = await apiFetch<{ analysis: RequirementAiExtraction }>('/api/ecosystem/requirements/ai-analyze', {
        method: 'POST',
        body: JSON.stringify(jdDraft),
      });
      setJdAnalysis(res.analysis);
      notify('JD extracted by Requirement Intelligence Agent', 'success');
      await load();
    } catch (err) {
      notify('JD analysis failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const targets = orchForm.targetType === 'client_requirement' ? data.requirements : data.candidates;

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#0D6472] text-xs font-mono uppercase font-semibold">
            <Workflow className="w-4 h-4" /> Multi-Agent Governance &amp; Traceability
          </div>
          <h1 className="text-2xl font-bold text-[#063B47] mt-1">16-Agent AI Orchestration Center</h1>
          <p className="text-xs text-[#526872] mt-1 max-w-2xl">
            Monitor all 16 specialized recruitment agents, trigger structured multi-step handoff workflows with human approval checkpoints, analyze raw foreign client JDs, and inspect live integration readiness.
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47]">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'orchestrator', label: 'Orchestration Runs & Approvals', icon: Workflow },
          { id: 'registry', label: `Agent Registry (${data.agents.length})`, icon: Bot },
          { id: 'jd_agent', label: 'AI Requirement JD Agent', icon: Sparkles },
          { id: 'integrations', label: 'Integration Status', icon: ShieldCheck },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border ${
                tab === t.id ? 'bg-[#063B47] text-white border-[#063B47]' : 'bg-white text-[#063B47] border-[#DCE7EE] hover:bg-[#F3F8FB]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ORCHESTRATOR */}
      {tab === 'orchestrator' && (
        <div className="space-y-5">
          <form onSubmit={handleRunOrchestrator} className="glass-panel rounded-2xl p-5 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs items-end">
            <label className="space-y-1">
              <span className="font-semibold text-[#063B47]">Workflow Name</span>
              <input value={orchForm.workflowName} onChange={(e) => setOrchForm({ ...orchForm, workflowName: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#063B47]">Target Type</span>
              <select
                value={orchForm.targetType}
                onChange={(e) => {
                  const nextType = e.target.value as 'client_requirement' | 'candidate';
                  const nextList = nextType === 'client_requirement' ? data.requirements : data.candidates;
                  setOrchForm({ ...orchForm, targetType: nextType, targetId: nextList[0]?.id || '' });
                }}
                className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2"
              >
                <option value="client_requirement">Client Requirement</option>
                <option value="candidate">Candidate Eligibility Gate</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#063B47]">Record</span>
              <select value={orchForm.targetId} onChange={(e) => setOrchForm({ ...orchForm, targetId: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
                {targets.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select>
            </label>
            <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#063B47] text-white font-bold">
              <Play className="w-3.5 h-3.5" /> Run Orchestration
            </button>
          </form>

          <div className="space-y-4">
            {data.runs.map((run) => (
              <div key={run.id} className="glass-panel rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#063B47]">{run.workflowName}</h3>
                    <p className="text-xs text-[#526872]">{run.targetLabel} · Initiated by {run.initiatedByName}</p>
                  </div>
                  <span className={`px-2.5 py-1 rounded font-mono text-[10px] font-bold uppercase ${
                    run.status === 'completed' ? 'bg-[#E8F8F0] text-[#1D8F59]' : run.status === 'awaiting_human_approval' ? 'bg-[#FFF8E1] text-[#A67806]' : 'bg-[#FDECEA] text-[#C93628]'
                  }`}>
                    {run.status.replace(/_/g, ' ')}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  {run.steps.map((s) => (
                    <div key={s.agentId} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-[#063B47] truncate">{s.agentName}</span>
                        <span className="font-mono text-[9px] uppercase text-[#0D6472]">{s.status}</span>
                      </div>
                      <p className="text-[11px] text-[#526872]">{s.outputSummary || s.inputSummary}</p>
                      {s.latencyMs !== undefined && <p className="font-mono text-[10px] text-[#526872]">{s.latencyMs}ms · retries: {s.retries}</p>}
                    </div>
                  ))}
                </div>

                <div className="rounded-xl bg-[#041D27] text-white p-3.5 space-y-1.5 text-[11px] font-mono">
                  {run.messages.map((m) => (
                    <p key={m.id} className="text-[#C7DFE7]">
                      <span className="text-[#F0C43C]">[{m.type}]</span> {m.fromAgentId} → {m.toAgentId}: <span className="text-white">{m.payload}</span>
                    </p>
                  ))}
                </div>

                {run.status === 'awaiting_human_approval' && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E7F0F5]">
                    <input value={decisionNote} onChange={(e) => setDecisionNote(e.target.value)} placeholder="Human checkpoint note..." className="flex-1 min-w-[200px] rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-1.5 text-xs" />
                    <button type="button" disabled={busy} onClick={() => void handleRunDecision(run.id, 'approve')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2BB673] text-white text-xs font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve Checkpoint
                    </button>
                    <button type="button" disabled={busy} onClick={() => void handleRunDecision(run.id, 'hold')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E94B3C] text-white text-xs font-bold">
                      <XCircle className="w-3.5 h-3.5" /> Hold Workflow
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: 16-AGENT REGISTRY */}
      {tab === 'registry' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {data.agents.map((a) => (
            <div key={a.id} className="glass-panel rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-mono uppercase text-[#0D6472]">{a.category}</p>
                  <h3 className="font-bold text-[#063B47]">{a.name}</h3>
                </div>
                <button type="button" onClick={() => void handleToggleAgent(a.id)} className="text-[#063B47] hover:text-[#0D6472]" title="Toggle status">
                  {a.status === 'paused' ? <Play className="w-4 h-4" /> : <PauseCircle className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[#526872] leading-relaxed">{a.responsibility}</p>
              <div className="flex items-center justify-between pt-2 border-t border-[#E7F0F5] font-mono text-[10px]">
                <span className={a.status === 'active' ? 'text-[#1D8F59] font-bold' : 'text-[#A67806]'}>{a.status.toUpperCase()}</span>
                <span>{a.totalRuns} runs</span>
                {a.requiresHumanApproval && <span className="text-[#063B47]">HUMAN GATE</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: AI REQUIREMENT INTELLIGENCE AGENT */}
      {tab === 'jd_agent' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <form onSubmit={handleAnalyzeJd} className="glass-panel rounded-2xl p-6 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2"><Sparkles className="w-4 h-4 text-[#0D6472]" /> Analyze Foreign Client Job Description</h3>
            <div className="grid grid-cols-2 gap-3">
              <input value={jdDraft.clientName} onChange={(e) => setJdDraft({ ...jdDraft, clientName: e.target.value })} placeholder="Client name" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
              <input value={jdDraft.clientCountry} onChange={(e) => setJdDraft({ ...jdDraft, clientCountry: e.target.value })} placeholder="Employment country" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
            </div>
            <textarea
              rows={9}
              value={jdDraft.rawJd}
              onChange={(e) => setJdDraft({ ...jdDraft, rawJd: e.target.value })}
              placeholder="Paste raw foreign client JD here — the agent extracts mandatory/optional skills, experience, compensation, sponsorship terms, missing details, screening criteria, and flags any potentially unlawful requirements..."
              className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2"
              required
            />
            <button type="submit" disabled={busy || jdDraft.rawJd.trim().length < 30} className="px-4 py-2 rounded-lg bg-[#063B47] text-white font-semibold disabled:opacity-45">
              {busy ? 'Analyzing with Gemini...' : 'Run Requirement Intelligence Agent'}
            </button>
          </form>

          <div className="glass-panel rounded-2xl p-6 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-[#063B47]">Structured Requirement Intelligence</h3>
            {!jdAnalysis ? (
              <p className="text-[#526872]">Paste a raw client JD on the left to extract structured requirements and flag missing info or policy risks.</p>
            ) : (
              <div className="space-y-3">
                <p className="font-bold text-base text-[#063B47]">{jdAnalysis.title}</p>
                <p className="text-[#526872]">{jdAnalysis.location} ({jdAnalysis.workMode}) · {jdAnalysis.minExperienceYears}+ yrs · {jdAnalysis.salaryRangeAndCurrency}</p>
                <div>
                  <p className="font-bold text-[#063B47]">Mandatory Skills:</p>
                  <p className="text-[#0D6472]">{jdAnalysis.mandatorySkills.join(', ')}</p>
                </div>
                <div>
                  <p className="font-bold text-[#063B47]">Optional Skills:</p>
                  <p className="text-[#526872]">{jdAnalysis.optionalSkills.join(', ') || 'None specified'}</p>
                </div>
                <p><strong>Sponsorship:</strong> {jdAnalysis.sponsorshipSummary}</p>
                {jdAnalysis.missingInformation.length > 0 && (
                  <div className="rounded-xl bg-[#FFF8E1] border border-[#F0D98A] p-3">
                    <p className="font-bold text-[#8A6204]">Missing Info to Clarify with Client</p>
                    {jdAnalysis.missingInformation.map((m, i) => <p key={i}>• {m}</p>)}
                  </div>
                )}
                {jdAnalysis.policyReviewFlags.length > 0 && (
                  <div className="rounded-xl bg-[#FDECEA] border border-[#F6C8C3] p-3 text-[#9E281C]">
                    <p className="font-bold">Policy / Compliance Review Flags</p>
                    {jdAnalysis.policyReviewFlags.map((f, i) => <p key={i}>• {f}</p>)}
                  </div>
                )}
                <div>
                  <p className="font-bold text-[#063B47]">Recommended Sourcing Strategies:</p>
                  {jdAnalysis.sourcingStrategies.map((s, i) => <p key={i}>• {s}</p>)}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: INTEGRATION STATUS */}
      {tab === 'integrations' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {integrations.map((item) => (
            <div key={item.name} className="glass-panel rounded-2xl p-5 flex items-start justify-between gap-3 text-xs">
              <div>
                <h3 className="font-bold text-[#063B47]">{item.name}</h3>
                <p className="text-[#526872] mt-1">{item.detail}</p>
              </div>
              <span className={`px-2.5 py-1 rounded font-mono text-[10px] font-bold uppercase shrink-0 ${
                item.status === 'connected' ? 'bg-[#E8F8F0] text-[#1D8F59]' : item.status === 'ready' || item.status === 'adapter_ready' ? 'bg-[#E7F3F8] text-[#0D6472]' : 'bg-[#FFF8E1] text-[#A67806]'
              }`}>
                {item.status.replace(/_/g, ' ')}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
