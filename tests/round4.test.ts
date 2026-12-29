import { describe, expect, it } from 'vitest';
import {
  aggregatePanelVotes,
  buildExecutiveDigestCsv,
  buildExecutiveDigestPdfBuffer,
  computeWeightedScorecardScore,
  DEFAULT_SCORECARD_WEIGHTS,
  evaluateStageSlaAlerts,
  mergeCandidateRecord,
  parseCandidatesCsv,
  safeCsvCell,
  scoreResumeAgainstJob,
} from '../server/round4.ts';
import {
  buildSafeScorecardAuditFilename,
  generateSignedScorecardAuditPdf,
  verifyScorecardAuditSignature,
} from '../server/scorecardAuditPdf.ts';
import type { Application, AuditEvent, Candidate, Interview, Job, Offer, PanelScorecardEntry } from '../shared/types.ts';

function makeCandidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: 'cand_1',
    name: 'Asha Rao',
    email: 'asha@example.com',
    phone: '',
    location: 'India',
    headline: 'Backend Developer',
    source: 'LinkedIn',
    totalExperienceYears: 4,
    educationLevel: 'B.Tech',
    skills: ['TypeScript', 'Node.js'],
    education: [],
    experience: [],
    projects: [],
    certifications: [],
    resumeIds: [],
    savedJobIds: [],
    consent: {
      dataProcessing: true,
      aiAssistedReview: true,
      talentPoolRetention: true,
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    internalHrNotes: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeApp(overrides: Partial<Application> = {}): Application {
  return {
    id: 'app_1',
    jobId: 'job_1',
    jobTitle: 'Staff Engineer',
    department: 'Platform',
    candidateId: 'cand_1',
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    source: 'LinkedIn',
    stage: 'interview',
    aiScreeningSummary: 'Strong match across core technical criteria.',
    aiRecommendation: 'strong_fit',
    internalNotes: [],
    stageHistory: [],
    appliedAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    ...overrides,
  };
}

describe('Round 4 — Collaboration, SLA, CSV Import, Resume Coach & Executive Digest', () => {
  it('aggregates panel scorecards into averages and consensus labels', () => {
    const empty = aggregatePanelVotes('iv_1', []);
    expect(empty.consensus).toBe('pending');
    expect(empty.totalVotes).toBe(0);

    const entries: PanelScorecardEntry[] = [
      {
        id: 'p1',
        interviewerId: 'u1',
        interviewerName: 'Siddharth',
        interviewerTitle: 'Principal',
        ratings: { technical: 5, problemSolving: 4, architecture: 5, communication: 4, roleAlignment: 5 },
        averageRating: 4.6,
        recommendation: 'strong_hire',
        strengths: 'Strong distributed design',
        concerns: '',
        submittedAt: '2026-12-20T00:00:00.000Z',
      },
      {
        id: 'p2',
        interviewerId: 'u2',
        interviewerName: 'Ananya',
        interviewerTitle: 'Staff',
        ratings: { technical: 4, problemSolving: 4, architecture: 4, communication: 5, roleAlignment: 4 },
        averageRating: 4.2,
        recommendation: 'hire',
        strengths: 'Clear communication',
        concerns: '',
        submittedAt: '2026-12-20T01:00:00.000Z',
      },
    ];
    const hire = aggregatePanelVotes('iv_1', entries);
    expect(hire.consensus).toBe('consensus_hire');
    expect(hire.totalVotes).toBe(2);
    expect(hire.overallAverage).toBe(4.4);
    expect(hire.dimensionAverages.technical).toBe(4.5);

    const split = aggregatePanelVotes('iv_1', [
      ...entries,
      {
        ...entries[1],
        id: 'p3',
        interviewerId: 'u3',
        recommendation: 'no_hire',
      },
    ]);
    expect(split.consensus).toBe('split');
    expect(split.voteCounts.no_hire).toBe(1);

    const balancedScore = computeWeightedScorecardScore(entries[0].ratings, DEFAULT_SCORECARD_WEIGHTS);
    expect(balancedScore).toBe(93); // (5*30+4*20+5*20+4*15+5*15)/100 = 4.65 -> (4.65/5)*100 = 93
    const rescoreArchHeavy = aggregatePanelVotes('iv_1', entries, {
      technical: 10,
      problemSolving: 10,
      architecture: 60,
      communication: 10,
      roleAlignment: 10,
    });
    expect(rescoreArchHeavy.weightedAverageScore).toBeGreaterThan(80);
    expect(rescoreArchHeavy.entries[0].weightedScore).toBeDefined();
  });

  it('evaluates stage SLA alerts and ignores terminal stages', () => {
    const nowMs = new Date('2026-12-29T00:00:00.000Z').getTime();
    const apps = [
      makeApp({ id: 'overdue', stage: 'interview', updatedAt: '2026-12-18T00:00:00.000Z' }), // 11d >= 7d
      makeApp({ id: 'warning', stage: 'shortlisted', updatedAt: '2026-12-25T00:00:00.000Z' }), // 4d >= 5-1
      makeApp({ id: 'fresh', stage: 'screened', updatedAt: '2026-12-28T00:00:00.000Z' }), // 1d < 3d
      makeApp({ id: 'hired', stage: 'hired', updatedAt: '2026-11-01T00:00:00.000Z' }), // ignored
    ];
    const alerts = evaluateStageSlaAlerts(apps, [makeCandidate()], undefined, nowMs);
    expect(alerts.map((a) => a.applicationId)).toEqual(['overdue', 'warning']);
    expect(alerts[0].severity).toBe('overdue');
    expect(alerts[1].severity).toBe('warning');
  });

  it('parses bulk candidate CSV, flags duplicates/invalids, and safely merges skills', () => {
    const existing = makeCandidate({ email: 'asha@example.com', phone: '', skills: ['TypeScript'] });
    const csv = [
      'name,email,phone,location,headline,source,experience,education,skills',
      'Asha Rao,asha@example.com,+91 90000 11111,Bengaluru,Lead Engineer,Referral,6,B.Tech,"TypeScript; Go; Kubernetes"',
      'Rohan Dev,rohan@example.com,+91 91111 22222,Pune,Full-Stack Engineer,LinkedIn,5,M.Tech,"React; Node.js"',
      'Bad Email,not-an-email,+91 1,Mumbai,Dev,CSV,2,BSc,Python',
      'Rohan Dup,rohan@example.com,+91 91111 22222,Pune,Full-Stack,CSV,5,M.Tech,React',
    ].join('\n');

    const rows = parseCandidatesCsv(csv, [existing]);
    expect(rows.length).toBe(4);
    expect(rows[0].status).toBe('duplicate');
    expect(rows[0].existingCandidateId).toBe('cand_1');
    expect(rows[1].status).toBe('new');
    expect(rows[2].status).toBe('invalid');
    expect(rows[3].status).toBe('duplicate');

    const merged = mergeCandidateRecord(existing, rows[0], 'HR Admin');
    expect(merged.phone).toBe('+91 90000 11111');
    expect(merged.skills).toContain('Go');
    expect(merged.skills).toContain('Kubernetes');
    expect(merged.totalExperienceYears).toBe(6);
    expect(merged.internalHrNotes.length).toBe(1);
  });

  it('neutralizes CSV formula injection characters', () => {
    expect(safeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(safeCsvCell('+1+1')).toBe(`'+1+1`);
    expect(safeCsvCell('safe value')).toBe('safe value');
  });

  it('scores candidate resume against open job requirements', () => {
    const res = scoreResumeAgainstJob({
      resumeText: 'Built React and TypeScript dashboards reducing latency by 35% for 100k users.',
      candidateSkills: ['React', 'TypeScript'],
      experienceYears: 5,
      job: {
        id: 'job_1',
        title: 'Senior Frontend Engineer',
        requiredSkills: ['React', 'TypeScript', 'GraphQL'],
        description: 'Build scalable dashboards with strong performance and accessibility.',
        experienceMinYears: 4,
      },
    });
    expect(res.matchedSkills).toEqual(['React', 'TypeScript']);
    expect(res.missingSkills).toEqual(['GraphQL']);
    expect(res.atsScore).toBeGreaterThanOrEqual(60);
    expect(res.checklist.length).toBe(4);
  });

  it('builds a valid executive weekly funnel digest PDF and CSV', async () => {
    const jobs: Job[] = [
      {
        id: 'job_1',
        organisationId: 'org_1',
        code: 'JOB-101',
        title: 'Staff Backend Engineer',
        department: 'Platform',
        location: 'Bengaluru',
        workMode: 'Hybrid',
        employmentType: 'Full-time',
        salaryMin: 2000000,
        salaryMax: 3500000,
        currency: 'INR',
        experienceMinYears: 5,
        experienceMaxYears: 9,
        educationLevel: 'B.Tech',
        requiredSkills: ['Node.js', 'PostgreSQL'],
        preferredSkills: ['TypeScript'],
        certifications: [],
        responsibilities: ['Lead backend architecture'],
        description: 'Lead backend architecture',
        status: 'active',
        openings: 2,
        deadline: '2027-02-01',
        evaluationCriteria: [],
        screeningQuestions: [],
        interviewQuestions: [],
        missingInfoFlags: [],
        matchingRules: [],
        createdByUserId: 'usr_hr_1',
        createdByName: 'HR Lead',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ];
    const candidates = [makeCandidate()];
    const applications = [makeApp()];
    const interviews: Interview[] = [];
    const offers: Offer[] = [];
    const slaAlerts = evaluateStageSlaAlerts(applications, candidates);

    const payload = {
      organisationName: 'NAKSHATARA AI',
      generatedBy: 'Admin User',
      jobs,
      candidates,
      applications,
      interviews,
      offers,
      slaAlerts,
    };

    const csv = buildExecutiveDigestCsv(payload);
    expect(csv).toContain('Total Applications');
    expect(csv).toContain('Funnel Stage');

    const pdf = await buildExecutiveDigestPdfBuffer(payload);
    expect(pdf.length).toBeGreaterThan(800);
    expect(pdf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });

  it('generates a tamper-evident HMAC-SHA256 signed scorecard audit PDF', async () => {
    const entries: PanelScorecardEntry[] = [
      {
        id: 'p1',
        interviewerId: 'u1',
        interviewerName: 'Siddharth Rao',
        interviewerTitle: 'Principal Engineer',
        ratings: { technical: 5, problemSolving: 4, architecture: 5, communication: 4, roleAlignment: 5 },
        averageRating: 4.6,
        weightedScore: 93,
        recommendation: 'strong_hire',
        strengths: 'Strong distributed architecture fundamentals and trade-off reasoning.',
        concerns: 'Light exposure to multi-region failover automation.',
        submittedAt: '2026-12-20T10:00:00.000Z',
      },
      {
        id: 'p2',
        interviewerId: 'u2',
        interviewerName: 'Ananya Verma',
        interviewerTitle: 'Staff Engineer',
        ratings: { technical: 4, problemSolving: 4, architecture: 4, communication: 5, roleAlignment: 4 },
        averageRating: 4.2,
        weightedScore: 83,
        recommendation: 'hire',
        strengths: 'Clear communication and pragmatic debugging approach.',
        concerns: '',
        submittedAt: '2026-12-20T11:30:00.000Z',
      },
    ];
    const summary = aggregatePanelVotes('iv_audit_1', entries, DEFAULT_SCORECARD_WEIGHTS);
    const interview: Interview = {
      id: 'iv_audit_1',
      applicationId: 'app_1',
      jobId: 'job_1',
      jobTitle: 'Staff Backend Engineer',
      candidateId: 'cand_1',
      candidateName: 'Asha Rao / Senior',
      round: 'System Design',
      mode: 'Video',
      scheduledDate: '2026-12-20',
      scheduledTime: '14:00',
      durationMinutes: 60,
      meetingLink: 'https://meet.nakshatara.ai/iv_audit_1',
      interviewers: ['Siddharth Rao', 'Ananya Verma'],
      status: 'completed',
      panelScorecards: entries,
      createdAt: '2026-12-18T10:00:00.000Z',
    };
    const auditEvents: AuditEvent[] = [
      {
        id: 'aud_1',
        actorUserId: 'u1',
        actorName: 'Siddharth Rao',
        actorPortal: 'hr',
        action: 'interview.panel_scorecard.submitted',
        entityType: 'Interview',
        entityId: 'iv_audit_1',
        reason: 'Submitted strong_hire vote (93/100 weighted).',
        timestamp: '2026-12-20T10:00:00.000Z',
      },
    ];

    const result = await generateSignedScorecardAuditPdf({
      organisationName: 'NAKSHATARA AI',
      interview,
      summary,
      weights: DEFAULT_SCORECARD_WEIGHTS,
      auditEvents,
      signer: { id: 'usr_hr_1', name: 'HR Lead', portal: 'hr' },
    });

    expect(result.buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(result.buffer.length).toBeGreaterThan(1500);
    expect(result.certificateId).toMatch(/^AUD-SC-\d{8}-[A-F0-9]{8}$/);
    expect(result.algorithm).toBe('HMAC-SHA256');
    expect(result.contentSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.signature).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyScorecardAuditSignature(result.contentSha256, result.signature)).toBe(true);
    expect(verifyScorecardAuditSignature('0'.repeat(64), result.signature)).toBe(false);
    expect(verifyScorecardAuditSignature(result.contentSha256, 'f'.repeat(64))).toBe(false);

    const safeName = buildSafeScorecardAuditFilename(interview);
    expect(safeName).toMatch(/^nakshatara-scorecard-audit-asha-rao-senior-iv_audit_1\.pdf$/);

    // Pending/empty panel also generates a valid signed PDF snapshot
    const emptyResult = await generateSignedScorecardAuditPdf({
      organisationName: 'NAKSHATARA AI',
      interview: { ...interview, panelScorecards: [] },
      summary: aggregatePanelVotes('iv_audit_1', [], DEFAULT_SCORECARD_WEIGHTS),
      weights: DEFAULT_SCORECARD_WEIGHTS,
      auditEvents: [],
      signer: { id: 'usr_hr_1', name: 'HR Lead', portal: 'hr' },
    });
    expect(emptyResult.buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(verifyScorecardAuditSignature(emptyResult.contentSha256, emptyResult.signature)).toBe(true);
  });
});
