import type {
  CandidatePerformanceBreakdown,
  ProcessingJobStage,
  QuestionEvaluationItem,
  RecordingQuestionPrompt,
  ScoringWeightsConfig,
} from '../shared/types.ts';

export const DEFAULT_SCORING_WEIGHTS: ScoringWeightsConfig = {
  technicalKnowledge: 30,
  answerCorrectness: 25,
  problemSolving: 15,
  answerRelevance: 10,
  answerCompleteness: 10,
  communicationClarity: 10,
};

export function validateScoringWeights(w: ScoringWeightsConfig): { valid: boolean; total: number } {
  const total =
    w.technicalKnowledge +
    w.answerCorrectness +
    w.problemSolving +
    w.answerRelevance +
    w.answerCompleteness +
    w.communicationClarity;
  return { valid: Math.abs(total - 100) < 0.01, total };
}

export function createInitialProcessingStages(): ProcessingJobStage[] {
  const now = new Date().toISOString();
  return [
    { stage: 'finalize_recording', label: 'Finalize Recording Buffer', status: 'pending', detail: 'Waiting for interview end', attempts: 0, updatedAt: now },
    { stage: 'verify_integrity', label: 'Verify Upload Checksum', status: 'pending', detail: 'Pending buffer lock', attempts: 0, updatedAt: now },
    { stage: 'transcode_mp4', label: 'Transcode to H.264/AAC MP4', status: 'pending', detail: 'FFmpeg transcoding queued', attempts: 0, updatedAt: now },
    { stage: 'store_securely', label: 'Store in Access-Controlled Vault', status: 'pending', detail: 'Pending MP4 output', attempts: 0, updatedAt: now },
    { stage: 'extract_audio', label: 'Extract 16kHz Audio Track', status: 'pending', detail: 'Pending MP4 output', attempts: 0, updatedAt: now },
    { stage: 'transcribe_audio', label: 'Transcribe Speech to Text', status: 'pending', detail: 'Gemini transcription queued', attempts: 0, updatedAt: now },
    { stage: 'segment_qa', label: 'Segment Questions & Answers', status: 'pending', detail: 'Pending transcript', attempts: 0, updatedAt: now },
    { stage: 'evaluate_answers', label: 'Semantic Question-Wise Evaluation', status: 'pending', detail: 'Pending transcript segments', attempts: 0, updatedAt: now },
    { stage: 'compute_scores', label: 'Compute Weighted Performance Score', status: 'pending', detail: 'Pending rubric scores', attempts: 0, updatedAt: now },
    { stage: 'generate_summary', label: 'Generate Strengths & HR Report', status: 'pending', detail: 'Pending final synthesis', attempts: 0, updatedAt: now },
  ];
}

export function computeWeightedPerformanceScore(
  evaluations: QuestionEvaluationItem[],
  weights: ScoringWeightsConfig,
  summary: { executiveSummary: string; strengths: string[]; weaknesses: string[] }
): CandidatePerformanceBreakdown {
  if (evaluations.length === 0) {
    throw new Error('Cannot compute performance score without evaluated answers.');
  }
  const avg = (fn: (q: QuestionEvaluationItem) => number) =>
    Math.round(evaluations.reduce((acc, q) => acc + fn(q), 0) / evaluations.length);

  const technicalScore = avg((q) => Math.round((q.scores.understanding + q.scores.practical) / 2));
  const correctnessScore = avg((q) => q.scores.correctness);
  const problemSolvingScore = avg((q) => q.scores.problemSolving);
  const relevanceScore = avg((q) => q.scores.relevance);
  const completenessScore = avg((q) => q.scores.completeness);
  const communicationScore = avg((q) => q.scores.communication);

  const overallScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (technicalScore * weights.technicalKnowledge +
          correctnessScore * weights.answerCorrectness +
          problemSolvingScore * weights.problemSolving +
          relevanceScore * weights.answerRelevance +
          completenessScore * weights.answerCompleteness +
          communicationScore * weights.communicationClarity) /
          100
      )
    )
  );

  return {
    overallScore,
    technicalScore,
    correctnessScore,
    problemSolvingScore,
    relevanceScore,
    completenessScore,
    communicationScore,
    weightsUsed: { ...weights },
    executiveSummary: summary.executiveSummary,
    strengths: summary.strengths,
    weaknesses: summary.weaknesses,
    evidenceNote: `Weighted across ${evaluations.length} question evaluation(s). Derived strictly from answer content and transcript evidence — zero facial expression, emotion, accent, or eye-contact scoring.`,
    evaluatedAt: new Date().toISOString(),
  };
}

export function buildDefaultInterviewQuestions(jobTitle: string): RecordingQuestionPrompt[] {
  return [
    {
      questionNumber: 1,
      category: 'Role Architecture',
      difficulty: 'standard',
      question: `Walk us through a production system you built relevant to the ${jobTitle} role. What key technical trade-offs did you make?`,
      expectedCriteria: ['Clear system context', 'Specific trade-offs & rationale', 'Measurable outcome or scale'],
      startSec: 0,
    },
    {
      questionNumber: 2,
      category: 'Problem Solving',
      difficulty: 'senior',
      question: 'Describe a difficult production bug, latency bottleneck, or reliability incident you diagnosed. How did you isolate the root cause and prevent recurrence?',
      expectedCriteria: ['Systematic debugging steps', 'Root cause accuracy', 'Preventive engineering controls'],
      startSec: 0,
    },
    {
      questionNumber: 3,
      category: 'Technical Depth',
      difficulty: 'senior',
      question: 'How would you design this role’s core service to handle a 10x traffic spike while preserving data correctness, security, and observability?',
      expectedCriteria: ['Scalability & caching/queueing', 'Data consistency & security controls', 'Monitoring/SLOs'],
      startSec: 0,
    },
    {
      questionNumber: 4,
      category: 'Delivery & Collaboration',
      difficulty: 'standard',
      question: 'Share an example where you aligned competing stakeholder requirements or mentored a teammate through a complex technical decision.',
      expectedCriteria: ['Structured communication', 'Practical collaboration', 'Clear impact'],
      startSec: 0,
    },
  ];
}

/**
 * Deterministically re-scores an already-evaluated interview recording using updated rubric weights.
 * Preserves existing qualitative summary/strengths/weaknesses without inventing new scores.
 */
export function recalculatePerformanceScore(
  rec: Pick<
    import('../shared/types.ts').InterviewRecordingRecord,
    'questionEvaluations' | 'performanceScore'
  >,
  weights: ScoringWeightsConfig
): CandidatePerformanceBreakdown {
  const check = validateScoringWeights(weights);
  if (!check.valid) {
    throw new Error(`Scoring weights must sum to 100% (currently ${check.total}%).`);
  }
  if (!rec.questionEvaluations || rec.questionEvaluations.length === 0) {
    throw new Error('Cannot re-score a recording before question evaluations are completed.');
  }
  return computeWeightedPerformanceScore(rec.questionEvaluations, weights, {
    executiveSummary:
      rec.performanceScore?.executiveSummary ||
      'Re-evaluated deterministically using updated rubric weights.',
    strengths: rec.performanceScore?.strengths || [],
    weaknesses: rec.performanceScore?.weaknesses || [],
  });
}

/**
 * Builds a supportive, candidate-safe coaching view that strictly omits internal HR notes,
 * raw rubric weights, reviewer identities, numeric hiring scores, and rejection internals.
 */
export function buildCandidateCoachingSummary(
  rec: import('../shared/types.ts').InterviewRecordingRecord
): import('../shared/types.ts').CandidateCoachingSummary {
  const fairnessNote =
    'Feedback is generated strictly from your spoken and written answer content — never facial expressions, emotion, accent, or eye contact.';

  if (rec.aiAnalysisStatus !== 'completed' || rec.questionEvaluations.length === 0) {
    return {
      recordingId: rec.id,
      jobTitle: rec.jobTitle,
      interviewType: rec.interviewType,
      status: rec.aiAnalysisStatus === 'failed' ? 'unavailable' : 'processing',
      summaryMessage:
        rec.aiAnalysisStatus === 'failed'
          ? 'Detailed coaching tips could not be generated for this session. Your recording remains safely stored for human review.'
          : 'Your interview is currently being processed. Coaching tips will appear here once review completes.',
      strengths: [],
      growthAreas: [],
      questionTips: [],
      fairnessNote,
    };
  }

  return {
    recordingId: rec.id,
    jobTitle: rec.jobTitle,
    interviewType: rec.interviewType,
    status: 'ready',
    summaryMessage:
      rec.language && rec.language !== 'English'
        ? `Here is constructive coaching feedback based on your ${rec.language} interview responses to help you prepare for future technical rounds.`
        : 'Here is constructive coaching feedback based on your responses to help you prepare for future technical rounds.',
    strengths: rec.performanceScore?.strengths || [],
    growthAreas: rec.performanceScore?.weaknesses || [],
    questionTips: rec.questionEvaluations.map((q) => ({
      questionNumber: q.questionNumber,
      category: q.category,
      question: q.originalQuestion,
      strengthHighlights: q.strengths,
      coachingTips:
        q.improvementSuggestions.length > 0
          ? q.improvementSuggestions
          : q.missingConcepts.map((c) => `Consider covering: ${c}`),
    })),
    fairnessNote,
  };
}

