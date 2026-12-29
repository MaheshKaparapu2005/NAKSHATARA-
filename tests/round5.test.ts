import { describe, expect, it } from 'vitest';
import {
  buildCandidateComparisonRows,
  computeOnboardingProgress,
  createSeedQuestionBank,
  detectPendingInterviewers,
  extractMentions,
  filterQuestionBank,
  suggestCompBandFromScore,
} from '../server/round5.ts';
import type { Application, Candidate, Interview, PanelScorecardRatings } from '../shared/types.ts';

describe('Round 5 — Onboarding, Bench Transition, Question Bank, @Mentions, Nudges & Compare', () => {
  it('extracts unique @mentions including quoted full names', () => {
    const mentions = extractMentions('Hi @Vikram and @"Ananya Sharma", please check with @vikram before final vote.');
    expect(mentions).toContain('Ananya Sharma');
    expect(mentions).toContain('Vikram');
    expect(mentions.length).toBeGreaterThanOrEqual(2);
    expect(extractMentions('No tags here')).toEqual([]);
  });

  it('computes post-hire onboarding checklist progress and bench readiness', () => {
    const halfDone = computeOnboardingProgress([
      { id: '1', item: 'Signed offer', owner: 'candidate', completed: true },
      { id: '2', item: 'Bank details', owner: 'candidate', completed: false },
      { id: '3', item: 'BGV initiated', owner: 'hr', completed: false },
      { id: '4', item: 'Laptop setup', owner: 'it', completed: true },
    ]);
    expect(halfDone.completed).toBe(2);
    expect(halfDone.total).toBe(4);
    expect(halfDone.percent).toBe(50);
    expect(halfDone.readyForBench).toBe(false);
    expect(halfDone.pendingCandidate).toBe(1);
    expect(halfDone.pendingHr).toBe(1);
    expect(halfDone.pendingIt).toBe(0);

    const done = computeOnboardingProgress([
      { id: '1', item: 'Signed offer', owner: 'candidate', completed: true },
      { id: '2', item: 'Laptop setup', owner: 'it', completed: true },
    ]);
    expect(done.readyForBench).toBe(true);
    expect(done.percent).toBe(100);
  });

  it('filters question bank by role tag, category, difficulty, and search query', () => {
    const seed = createSeedQuestionBank();
    expect(seed.length).toBeGreaterThanOrEqual(5);

    const frontend = filterQuestionBank(seed, { roleTag: 'Frontend' });
    expect(frontend.length).toBeGreaterThanOrEqual(2);
    expect(frontend.every((q) => q.roleTags.includes('Frontend'))).toBe(true);

    const hardSys = filterQuestionBank(seed, { category: 'system_design', difficulty: 'hard' });
    expect(hardSys.length).toBe(1);
    expect(hardSys[0].prompt.toLowerCase()).toContain('latency');

    const byQuery = filterQuestionBank(seed, { query: 'bias' });
    expect(byQuery.length).toBe(1);
  });

  it('detects pending interviewers who have not submitted scorecards', () => {
    const iv: Interview = {
      id: 'iv_1',
      applicationId: 'app_1',
      candidateId: 'c_1',
      candidateName: 'Asha Rao',
      jobId: 'j_1',
      jobTitle: 'Staff Engineer',
      round: 'System Design',
      scheduledDate: '2026-12-29',
      scheduledTime: '11:00',
      durationMinutes: 60,
      meetingLink: 'https://meet.nakshatara.ai/iv_1',
      interviewers: ['Vikram Desai'],
      mode: 'Video',
      status: 'scheduled',
      createdAt: '2026-12-28T00:00:00.000Z',
      panelScorecards: [
        {
          id: 'ps_1',
          interviewerId: 'u1',
          interviewerName: 'Vikram Desai',
          interviewerTitle: 'EM',
          ratings: { technical: 5, problemSolving: 4, architecture: 5, communication: 4, roleAlignment: 5 },
          averageRating: 4.6,
          recommendation: 'strong_hire',
          strengths: 'Great systems thinking',
          concerns: '',
          submittedAt: '2026-12-29T00:00:00.000Z',
        },
      ],
    };
    const pending = detectPendingInterviewers(iv, ['Vikram Desai', 'Ananya Verma', 'Meera Iyer']);
    expect(pending).toEqual(['Ananya Verma', 'Meera Iyer']);
  });

  it('builds side-by-side candidate comparison rows sorted by weighted score', () => {
    const apps: Application[] = [
      {
        id: 'app_1',
        jobId: 'j_1',
        jobTitle: 'Staff Engineer',
        department: 'Platform',
        candidateId: 'c_1',
        candidateName: 'Asha',
        candidateEmail: 'asha@example.com',
        source: 'LinkedIn',
        stage: 'interview',
        aiScreeningSummary: 'Strong',
        aiRecommendation: 'strong_fit',
        internalNotes: [],
        stageHistory: [],
        appliedAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-10T00:00:00.000Z',
      },
    ];
    const cands: Candidate[] = [
      {
        id: 'c_1',
        name: 'Asha',
        email: 'asha@example.com',
        phone: '',
        location: 'Bengaluru',
        headline: 'Staff Engineer',
        source: 'LinkedIn',
        totalExperienceYears: 7,
        educationLevel: 'B.Tech',
        skills: ['TypeScript', 'PostgreSQL', 'Kubernetes'],
        education: [],
        experience: [],
        projects: [],
        certifications: [],
        resumeIds: [],
        savedJobIds: [],
        consent: { dataProcessing: true, aiAssistedReview: true, talentPoolRetention: true, updatedAt: '2026-12-01T00:00:00.000Z' },
        internalHrNotes: [],
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ];
    const interviews: Interview[] = [
      {
        id: 'iv_high',
        applicationId: 'app_1',
        candidateId: 'c_1',
        candidateName: 'Asha',
        jobId: 'j_1',
        jobTitle: 'Staff Engineer',
        round: 'Executive Final',
        scheduledDate: '2026-12-20',
        scheduledTime: '10:00',
        durationMinutes: 60,
        meetingLink: 'https://meet.nakshatara.ai/iv_high',
        interviewers: ['Lead'],
        mode: 'Video',
        status: 'completed',
        createdAt: '2026-12-19T00:00:00.000Z',
        panelScorecards: [
          {
            id: 'p1',
            interviewerId: 'u1',
            interviewerName: 'Lead',
            interviewerTitle: 'Principal',
            ratings: { technical: 5, problemSolving: 5, architecture: 5, communication: 4, roleAlignment: 5 },
            averageRating: 4.8,
            recommendation: 'strong_hire',
            strengths: 'Top performer',
            concerns: '',
            submittedAt: '2026-12-20T00:00:00.000Z',
          },
        ],
      },
      {
        id: 'iv_low',
        applicationId: 'app_1',
        candidateId: 'c_1',
        candidateName: 'Rohan',
        jobId: 'j_1',
        jobTitle: 'Staff Engineer',
        round: 'Executive Final',
        scheduledDate: '2026-12-21',
        scheduledTime: '10:00',
        durationMinutes: 60,
        meetingLink: 'https://meet.nakshatara.ai/iv_low',
        interviewers: ['Lead'],
        mode: 'Video',
        status: 'completed',
        createdAt: '2026-12-19T00:00:00.000Z',
        panelScorecards: [
          {
            id: 'p2',
            interviewerId: 'u1',
            interviewerName: 'Lead',
            interviewerTitle: 'Principal',
            ratings: { technical: 3, problemSolving: 3, architecture: 3, communication: 3, roleAlignment: 3 },
            averageRating: 3.0,
            recommendation: 'hold',
            strengths: 'Solid basics',
            concerns: 'Depth gap',
            submittedAt: '2026-12-21T00:00:00.000Z',
          },
        ],
      },
    ];
    const weightsMap = new Map<string, PanelScorecardRatings>();
    const rows = buildCandidateComparisonRows(interviews, apps, cands, weightsMap);
    expect(rows.length).toBe(2);
    expect(rows[0].interviewId).toBe('iv_high');
    expect(rows[0].weightedAverageScore).toBeGreaterThan(rows[1].weightedAverageScore);
    expect(rows[0].skills).toContain('TypeScript');
  });

  it('suggests advisory Offer Studio compensation bands from weighted panel scores', () => {
    const high = suggestCompBandFromScore(90, 2000000, 3500000);
    expect(high.tier).toBe('Upper Band');
    expect(high.suggestedAmount).toBeGreaterThanOrEqual(3000000);

    const mid = suggestCompBandFromScore(76, 2000000, 3500000);
    expect(mid.tier).toBe('Target Midpoint');

    const entry = suggestCompBandFromScore(62, 2000000, 3500000);
    expect(entry.tier).toBe('Entry Band');
  });
});
