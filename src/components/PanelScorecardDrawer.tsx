import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  MessageSquarePlus,
  Scale,
  ShieldCheck,
  Star,
  ThumbsDown,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type {
  HiringVote,
  Interview,
  PanelScorecardRatings,
  PanelScorecardSummary,
} from '../../shared/types.ts';

interface PanelScorecardDrawerProps {
  interview: Interview | null;
  onClose: () => void;
  onUpdated?: () => void;
}

const DIMENSIONS: Array<{ key: keyof PanelScorecardRatings; label: string }> = [
  { key: 'technical', label: 'Technical Depth' },
  { key: 'problemSolving', label: 'Problem Solving' },
  { key: 'architecture', label: 'System Design' },
  { key: 'communication', label: 'Communication' },
  { key: 'roleAlignment', label: 'Role Alignment' },
];

const VOTE_META: Record<
  HiringVote,
  { label: string; badge: string; buttonActive: string }
> = {
  strong_hire: {
    label: 'Strong Hire',
    badge: 'bg-[#E8F8F0] text-[#146B41] border-[#BCEAD2]',
    buttonActive: 'bg-[#1D8F59] text-white border-[#1D8F59]',
  },
  hire: {
    label: 'Hire',
    badge: 'bg-[#E7F3F8] text-[#0D6472] border-[#CFE3EA]',
    buttonActive: 'bg-[#0D6472] text-white border-[#0D6472]',
  },
  hold: {
    label: 'Hold',
    badge: 'bg-[#FFF8E1] text-[#8A6204] border-[#F0D98A]',
    buttonActive: 'bg-[#C99406] text-white border-[#C99406]',
  },
  no_hire: {
    label: 'No Hire',
    badge: 'bg-[#FDECEA] text-[#B42318] border-[#F6C8C3]',
    buttonActive: 'bg-[#E02D30] text-white border-[#E02D30]',
  },
};

const CONSENSUS_LABELS: Record<PanelScorecardSummary['consensus'], { text: string; cls: string }> = {
  consensus_hire: { text: 'Consensus: Hire', cls: 'bg-[#E8F8F0] text-[#146B41] border-[#BCEAD2]' },
  consensus_hold: { text: 'Consensus: Hold', cls: 'bg-[#FFF8E1] text-[#8A6204] border-[#F0D98A]' },
  consensus_no_hire: { text: 'Consensus: No Hire', cls: 'bg-[#FDECEA] text-[#B42318] border-[#F6C8C3]' },
  split: { text: 'Split Panel — Needs Calibration', cls: 'bg-[#FFF8E1] text-[#8A6204] border-[#F0D98A]' },
  pending: { text: 'Awaiting Panel Votes', cls: 'bg-[#F3F8FB] text-[#526872] border-[#DCE7EE]' },
};

export const PanelScorecardDrawer: React.FC<PanelScorecardDrawerProps> = ({
  interview,
  onClose,
  onUpdated,
}) => {
  const { apiFetch, token, user } = useAuth();
  const { notify } = useToast();

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [summary, setSummary] = useState<PanelScorecardSummary | null>(null);

  const [interviewerName, setInterviewerName] = useState('');
  const [interviewerTitle, setInterviewerTitle] = useState('');
  const [ratings, setRatings] = useState<PanelScorecardRatings>({
    technical: 4,
    problemSolving: 4,
    architecture: 4,
    communication: 4,
    roleAlignment: 4,
  });
  const [recommendation, setRecommendation] = useState<HiringVote>('hire');
  const [strengths, setStrengths] = useState('');
  const [concerns, setConcerns] = useState('');

  const loadSummary = useCallback(async () => {
    if (!interview) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ summary: PanelScorecardSummary }>(
        `/api/hr/interviews/${encodeURIComponent(interview.id)}/panel-scorecards`
      );
      setSummary(res.summary);
    } catch (err) {
      notify('Unable to load panel scorecards', 'error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, interview, notify]);

  useEffect(() => {
    if (interview) {
      setInterviewerName(user?.name || '');
      setInterviewerTitle(user?.title || 'Hiring Panelist');
      setStrengths('');
      setConcerns('');
      void loadSummary();
    }
  }, [interview, user?.name, user?.title, loadSummary]);

  if (!interview) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (strengths.trim().length < 4) {
      notify('Add at least a brief strength summary', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ summary: PanelScorecardSummary }>(
        `/api/hr/interviews/${encodeURIComponent(interview.id)}/panel-scorecards`,
        {
          method: 'POST',
          body: JSON.stringify({
            interviewerName: interviewerName.trim() || undefined,
            interviewerTitle: interviewerTitle.trim() || undefined,
            ratings,
            recommendation,
            strengths: strengths.trim(),
            concerns: concerns.trim(),
          }),
        }
      );
      setSummary(res.summary);
      setStrengths('');
      setConcerns('');
      notify('Panel scorecard & vote recorded', 'success');
      onUpdated?.();
    } catch (err) {
      notify('Could not submit scorecard', 'error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleExportSignedPdf = async () => {
    setExportingPdf(true);
    try {
      const res = await fetch(
        `/api/hr/interviews/${encodeURIComponent(interview.id)}/panel-scorecards/audit.pdf`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        }
      );
      if (!res.ok) {
        const errPayload = await res.json().catch(() => null);
        throw new Error(errPayload?.error || 'Unable to generate signed audit PDF.');
      }
      const certificateId = res.headers.get('X-Audit-Certificate-Id') || 'AUD-SC';
      const disposition = res.headers.get('Content-Disposition') || '';
      const filenameMatch = disposition.match(/filename="([^"]+)"/i);
      const filename = filenameMatch?.[1] || `nakshatara-scorecard-audit-${interview.id}.pdf`;

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify('Signed audit PDF exported', 'success', `Certificate ${certificateId}`);
    } catch (err) {
      notify('Signed PDF export failed', 'error', (err as Error).message);
    } finally {
      setExportingPdf(false);
    }
  };

  const consensusMeta = CONSENSUS_LABELS[summary?.consensus || 'pending'];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close panel scorecards"
        onClick={onClose}
        className="flex-1 bg-[#063B47]/45 backdrop-blur-xs"
      />
      <aside className="w-full max-w-2xl bg-white dark:bg-[#0E1F27] h-full shadow-2xl border-l border-[#DCE7EE] flex flex-col">
        <header className="px-6 py-4 bg-[#063B47] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#F0C43C]">
              <Users className="w-3.5 h-3.5" />
              Hiring Committee Panel
            </div>
            <h2 className="text-base font-bold text-white truncate mt-0.5">
              {interview.candidateName} · {interview.round}
            </h2>
            <p className="text-xs text-[#CFE3EA] truncate">{interview.jobTitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel drawer"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Consensus Overview */}
          <div className="rounded-2xl border border-[#DCE7EE] bg-[#F3F8FB] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#0D6472]" />
                <span className="text-sm font-bold text-[#063B47]">Panel Consensus</span>
                <span className={`px-2.5 py-0.5 rounded-md border text-[11px] font-bold ${consensusMeta.cls}`}>
                  {consensusMeta.text}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-[#063B47]">
                <span className="inline-flex items-center gap-1 font-bold">
                  <Star className="w-3.5 h-3.5 text-[#F0C43C] fill-[#F0C43C]" />
                  {summary?.overallAverage ? `${summary.overallAverage}/5` : '—'}
                </span>
                <span className="text-[#526872]">{summary?.totalVotes || 0} vote(s)</span>
                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={() => void handleExportSignedPdf()}
                  className="inline-flex items-center gap-1.5 font-sans px-2.5 py-1 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-[11px] font-semibold disabled:opacity-50"
                >
                  {exportingPdf ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3 h-3 text-[#8BE5B3]" />
                  )}
                  Signed Audit PDF
                </button>
              </div>
            </div>

            {summary && summary.totalVotes > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {DIMENSIONS.map((d) => {
                  const val = summary.dimensionAverages[d.key];
                  return (
                    <div key={d.key} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[#364F59]">{d.label}</span>
                        <span className="font-mono font-bold text-[#063B47]">{val}/5</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#DCE7EE] dark:bg-[#1E3A47] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0D6472] transition-all"
                          style={{ width: `${Math.min(100, (val / 5) * 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {summary && summary.totalVotes > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {(['strong_hire', 'hire', 'hold', 'no_hire'] as HiringVote[]).map((v) => (
                  <div key={v} className="rounded-lg border border-[#DCE7EE] bg-white px-2.5 py-2 text-center">
                    <p className="text-lg font-bold font-mono text-[#063B47]">{summary.voteCounts[v]}</p>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#526872]">
                      {VOTE_META[v].label}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Submit New / Updated Panelist Vote */}
          <form onSubmit={handleSubmit} className="rounded-2xl border border-[#DCE7EE] bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <MessageSquarePlus className="w-4 h-4 text-[#0D6472]" />
              <h3 className="text-sm font-bold text-[#063B47]">Add or Update Interviewer Scorecard</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-xs font-semibold text-[#526872]">Interviewer Name</span>
                <input
                  type="text"
                  value={interviewerName}
                  onChange={(e) => setInterviewerName(e.target.value)}
                  placeholder="e.g., Priya Nair"
                  className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-semibold text-[#526872]">Role / Title</span>
                <input
                  type="text"
                  value={interviewerTitle}
                  onChange={(e) => setInterviewerTitle(e.target.value)}
                  placeholder="e.g., Staff Engineer"
                  className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="space-y-2.5">
              {DIMENSIONS.map((d) => (
                <div key={d.key} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#063B47]">{d.label}</span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setRatings((prev) => ({ ...prev, [d.key]: n }))}
                        className={`w-8 h-8 rounded-lg border text-xs font-bold font-mono transition-colors ${
                          ratings[d.key] >= n
                            ? 'bg-[#0D6472] text-white border-[#0D6472]'
                            : 'bg-[#F3F8FB] text-[#526872] border-[#DCE7EE]'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#526872]">Hiring Vote</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['strong_hire', 'hire', 'hold', 'no_hire'] as HiringVote[]).map((v) => {
                  const active = recommendation === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setRecommendation(v)}
                      className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg border text-xs font-bold transition-colors ${
                        active ? VOTE_META[v].buttonActive : 'bg-[#F3F8FB] text-[#364F59] border-[#DCE7EE]'
                      }`}
                    >
                      {v === 'no_hire' ? (
                        <ThumbsDown className="w-3.5 h-3.5" />
                      ) : v === 'hold' ? (
                        <Scale className="w-3.5 h-3.5" />
                      ) : (
                        <ThumbsUp className="w-3.5 h-3.5" />
                      )}
                      <span>{VOTE_META[v].label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#526872]">Key Strengths *</span>
              <textarea
                rows={2}
                required
                value={strengths}
                onChange={(e) => setStrengths(e.target.value)}
                placeholder="Evidence-based strengths observed during the interview..."
                className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 text-sm"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#526872]">Concerns / Follow-ups (optional)</span>
              <textarea
                rows={2}
                value={concerns}
                onChange={(e) => setConcerns(e.target.value)}
                placeholder="Areas to probe further in next round..."
                className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 text-sm"
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-sm font-semibold disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              Submit Panel Vote
            </button>
          </form>

          {/* Submitted Panelist Entries */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-[#063B47]">
              Submitted Panel Feedback ({summary?.entries.length || 0})
            </h3>
            {loading ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#526872]">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading committee scorecards...
              </div>
            ) : !summary || summary.entries.length === 0 ? (
              <p className="text-xs text-[#526872] py-6 text-center rounded-xl border border-dashed border-[#DCE7EE]">
                No panel votes submitted yet. Be the first interviewer to score this session.
              </p>
            ) : (
              summary.entries.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-[#DCE7EE] bg-white p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#063B47]">{entry.interviewerName}</p>
                      <p className="text-[11px] text-[#526872]">
                        {entry.interviewerTitle} · {new Date(entry.submittedAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-[#063B47]">
                        {entry.averageRating}/5
                      </span>
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${VOTE_META[entry.recommendation].badge}`}>
                        {VOTE_META[entry.recommendation].label}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-[#0C232B] leading-relaxed">
                    <span className="font-semibold text-[#146B41]">Strengths:</span> {entry.strengths}
                  </p>
                  {entry.concerns && (
                    <p className="text-xs text-[#0C232B] leading-relaxed">
                      <span className="font-semibold text-[#8A6204]">Concerns:</span> {entry.concerns}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
