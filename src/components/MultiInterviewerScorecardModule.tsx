import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  EyeOff,
  Keyboard,
  Loader2,
  MessageSquarePlus,
  Printer,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  ThumbsDown,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import { syncPanelScorecardToCloud, syncPanelWeightsToCloud } from '../firebaseSync';
import {
  PanelCommentThread,
  PendingVoteNudgeBar,
  SideBySideCandidateCompare,
} from './PanelDebriefAndCompare';
import { QuestionBankPanel } from './QuestionBankPanel';
import type {
  HiringVote,
  Interview,
  PanelScorecardRatings,
  PanelScorecardSummary,
} from '../../shared/types.ts';

interface BoardItem {
  interview: Interview;
  summary: PanelScorecardSummary;
  weights: PanelScorecardRatings;
}

interface BoardStats {
  totalInterviews: number;
  withVotes: number;
  consensusHire: number;
  splitPanels: number;
  pendingVotes: number;
}

const DIMENSIONS: Array<{ key: keyof PanelScorecardRatings; label: string; short: string }> = [
  { key: 'technical', label: 'Technical Depth', short: 'Tech' },
  { key: 'problemSolving', label: 'Problem Solving', short: 'Prob.' },
  { key: 'architecture', label: 'System Design', short: 'Arch.' },
  { key: 'communication', label: 'Communication', short: 'Comm.' },
  { key: 'roleAlignment', label: 'Role Alignment', short: 'Fit' },
];

const WEIGHT_PRESETS: Array<{ id: string; label: string; weights: PanelScorecardRatings }> = [
  {
    id: 'balanced',
    label: 'Balanced Engineering',
    weights: { technical: 30, problemSolving: 20, architecture: 20, communication: 15, roleAlignment: 15 },
  },
  {
    id: 'architecture',
    label: 'Architecture Heavy',
    weights: { technical: 25, problemSolving: 20, architecture: 35, communication: 10, roleAlignment: 10 },
  },
  {
    id: 'leadership',
    label: 'Client / Leadership',
    weights: { technical: 15, problemSolving: 15, architecture: 15, communication: 30, roleAlignment: 25 },
  },
];

const VOTE_META: Record<HiringVote, { label: string; badge: string; active: string }> = {
  strong_hire: {
    label: 'Strong Hire',
    badge: 'bg-[#E8F8F0] text-[#146B41] border-[#BCEAD2]',
    active: 'bg-[#1D8F59] text-white border-[#1D8F59]',
  },
  hire: {
    label: 'Hire',
    badge: 'bg-[#E7F3F8] text-[#0D6472] border-[#CFE3EA]',
    active: 'bg-[#0D6472] text-white border-[#0D6472]',
  },
  hold: {
    label: 'Hold',
    badge: 'bg-[#FFF8E1] text-[#8A6204] border-[#F0D98A]',
    active: 'bg-[#C99406] text-white border-[#C99406]',
  },
  no_hire: {
    label: 'No Hire',
    badge: 'bg-[#FDECEA] text-[#B42318] border-[#F6C8C3]',
    active: 'bg-[#E02D30] text-white border-[#E02D30]',
  },
};

const CONSENSUS_META: Record<PanelScorecardSummary['consensus'], { label: string; cls: string }> = {
  consensus_hire: { label: 'Consensus: Hire', cls: 'bg-[#E8F8F0] text-[#146B41] border-[#BCEAD2]' },
  consensus_hold: { label: 'Consensus: Hold', cls: 'bg-[#FFF8E1] text-[#8A6204] border-[#F0D98A]' },
  consensus_no_hire: { label: 'Consensus: No Hire', cls: 'bg-[#FDECEA] text-[#B42318] border-[#F6C8C3]' },
  split: { label: 'Split — Calibrate', cls: 'bg-[#FFF8E1] text-[#8A6204] border-[#F0D98A]' },
  pending: { label: 'Awaiting Votes', cls: 'bg-[#F3F8FB] text-[#526872] border-[#DCE7EE]' },
};

function calcWeighted(ratings: PanelScorecardRatings, weights: PanelScorecardRatings): number {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  const weightedFive =
    (ratings.technical * weights.technical +
      ratings.problemSolving * weights.problemSolving +
      ratings.architecture * weights.architecture +
      ratings.communication * weights.communication +
      ratings.roleAlignment * weights.roleAlignment) /
    total;
  return Math.round((weightedFive / 5) * 100);
}

function escapeCsvCell(value: unknown): string {
  const s = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const MultiInterviewerScorecardModule: React.FC = () => {
  const { apiFetch, token, user } = useAuth();
  const { notify } = useToast();

  const [items, setItems] = useState<BoardItem[]>([]);
  const [stats, setStats] = useState<BoardStats>({
    totalInterviews: 0,
    withVotes: 0,
    consensusHire: 0,
    splitPanels: 0,
    pendingVotes: 0,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'split' | 'consensus_hire' | 'consensus_no_hire'>('all');
  const [selectedId, setSelectedId] = useState<string>('');

  // Independent Blind Mode — hides peer ratings until toggled or own vote submitted
  const [blindMode, setBlindMode] = useState(false);

  // Rubric Weights editor state for active interview
  const [weights, setWeights] = useState<PanelScorecardRatings>(WEIGHT_PRESETS[0].weights);
  const [savingWeights, setSavingWeights] = useState(false);

  // Submission Form state
  const [interviewerName, setInterviewerName] = useState(user?.name || '');
  const [interviewerTitle, setInterviewerTitle] = useState(user?.title || 'Hiring Manager');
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
  const [submitting, setSubmitting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [activeTab, setActiveTab] = useState<'matrix' | 'thread' | 'compare' | 'questions'>('matrix');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [activeDimIdx, setActiveDimIdx] = useState(0);
  const [lastExportCert, setLastExportCert] = useState<{
    certificateId: string;
    sha256: string;
    signedAt: string;
  } | null>(null);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: BoardItem[]; stats: BoardStats }>('/api/hr/scorecards/board');
      setItems(res.items || []);
      setStats(res.stats);
      setSelectedId((prev) => {
        if (prev && res.items.some((i) => i.interview.id === prev)) return prev;
        return res.items[0]?.interview.id || '';
      });
    } catch (err) {
      notify('Unable to load panel scorecards', 'error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  const activeItem = useMemo(
    () => items.find((i) => i.interview.id === selectedId) || null,
    [items, selectedId]
  );

  useEffect(() => {
    if (activeItem) {
      setWeights(activeItem.weights);
    }
    setLastExportCert(null);
  }, [activeItem?.interview.id]);

  const weightSum = useMemo(
    () => Object.values(weights).reduce((a, b) => a + b, 0),
    [weights]
  );

  const liveWeightedPreview = useMemo(
    () => calcWeighted(ratings, weightSum === 100 ? weights : WEIGHT_PRESETS[0].weights),
    [ratings, weights, weightSum]
  );

  const liveAveragePreview = useMemo(() => {
    const vals = Object.values(ratings);
    return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1));
  }, [ratings]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.summary.consensus !== statusFilter) return false;
      if (!q) return true;
      return (
        item.interview.candidateName.toLowerCase().includes(q) ||
        item.interview.jobTitle.toLowerCase().includes(q) ||
        item.interview.round.toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter]);

  const handleSaveWeights = async () => {
    if (!activeItem) return;
    if (weightSum !== 100) {
      notify('Dimension weights must add up to exactly 100%', 'error');
      return;
    }
    setSavingWeights(true);
    try {
      const res = await apiFetch<{ weights: PanelScorecardRatings; summary: PanelScorecardSummary }>(
        `/api/hr/interviews/${encodeURIComponent(activeItem.interview.id)}/panel-weights`,
        {
          method: 'PUT',
          body: JSON.stringify({ weights }),
        }
      );
      setItems((prev) =>
        prev.map((it) =>
          it.interview.id === activeItem.interview.id
            ? { ...it, weights: res.weights, summary: res.summary }
            : it
        )
      );
      void syncPanelWeightsToCloud(activeItem.interview.id, res.weights).catch(() => undefined);
      void syncPanelScorecardToCloud({
        interviewId: activeItem.interview.id,
        candidateName: activeItem.interview.candidateName,
        jobTitle: activeItem.interview.jobTitle,
        summary: res.summary,
      }).catch(() => undefined);
      notify('Weighted rubric applied and panel re-scored', 'success');
    } catch (err) {
      notify('Could not update weights', 'error', (err as Error).message);
    } finally {
      setSavingWeights(false);
    }
  };

  const handleSyncToCloud = async () => {
    if (!activeItem) return;
    setSyncingCloud(true);
    try {
      const [wOk, sOk] = await Promise.all([
        syncPanelWeightsToCloud(activeItem.interview.id, activeItem.weights),
        syncPanelScorecardToCloud({
          interviewId: activeItem.interview.id,
          candidateName: activeItem.interview.candidateName,
          jobTitle: activeItem.interview.jobTitle,
          summary: activeItem.summary,
        }),
      ]);
      if (!wOk && !sOk) {
        notify('Sign in with Google Cloud first', 'info', 'Open the profile/cloud button to enable Firestore sync.');
      } else {
        notify('Panel scorecard & weights synced to Firestore', 'success');
      }
    } catch (err) {
      notify('Cloud sync failed', 'error', (err as Error).message);
    } finally {
      setSyncingCloud(false);
    }
  };

  // Keyboard shortcuts inside Panel Scorecards workspace
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        return;
      }
      if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        if (filteredItems.length === 0) return;
        const idx = filteredItems.findIndex((it) => it.interview.id === selectedId);
        const next = filteredItems[(idx + 1) % filteredItems.length];
        if (next) setSelectedId(next.interview.id);
        return;
      }
      if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        if (filteredItems.length === 0) return;
        const idx = filteredItems.findIndex((it) => it.interview.id === selectedId);
        const prev = filteredItems[(idx - 1 + filteredItems.length) % filteredItems.length];
        if (prev) setSelectedId(prev.interview.id);
        return;
      }
      if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        setBlindMode((v) => !v);
        return;
      }
      if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        setActiveDimIdx((i) => (i + 1) % DIMENSIONS.length);
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        const order: Array<'matrix' | 'thread' | 'compare' | 'questions'> = ['matrix', 'thread', 'compare', 'questions'];
        setActiveTab((cur) => order[(order.indexOf(cur) + 1) % order.length]);
        return;
      }
      if (['1', '2', '3', '4', '5'].includes(e.key) && activeTab === 'matrix') {
        const val = Number(e.key);
        const dim = DIMENSIONS[activeDimIdx];
        if (dim) {
          setRatings((prev) => ({ ...prev, [dim.key]: val }));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDimIdx, activeTab, filteredItems, selectedId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem) return;
    if (weightSum !== 100) {
      notify('Weights must total 100% before submitting', 'error');
      return;
    }
    if (strengths.trim().length < 4) {
      notify('Add at least a brief strength summary', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        summary: PanelScorecardSummary;
        weights: PanelScorecardRatings;
        interview: Interview;
      }>(`/api/hr/interviews/${encodeURIComponent(activeItem.interview.id)}/panel-scorecards`, {
        method: 'POST',
        body: JSON.stringify({
          interviewerName: interviewerName.trim() || undefined,
          interviewerTitle: interviewerTitle.trim() || undefined,
          ratings,
          weights,
          recommendation,
          strengths: strengths.trim(),
          concerns: concerns.trim(),
        }),
      });
      setItems((prev) =>
        prev.map((it) =>
          it.interview.id === activeItem.interview.id
            ? { interview: res.interview, summary: res.summary, weights: res.weights }
            : it
        )
      );
      setStrengths('');
      setConcerns('');
      setBlindMode(false);
      void syncPanelScorecardToCloud({
        interviewId: res.interview.id,
        candidateName: res.interview.candidateName,
        jobTitle: res.interview.jobTitle,
        summary: res.summary,
      }).catch(() => undefined);
      void syncPanelWeightsToCloud(res.interview.id, res.weights).catch(() => undefined);
      notify('Independent scorecard & hiring vote saved', 'success');
    } catch (err) {
      notify('Could not submit scorecard', 'error', (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    if (!activeItem) return;
    const header = [
      'Candidate',
      'Job Title',
      'Round',
      'Interviewer',
      'Title',
      'Technical (1-5)',
      'Problem Solving (1-5)',
      'System Design (1-5)',
      'Communication (1-5)',
      'Role Alignment (1-5)',
      'Weighted Score (0-100)',
      'Unweighted Avg (1-5)',
      'Hiring Vote',
      'Strengths',
      'Concerns',
      'Submitted At',
    ]
      .map(escapeCsvCell)
      .join(',');

    const rows = activeItem.summary.entries.map((entry) =>
      [
        activeItem.interview.candidateName,
        activeItem.interview.jobTitle,
        activeItem.interview.round,
        entry.interviewerName,
        entry.interviewerTitle,
        entry.ratings.technical,
        entry.ratings.problemSolving,
        entry.ratings.architecture,
        entry.ratings.communication,
        entry.ratings.roleAlignment,
        entry.weightedScore ?? calcWeighted(entry.ratings, activeItem.weights),
        entry.averageRating,
        entry.recommendation,
        entry.strengths,
        entry.concerns,
        entry.submittedAt,
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `panel-scorecard-${activeItem.interview.id}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Panel scorecard matrix exported (CSV)', 'success');
  };

  const handleExportSignedPdf = async () => {
    if (!activeItem) return;
    setExportingPdf(true);
    try {
      const endpoint = `/api/hr/interviews/${encodeURIComponent(activeItem.interview.id)}/panel-scorecards/audit.pdf`;
      const res = await fetch(endpoint, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => null);
        throw new Error(errPayload?.error || 'Unable to generate signed audit PDF.');
      }

      const certificateId = res.headers.get('X-Audit-Certificate-Id') || 'AUD-SC';
      const sha256 = res.headers.get('X-Audit-Content-Sha256') || '';
      const signedAt = res.headers.get('X-Audit-Signed-At') || new Date().toISOString();
      const disposition = res.headers.get('Content-Disposition') || '';
      const filenameMatch = disposition.match(/filename="([^"]+)"/i);
      const filename = filenameMatch?.[1] || `nakshatara-scorecard-audit-${activeItem.interview.id}.pdf`;

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      setLastExportCert({ certificateId, sha256, signedAt });
      notify(
        'Signed audit PDF exported',
        'success',
        `Certificate ${certificateId}${sha256 ? ` · SHA-256 ${sha256.slice(0, 12)}…` : ''}`
      );
    } catch (err) {
      notify('Signed PDF export failed', 'error', (err as Error).message);
    } finally {
      setExportingPdf(false);
    }
  };

  if (loading) {
    return (
      <div className="glass-panel rounded-2xl p-12 flex items-center justify-center gap-2 text-sm text-[#526872]">
        <Loader2 className="w-5 h-5 animate-spin text-[#0D6472]" /> Loading collaborative scorecards...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { label: 'Total Sessions', value: stats.totalInterviews, tone: 'text-[#063B47]' },
          { label: 'With Panel Votes', value: stats.withVotes, tone: 'text-[#0D6472]' },
          { label: 'Consensus Hire', value: stats.consensusHire, tone: 'text-[#146B41]' },
          { label: 'Split Panels', value: stats.splitPanels, tone: 'text-[#8A6204]' },
          { label: 'Awaiting Votes', value: stats.pendingVotes, tone: 'text-[#526872]' },
        ].map((k) => (
          <div key={k.label} className="glass-panel rounded-2xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#526872]">{k.label}</p>
            <p className={`text-2xl font-bold font-mono mt-1 tabular-nums ${k.tone}`}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Rail: Candidate Interviews */}
        <section className="xl:col-span-4 glass-panel rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-[#DCE7EE] space-y-3 bg-[#F8FBFD]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#0D6472]" />
                <h2 className="text-sm font-bold text-[#063B47]">Interview Panels</h2>
              </div>
              <button
                type="button"
                onClick={() => void loadBoard()}
                aria-label="Refresh scorecard board"
                className="p-1.5 rounded-lg border border-[#DCE7EE] bg-white hover:bg-[#E7F3F8] text-[#063B47]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#526872] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search candidate or role..."
                className="w-full rounded-lg border border-[#DCE7EE] bg-white pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'pending', label: 'Pending' },
                  { id: 'split', label: 'Split' },
                  { id: 'consensus_hire', label: 'Hire' },
                  { id: 'consensus_no_hire', label: 'No Hire' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                    statusFilter === f.id
                      ? 'bg-[#063B47] text-white border-[#063B47]'
                      : 'bg-white text-[#526872] border-[#DCE7EE]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[640px] overflow-y-auto divide-y divide-[#E7F0F5]">
            {filteredItems.length === 0 ? (
              <p className="text-xs text-[#526872] py-10 text-center px-4">
                No matching interview panels found.
              </p>
            ) : (
              filteredItems.map((it) => {
                const selected = it.interview.id === selectedId;
                const cMeta = CONSENSUS_META[it.summary.consensus];
                return (
                  <button
                    key={it.interview.id}
                    type="button"
                    onClick={() => setSelectedId(it.interview.id)}
                    className={`w-full text-left p-4 transition-colors space-y-2 ${
                      selected ? 'bg-[#E7F3F8] border-l-4 border-l-[#0D6472]' : 'hover:bg-[#F3F8FB]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#063B47] truncate">{it.interview.candidateName}</p>
                        <p className="text-[11px] text-[#526872] truncate">
                          {it.interview.jobTitle} · {it.interview.round}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-bold text-[#0D6472] shrink-0">
                        {it.summary.totalVotes > 0 ? `${it.summary.weightedAverageScore ?? 0}` : '—'}
                        {it.summary.totalVotes > 0 && <span className="text-[10px] text-[#526872]">/100</span>}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${cMeta.cls}`}>
                        {cMeta.label}
                      </span>
                      <span className="text-[11px] font-mono text-[#526872]">
                        {it.summary.totalVotes} vote(s)
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Workspace: Selected Candidate Collaborative Panel */}
        <section className="xl:col-span-8 space-y-5">
          {!activeItem ? (
            <div className="glass-panel rounded-2xl p-12 text-center text-sm text-[#526872]">
              Select an interview panel from the left to view or submit evaluations.
            </div>
          ) : (
            <>
              {/* Header & Consensus Card */}
              <div className="glass-panel rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-[#063B47]">{activeItem.interview.candidateName}</h2>
                      <span className={`px-2.5 py-0.5 rounded-md border text-[11px] font-bold ${CONSENSUS_META[activeItem.summary.consensus].cls}`}>
                        {CONSENSUS_META[activeItem.summary.consensus].label}
                      </span>
                    </div>
                    <p className="text-xs text-[#526872] mt-0.5">
                      {activeItem.interview.jobTitle} · {activeItem.interview.round} · {activeItem.interview.scheduledDate}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBlindMode((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        blindMode
                          ? 'bg-[#FFF8E1] border-[#F0D98A] text-[#8A6204] dark:bg-[#3A2E0D] dark:border-[#695219] dark:text-[#F6D365]'
                          : 'bg-[#F3F8FB] border-[#DCE7EE] text-[#063B47] dark:bg-[#122630] dark:border-[#244454] dark:text-[#E6F0F4]'
                      }`}
                    >
                      {blindMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {blindMode ? 'Blind Mode On' : 'Peer Scores Visible'}
                    </button>
                    <button
                      type="button"
                      disabled={syncingCloud}
                      onClick={() => void handleSyncToCloud()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-white dark:bg-[#0E1F27] hover:bg-[#F3F8FB] dark:hover:bg-[#152D38] text-[#063B47] dark:text-[#E6F0F4] text-xs font-semibold disabled:opacity-50"
                    >
                      {syncingCloud ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Cloud className="w-3.5 h-3.5 text-[#0D6472] dark:text-[#66C7DC]" />}
                      Sync Cloud
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-white dark:bg-[#0E1F27] hover:bg-[#F3F8FB] dark:hover:bg-[#152D38] text-[#063B47] dark:text-[#E6F0F4] text-xs font-semibold"
                    >
                      <Printer className="w-3.5 h-3.5" /> Print
                    </button>
                    {activeItem.summary.entries.length > 0 && (
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-white dark:bg-[#0E1F27] hover:bg-[#F3F8FB] dark:hover:bg-[#152D38] text-[#063B47] dark:text-[#E6F0F4] text-xs font-semibold"
                      >
                        <Download className="w-3.5 h-3.5" /> Export Matrix CSV
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={() => void handleExportSignedPdf()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {exportingPdf ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5 text-[#8BE5B3]" />
                      )}
                      {exportingPdf ? 'Signing PDF…' : 'Export Signed Audit PDF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowShortcuts((v) => !v)}
                      title="Keyboard shortcuts (?)"
                      className="p-1.5 rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-white dark:bg-[#0E1F27] text-[#526872] hover:text-[#063B47] dark:hover:text-[#E6F0F4]"
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {showShortcuts && (
                  <div className="rounded-xl border border-[#CFE3EA] dark:border-[#244454] bg-[#F3F8FB] dark:bg-[#122630] px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#063B47] dark:text-[#DCE8EE]">
                    <span className="font-bold text-[#0D6472] dark:text-[#66C7DC]">Shortcuts:</span>
                    <span><kbd className="px-1.5 py-0.5 rounded border border-[#CFE3EA] dark:border-[#2B5263] bg-white dark:bg-[#0E1F27] font-mono">J/K</kbd> Next/Prev Panel</span>
                    <span><kbd className="px-1.5 py-0.5 rounded border border-[#CFE3EA] dark:border-[#2B5263] bg-white dark:bg-[#0E1F27] font-mono">B</kbd> Blind Mode</span>
                    <span><kbd className="px-1.5 py-0.5 rounded border border-[#CFE3EA] dark:border-[#2B5263] bg-white dark:bg-[#0E1F27] font-mono">Q</kbd> Next Dimension</span>
                    <span><kbd className="px-1.5 py-0.5 rounded border border-[#CFE3EA] dark:border-[#2B5263] bg-white dark:bg-[#0E1F27] font-mono">1-5</kbd> Quick Rate ({DIMENSIONS[activeDimIdx]?.short})</span>
                    <span><kbd className="px-1.5 py-0.5 rounded border border-[#CFE3EA] dark:border-[#2B5263] bg-white dark:bg-[#0E1F27] font-mono">M</kbd> Cycle Tab</span>
                    <span><kbd className="px-1.5 py-0.5 rounded border border-[#CFE3EA] dark:border-[#2B5263] bg-white dark:bg-[#0E1F27] font-mono">?</kbd> Toggle Help</span>
                  </div>
                )}

                <PendingVoteNudgeBar
                  interviewId={activeItem.interview.id}
                  candidateName={activeItem.interview.candidateName}
                />

                {/* Workspace Sub-Navigation Tabs */}
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#E7F0F5] dark:border-[#1F3945]">
                  {(
                    [
                      { id: 'matrix', label: 'Scorecard & Matrix' },
                      { id: 'thread', label: 'Debrief Thread & @Mentions' },
                      { id: 'compare', label: 'Side-by-Side Compare' },
                      { id: 'questions', label: 'Question Bank' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                        activeTab === tab.id
                          ? 'bg-[#063B47] text-white dark:bg-[#0D6472]'
                          : 'bg-[#F3F8FB] dark:bg-[#122630] text-[#526872] dark:text-[#B6CCD6] hover:bg-[#E7F3F8] dark:hover:bg-[#1B3A48]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {lastExportCert && (
                  <div className="rounded-xl border border-[#BCEAD2] bg-[#E8F8F0] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#146B41]">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span className="font-bold">Signed Audit Exported:</span>
                      <span className="font-mono font-semibold">{lastExportCert.certificateId}</span>
                      {lastExportCert.sha256 && (
                        <span className="font-mono text-[11px] opacity-90">
                          SHA-256 {lastExportCert.sha256.slice(0, 16)}…
                        </span>
                      )}
                      <span className="text-[11px] opacity-80">
                        · {new Date(lastExportCert.signedAt).toUTCString()}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss signature confirmation"
                      onClick={() => setLastExportCert(null)}
                      className="p-1 rounded-md hover:bg-[#BCEAD2]/60 text-[#146B41]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Consensus Score Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                  <div className="col-span-2 rounded-xl border border-[#CFE3EA] bg-[#E7F3F8] p-3 flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-[#0D6472]">Weighted Score</p>
                      <p className="text-2xl font-bold font-mono text-[#063B47]">
                        {blindMode ? 'Hidden' : `${activeItem.summary.weightedAverageScore ?? 0}/100`}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-bold uppercase text-[#526872]">Avg Rating</p>
                      <p className="text-sm font-bold font-mono text-[#063B47] inline-flex items-center gap-1">
                        <Star className="w-3.5 h-3.5 text-[#F0C43C] fill-[#F0C43C]" />
                        {blindMode ? '—' : activeItem.summary.totalVotes ? `${activeItem.summary.overallAverage}/5` : '—'}
                      </p>
                    </div>
                  </div>
                  {(['strong_hire', 'hire', 'hold', 'no_hire'] as HiringVote[]).map((v) => (
                    <div key={v} className="rounded-xl border border-[#DCE7EE] bg-[#F3F8FB] p-2.5 text-center">
                      <p className="text-xl font-bold font-mono text-[#063B47]">
                        {blindMode ? '•' : activeItem.summary.voteCounts[v]}
                      </p>
                      <p className="text-[10px] font-semibold uppercase text-[#526872]">{VOTE_META[v].label}</p>
                    </div>
                  ))}
                </div>
              </div>

              {activeTab === 'thread' && (
                <PanelCommentThread
                  interviewId={activeItem.interview.id}
                  candidateName={activeItem.interview.candidateName}
                />
              )}

              {activeTab === 'compare' && <SideBySideCandidateCompare />}

              {activeTab === 'questions' && <QuestionBankPanel />}

              {activeTab === 'matrix' && (
              <>
              {/* Rubric Weight Configurator */}
              <div className="glass-panel rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-[#0D6472]" />
                    <h3 className="text-sm font-bold text-[#063B47]">Weighted Rubric Configuration</h3>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold ${
                        weightSum === 100
                          ? 'bg-[#E8F8F0] text-[#146B41] border-[#BCEAD2]'
                          : 'bg-[#FDECEA] text-[#B42318] border-[#F6C8C3]'
                      }`}
                    >
                      Total: {weightSum}%
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {WEIGHT_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setWeights(p.weights)}
                        className="px-2.5 py-1 rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] hover:bg-[#E7F3F8] text-[11px] font-semibold text-[#063B47]"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {DIMENSIONS.map((d) => (
                    <label key={d.key} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[#364F59]">{d.short}</span>
                        <span className="font-mono font-bold text-[#063B47]">{weights[d.key]}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={60}
                        step={5}
                        value={weights[d.key]}
                        onChange={(e) =>
                          setWeights((prev) => ({ ...prev, [d.key]: Number(e.target.value) }))
                        }
                        className="w-full accent-[#0D6472]"
                      />
                    </label>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={savingWeights || weightSum !== 100}
                    onClick={() => void handleSaveWeights()}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-semibold disabled:opacity-45"
                  >
                    {savingWeights && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Apply Weights & Re-Score Panel
                  </button>
                </div>
              </div>

              {/* Independent Scorecard Submission Form */}
              <form onSubmit={handleSubmit} className="glass-panel rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <MessageSquarePlus className="w-4 h-4 text-[#0D6472]" />
                    <h3 className="text-sm font-bold text-[#063B47]">Submit Independent Hiring Evaluation</h3>
                  </div>
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-[#E7F3F8] border border-[#CFE3EA] text-xs font-mono font-bold text-[#063B47]">
                    <span>Preview:</span>
                    <span className="text-[#0D6472]">{liveWeightedPreview}/100</span>
                    <span className="text-[#526872]">({liveAveragePreview}/5)</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-[#526872]">Interviewer / Hiring Manager</span>
                    <input
                      type="text"
                      value={interviewerName}
                      onChange={(e) => setInterviewerName(e.target.value)}
                      placeholder="e.g., Vikram Desai"
                      className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-[#526872]">Role / Title</span>
                    <input
                      type="text"
                      value={interviewerTitle}
                      onChange={(e) => setInterviewerTitle(e.target.value)}
                      placeholder="e.g., Engineering Manager"
                      className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 text-sm"
                    />
                  </label>
                </div>

                <div className="space-y-2.5">
                  {DIMENSIONS.map((d) => (
                    <div key={d.key} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#063B47]">
                        {d.label} <span className="font-mono text-[11px] text-[#526872]">({weights[d.key]}%)</span>
                      </span>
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
                    {(['strong_hire', 'hire', 'hold', 'no_hire'] as HiringVote[]).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setRecommendation(v)}
                        className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg border text-xs font-bold transition-colors ${
                          recommendation === v
                            ? VOTE_META[v].active
                            : 'bg-[#F3F8FB] text-[#364F59] border-[#DCE7EE]'
                        }`}
                      >
                        {v === 'no_hire' ? (
                          <ThumbsDown className="w-3.5 h-3.5" />
                        ) : v === 'hold' ? (
                          <Scale className="w-3.5 h-3.5" />
                        ) : (
                          <ThumbsUp className="w-3.5 h-3.5" />
                        )}
                        {VOTE_META[v].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-[#526872]">Evidence-Based Strengths *</span>
                    <textarea
                      rows={3}
                      required
                      value={strengths}
                      onChange={(e) => setStrengths(e.target.value)}
                      placeholder="Specific examples from the interview..."
                      className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-[#526872]">Concerns / Risks (optional)</span>
                    <textarea
                      rows={3}
                      value={concerns}
                      onChange={(e) => setConcerns(e.target.value)}
                      placeholder="Gaps or follow-up areas for debrief..."
                      className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 text-sm"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submitting || weightSum !== 100}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-sm font-semibold disabled:opacity-45"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  Submit Independent Vote
                </button>
              </form>

              {/* Side-by-Side Panel Comparison Matrix */}
              <div className="glass-panel rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#DCE7EE] flex items-center justify-between gap-2 bg-[#F8FBFD]">
                  <h3 className="text-sm font-bold text-[#063B47]">
                    Side-by-Side Panel Matrix ({activeItem.summary.entries.length})
                  </h3>
                  {blindMode && (
                    <span className="text-[11px] font-semibold text-[#8A6204]">
                      Peer scores masked to preserve independent evaluation
                    </span>
                  )}
                </div>

                {activeItem.summary.entries.length === 0 ? (
                  <p className="text-xs text-[#526872] py-8 text-center">
                    No scorecards submitted for this interview yet.
                  </p>
                ) : blindMode ? (
                  <div className="p-8 text-center space-y-2">
                    <EyeOff className="w-6 h-6 text-[#8A6204] mx-auto" />
                    <p className="text-sm font-bold text-[#063B47]">
                      {activeItem.summary.entries.length} panel evaluation(s) locked in blind mode
                    </p>
                    <p className="text-xs text-[#526872]">
                      Submit your own independent evaluation above or switch off Blind Mode to reveal peer scores.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#F3F8FB] border-b border-[#DCE7EE] text-[#063B47]">
                          <th className="px-4 py-3 font-semibold">Interviewer</th>
                          {DIMENSIONS.map((d) => (
                            <th key={d.key} className="px-2.5 py-3 font-semibold text-center whitespace-nowrap">
                              {d.short}
                            </th>
                          ))}
                          <th className="px-3 py-3 font-semibold text-right">Weighted</th>
                          <th className="px-3 py-3 font-semibold">Vote</th>
                          <th className="px-4 py-3 font-semibold">Summary Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E7F0F5] bg-white">
                        {activeItem.summary.entries.map((entry) => (
                          <tr key={entry.id} className="hover:bg-[#F3F8FB]">
                            <td className="px-4 py-3">
                              <p className="font-bold text-[#063B47]">{entry.interviewerName}</p>
                              <p className="text-[10px] text-[#526872]">{entry.interviewerTitle}</p>
                            </td>
                            {DIMENSIONS.map((d) => (
                              <td key={d.key} className="px-2.5 py-3 text-center font-mono font-bold text-[#063B47]">
                                {entry.ratings[d.key]}
                              </td>
                            ))}
                            <td className="px-3 py-3 text-right font-mono font-bold text-[#0D6472]">
                              {entry.weightedScore ?? calcWeighted(entry.ratings, activeItem.weights)}/100
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${VOTE_META[entry.recommendation].badge}`}>
                                {VOTE_META[entry.recommendation].label}
                              </span>
                            </td>
                            <td className="px-4 py-3 max-w-xs">
                              <p className="text-[#0C232B] leading-snug">
                                <span className="font-semibold text-[#146B41]">+</span> {entry.strengths}
                              </p>
                              {entry.concerns && (
                                <p className="text-[#526872] leading-snug mt-0.5">
                                  <span className="font-semibold text-[#8A6204]">−</span> {entry.concerns}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};
