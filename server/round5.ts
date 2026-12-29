import type {
  Application,
  Candidate,
  Interview,
  Offer,
  OnboardingProgressSummary,
  PanelScorecardRatings,
  PanelScorecardSummary,
  QuestionBankItem,
  QuestionCategory,
  QuestionDifficulty,
} from '../shared/types.ts';
import { aggregatePanelVotes, DEFAULT_SCORECARD_WEIGHTS } from './round4.ts';

/**
 * Extracts unique normalized @mention handles/names from a comment body.
 * Supports `@vikram`, `@ananya.sharma`, and `@"Ananya Sharma"`.
 */
export function extractMentions(text: string): string[] {
  if (!text) return [];
  const found = new Set<string>();
  const quoted = /@"([^"]{2,40})"/g;
  let m: RegExpExecArray | null;
  while ((m = quoted.exec(text)) !== null) {
    const clean = m[1].trim().replace(/\s+/g, ' ');
    if (clean) found.add(clean);
  }
  const simple = /(?:^|[\s(])@([a-zA-Z0-9._-]{2,32})/g;
  while ((m = simple.exec(text)) !== null) {
    const clean = m[1].trim();
    if (clean) found.add(clean);
  }
  return Array.from(found).slice(0, 12);
}

/**
 * Computes completion progress and owner-bucket breakdown for a post-hire onboarding checklist.
 */
export function computeOnboardingProgress(
  checklist: Offer['onboardingChecklist']
): OnboardingProgressSummary {
  const total = checklist.length;
  let completed = 0;
  let pendingCandidate = 0;
  let pendingHr = 0;
  let pendingIt = 0;
  for (const task of checklist) {
    if (task.completed) {
      completed += 1;
      continue;
    }
    const owner = task.owner || 'hr';
    if (owner === 'candidate') pendingCandidate += 1;
    else if (owner === 'it') pendingIt += 1;
    else pendingHr += 1;
  }
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
  return {
    total,
    completed,
    percent,
    readyForBench: total > 0 && completed === total,
    pendingCandidate,
    pendingHr,
    pendingIt,
  };
}

/**
 * Filters question bank entries by search query, role tag, category, and difficulty.
 */
export function filterQuestionBank(
  items: QuestionBankItem[],
  filters: {
    query?: string;
    roleTag?: string;
    category?: QuestionCategory | 'all';
    difficulty?: QuestionDifficulty | 'all';
  }
): QuestionBankItem[] {
  const q = (filters.query || '').trim().toLowerCase();
  const tag = (filters.roleTag || '').trim().toLowerCase();
  const cat = filters.category || 'all';
  const diff = filters.difficulty || 'all';

  return items.filter((item) => {
    if (cat !== 'all' && item.category !== cat) return false;
    if (diff !== 'all' && item.difficulty !== diff) return false;
    if (tag && tag !== 'all' && !item.roleTags.some((t) => t.toLowerCase() === tag)) return false;
    if (!q) return true;
    return (
      item.prompt.toLowerCase().includes(q) ||
      item.expectedSignals.toLowerCase().includes(q) ||
      item.roleTags.some((t) => t.toLowerCase().includes(q))
    );
  });
}

/**
 * Identifies panel interviewers who are expected to submit a scorecard but have not voted yet.
 */
export function detectPendingInterviewers(
  interview: Interview,
  fallbackPanelNames: string[] = []
): string[] {
  const submitted = new Set(
    (interview.panelScorecards || []).map((e) => e.interviewerName.trim().toLowerCase())
  );
  const candidates = new Set<string>();
  for (const name of interview.interviewers || []) {
    const clean = name.trim();
    if (clean) candidates.add(clean);
  }
  for (const name of fallbackPanelNames) {
    const clean = name.trim();
    if (clean) candidates.add(clean);
  }
  const pending: string[] = [];
  for (const name of candidates) {
    if (!submitted.has(name.toLowerCase())) pending.push(name);
  }
  return pending;
}

export interface CandidateComparisonRow {
  interviewId: string;
  applicationId: string;
  candidateId: string;
  candidateName: string;
  jobTitle: string;
  round: string;
  stage: string;
  weightedAverageScore: number;
  overallAverage: number;
  consensus: PanelScorecardSummary['consensus'];
  totalVotes: number;
  dimensionAverages: PanelScorecardRatings;
  voteCounts: PanelScorecardSummary['voteCounts'];
  skills: string[];
  experienceYears: number;
}

/**
 * Builds a side-by-side comparison matrix across selected candidate interviews.
 */
export function buildCandidateComparisonRows(
  interviews: Interview[],
  applications: Application[],
  candidates: Candidate[],
  weightsByInterviewId: Map<string, PanelScorecardRatings>,
  selectedInterviewIds?: string[]
): CandidateComparisonRow[] {
  const filterSet =
    selectedInterviewIds && selectedInterviewIds.length > 0 ? new Set(selectedInterviewIds) : null;
  const appById = new Map<string, Application>();
  for (const a of applications) appById.set(a.id, a);
  const candById = new Map<string, Candidate>();
  for (const c of candidates) candById.set(c.id, c);

  const rows: CandidateComparisonRow[] = [];
  for (const iv of interviews) {
    if (filterSet && !filterSet.has(iv.id)) continue;
    const weights = weightsByInterviewId.get(iv.id) || DEFAULT_SCORECARD_WEIGHTS;
    const summary = aggregatePanelVotes(iv.id, iv.panelScorecards || [], weights);
    const app = appById.get(iv.applicationId);
    const cand = app ? candById.get(app.candidateId) : undefined;
    rows.push({
      interviewId: iv.id,
      applicationId: iv.applicationId,
      candidateId: app?.candidateId || iv.candidateId,
      candidateName: iv.candidateName,
      jobTitle: iv.jobTitle,
      round: iv.round,
      stage: app?.stage || 'interview',
      weightedAverageScore: summary.weightedAverageScore ?? 0,
      overallAverage: summary.overallAverage,
      consensus: summary.consensus,
      totalVotes: summary.totalVotes,
      dimensionAverages: summary.dimensionAverages,
      voteCounts: summary.voteCounts,
      skills: cand?.skills?.slice(0, 8) || [],
      experienceYears: cand?.totalExperienceYears || 0,
    });
  }

  return rows.sort((a, b) => b.weightedAverageScore - a.weightedAverageScore);
}

/**
 * Advisory compensation band positioning derived from the committee weighted score.
 */
export function suggestCompBandFromScore(
  weightedScore: number,
  salaryMin: number,
  salaryMax: number
): { suggestedAmount: number; tier: 'Upper Band' | 'Target Midpoint' | 'Entry Band'; percentile: number } {
  const safeMin = Math.max(300000, salaryMin || 1200000);
  const safeMax = Math.max(safeMin + 200000, salaryMax || 2800000);
  if (weightedScore >= 85) {
    return {
      suggestedAmount: Math.round((safeMin + (safeMax - safeMin) * 0.8) / 50000) * 50000,
      tier: 'Upper Band',
      percentile: 80,
    };
  }
  if (weightedScore >= 70) {
    return {
      suggestedAmount: Math.round((safeMin + (safeMax - safeMin) * 0.55) / 50000) * 50000,
      tier: 'Target Midpoint',
      percentile: 55,
    };
  }
  return {
    suggestedAmount: Math.round((safeMin + (safeMax - safeMin) * 0.25) / 50000) * 50000,
    tier: 'Entry Band',
    percentile: 25,
  };
}

export function createSeedQuestionBank(): QuestionBankItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'qb_1',
      prompt: 'Walk through how you would diagnose and resolve a p99 latency spike in a distributed Node.js and PostgreSQL service.',
      category: 'system_design',
      difficulty: 'hard',
      roleTags: ['Backend', 'Staff', 'Node.js'],
      expectedSignals: 'Mentions distributed tracing, query plans/EXPLAIN ANALYZE, connection pooling, caching, and rollback strategy.',
      createdByName: 'Siddharth Rao',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'qb_2',
      prompt: 'Design an accessible React data table that stays responsive with 10,000 live-updating rows.',
      category: 'technical',
      difficulty: 'medium',
      roleTags: ['Frontend', 'React', 'TypeScript'],
      expectedSignals: 'Virtualization/windowing, memoization, batching updates, keyboard navigation, ARIA table semantics.',
      createdByName: 'Ananya Verma',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'qb_3',
      prompt: 'How would you prevent bias and evaluate drift in an automated candidate-screening pipeline?',
      category: 'technical',
      difficulty: 'hard',
      roleTags: ['AI/ML', 'Data', 'Platform'],
      expectedSignals: 'Fairness metrics (disparate impact), blind feature sets, human-in-the-loop review, continuous audit logs.',
      createdByName: 'Dr. Kavitha Nair',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'qb_4',
      prompt: 'Tell us about a time you disagreed with a product or architecture decision and how you aligned the team.',
      category: 'behavioral',
      difficulty: 'medium',
      roleTags: ['Leadership', 'Staff', 'Frontend', 'Backend'],
      expectedSignals: 'Data-backed trade-off framing, empathy for constraints, clear escalation or commit decision.',
      createdByName: 'Meera Iyer',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'qb_5',
      prompt: 'Explain the trade-offs between optimistic UI updates and strict server-authoritative state in collaborative apps.',
      category: 'problem_solving',
      difficulty: 'medium',
      roleTags: ['Frontend', 'Fullstack', 'React'],
      expectedSignals: 'Conflict resolution, rollback UX, idempotency keys, latency tolerance vs. correctness requirements.',
      createdByName: 'Ananya Verma',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'qb_6',
      prompt: 'Given an ambiguous client brief with a tight launch window, how do you scope week 1 milestones?',
      category: 'role_fit',
      difficulty: 'easy',
      roleTags: ['Consultancy', 'Leadership', 'Fullstack'],
      expectedSignals: 'Risk-first prioritization, clarifying stakeholder outcomes, vertical slice delivery, transparent assumptions.',
      createdByName: 'Vikram Desai',
      createdAt: now,
      updatedAt: now,
    },
  ];
}
