import { describe, expect, it } from 'vitest';
import {
  RECORDINGS_BASE_DIR,
  resolveConfinedPath,
  sanitizeRecordingId,
  signPlaybackToken,
  verifyPlaybackToken,
} from '../server/mediaStorage.ts';
import {
  DEFAULT_SCORING_WEIGHTS,
  buildDefaultInterviewQuestions,
  computeWeightedPerformanceScore,
  createInitialProcessingStages,
  validateScoringWeights,
} from '../server/interviewIntelligence.ts';
import {
  buildComparisonCsv,
  buildSafeReportFilename,
  generateInterviewReportPdf,
} from '../server/interviewReportPdf.ts';
import type { InterviewRecordingRecord, QuestionEvaluationItem } from '../shared/types.ts';
import path from 'node:path';

describe('AI Interview Recording storage & token security', () => {
  it('sanitizes recording IDs and rejects short or malformed identifiers', () => {
    expect(sanitizeRecordingId('rec_abc-123_XYZ')).toBe('rec_abc-123_XYZ');
    expect(sanitizeRecordingId('../etc/passwd_test')).toBe('etcpasswd_test');
    expect(() => sanitizeRecordingId('a')).toThrow(/invalid/i);
    expect(() => sanitizeRecordingId('///')).toThrow(/invalid/i);
  });

  it('confines resolved media paths strictly inside the private recordings directory', () => {
    const safe = resolveConfinedPath('../../secret/escape.mp4');
    expect(safe.startsWith(RECORDINGS_BASE_DIR + path.sep)).toBe(true);
    expect(path.basename(safe)).toBe('escape.mp4');
  });

  it('signs and verifies short-lived HMAC playback tokens and rejects tampering, wrong recording ID, and expiry', () => {
    const { token, expiresAt } = signPlaybackToken({
      recordingId: 'rec_12345',
      userId: 'usr_hr_1',
      mode: 'play',
      ttlMs: 60_000,
    });
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now());

    const ok = verifyPlaybackToken(token, 'rec_12345');
    expect(ok.valid).toBe(true);
    expect(ok.userId).toBe('usr_hr_1');
    expect(ok.mode).toBe('play');

    // Wrong recording ID rejected
    expect(verifyPlaybackToken(token, 'rec_99999').valid).toBe(false);

    // Tampered signature rejected
    const [payload, sig] = token.split('.');
    const flipped = sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A');
    expect(verifyPlaybackToken(`${payload}.${flipped}`, 'rec_12345').valid).toBe(false);

    // Expired token rejected
    const expired = signPlaybackToken({
      recordingId: 'rec_12345',
      userId: 'usr_hr_1',
      mode: 'download',
      ttlMs: -1000,
    });
    expect(verifyPlaybackToken(expired.token, 'rec_12345').valid).toBe(false);
  });
});

describe('AI Interview Intelligence scoring & pipeline orchestration', () => {
  it('validates that scoring weights sum exactly to 100', () => {
    expect(validateScoringWeights(DEFAULT_SCORING_WEIGHTS)).toEqual({ valid: true, total: 100 });
    expect(
      validateScoringWeights({ ...DEFAULT_SCORING_WEIGHTS, technicalKnowledge: 40 }).valid
    ).toBe(false);
  });

  it('initializes all 10 processing pipeline stages and default role questions', () => {
    const stages = createInitialProcessingStages();
    expect(stages).toHaveLength(10);
    expect(stages.every((s) => s.status === 'pending' && s.attempts === 0)).toBe(true);
    expect(stages.some((s) => s.stage === 'transcode_mp4')).toBe(true);
    expect(stages.some((s) => s.stage === 'transcribe_audio')).toBe(true);
    expect(stages.some((s) => s.stage === 'evaluate_answers')).toBe(true);

    const qs = buildDefaultInterviewQuestions('Staff Cloud Architect');
    expect(qs.length).toBeGreaterThanOrEqual(4);
    expect(qs[0].question).toContain('Staff Cloud Architect');
  });

  it('computes weighted overall score strictly from evaluated answers and rejects empty inputs', () => {
    expect(() =>
      computeWeightedPerformanceScore([], DEFAULT_SCORING_WEIGHTS, {
        executiveSummary: 'None',
        strengths: [],
        weaknesses: [],
      })
    ).toThrow(/without evaluated answers/i);

    const evals: QuestionEvaluationItem[] = [
      {
        questionNumber: 1,
        category: 'Architecture',
        difficulty: 'senior',
        originalQuestion: 'Explain trade-offs',
        expectedCriteria: ['ACID trade-offs', 'Latency impact'],
        candidateTranscript: 'We chose PostgreSQL for ACID guarantees.',
        startSec: 0,
        endSec: 60,
        scores: {
          relevance: 90,
          correctness: 80,
          understanding: 80,
          completeness: 80,
          problemSolving: 70,
          practical: 90,
          communication: 80,
        },
        totalScore: 81,
        feedback: 'Clear trade-offs around consistency.',
        strengths: ['Strong rationale'],
        missingConcepts: ['Cost metrics'],
        suggestedAnswer: 'Include cost and p99 latency metrics alongside consistency trade-offs.',
        improvementSuggestions: ['Quantify latency impact'],
      },
    ];
    // technicalScore = round((80+90)/2) = 85
    // overall = round((85*30 + 80*25 + 70*15 + 90*10 + 80*10 + 80*10)/100)
    //         = round((2550 + 2000 + 1050 + 900 + 800 + 800)/100) = round(8100/100) = 81
    const result = computeWeightedPerformanceScore(evals, DEFAULT_SCORING_WEIGHTS, {
      executiveSummary: 'Solid architecture answer.',
      strengths: ['Clear trade-offs'],
      weaknesses: ['Missing cost breakdown'],
    });
    expect(result.technicalScore).toBe(85);
    expect(result.overallScore).toBe(81);
    expect(result.evidenceNote).toMatch(/zero facial expression/i);
  });
});

describe('Interview performance PDF report export', () => {
  it('sanitizes report filenames to safe ASCII tokens', () => {
    const filename = buildSafeReportFilename({
      id: 'rec_01/../../bad',
      candidateName: 'Aarav "Test" Sharma\r\nInject',
    });
    expect(filename).toMatch(/^nakshatara-interview-report-[a-z0-9-]+-[a-zA-Z0-9_-]+\.pdf$/);
    expect(filename).not.toContain('\r');
    expect(filename).not.toContain('\n');
    expect(filename).not.toContain('"');

    const clientFile = buildSafeReportFilename(
      { id: 'rec_pdf_001', candidateName: 'Priya Menon' },
      'client'
    );
    expect(clientFile).toContain('client-packet-redacted');
    expect(clientFile.toLowerCase()).not.toContain('priya');
  });

  it('generates a valid PDF document for completed and pending recordings', async () => {
    const baseRecord: InterviewRecordingRecord = {
      id: 'rec_pdf_001',
      organisationId: 'org_1',
      candidateId: 'cand_1',
      candidateName: 'Priya Menon',
      candidateEmail: 'priya.menon@example.com',
      jobTitle: 'Senior Backend Engineer',
      clientName: 'Nordic Cloud Systems',
      interviewType: 'Technical AI Interview',
      consentGranted: true,
      consentGrantedAt: '2026-12-28T10:00:00.000Z',
      recordingFormat: 'mp4',
      storageAvailable: true,
      fileSizeBytes: 2_450_000,
      videoDurationSec: 420,
      chunkCount: 10,
      expectedChunks: 10,
      mimeTypeReceived: 'video/webm',
      recordingStartTime: '2026-12-28T10:00:00.000Z',
      recordingEndTime: '2026-12-28T10:07:00.000Z',
      uploadStatus: 'completed',
      processingStatus: 'completed',
      transcriptionStatus: 'completed',
      aiAnalysisStatus: 'completed',
      completionStatus: 'analysis_completed',
      sha256Checksum: 'abc123def456',
      questions: [],
      questionEvaluations: [
        {
          questionNumber: 1,
          category: 'Architecture',
          difficulty: 'senior',
          originalQuestion: 'Describe a production bottleneck you resolved.',
          expectedCriteria: ['Root cause', 'Preventive controls'],
          candidateTranscript: 'We traced p99 latency spikes to an unindexed foreign key query and added composite indexing plus query timeouts.',
          startSec: 12,
          endSec: 98,
          scores: {
            relevance: 90,
            correctness: 88,
            understanding: 86,
            completeness: 82,
            problemSolving: 92,
            practical: 89,
            communication: 84,
          },
          totalScore: 87,
          feedback: 'Strong systematic debugging approach with measurable impact.',
          strengths: ['Clear root-cause isolation'],
          missingConcepts: ['Load-test validation'],
          suggestedAnswer: 'Mention staging replay metrics and alert thresholds.',
          improvementSuggestions: ['Quantify latency reduction'],
        },
      ],
      performanceScore: {
        overallScore: 87,
        technicalScore: 88,
        correctnessScore: 88,
        problemSolvingScore: 92,
        relevanceScore: 90,
        completenessScore: 82,
        communicationScore: 84,
        weightsUsed: DEFAULT_SCORING_WEIGHTS,
        executiveSummary: 'Candidate demonstrated strong production debugging and database optimization skills.',
        strengths: ['Methodical incident isolation', 'Practical PostgreSQL expertise'],
        weaknesses: ['Could quantify post-fix alerting SLOs'],
        evidenceNote: 'Derived strictly from answer content and transcript evidence.',
        evaluatedAt: '2026-12-28T10:09:00.000Z',
      },
      transcript: {
        language: 'en',
        originalTranscript: 'We traced p99 latency spikes to an unindexed foreign key query.',
        correctedTranscript: 'We traced p99 latency spikes to an unindexed foreign-key query and added a composite index.',
        correctedByName: 'Ananya HR',
        correctedAt: '2026-12-28T10:15:00.000Z',
        confidenceLabel: 'high',
        segments: [],
      },
      videoMetadata: {
        available: true,
        containerFormat: 'mp4',
        videoCodec: 'h264',
        width: 1280,
        height: 720,
        fps: 30,
        transcodedToMp4: true,
        integrityVerified: true,
        missingSegmentsCount: 0,
        interruptionsCount: 0,
        qualityLabel: 'good',
      },
      audioMetadata: {
        available: true,
        audioCodec: 'aac',
        audibilityLabel: 'clear',
        backgroundNoiseLabel: 'low',
        transcriptionQualityLabel: 'high',
      },
      hrReview: {
        reviewerUserId: 'usr_hr_1',
        reviewerName: 'Ananya HR',
        decision: 'submit_to_client',
        notes: 'Strong technical depth and clear communication; ready for client panel.',
        reviewedAt: '2026-12-28T10:20:00.000Z',
      },
      timelineEvents: [
        {
          id: 'evt_1',
          eventType: 'recording_started',
          label: 'Interview recording started',
          timestampSec: 0,
          occurredAt: '2026-12-28T10:00:00.000Z',
        },
      ],
      processingJobs: createInitialProcessingStages(),
      accessLogs: [],
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:20:00.000Z',
    };

    const fullPdf = await generateInterviewReportPdf(baseRecord, 'Ananya HR');
    expect(fullPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(fullPdf.subarray(fullPdf.length - 16).toString('ascii')).toContain('%%EOF');
    expect(fullPdf.length).toBeGreaterThan(2500);

    const pendingPdf = await generateInterviewReportPdf(
      {
        ...baseRecord,
        aiAnalysisStatus: 'pending',
        performanceScore: undefined,
        questionEvaluations: [],
        transcript: undefined,
        hrReview: undefined,
      },
      'Ananya HR'
    );
    expect(pendingPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pendingPdf.length).toBeGreaterThan(1500);

    const clientPdf = await generateInterviewReportPdf(
      {
        ...baseRecord,
        transcript: {
          ...baseRecord.transcript!,
          correctedTranscript: 'Reach me at priya.menon@example.com or +1-555-234-5678 for follow-up.',
        },
      },
      'Ananya HR',
      { mode: 'client' }
    );
    expect(clientPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(clientPdf.length).toBeGreaterThan(2000);

    const internalCsv = buildComparisonCsv([baseRecord], 'internal');
    expect(internalCsv).toContain('Candidate Email');
    expect(internalCsv).toContain('priya.menon@example.com');
    expect(internalCsv).toContain('HR Decision');

    const clientCsv = buildComparisonCsv([baseRecord], 'client');
    expect(clientCsv).not.toContain('priya.menon@example.com');
    expect(clientCsv).not.toContain('Priya Menon');
    expect(clientCsv).not.toContain('HR Decision');
    expect(clientCsv).toContain('Candidate Reference');
  });
});

describe('Rubric re-scoring, candidate coaching safety, and client review tokens', () => {
  it('deterministically re-scores evaluated interviews with custom rubric weights and rejects invalid inputs', async () => {
    const { recalculatePerformanceScore } = await import('../server/interviewIntelligence.ts');
    const evals: QuestionEvaluationItem[] = [
      {
        questionNumber: 1,
        category: 'Communication',
        difficulty: 'senior',
        originalQuestion: 'Walk through an outage review',
        expectedCriteria: ['Blameless postmortem', 'Clear comms'],
        candidateTranscript: 'Led a blameless review and documented follow-up actions.',
        startSec: 0,
        endSec: 45,
        scores: {
          relevance: 60,
          correctness: 60,
          understanding: 60,
          completeness: 60,
          problemSolving: 60,
          practical: 60,
          communication: 100,
        },
        totalScore: 65,
        feedback: 'Clear communication.',
        strengths: ['Concise stakeholder summary'],
        missingConcepts: ['SLO burn-rate math'],
        suggestedAnswer: 'Quantify error budget impact.',
        improvementSuggestions: ['Include concrete SLO metrics'],
      },
    ];
    const commsHeavyWeights = {
      technicalKnowledge: 10,
      answerCorrectness: 10,
      problemSolving: 10,
      answerRelevance: 10,
      answerCompleteness: 10,
      communicationClarity: 50,
    };
    const rescored = recalculatePerformanceScore(
      { questionEvaluations: evals, performanceScore: undefined },
      commsHeavyWeights
    );
    expect(rescored.overallScore).toBe(80);
    expect(rescored.weightsUsed).toEqual(commsHeavyWeights);

    expect(() =>
      recalculatePerformanceScore(
        { questionEvaluations: evals, performanceScore: undefined },
        { ...commsHeavyWeights, communicationClarity: 30 }
      )
    ).toThrow(/100%/);

    expect(() =>
      recalculatePerformanceScore(
        { questionEvaluations: [], performanceScore: undefined },
        commsHeavyWeights
      )
    ).toThrow(/completed/i);
  });

  it('builds a candidate-safe coaching view that omits HR notes, emails, reviewer identities, and numeric scores', async () => {
    const { buildCandidateCoachingSummary } = await import('../server/interviewIntelligence.ts');
    const base: InterviewRecordingRecord = {
      id: 'rec_coach_01',
      organisationId: 'org_1',
      candidateId: 'cand_9',
      candidateName: 'Meera Nair',
      candidateEmail: 'meera.secret@example.com',
      jobTitle: 'Staff Platform Engineer',
      interviewType: 'System Design Interview',
      consentGranted: true,
      consentGrantedAt: '2026-12-28T10:00:00.000Z',
      recordingFormat: 'mp4',
      storageAvailable: true,
      fileSizeBytes: 1_200_000,
      videoDurationSec: 300,
      chunkCount: 8,
      expectedChunks: 8,
      mimeTypeReceived: 'video/webm',
      recordingStartTime: '2026-12-28T10:00:00.000Z',
      uploadStatus: 'completed',
      processingStatus: 'completed',
      transcriptionStatus: 'completed',
      aiAnalysisStatus: 'pending',
      completionStatus: 'analysis_pending',
      questions: [],
      questionEvaluations: [],
      timelineEvents: [],
      processingJobs: createInitialProcessingStages(),
      hrReview: {
        reviewerUserId: 'usr_hr_secret',
        reviewerName: 'Secret Reviewer Name',
        decision: 'reject_documented',
        notes: 'CONFIDENTIAL HR REJECTION NOTE',
        reviewedAt: '2026-12-28T12:00:00.000Z',
      },
      accessLogs: [],
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T12:00:00.000Z',
    };

    const processingView = buildCandidateCoachingSummary(base);
    expect(processingView.status).toBe('processing');

    const failedView = buildCandidateCoachingSummary({ ...base, aiAnalysisStatus: 'failed' });
    expect(failedView.status).toBe('unavailable');

    const readyView = buildCandidateCoachingSummary({
      ...base,
      aiAnalysisStatus: 'completed',
      questionEvaluations: [
        {
          questionNumber: 1,
          category: 'Scalability',
          difficulty: 'senior',
          originalQuestion: 'How do you shard time-series data?',
          expectedCriteria: ['Partition key'],
          candidateTranscript: 'Shard by tenant and time bucket.',
          startSec: 5,
          endSec: 55,
          scores: {
            relevance: 92,
            correctness: 88,
            understanding: 85,
            completeness: 78,
            problemSolving: 87,
            practical: 90,
            communication: 84,
          },
          totalScore: 86,
          feedback: 'Strong partitioning approach.',
          strengths: ['Hot-partition mitigation'],
          missingConcepts: ['Retention policy'],
          suggestedAnswer: 'Add TTL compaction.',
          improvementSuggestions: ['Discuss automated retention tiers'],
        },
      ],
      performanceScore: {
        overallScore: 86,
        technicalScore: 88,
        correctnessScore: 88,
        problemSolvingScore: 87,
        relevanceScore: 92,
        completenessScore: 78,
        communicationScore: 84,
        weightsUsed: DEFAULT_SCORING_WEIGHTS,
        executiveSummary: 'Strong design skills.',
        strengths: ['Clear partitioning strategy'],
        weaknesses: ['Elaborate on archival cost'],
        evidenceNote: 'Content-only.',
        evaluatedAt: '2026-12-28T11:00:00.000Z',
      },
    });
    expect(readyView.status).toBe('ready');
    expect(readyView.questionTips).toHaveLength(1);
    const serialized = JSON.stringify(readyView);
    expect(serialized).not.toContain('meera.secret@example.com');
    expect(serialized).not.toContain('Secret Reviewer Name');
    expect(serialized).not.toContain('CONFIDENTIAL HR REJECTION NOTE');
    expect(serialized).not.toContain('reject_documented');
    expect(serialized).not.toContain('overallScore');
    expect(serialized).not.toContain('86');
  });

  it('signs and verifies expiring client review tokens and rejects tampering, expiry, and playback tokens', async () => {
    const { vi } = await import('vitest');
    const { signClientReviewToken, verifyClientReviewToken } = await import('../server/mediaStorage.ts');
    const signed = signClientReviewToken({ linkId: 'crl_test_123', ttlHours: 24 });
    expect(new Date(signed.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(verifyClientReviewToken(signed.token)).toEqual({ valid: true, linkId: 'crl_test_123' });

    // Tampered signature rejected
    const [payload, sig] = signed.token.split('.');
    const flipped = sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A');
    expect(verifyClientReviewToken(`${payload}.${flipped}`).valid).toBe(false);

    // Expired token rejected after advancing past TTL (clamped minimum is 1h)
    const shortLived = signClientReviewToken({ linkId: 'crl_test_123', ttlHours: 1 });
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(shortLived.expiresAt).getTime() + 1000);
      expect(verifyClientReviewToken(shortLived.token).valid).toBe(false);
    } finally {
      vi.useRealTimers();
    }

    // Wrong token kind (playback token) rejected
    const playback = signPlaybackToken({ recordingId: 'rec_12345', userId: 'usr_1', mode: 'play' });
    expect(verifyClientReviewToken(playback.token).valid).toBe(false);
  });
});

