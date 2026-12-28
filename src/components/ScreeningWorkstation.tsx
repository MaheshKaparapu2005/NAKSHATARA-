import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Columns2,
  Eye,
  EyeOff,
  FileSearch,
  FileText,
  History,
  Layers,
  PanelRightOpen,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StatusLabel } from './StateViews';
import { EvidenceDrawer } from './EvidenceDrawer';
import { SkillMatrixRadar } from './SkillMatrixRadar';
import type {
  Application,
  ApplicationStage,
  Candidate,
  Job,
  Resume,
} from '../../shared/types.ts';

interface ScreeningWorkstationProps {
  applications: Application[];
  jobs: Job[];
  candidates: Candidate[];
  resumes: Resume[];
  selectedAppId: string;
  onSelectApp: (id: string) => void;
  onStageDecision: (appId: string, stage: ApplicationStage, reason: string) => Promise<void>;
  onBatchStageDecision: (
    appIds: string[],
    stage: 'eligibility_review' | 'screened' | 'shortlisted' | 'interview' | 'rejected',
    reason: string
  ) => Promise<void>;
  onExplainMatch: (appId: string) => Promise<void>;
  onRecomputeMatch: (appId: string) => Promise<void>;
  onParseResume: (candidateId: string, resume: Resume, useAi: boolean) => Promise<void>;
  onJumpSchedule: (appId: string) => void;
  onGenerateCompareBrief?: (
    applicationIds: string[],
    blind: boolean
  ) => Promise<{
    headline: string;
    neutralAnalysis: string;
    differentiators: { label: string; highlight: string }[];
    panelQuestions: string[];
  } | null>;
  explaining: boolean;
  recomputing: boolean;
  parsingResume: boolean;
}

type QueueFilter = 'all' | 'top' | 'review' | 'shortlisted' | 'rejected';
type SortMode = 'score_desc' | 'score_asc' | 'exp_desc' | 'recent';
type DetailTab = 'breakdown' | 'evidence' | 'history';

/** Safely highlights all occurrences of a query string inside plain text without raw HTML injection. */
function HighlightedText({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) {
    return <>{text}</>;
  }
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  const lower = trimmed.toLowerCase();
  return (
    <>
      {parts.map((part, idx) =>
        part.toLowerCase() === lower ? (
          <mark
            key={idx}
            className="bg-[#F5C018]/45 text-[#072D3C] font-semibold px-0.5 rounded"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

export const ScreeningWorkstation: React.FC<ScreeningWorkstationProps> = ({
  applications,
  jobs,
  candidates,
  resumes,
  selectedAppId,
  onSelectApp,
  onStageDecision,
  onBatchStageDecision,
  onExplainMatch,
  onRecomputeMatch,
  onParseResume,
  onJumpSchedule,
  onGenerateCompareBrief,
  explaining,
  recomputing,
  parsingResume,
}) => {
  const [queueSearch, setQueueSearch] = useState('');
  const [jobFilter, setJobFilter] = useState('all');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('score_desc');
  const [detailTab, setDetailTab] = useState<DetailTab>('breakdown');

  // Blind screening mode (masks identifying PII for bias-free review)
  const [blindMode, setBlindMode] = useState(false);

  // Side-by-side compare mode + AI panel brief
  const [compareMode, setCompareMode] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [briefLoading, setBriefLoading] = useState(false);
  const [compareBrief, setCompareBrief] = useState<{
    headline: string;
    neutralAnalysis: string;
    differentiators: { label: string; highlight: string }[];
    panelQuestions: string[];
  } | null>(null);

  const displayName = (app: Application) => {
    if (!blindMode) return app.candidateName;
    const idx = applications.findIndex((a) => a.id === app.id);
    return `Candidate #B-${String((idx >= 0 ? idx : 0) + 1).padStart(2, '0')}`;
  };

  // Batch selection & actions
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchRejectOpen, setBatchRejectOpen] = useState(false);
  const [batchRejectReason, setBatchRejectReason] = useState('');

  // Single candidate decision & rejection modal
  const [decisionNote, setDecisionNote] = useState('');
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // Resume evidence interactive highlight + re-parse toggle
  const [highlightQuery, setHighlightQuery] = useState('');
  const [useAiParse, setUseAiParse] = useState(true);

  // Dedicated side-by-side Evidence Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerQuery, setDrawerQuery] = useState('');

  const filteredQueue = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    const list = applications
      .filter((a) => (jobFilter === 'all' ? true : a.jobId === jobFilter))
      .filter((a) => {
        if (queueFilter === 'top') return (a.matching?.matchPercentage ?? 0) >= 80;
        if (queueFilter === 'review') {
          return (
            a.matching?.eligibilityStatus === 'manual_review' ||
            a.stage === 'eligibility_review'
          );
        }
        if (queueFilter === 'shortlisted') {
          return ['shortlisted', 'interview', 'assessment', 'offer', 'hired'].includes(a.stage);
        }
        if (queueFilter === 'rejected') return a.stage === 'rejected';
        return true;
      })
      .filter((a) => {
        if (!q) return true;
        const cand = candidates.find((c) => c.id === a.candidateId);
        return (
          a.candidateName.toLowerCase().includes(q) ||
          a.jobTitle.toLowerCase().includes(q) ||
          (cand?.skills.some((s) => s.toLowerCase().includes(q)) ?? false)
        );
      });

    return [...list].sort((a, b) => {
      if (sortMode === 'score_asc') {
        return (a.matching?.matchPercentage ?? 0) - (b.matching?.matchPercentage ?? 0);
      }
      if (sortMode === 'exp_desc') {
        const ca = candidates.find((c) => c.id === a.candidateId)?.totalExperienceYears ?? 0;
        const cb = candidates.find((c) => c.id === b.candidateId)?.totalExperienceYears ?? 0;
        return cb - ca;
      }
      if (sortMode === 'recent') {
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
      return (b.matching?.matchPercentage ?? 0) - (a.matching?.matchPercentage ?? 0);
    });
  }, [applications, candidates, jobFilter, queueFilter, queueSearch, sortMode]);

  // Queue KPI summary metrics
  const metrics = useMemo(() => {
    const scored = filteredQueue.filter((a) => a.matching);
    const avg =
      scored.length > 0
        ? Math.round(
            scored.reduce((sum, a) => sum + (a.matching?.matchPercentage ?? 0), 0) / scored.length
          )
        : 0;
    const high = filteredQueue.filter((a) => (a.matching?.matchPercentage ?? 0) >= 80).length;
    const review = filteredQueue.filter(
      (a) =>
        a.matching?.eligibilityStatus === 'manual_review' || a.stage === 'eligibility_review'
    ).length;
    const shortlisted = filteredQueue.filter((a) =>
      ['shortlisted', 'interview', 'assessment', 'offer', 'hired'].includes(a.stage)
    ).length;
    return { total: filteredQueue.length, avg, high, review, shortlisted };
  }, [filteredQueue]);

  const activeApp =
    applications.find((a) => a.id === selectedAppId) || filteredQueue[0] || applications[0];
  const activeJob = jobs.find((j) => j.id === activeApp?.jobId);
  const activeCandidate = candidates.find((c) => c.id === activeApp?.candidateId);
  const activeResume = useMemo(() => {
    if (!activeApp) return undefined;
    return (
      resumes.find((r) => r.id === activeApp.resumeId) ||
      resumes.find((r) => r.candidateId === activeApp.candidateId)
    );
  }, [activeApp, resumes]);

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const toggleBatch = (id: string) => {
    setBatchIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allVisibleSelected =
    filteredQueue.length > 0 && filteredQueue.every((a) => batchIds.includes(a.id));

  const handleToggleSelectAll = () => {
    if (allVisibleSelected) {
      const vis = new Set(filteredQueue.map((a) => a.id));
      setBatchIds((prev) => prev.filter((id) => !vis.has(id)));
    } else {
      const merged = new Set([...batchIds, ...filteredQueue.map((a) => a.id)]);
      setBatchIds(Array.from(merged));
    }
  };

  const handleSelectHighMatches = () => {
    const highIds = filteredQueue
      .filter((a) => (a.matching?.matchPercentage ?? 0) >= 80 && a.stage !== 'shortlisted')
      .map((a) => a.id);
    if (highIds.length === 0) {
      const allHigh = filteredQueue
        .filter((a) => (a.matching?.matchPercentage ?? 0) >= 80)
        .map((a) => a.id);
      setBatchIds(allHigh);
      return;
    }
    setBatchIds(highIds);
  };

  const executeBatch = async (
    stage: 'eligibility_review' | 'shortlisted' | 'rejected',
    reason: string
  ) => {
    if (batchIds.length === 0) return;
    setBatchBusy(true);
    try {
      await onBatchStageDecision(batchIds, stage, reason);
      setBatchIds([]);
      setBatchRejectOpen(false);
      setBatchRejectReason('');
    } finally {
      setBatchBusy(false);
    }
  };

  const skillAudit = useMemo(() => {
    if (!activeJob || !activeCandidate) {
      return { matched: [] as string[], missing: [] as string[], preferred: [] as string[] };
    }
    const candSkills = activeCandidate.skills.map((s) => s.toLowerCase());
    const matched = activeJob.requiredSkills.filter((req) =>
      candSkills.some(
        (cs) =>
          cs === req.toLowerCase() ||
          cs.includes(req.toLowerCase()) ||
          req.toLowerCase().includes(cs)
      )
    );
    const missing = activeJob.requiredSkills.filter((req) => !matched.includes(req));
    const preferred = activeJob.preferredSkills.filter((pref) =>
      candSkills.some((cs) => cs === pref.toLowerCase() || cs.includes(pref.toLowerCase()))
    );
    return { matched, missing, preferred };
  }, [activeJob, activeCandidate]);

  const breakdownChartData = useMemo(() => {
    if (!activeApp?.matching) return [];
    return activeApp.matching.ruleResults.map((r) => ({
      name: r.label.length > 18 ? `${r.label.slice(0, 17)}…` : r.label,
      fullLabel: r.label,
      score: r.score,
      maxScore: r.maxScore,
      pct: r.maxScore > 0 ? Math.round((r.score / r.maxScore) * 100) : 0,
      passed: r.passed,
    }));
  }, [activeApp]);

  const comparedApps = useMemo(() => {
    const picked = compareIds
      .map((id) => applications.find((a) => a.id === id))
      .filter(Boolean) as Application[];
    if (picked.length > 0) return picked;
    return filteredQueue.slice(0, 3);
  }, [compareIds, applications, filteredQueue]);

  if (!activeApp || !activeApp.matching) {
    return (
      <div className="glass-panel rounded-2xl p-10 text-center text-sm text-[#526872]">
        No screened applications available yet. Import or receive applications to begin screening.
      </div>
    );
  }

  const m = activeApp.matching;
  const ringTone =
    m.matchPercentage >= 80 ? '#39B54A' : m.matchPercentage >= 60 ? '#F5C018' : '#E02D30';
  const matchLabel =
    m.matchPercentage >= 85
      ? 'Top Candidate'
      : m.matchPercentage >= 75
        ? 'Excellent Match'
        : m.matchPercentage >= 60
          ? 'Review Fit'
          : 'Gaps Detected';

  const openEvidenceDrawer = (query = '') => {
    setDrawerQuery(query);
    setDrawerOpen(true);
  };

  const jumpToSkillEvidence = (skill: string) => {
    setHighlightQuery(skill);
    openEvidenceDrawer(skill);
  };

  return (
    <div className="space-y-5">
      {/* Top Executive Screening Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'In Screening Queue',
            value: metrics.total,
            sub: `${applications.length} total applications`,
            icon: Users,
            bg: 'bg-[#E7F3F8]',
            color: 'text-[#072D3C]',
          },
          {
            label: 'Average Match Score',
            value: `${metrics.avg}%`,
            sub: 'Deterministic rule score',
            icon: TrendingUp,
            bg: 'bg-[#E8F4FD]',
            color: 'text-[#0095D9]',
          },
          {
            label: 'High Match (80%+)',
            value: metrics.high,
            sub: `${metrics.shortlisted} already shortlisted`,
            icon: CheckCircle2,
            bg: 'bg-[#E7F6EF]',
            color: 'text-[#21963A]',
          },
          {
            label: 'Manual Review Needed',
            value: metrics.review,
            sub: 'Uncertain parse / threshold gap',
            icon: AlertTriangle,
            bg: 'bg-[#FEF7DE]',
            color: 'text-[#A67806]',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="glass-panel rounded-2xl p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-[#526872]">{card.label}</p>
                <p className="font-mono text-2xl font-bold text-[#072D3C] tabular-nums mt-0.5">
                  {card.value}
                </p>
                <p className="text-[11px] text-[#6B808A] mt-0.5">{card.sub}</p>
              </div>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${card.bg}`}>
                <Icon className={`w-5 h-5 ${card.color}`} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Bias-Free Policy Strip + Quick Controls */}
      <div className="rounded-xl border border-[#39B54A]/35 bg-[#39B54A]/10 px-4 py-3 text-xs text-[#0C232B] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <span>
          <strong className="text-[#072D3C]">Bias-Free Screening Policy:</strong>{' '}
          Protected attributes ({m.excludedProtectedFields.slice(0, 6).join(', ')}, etc.) are strictly excluded from automated scoring. AI summaries never alter numeric scores.
        </span>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSelectHighMatches}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#DCE7EE] text-[#072D3C] hover:border-[#39B54A] transition-colors whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5 text-[#39B54A]" /> Select 80%+ Matches
          </button>
          <button
            type="button"
            onClick={() => {
              setBlindMode((v) => !v);
              setCompareBrief(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              blindMode
                ? 'bg-[#39B54A] text-white'
                : 'bg-white text-[#072D3C] border border-[#DCE7EE] hover:border-[#39B54A]'
            }`}
          >
            {blindMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {blindMode ? 'Blind Mode ON' : 'Blind Mode'}
          </button>
          <button
            type="button"
            onClick={() => setCompareMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              compareMode
                ? 'bg-[#072D3C] text-white'
                : 'bg-white text-[#072D3C] border border-[#DCE7EE] hover:border-[#0095D9]'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            {compareMode ? 'Exit Compare' : `Compare (${compareIds.length || 3})`}
          </button>
        </div>
      </div>

      {/* Batch Action Toolbar (appears when 1+ candidates are selected) */}
      {batchIds.length > 0 && (
        <div className="sticky top-2 z-30 rounded-2xl bg-[#072D3C] text-white px-5 py-3.5 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center min-w-7 h-7 px-2 rounded-lg bg-[#0095D9] font-mono text-xs font-bold">
              {batchIds.length}
            </span>
            <div>
              <p className="text-sm font-bold leading-tight">
                {batchIds.length} candidate{batchIds.length === 1 ? '' : 's'} selected
              </p>
              <p className="text-[11px] text-[#B8CED8]">
                Audited batch actions update stage history and notify candidates
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={batchBusy}
              onClick={() =>
                executeBatch('shortlisted', 'Batch shortlisted from AI Screening Workspace')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[#39B54A] hover:bg-[#2F9E3F] text-white disabled:opacity-50"
            >
              <ThumbsUp className="w-3.5 h-3.5" /> Shortlist Selected
            </button>
            <button
              type="button"
              disabled={batchBusy}
              onClick={() =>
                executeBatch('eligibility_review', 'Routed to batch manual verification queue')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[#F5C018] hover:bg-[#DEAC12] text-[#072D3C] disabled:opacity-50"
            >
              <UserCheck className="w-3.5 h-3.5" /> Manual Review
            </button>
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => setBatchRejectOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[#E02D30] hover:bg-[#C62427] text-white disabled:opacity-50"
            >
              <ThumbsDown className="w-3.5 h-3.5" /> Reject
            </button>
            <button
              type="button"
              onClick={() => setBatchIds([])}
              aria-label="Clear batch selection"
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Filter & Sort Toolbar */}
      <div className="glass-panel rounded-2xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${applications.length})` },
              { id: 'top', label: 'Top Match (80%+)' },
              { id: 'review', label: 'Manual Review' },
              { id: 'shortlisted', label: 'Shortlisted' },
              { id: 'rejected', label: 'Rejected' },
            ] as { id: QueueFilter; label: string }[]
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setQueueFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                queueFilter === f.id
                  ? 'bg-[#072D3C] text-white'
                  : 'bg-[#F3F8FB] text-[#526872] hover:text-[#072D3C]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={jobFilter}
            onChange={(e) => setJobFilter(e.target.value)}
            className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-1.5 text-xs text-[#072D3C]"
          >
            <option value="all">All Roles</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
              </option>
            ))}
          </select>
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-1.5 text-xs text-[#072D3C]"
          >
            <option value="score_desc">Sort: Highest Match</option>
            <option value="score_asc">Sort: Lowest Match</option>
            <option value="exp_desc">Sort: Most Experience</option>
            <option value="recent">Sort: Recently Updated</option>
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#526872] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={queueSearch}
              onChange={(e) => setQueueSearch(e.target.value)}
              placeholder="Name, role, or skill..."
              className="w-44 rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] pl-8 pr-2.5 py-1.5 text-xs text-[#072D3C]"
            />
          </div>
        </div>
      </div>

      {compareMode ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#526872]">
              Side-by-side comparison of {comparedApps.length} candidate(s). Toggle &ldquo;Compare&rdquo; inside the queue to pin up to 3.
            </p>
            {onGenerateCompareBrief && comparedApps.length >= 2 && (
              <button
                type="button"
                disabled={briefLoading}
                onClick={async () => {
                  setBriefLoading(true);
                  const result = await onGenerateCompareBrief(
                    comparedApps.map((a) => a.id),
                    blindMode
                  );
                  if (result) setCompareBrief(result);
                  setBriefLoading(false);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#072D3C] text-white hover:bg-[#0D6472] disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#F5C018]" />
                {briefLoading ? 'Drafting Panel Brief...' : 'Generate AI Panel Brief'}
              </button>
            )}
          </div>

          {compareBrief && (
            <div className="rounded-2xl bg-[#072D3C] text-white p-6 space-y-4 border border-[#0D6472]/60 shadow-lg">
              <div>
                <p className="text-[11px] uppercase tracking-wider font-semibold text-[#F5C018]">
                  Objective Hiring Committee Brief {blindMode ? '· Blind Identities' : ''}
                </p>
                <h3 className="text-lg font-bold mt-0.5">{compareBrief.headline}</h3>
                <p className="text-sm text-[#D5E6ED] mt-1 leading-relaxed">{compareBrief.neutralAnalysis}</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl bg-[#0B3C4E] p-4 space-y-2">
                  <p className="font-bold text-[#7AD2F6]">Key Competency Differentiators</p>
                  {compareBrief.differentiators.map((d, idx) => (
                    <p key={idx} className="text-[#E6F1F5]">
                      <strong className="text-white">{d.label}:</strong> {d.highlight}
                    </p>
                  ))}
                </div>
                <div className="rounded-xl bg-[#0B3C4E] p-4 space-y-2">
                  <p className="font-bold text-[#39B54A]">Suggested Calibration Questions</p>
                  {compareBrief.panelQuestions.map((q, idx) => (
                    <p key={idx} className="text-[#E6F1F5]">• {q}</p>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {comparedApps.map((app) => {
              const am = app.matching;
              if (!am) return null;
              return (
                <div key={app.id} className="glass-panel rounded-2xl p-6 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-[#072D3C]">{displayName(app)}</h3>
                        <p className="text-xs text-[#526872]">{app.jobTitle}</p>
                      </div>
                      <span
                        className={`font-mono text-2xl font-extrabold tabular-nums ${
                          am.matchPercentage >= 80
                            ? 'text-[#21963A]'
                            : am.matchPercentage >= 60
                              ? 'text-[#A67806]'
                              : 'text-[#C62427]'
                        }`}
                      >
                        {am.matchPercentage}%
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-[#E7F0F5] text-center text-xs">
                      <div>
                        <p className="font-mono font-bold text-[#072D3C] tabular-nums">{am.skillsAlignment}%</p>
                        <p className="text-[11px] text-[#526872]">Skills</p>
                      </div>
                      <div>
                        <p className="font-mono font-bold text-[#072D3C] tabular-nums">{am.experienceAlignment}%</p>
                        <p className="text-[11px] text-[#526872]">Experience</p>
                      </div>
                      <div>
                        <p className="font-mono font-bold text-[#072D3C] tabular-nums">{am.educationAlignment}%</p>
                        <p className="text-[11px] text-[#526872]">Education</p>
                      </div>
                    </div>
                    <div className="mt-4 space-y-1.5 text-xs">
                      <p className="font-semibold text-[#072D3C]">Missing Requirements</p>
                      {am.missingRequirements.length === 0 ? (
                        <p className="text-[#21963A] inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> None — full coverage
                        </p>
                      ) : (
                        am.missingRequirements.slice(0, 3).map((mr) => (
                          <p key={mr} className="text-[#A67806]">{mr}</p>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="pt-3 border-t border-[#E7F0F5] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectApp(app.id);
                        openEvidenceDrawer('');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0095D9] hover:underline"
                    >
                      <PanelRightOpen className="w-3.5 h-3.5" /> Evidence
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onStageDecision(app.id, 'shortlisted', 'Shortlisted from side-by-side comparison')
                      }
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#39B54A] hover:bg-[#2F9E3F] text-white"
                    >
                      Shortlist
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Screening Queue with Batch Checkboxes */}
          <div className="xl:col-span-4 glass-panel rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DCE7EE] bg-[#F3F8FB] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleToggleSelectAll}
                className="inline-flex items-center gap-2 text-xs font-semibold text-[#072D3C] hover:text-[#0095D9]"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="w-4 h-4 text-[#0095D9]" />
                ) : (
                  <Square className="w-4 h-4 text-[#6B808A]" />
                )}
                <span>Select All</span>
              </button>
              <span className="text-xs font-mono text-[#526872]">{filteredQueue.length} applicant(s)</span>
            </div>

            <div className="divide-y divide-[#E7F0F5] max-h-[760px] overflow-y-auto">
              {filteredQueue.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#526872]">
                  No candidates match the current filter.
                </div>
              ) : (
                filteredQueue.map((app) => {
                  const pct = app.matching?.matchPercentage ?? 0;
                  const isActive = app.id === activeApp.id;
                  const isChecked = batchIds.includes(app.id);
                  const isPinned = compareIds.includes(app.id);
                  const cand = candidates.find((c) => c.id === app.candidateId);
                  return (
                    <div
                      key={app.id}
                      onClick={() => onSelectApp(app.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') onSelectApp(app.id);
                      }}
                      className={`p-4 cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[#E7F3F8] border-l-4 border-l-[#072D3C]'
                          : isChecked
                            ? 'bg-[#E8F4FD]/60'
                            : 'hover:bg-[#F8FBFD]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleBatch(app.id)}
                          aria-label={`Select ${displayName(app)} for batch action`}
                          className="mt-1 w-4 h-4 rounded border-[#CBD7DF] accent-[#0095D9] cursor-pointer shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#072D3C] truncate">
                                {displayName(app)}
                              </p>
                              <p className="text-xs text-[#526872] truncate">
                                {app.jobTitle}
                                {cand ? ` · ${cand.totalExperienceYears}y exp` : ''}
                              </p>
                            </div>
                            <span
                              className={`font-mono text-base font-extrabold tabular-nums shrink-0 ${
                                pct >= 80
                                  ? 'text-[#21963A]'
                                  : pct >= 60
                                    ? 'text-[#A67806]'
                                    : 'text-[#C62427]'
                              }`}
                            >
                              {pct}%
                            </span>
                          </div>
                          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                            <StatusLabel
                              status={app.stage}
                              tone={
                                app.stage === 'rejected'
                                  ? 'error'
                                  : app.stage === 'eligibility_review'
                                    ? 'warning'
                                    : 'success'
                              }
                            />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleCompare(app.id);
                              }}
                              className={`text-[11px] font-medium transition-colors ${
                                isPinned
                                  ? 'text-[#0095D9] font-semibold'
                                  : 'text-[#6B808A] hover:text-[#072D3C]'
                              }`}
                            >
                              {isPinned ? 'Pinned' : 'Pin to compare'}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Detailed Candidate Workspace */}
          <div className="xl:col-span-8 space-y-5">
            <div className="glass-panel rounded-2xl overflow-hidden">
              {/* Candidate Header + Workspace Tabs */}
              <div className="px-6 pt-5 pb-0 border-b border-[#DCE7EE] bg-white">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4">
                  <div>
                    <h2 className="text-xl font-bold text-[#072D3C]">{displayName(activeApp)}</h2>
                    <p className="text-xs text-[#526872] mt-0.5">
                      {activeApp.jobTitle} · {activeApp.department}
                      {blindMode
                        ? ' · Identity & Location Masked'
                        : ` · Source: ${activeApp.source}${activeCandidate ? ` · ${activeCandidate.location}` : ''}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEvidenceDrawer('')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#072D3C] hover:bg-[#0D4A5E] text-xs font-semibold text-white transition-colors"
                    >
                      <PanelRightOpen className="w-3.5 h-3.5 text-[#F5C018]" />
                      Evidence Drawer
                    </button>
                    <button
                      type="button"
                      disabled={recomputing}
                      onClick={() => onRecomputeMatch(activeApp.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] hover:bg-white text-xs font-semibold text-[#072D3C] disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${recomputing ? 'animate-spin' : ''}`} />
                      {recomputing ? 'Scoring...' : 'Recompute'}
                    </button>
                    <StatusLabel
                      status={activeApp.stage}
                      tone={activeApp.stage === 'rejected' ? 'error' : 'info'}
                    />
                    <StatusLabel
                      status={m.eligibilityStatus}
                      tone={m.eligibilityStatus === 'eligible' ? 'success' : 'warning'}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6">
                  {(
                    [
                      { id: 'breakdown', label: 'Score Breakdown', icon: BarChart2 },
                      { id: 'evidence', label: 'Semantic Resume Evidence', icon: FileSearch },
                      { id: 'history', label: `Audit & History (${activeApp.stageHistory.length})`, icon: History },
                    ] as { id: DetailTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
                  ).map((t) => {
                    const Icon = t.icon;
                    const active = detailTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDetailTab(t.id)}
                        className={`relative inline-flex items-center gap-1.5 pb-3 text-xs sm:text-sm font-semibold transition-colors ${
                          active ? 'text-[#072D3C]' : 'text-[#6B808A] hover:text-[#072D3C]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        {t.label}
                        {active && (
                          <span className="absolute left-0 right-0 bottom-0 h-[3px] rounded-full bg-[#0095D9]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* TAB 1: Automated Score Breakdown */}
              {detailTab === 'breakdown' && (
                <div className="p-6 space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                    <div className="md:col-span-5 flex flex-col items-center text-center">
                      <div className="relative w-40 h-40 flex items-center justify-center">
                        <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-hidden="true">
                          <circle cx="60" cy="60" r="50" fill="none" stroke="#E7F3F8" strokeWidth="11" />
                          <circle
                            cx="60"
                            cy="60"
                            r="50"
                            fill="none"
                            stroke={ringTone}
                            strokeWidth="11"
                            strokeLinecap="round"
                            strokeDasharray={`${Math.round((m.matchPercentage / 100) * 314)} 314`}
                          />
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="font-mono text-4xl font-extrabold text-[#072D3C] tabular-nums">
                            {m.matchPercentage}%
                          </span>
                          <span
                            className="text-xs font-semibold mt-0.5"
                            style={{ color: ringTone === '#F5C018' ? '#A67806' : ringTone }}
                          >
                            {matchLabel}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-[#526872] mt-3">
                        Confidence: <strong className="text-[#072D3C] capitalize">{m.confidence}</strong>
                      </p>
                      <button
                        type="button"
                        disabled={explaining}
                        onClick={() => onExplainMatch(activeApp.id)}
                        className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#072D3C] hover:bg-[#0D4A5E] text-white disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#F5C018]" />
                        {explaining ? 'Summarizing...' : 'AI Evidence Summary'}
                      </button>
                    </div>

                    <div className="md:col-span-7 space-y-5">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          <h3 className="text-sm font-bold text-[#072D3C]">Skills Audit</h3>
                          <span className="text-[11px] text-[#526872]">Click any matched skill to inspect in resume</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          {skillAudit.matched.map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => jumpToSkillEvidence(s)}
                              className="flex items-center gap-2 text-left text-[#0C232B] hover:text-[#0095D9] transition-colors"
                            >
                              <CheckCircle2 className="w-4 h-4 text-[#39B54A] shrink-0" />
                              <span className="underline decoration-[#39B54A]/35 underline-offset-2">{s}</span>
                            </button>
                          ))}
                          {skillAudit.preferred.map((s) => (
                            <button
                              key={`p-${s}`}
                              type="button"
                              onClick={() => jumpToSkillEvidence(s)}
                              className="flex items-center gap-2 text-left text-[#526872] hover:text-[#0095D9]"
                            >
                              <CheckCircle2 className="w-4 h-4 text-[#0095D9] shrink-0" />
                              <span>{s} (preferred)</span>
                            </button>
                          ))}
                          {skillAudit.missing.map((s) => (
                            <div key={`m-${s}`} className="flex items-center gap-2 text-[#A67806]">
                              <AlertTriangle className="w-4 h-4 text-[#F5C018] shrink-0" />
                              <span>{s} (missing)</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2.5 pt-3 border-t border-[#E7F0F5]">
                        {[
                          { label: 'Skills Alignment', val: m.skillsAlignment, color: '#39B54A' },
                          { label: 'Experience Alignment', val: m.experienceAlignment, color: '#0095D9' },
                          { label: 'Education Alignment', val: m.educationAlignment, color: '#072D3C' },
                        ].map((bar) => (
                          <div key={bar.label}>
                            <div className="flex justify-between text-xs mb-1">
                              <span className="font-medium text-[#526872]">{bar.label}</span>
                              <span className="font-mono font-bold text-[#072D3C] tabular-nums">{bar.val}%</span>
                            </div>
                            <div className="h-2 rounded-full bg-[#E7F3F8] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{ width: `${Math.min(100, bar.val)}%`, backgroundColor: bar.color }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Weighted Category Breakdown Chart */}
                  {breakdownChartData.length > 0 && (
                    <div className="pt-5 border-t border-[#E7F0F5]">
                      <h3 className="text-sm font-bold text-[#072D3C] mb-3">Automated Weighted Contribution</h3>
                      <div className="h-52 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={breakdownChartData} layout="vertical" margin={{ left: 10, right: 20 }}>
                            <CartesianGrid stroke="#E7F0F5" horizontal={false} />
                            <XAxis type="number" domain={[0, 100]} unit="%" stroke="#526872" fontSize={11} />
                            <YAxis type="category" dataKey="name" width={130} stroke="#072D3C" fontSize={11} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#FFFFFF',
                                border: '1px solid #DCE7EE',
                                borderRadius: 10,
                                color: '#072D3C',
                              }}
                              formatter={(value: unknown, _name: unknown, props: { payload?: { fullLabel?: string; score?: number; maxScore?: number } }) => [
                                `${value}% (${props.payload?.score ?? 0}/${props.payload?.maxScore ?? 0} pts)`,
                                props.payload?.fullLabel || 'Rule score',
                              ]}
                            />
                            <Bar dataKey="pct" radius={[0, 6, 6, 0]} barSize={16}>
                              {breakdownChartData.map((entry, idx) => (
                                <Cell key={idx} fill={entry.passed ? '#39B54A' : '#F5C018'} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {/* Interactive Radar Chart Skill Matrix (Candidate vs JD + Peer Overlay) */}
                  <SkillMatrixRadar
                    activeApp={activeApp}
                    activeCandidate={activeCandidate}
                    activeJob={activeJob}
                    activeResume={activeResume}
                    applications={applications}
                    candidates={candidates}
                    resumes={resumes}
                    displayName={displayName}
                    onInspectSkill={(skill) => openEvidenceDrawer(skill)}
                  />

                  {/* Rule-by-Rule Evidence Table */}
                  <div className="pt-5 border-t border-[#E7F0F5] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#072D3C]">Rule-by-Rule Evidence</h3>
                      <button
                        type="button"
                        onClick={() => openEvidenceDrawer('')}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#0095D9] hover:underline"
                      >
                        <PanelRightOpen className="w-3.5 h-3.5" /> Side-by-side drawer
                      </button>
                    </div>
                    <div className="divide-y divide-[#E7F0F5]">
                      {m.ruleResults.map((r) => (
                        <button
                          key={r.ruleId}
                          type="button"
                          onClick={() => openEvidenceDrawer(r.category === 'skills' ? (skillAudit.matched[0] || '') : '')}
                          className="w-full text-left py-3 px-2 -mx-2 rounded-lg hover:bg-[#F3F8FB] flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#072D3C] flex items-center gap-2">
                              {r.passed ? (
                                <CheckCircle2 className="w-4 h-4 text-[#39B54A] shrink-0" />
                              ) : (
                                <AlertTriangle className="w-4 h-4 text-[#C99610] shrink-0" />
                              )}
                              {r.label}
                            </p>
                            <p className="text-xs text-[#526872] mt-0.5 pl-6">
                              Threshold {r.threshold}% · Source: {r.evidenceSource} · &ldquo;{r.evidenceSnippet}&rdquo;
                            </p>
                          </div>
                          <span className="font-mono text-xs font-bold tabular-nums shrink-0 pl-6 sm:pl-0">
                            <span className={r.passed ? 'text-[#21963A]' : 'text-[#A67806]'}>{r.score}</span> / {r.maxScore} pts
                          </span>
                        </button>
                      ))}
                    </div>
                    <div className="rounded-xl bg-[#E7F3F8] border border-[#CFE2EC] p-4 text-xs text-[#0C232B] leading-relaxed">
                      <p className="font-bold text-[#072D3C] mb-1">Plain-Language Explanation</p>
                      {m.plainLanguageExplanation}
                      {m.llmSummary && (
                        <p className="mt-2.5 pt-2.5 border-t border-[#CFE2EC] text-[#072D3C]">
                          <strong>AI Summary (numeric score locked):</strong> {m.llmSummary}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Single Candidate Human Decision Bar */}
                  <div className="pt-5 border-t border-[#DCE7EE] space-y-3">
                    <input
                      value={decisionNote}
                      onChange={(e) => setDecisionNote(e.target.value)}
                      placeholder="Add HR decision note / justification (recorded in audit log)..."
                      className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-xs text-[#0C232B]"
                    />
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await onStageDecision(
                            activeApp.id,
                            'shortlisted',
                            decisionNote.trim() || 'Approved by HR during screening review'
                          );
                          setDecisionNote('');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#39B54A] hover:bg-[#2F9E3F] text-white"
                      >
                        <ThumbsUp className="w-3.5 h-3.5" /> Shortlist Candidate
                      </button>
                      <button
                        type="button"
                        onClick={() => onJumpSchedule(activeApp.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#072D3C] hover:bg-[#0D4A5E] text-white"
                      >
                        <Calendar className="w-3.5 h-3.5 text-[#F5C018]" /> Schedule Interview
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onStageDecision(
                            activeApp.id,
                            'eligibility_review',
                            decisionNote.trim() || 'Routed for manual verification by HR'
                          );
                          setDecisionNote('');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#F5C018]/20 text-[#072D3C] border border-[#F5C018]/60 hover:bg-[#F5C018]/35"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-[#A67806]" /> Manual Review
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-[#E02D30]/45 text-[#C62427] hover:bg-[#E02D30]/10"
                      >
                        <ThumbsDown className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: Instant Semantic Resume Parsing Evidence */}
              {detailTab === 'evidence' && (
                <div className="p-6 space-y-5">
                  {!activeResume ? (
                    <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-8 text-center text-xs text-[#526872]">
                      <FileText className="w-7 h-7 mx-auto text-[#8FA4AF] mb-2" />
                      No parsed resume file attached to this application yet. Upload one under <strong>Candidates &amp; Parsing</strong>.
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E7F0F5]">
                        <div>
                          <p className="text-sm font-bold text-[#072D3C]">{activeResume.fileName}</p>
                          <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-[#526872]">
                            <StatusLabel
                              status={activeResume.parsingStatus}
                              tone={activeResume.parsingStatus === 'parsed' ? 'success' : 'warning'}
                            />
                            <span>{activeResume.evidenceLines.length} evidence span(s)</span>
                            <span>{activeResume.extracted.skills.length} extracted skills</span>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-1.5 text-xs text-[#526872] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={useAiParse}
                              onChange={(e) => setUseAiParse(e.target.checked)}
                              className="accent-[#0095D9]"
                            />
                            Semantic AI extract
                          </label>
                          <button
                            type="button"
                            disabled={parsingResume}
                            onClick={() =>
                              activeCandidate && onParseResume(activeCandidate.id, activeResume, useAiParse)
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#072D3C] hover:bg-[#0D4A5E] text-white disabled:opacity-50"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-[#F5C018]" />
                            {parsingResume ? 'Parsing...' : 'Re-parse Resume'}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                        {/* Left: Structured Semantic Evidence Spans */}
                        <div className="lg:col-span-5 space-y-4">
                          <div className="space-y-2.5">
                            <h3 className="text-xs font-bold uppercase tracking-wide text-[#526872]">
                              Extracted Evidence Lines
                            </h3>
                            {activeResume.evidenceLines.length === 0 ? (
                              <p className="text-xs text-[#526872]">No line-level evidence recorded yet.</p>
                            ) : (
                              activeResume.evidenceLines.map((ev, i) => {
                                const confPct = Math.round(ev.confidence * 100);
                                return (
                                  <button
                                    key={`${ev.field}-${i}`}
                                    type="button"
                                    onClick={() => setHighlightQuery(ev.snippet.slice(0, 36))}
                                    className="w-full text-left rounded-xl bg-[#F7FAFC] hover:bg-[#E7F3F8] border border-[#DCE7EE] p-3 transition-colors"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] font-bold uppercase text-[#072D3C]">
                                        {ev.field}
                                      </span>
                                      <span
                                        className={`font-mono text-[11px] font-bold ${
                                          confPct >= 85 ? 'text-[#21963A]' : 'text-[#A67806]'
                                        }`}
                                      >
                                        {confPct}% conf
                                      </span>
                                    </div>
                                    <p className="text-xs text-[#3C545E] mt-1 font-mono leading-relaxed line-clamp-3">
                                      &ldquo;{ev.snippet}&rdquo;
                                    </p>
                                  </button>
                                );
                              })
                            )}
                          </div>

                          {(activeResume.missingFields.length > 0 ||
                            activeResume.parsingWarnings.length > 0) && (
                            <div className="rounded-xl bg-[#FEF7DE] border border-[#F5C018]/50 p-3.5 text-xs space-y-1.5">
                              <p className="font-bold text-[#072D3C] flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4 text-[#A67806]" /> Parser Warnings
                              </p>
                              {activeResume.missingFields.length > 0 && (
                                <p className="text-[#5C4408]">
                                  Missing fields: {activeResume.missingFields.join(', ')}
                                </p>
                              )}
                              {activeResume.parsingWarnings.map((w, idx) => (
                                <p key={idx} className="text-[#5C4408]">{w}</p>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Right: Highlighted Source Resume Text */}
                        <div className="lg:col-span-7 flex flex-col">
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <h3 className="text-xs font-bold uppercase tracking-wide text-[#526872]">
                              Source Resume Text
                            </h3>
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-[#526872] absolute left-2.5 top-1/2 -translate-y-1/2" />
                              <input
                                type="search"
                                value={highlightQuery}
                                onChange={(e) => setHighlightQuery(e.target.value)}
                                placeholder="Highlight keyword..."
                                className="w-44 rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] pl-8 pr-2.5 py-1 text-xs text-[#072D3C]"
                              />
                            </div>
                          </div>
                          <div className="rounded-xl bg-[#F7FAFC] border border-[#DCE7EE] p-4 flex-1 max-h-[460px] overflow-y-auto">
                            <pre className="text-xs text-[#0C232B] whitespace-pre-wrap font-mono leading-relaxed">
                              <HighlightedText text={activeResume.rawText} query={highlightQuery} />
                            </pre>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 3: Audit & Stage History */}
              {detailTab === 'history' && (
                <div className="p-6 space-y-6">
                  <div>
                    <h3 className="text-sm font-bold text-[#072D3C] mb-3">Stage Transition Audit Log</h3>
                    <div className="divide-y divide-[#E7F0F5]">
                      {activeApp.stageHistory
                        .slice()
                        .reverse()
                        .map((h, i) => (
                          <div key={i} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs">
                            <div>
                              <p className="font-semibold text-[#072D3C] capitalize">
                                {h.from.replace('_', ' ')} &rarr; {h.to.replace('_', ' ')}
                              </p>
                              <p className="text-[#526872] mt-0.5">
                                {h.actorName} ({h.actorRole}) · {h.reason}
                              </p>
                            </div>
                            <span className="font-mono text-[#6B808A] whitespace-nowrap">
                              {new Date(h.timestamp).toLocaleString()}
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                  <div className="pt-4 border-t border-[#E7F0F5]">
                    <h3 className="text-sm font-bold text-[#072D3C] mb-2">Internal HR Notes</h3>
                    {activeApp.internalNotes.length === 0 ? (
                      <p className="text-xs text-[#526872]">No internal HR notes recorded yet.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {activeApp.internalNotes.map((n) => (
                          <div key={n.id} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3 text-xs">
                            <div className="flex justify-between text-[#526872] mb-1">
                              <strong className="text-[#072D3C]">{n.authorName}</strong>
                              <span className="font-mono">{new Date(n.createdAt).toLocaleString()}</span>
                            </div>
                            <p className="text-[#0C232B]">{n.text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Single Rejection Modal */}
      {rejectModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#072D3C]/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#DCE7EE] space-y-4">
            <div className="flex items-start gap-3">
              <XCircle className="w-5 h-5 text-[#E02D30] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-[#072D3C]">Document Rejection Reason</h3>
                <p className="text-xs text-[#526872] mt-1">
                  Policy requires a clear, job-related reason for rejecting {displayName(activeApp)}.
                </p>
              </div>
            </div>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g., Insufficient documented production experience with required backend stack."
              className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm text-[#0C232B]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRejectModalOpen(false);
                  setRejectReason('');
                }}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-[#DCE7EE] text-[#526872]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rejectReason.trim().length < 6}
                onClick={async () => {
                  await onStageDecision(activeApp.id, 'rejected', rejectReason.trim());
                  setRejectModalOpen(false);
                  setRejectReason('');
                }}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#E02D30] hover:bg-[#C62427] text-white disabled:opacity-40"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Rejection Modal */}
      {batchRejectOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#072D3C]/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#DCE7EE] space-y-4">
            <div className="flex items-start gap-3">
              <XCircle className="w-5 h-5 text-[#E02D30] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-[#072D3C]">
                  Batch Reject {batchIds.length} Candidate{batchIds.length === 1 ? '' : 's'}
                </h3>
                <p className="text-xs text-[#526872] mt-1">
                  Enter one documented, job-related reason applied to all selected applications.
                </p>
              </div>
            </div>
            <textarea
              rows={3}
              required
              value={batchRejectReason}
              onChange={(e) => setBatchRejectReason(e.target.value)}
              placeholder="e.g., Selected applications did not meet mandatory skill threshold for this requisition."
              className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm text-[#0C232B]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setBatchRejectOpen(false);
                  setBatchRejectReason('');
                }}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-[#DCE7EE] text-[#526872]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={batchBusy || batchRejectReason.trim().length < 6}
                onClick={() => executeBatch('rejected', batchRejectReason.trim())}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#E02D30] hover:bg-[#C62427] text-white disabled:opacity-40"
              >
                {batchBusy ? 'Rejecting...' : `Reject ${batchIds.length} Selected`}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Dedicated Slide-Over Evidence Drawer */}
      <EvidenceDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        application={activeApp}
        job={activeJob}
        candidate={activeCandidate}
        resume={activeResume}
        initialQuery={drawerQuery}
        onStageDecision={onStageDecision}
        onParseResume={onParseResume}
        parsingResume={parsingResume}
      />
    </div>
  );
};
