import fs from 'node:fs';
import { ZipArchive } from 'archiver';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type {
  InterviewRecordingRecord,
  NotificationItem,
  Permission,
  PortalType,
  PublicUser,
  RecordingAccessLogItem,
  ScoringWeightsConfig,
  TranscriptSegmentItem,
} from '../shared/types.ts';
import type { RecruitmentRepository } from './repositories/store.ts';
import {
  appendRecordingChunk,
  deleteRecordingArtifacts,
  extractAudioToBase64,
  getFinalMp4Path,
  getRawChunkFilePath,
  hashPasscode,
  isFfmpegAvailable,
  probeMediaMetadata,
  sanitizeRecordingId,
  signClientReviewToken,
  signPlaybackToken,
  transcodeToMp4,
  verifyClientReviewToken,
  verifyPasscode,
  verifyPlaybackToken,
} from './mediaStorage.ts';
import {
  buildCandidateCoachingSummary,
  buildDefaultInterviewQuestions,
  computeWeightedPerformanceScore,
  createInitialProcessingStages,
  recalculatePerformanceScore,
  validateScoringWeights,
} from './interviewIntelligence.ts';
import {
  evaluateRecordedInterviewWithGemini,
  generateInterviewFollowUpWithGemini,
  generateTailoredInterviewQuestionsWithGemini,
  transcribeInterviewAudioWithGemini,
} from './gemini.ts';
import {
  buildComparisonCsv,
  buildSafeReportFilename,
  generateInterviewReportPdf,
  type ReportExportMode,
} from './interviewReportPdf.ts';
import { realtimeHub } from './realtime.ts';

interface RecordingRouterDeps {
  repo: RecruitmentRepository;
  requireAuth: RequestHandler;
  requirePortal: (...portals: PortalType[]) => RequestHandler;
  requirePermission: (perm: Permission) => RequestHandler;
  addAudit: (
    actor: { id: string; name: string; portal: PortalType | 'system' },
    action: string,
    entityType: string,
    entityId: string,
    reason: string,
    metadata?: Record<string, string | number | boolean>
  ) => void;
}

const MAX_CHUNK_BYTES = 12 * 1024 * 1024; // 12MB per chunk

export function createRecordingRouter(deps: RecordingRouterDeps): Router {
  const { repo, requireAuth, requirePortal, requirePermission, addAudit } = deps;
  const router = Router();
  const requireConsultancy = requirePortal('admin', 'hr');
  const getAuthedUser = (req: unknown): PublicUser => (req as { user: PublicUser }).user;

  const logAccess = (
    rec: InterviewRecordingRecord,
    actor: { id: string; name: string },
    action: RecordingAccessLogItem['action'],
    reason: string
  ) => {
    rec.accessLogs.unshift({
      id: `ral_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      actorUserId: actor.id,
      actorName: actor.name,
      action,
      reason,
      accessedAt: new Date().toISOString(),
    });
    if (rec.accessLogs.length > 100) rec.accessLogs.length = 100;
  };

  const setStage = (
    rec: InterviewRecordingRecord,
    stageName: InterviewRecordingRecord['processingJobs'][number]['stage'],
    status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped',
    detail: string
  ) => {
    const stage = rec.processingJobs.find((j) => j.stage === stageName);
    if (!stage) return;
    if (status === 'running') stage.attempts += 1;
    stage.status = status;
    stage.detail = detail;
    stage.updatedAt = new Date().toISOString();
    rec.updatedAt = stage.updatedAt;
  };

  const pushTimeline = (
    rec: InterviewRecordingRecord,
    eventType: string,
    label: string,
    timestampSec: number
  ) => {
    rec.timelineEvents.push({
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      eventType,
      label,
      timestampSec: Math.max(0, Math.round(timestampSec * 10) / 10),
      occurredAt: new Date().toISOString(),
    });
  };

  /** Dispatches real-time persistent notifications across HR, Admin, and Candidate portals. */
  const pushPortalNotification = (opts: {
    userId: string;
    portal: PortalType;
    category: NotificationItem['category'];
    title: string;
    message: string;
  }) => {
    const notification: NotificationItem = {
      id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      userId: opts.userId,
      portal: opts.portal,
      category: opts.category,
      title: opts.title.slice(0, 140),
      message: opts.message.slice(0, 600),
      read: false,
      createdAt: new Date().toISOString(),
    };
    repo.notifications.unshift(notification);
    if (repo.notifications.length > 500) repo.notifications.length = 500;
    realtimeHub.sendToUser(opts.userId, 'notification:created', { notification });
    return notification;
  };

  const notifyConsultancyPortals = (title: string, message: string) => {
    const recipients = repo.users.filter(
      (u) => (u.portal === 'hr' || u.portal === 'admin') && u.status === 'active'
    );
    recipients.forEach((u) => {
      pushPortalNotification({
        userId: u.id,
        portal: u.portal,
        category: 'interview',
        title,
        message,
      });
    });
    return recipients.length;
  };

  const dispatchOptionalEmailWebhook = async (payload: {
    event: string;
    recordingId: string;
    subject: string;
    summary: string;
  }): Promise<{ externalEmailSent: boolean; channelNote: string }> => {
    const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
    if (!webhookUrl) {
      return {
        externalEmailSent: false,
        channelNote: 'In-app HR & Admin notifications sent (set EMAIL_WEBHOOK_URL to also dispatch external email).',
      };
    }
    try {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, sentAt: new Date().toISOString() }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        return {
          externalEmailSent: false,
          channelNote: `In-app notifications sent; external email webhook returned HTTP ${resp.status}.`,
        };
      }
      return {
        externalEmailSent: true,
        channelNote: 'In-app notifications sent and external email webhook accepted delivery.',
      };
    } catch {
      return {
        externalEmailSent: false,
        channelNote: 'In-app notifications sent; external email webhook could not be reached.',
      };
    }
  };

  /**
   * Asynchronous 10-stage MP4 processing, transcription & semantic evaluation pipeline.
   * Preserves the finalized MP4 recording even if transcription or AI evaluation fails.
   */
  const runProcessingPipeline = async (recordingId: string) => {
    const rec = repo.interviewRecordings.find((r) => r.id === recordingId);
    if (!rec) return;

    rec.processingStatus = 'running';
    rec.completionStatus = 'analysis_pending';
    rec.lastError = undefined;
    const mp4Path = getFinalMp4Path(rec.id);

    try {
      // STEP 1 & 2: Finalize & verify raw chunk upload
      setStage(rec, 'finalize_recording', 'completed', `Received ${rec.chunkCount} chunk(s), ${rec.fileSizeBytes} raw bytes.`);
      setStage(rec, 'verify_integrity', 'running', 'Checking buffer size & FFmpeg availability...');

      const rawPath = getRawChunkFilePath(rec.id);
      const alreadyMp4 = fs.existsSync(mp4Path) && fs.statSync(mp4Path).size > 512;
      if (!alreadyMp4 && (!fs.existsSync(rawPath) || fs.statSync(rawPath).size < 256)) {
        setStage(rec, 'verify_integrity', 'failed', 'Insufficient video/audio data uploaded.');
        rec.processingStatus = 'failed';
        rec.completionStatus = 'recording_failed';
        rec.lastError = 'No valid recorded video data was received.';
        return;
      }

      const ffmpegOk = await isFfmpegAvailable();
      if (!ffmpegOk) {
        setStage(rec, 'verify_integrity', 'failed', 'FFmpeg binary not installed on server.');
        rec.processingStatus = 'failed';
        rec.completionStatus = 'recording_failed';
        rec.lastError = 'FFmpeg transcoding service is unavailable on this host.';
        return;
      }
      setStage(rec, 'verify_integrity', 'completed', 'Upload buffer and FFmpeg verified.');

      // STEP 3 & 4: Real H.264/AAC MP4 transcoding & ffprobe verification (skipped if already transcoded on retry)
      if (!alreadyMp4) {
        setStage(rec, 'transcode_mp4', 'running', 'Transcoding browser media to fast-start H.264/AAC MP4...');
        const transcoded = await transcodeToMp4(rec.id);
        rec.recordingFormat = 'mp4';
        rec.fileSizeBytes = transcoded.fileSizeBytes;
        rec.sha256Checksum = transcoded.sha256;
        rec.storageAvailable = true;
        rec.uploadStatus = 'completed';
        setStage(rec, 'transcode_mp4', 'completed', `MP4 created (${Math.round(transcoded.fileSizeBytes / 1024)} KB, SHA-256 verified).`);
      } else {
        setStage(rec, 'transcode_mp4', 'completed', 'Existing verified MP4 retained for retry.');
      }

      setStage(rec, 'store_securely', 'running', 'Validating MP4 container metadata via ffprobe...');
      const probed = await probeMediaMetadata(mp4Path);
      rec.videoDurationSec = probed.durationSec;
      rec.videoMetadata = probed.video;
      rec.audioMetadata = probed.audio;
      setStage(rec, 'store_securely', 'completed', `Verified ${probed.video.videoCodec || 'video'} (${probed.video.width}x${probed.video.height}, ${probed.durationSec}s) + ${probed.audio.available ? probed.audio.audioCodec : 'no audio'}.`);
      pushTimeline(rec, 'mp4_finalized', 'Finalized & verified H.264/AAC MP4 stored securely', probed.durationSec);
      rec.processingStatus = 'completed';
    } catch (err) {
      setStage(rec, 'transcode_mp4', 'failed', (err as Error).message);
      rec.processingStatus = 'failed';
      rec.completionStatus = 'recording_failed';
      rec.lastError = `MP4 processing failed: ${(err as Error).message}`;
      return;
    }

    // STEP 5 & 6: Audio extraction + Gemini 3.5 Transcribe (never loses MP4 if this fails!)
    let transcriptText = '';
    try {
      rec.transcriptionStatus = 'running';
      rec.completionStatus = 'transcription_pending';
      setStage(rec, 'extract_audio', 'running', 'Extracting 16kHz mono MP3 audio track...');
      if (!rec.audioMetadata?.available) {
        throw new Error('Recording contains no audio track to transcribe.');
      }
      const extracted = await extractAudioToBase64(rec.id);
      setStage(rec, 'extract_audio', 'completed', 'Audio track extracted.');

      setStage(rec, 'transcribe_audio', 'running', `Transcribing speech (${rec.language || 'English'}) with Gemini 3.5 Transcribe...`);
      const tRes = await transcribeInterviewAudioWithGemini({
        audioBase64: extracted.base64,
        mimeType: extracted.mimeType,
        language: rec.language || 'English',
      });
      transcriptText = tRes.transcript;

      // Build synchronized Q&A segments anchored to real question timestamps
      const segments: TranscriptSegmentItem[] = [];
      rec.questions.forEach((q, idx) => {
        const start = q.startSec;
        const end = q.endSec ?? (idx < rec.questions.length - 1 ? rec.questions[idx + 1].startSec : rec.videoDurationSec);
        segments.push({
          id: `seg_q_${q.questionNumber}`,
          speaker: 'interviewer',
          questionNumber: q.questionNumber,
          startSec: start,
          endSec: Math.min(end, start + 1),
          text: `Q${q.questionNumber}: ${q.question}`,
        });
      });
      segments.push({
        id: `seg_cand_full`,
        speaker: 'candidate',
        startSec: 0,
        endSec: rec.videoDurationSec,
        text: transcriptText,
        uncertain: tRes.uncertain,
      });

      rec.transcript = {
        language: rec.language || 'English',
        originalTranscript: transcriptText,
        confidenceLabel: tRes.uncertain ? 'uncertain' : 'high',
        segments: segments.sort((a, b) => a.startSec - b.startSec),
      };
      if (rec.audioMetadata) {
        rec.audioMetadata.transcriptionQualityLabel = tRes.uncertain ? 'uncertain' : 'high';
      }
      rec.transcriptionStatus = 'completed';
      setStage(rec, 'transcribe_audio', 'completed', tRes.uncertain ? 'Transcript saved (flagged uncertain segments).' : 'Verbatim transcript completed.');
      setStage(rec, 'segment_qa', 'completed', `Aligned ${rec.questions.length} question timestamp marker(s).`);
      pushTimeline(rec, 'transcription_completed', `Audio transcription completed (${rec.language || 'English'})`, rec.videoDurationSec);
    } catch (err) {
      rec.transcriptionStatus = 'failed';
      rec.aiAnalysisStatus = 'failed';
      rec.lastError = `Transcription error (MP4 recording safely preserved): ${(err as Error).message}`;
      setStage(rec, 'transcribe_audio', 'failed', (err as Error).message);
      if (rec.audioMetadata) rec.audioMetadata.transcriptionQualityLabel = 'failed';
      rec.completionStatus = 'completed'; // Recording IS complete even if AI transcription failed!
      return;
    }

    // STEP 8–13: Semantic question-wise evaluation & weighted score calculation
    try {
      rec.aiAnalysisStatus = 'running';
      rec.completionStatus = 'analysis_pending';
      setStage(rec, 'evaluate_answers', 'running', 'Evaluating answers semantically across 7 rubric dimensions...');

      const combinedTranscript = [
        `[Interview Language: ${rec.language || 'English'}]`,
        transcriptText,
        ...rec.questions
          .filter((q) => q.candidateTypedNotes?.trim())
          .map((q) => `[Typed note for Q${q.questionNumber}]: ${q.candidateTypedNotes}`),
        rec.codeSubmission?.code?.trim()
          ? `[Embedded Code Challenge Submission — ${rec.codeSubmission.language}]\nPrompt: ${rec.codeSubmission.prompt}\n\`\`\`${rec.codeSubmission.language}\n${rec.codeSubmission.code}\n\`\`\``
          : '',
      ].filter(Boolean).join('\n\n');

      const aiEval = await evaluateRecordedInterviewWithGemini({
        jobTitle: rec.jobTitle,
        interviewType: rec.interviewType,
        questions: rec.questions,
        fullTranscript: combinedTranscript,
      });
      rec.questionEvaluations = aiEval.questionEvaluations;
      setStage(rec, 'evaluate_answers', 'completed', `Evaluated ${aiEval.questionEvaluations.length} question(s).`);

      setStage(rec, 'compute_scores', 'running', 'Applying configurable weighted scoring formula...');
      rec.performanceScore = computeWeightedPerformanceScore(
        aiEval.questionEvaluations,
        repo.interviewScoringWeights,
        {
          executiveSummary: aiEval.executiveSummary,
          strengths: aiEval.strengths,
          weaknesses: aiEval.weaknesses,
        }
      );
      setStage(rec, 'compute_scores', 'completed', `Overall weighted score: ${rec.performanceScore.overallScore}/100.`);
      setStage(rec, 'generate_summary', 'completed', 'Evidence-based strengths & HR report ready.');

      rec.aiAnalysisStatus = 'completed';
      rec.completionStatus = 'analysis_completed';
      pushTimeline(rec, 'analysis_completed', `AI Evaluation completed (${rec.performanceScore.overallScore}/100)`, rec.videoDurationSec);

      // Notify HR portal live!
      realtimeHub.recordActivity({
        type: 'interview_scheduled',
        actorName: rec.candidateName,
        actorPortal: 'candidate',
        summary: `MP4 interview recording & AI evaluation ready for ${rec.candidateName} (${rec.jobTitle}) — ${rec.performanceScore.overallScore}/100`,
        entityId: rec.id,
      });
      realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { recordingId: rec.id });
      realtimeHub.broadcastToPortal('admin', 'pipeline:updated', { recordingId: rec.id });
      notifyConsultancyPortals(
        'Interview Report Ready',
        `AI evaluation completed for ${rec.candidateName} (${rec.jobTitle}) — ${rec.performanceScore.overallScore}/100. Review MP4 & PDF in Interview Intelligence.`
      );
      const candUser = repo.users.find(
        (u) => u.portal === 'candidate' && u.email.toLowerCase() === rec.candidateEmail.toLowerCase()
      );
      if (candUser) {
        pushPortalNotification({
          userId: candUser.id,
          portal: 'candidate',
          category: 'interview',
          title: 'Recorded Interview Processed',
          message: `Your recorded interview for ${rec.jobTitle} has been processed and shared with the recruiting team for human review.`,
        });
      }
      void dispatchOptionalEmailWebhook({
        event: 'interview.analysis_completed',
        recordingId: rec.id,
        subject: `Interview Intelligence Ready: ${rec.candidateName} (${rec.jobTitle})`,
        summary: `Weighted Score: ${rec.performanceScore.overallScore}/100. Report ready for HR review.`,
      });
    } catch (err) {
      rec.aiAnalysisStatus = 'failed';
      rec.performanceScore = undefined; // Never show partial/fake score when evaluation fails!
      rec.lastError = `AI evaluation failed (MP4 & transcript safely preserved): ${(err as Error).message}`;
      setStage(rec, 'evaluate_answers', 'failed', (err as Error).message);
      rec.completionStatus = 'completed';
    }
  };

  // -------------------------------------------------------------------------
  // CANDIDATE ENDPOINTS (strict ownership + explicit consent gate)
  // -------------------------------------------------------------------------
  router.post('/start', requireAuth, requirePortal('candidate'), async (req, res) => {
    const user = getAuthedUser(req);
    const schema = z.object({
      recordingConsent: z.literal(true),
      jobTitle: z.string().min(2).max(160).default('Senior Full-Stack Engineer'),
      jobRequirementId: z.string().optional(),
      clientName: z.string().optional(),
      interviewType: z.string().min(2).max(80).default('Technical AI Interview'),
      language: z.string().min(2).max(40).default('English'),
      mimeType: z.string().max(80).default('video/webm'),
      useTailoredQuestions: z.boolean().optional(),
      jobDescription: z.string().max(3000).optional(),
      requiredSkills: z.array(z.string().max(60)).max(15).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Explicit candidate consent is required before starting video/audio recording.' });
      return;
    }

    let questions = buildDefaultInterviewQuestions(parsed.data.jobTitle);
    let questionSource = 'standard';
    if (parsed.data.useTailoredQuestions) {
      try {
        questions = await generateTailoredInterviewQuestionsWithGemini({
          jobTitle: parsed.data.jobTitle,
          interviewType: parsed.data.interviewType,
          jobDescription: parsed.data.jobDescription,
          requiredSkills: parsed.data.requiredSkills,
          count: 4,
        });
        questionSource = 'ai_tailored';
      } catch {
        // Fallback gracefully to structured standard role questions
        questionSource = 'standard_fallback';
      }
    }

    const cand = repo.candidates.find((c) => c.email.toLowerCase() === user.email.toLowerCase());
    const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = new Date().toISOString();
    const record: InterviewRecordingRecord = {
      id,
      organisationId: repo.organisation.id,
      candidateId: cand?.id || user.id,
      candidateName: user.name,
      candidateEmail: user.email,
      jobRequirementId: parsed.data.jobRequirementId,
      jobTitle: parsed.data.jobTitle,
      clientName: parsed.data.clientName,
      interviewType: parsed.data.interviewType,
      language: parsed.data.language || 'English',
      consentGranted: true,
      consentGrantedAt: now,
      recordingFormat: 'webm',
      storageAvailable: false,
      fileSizeBytes: 0,
      videoDurationSec: 0,
      chunkCount: 0,
      expectedChunks: 0,
      mimeTypeReceived: parsed.data.mimeType,
      recordingStartTime: now,
      uploadStatus: 'recording',
      processingStatus: 'pending',
      transcriptionStatus: 'pending',
      aiAnalysisStatus: 'pending',
      completionStatus: 'in_progress',
      questions,
      questionEvaluations: [],
      bookmarks: [],
      timelineEvents: [
        { id: `evt_consent_${Date.now()}`, eventType: 'consent_recorded', label: 'Candidate granted explicit video/audio recording consent', timestampSec: 0, occurredAt: now },
        { id: `evt_start_${Date.now()}`, eventType: 'recording_started', label: `Interview started in ${parsed.data.language || 'English'} (${questionSource === 'ai_tailored' ? 'AI-tailored questions' : 'standard structured questions'})`, timestampSec: 0, occurredAt: now },
      ],
      processingJobs: createInitialProcessingStages(),
      accessLogs: [],
      createdAt: now,
      updatedAt: now,
    };

    repo.interviewRecordings.unshift(record);
    addAudit({ id: user.id, name: user.name, portal: 'candidate' }, 'interview_recording.started', 'InterviewRecording', id, `Candidate consented & began recorded interview for ${record.jobTitle} (${questionSource}, ${record.language})`);
    res.status(201).json({ recording: record, questionSource });
  });

  // Save embedded code challenge solution during a recorded interview session
  router.post('/:id/code-submission', requireAuth, requirePortal('candidate'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.candidateEmail.toLowerCase() !== user.email.toLowerCase()) {
      res.status(404).json({ error: 'Recording session not found.' });
      return;
    }
    const schema = z.object({
      language: z.enum(['typescript', 'python', 'javascript', 'sql']),
      prompt: z.string().min(4).max(1200),
      code: z.string().min(2).max(12000),
      timestampSec: z.number().min(0).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please write code before saving your challenge solution.' });
      return;
    }
    rec.codeSubmission = {
      language: parsed.data.language,
      prompt: parsed.data.prompt.trim(),
      code: parsed.data.code,
      submittedAt: new Date().toISOString(),
    };
    pushTimeline(rec, 'code_submitted', `Saved ${parsed.data.language} code challenge solution`, parsed.data.timestampSec ?? 0);
    rec.updatedAt = new Date().toISOString();
    res.json({ ok: true, codeSubmission: rec.codeSubmission });
  });

  // Live adaptive AI follow-up question during recorded interview (capped at 8 total prompts)
  router.post('/:id/follow-up', requireAuth, requirePortal('candidate'), async (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.candidateEmail.toLowerCase() !== user.email.toLowerCase()) {
      res.status(404).json({ error: 'Recording session not found.' });
      return;
    }
    if (rec.questions.length >= 8) {
      res.status(400).json({ error: 'Maximum follow-up question limit reached for this session.' });
      return;
    }
    const schema = z.object({
      questionNumber: z.number().int().min(1),
      candidateNotes: z.string().min(3).max(3000),
      timestampSec: z.number().min(0).default(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide brief answer notes so AI can tailor a relevant follow-up question.' });
      return;
    }
    const currentQ = rec.questions.find((q) => q.questionNumber === parsed.data.questionNumber);
    if (!currentQ) {
      res.status(404).json({ error: 'Question not found in session.' });
      return;
    }
    try {
      const followUp = await generateInterviewFollowUpWithGemini({
        jobTitle: rec.jobTitle,
        currentQuestion: currentQ.question,
        candidateNotes: parsed.data.candidateNotes,
        priorQuestions: rec.questions.map((q) => q.question),
        nextQuestionNumber: rec.questions.length + 1,
      });
      rec.questions.push(followUp);
      pushTimeline(rec, 'follow_up_generated', `Adaptive AI follow-up Q${followUp.questionNumber} generated`, parsed.data.timestampSec);
      rec.updatedAt = new Date().toISOString();
      res.status(201).json({ question: followUp, questions: rec.questions });
    } catch (err) {
      res.status(502).json({ error: `Unable to generate AI follow-up right now: ${(err as Error).message}` });
    }
  });

  router.post('/:id/chunk', requireAuth, requirePortal('candidate'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.candidateEmail.toLowerCase() !== user.email.toLowerCase()) {
      res.status(404).json({ error: 'Recording session not found.' });
      return;
    }
    const schema = z.object({
      chunkBase64: z.string().min(16),
      sequenceNumber: z.number().int().min(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid media chunk payload.' });
      return;
    }
    const buf = Buffer.from(parsed.data.chunkBase64, 'base64');
    if (buf.length === 0 || buf.length > MAX_CHUNK_BYTES) {
      res.status(413).json({ error: 'Chunk size exceeds allowed 12MB limit.' });
      return;
    }
    const totalBytes = appendRecordingChunk(rec.id, buf);
    rec.chunkCount += 1;
    rec.expectedChunks = Math.max(rec.expectedChunks, parsed.data.sequenceNumber + 1);
    rec.fileSizeBytes = totalBytes;
    rec.uploadStatus = 'uploading';
    rec.updatedAt = new Date().toISOString();
    res.json({ ok: true, chunkCount: rec.chunkCount, totalBytes });
  });

  router.post('/:id/question-event', requireAuth, requirePortal('candidate'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.candidateEmail.toLowerCase() !== user.email.toLowerCase()) {
      res.status(404).json({ error: 'Recording session not found.' });
      return;
    }
    const schema = z.object({
      questionNumber: z.number().int().min(1),
      action: z.enum(['start', 'end']),
      timestampSec: z.number().min(0),
      candidateTypedNotes: z.string().max(4000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid question marker payload.' });
      return;
    }
    const q = rec.questions.find((x) => x.questionNumber === parsed.data.questionNumber);
    if (q) {
      if (parsed.data.action === 'start') {
        q.startSec = Math.round(parsed.data.timestampSec * 10) / 10;
        pushTimeline(rec, 'question_presented', `Question ${q.questionNumber} presented (${q.category})`, q.startSec);
      } else {
        q.endSec = Math.round(parsed.data.timestampSec * 10) / 10;
        if (parsed.data.candidateTypedNotes !== undefined) {
          q.candidateTypedNotes = parsed.data.candidateTypedNotes;
        }
        q.answeredAt = new Date().toISOString();
        pushTimeline(rec, 'answer_submitted', `Answer ${q.questionNumber} submitted`, q.endSec);
      }
      rec.updatedAt = new Date().toISOString();
    }
    res.json({ ok: true });
  });

  router.post('/:id/finalize', requireAuth, requirePortal('candidate'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.candidateEmail.toLowerCase() !== user.email.toLowerCase()) {
      res.status(404).json({ error: 'Recording session not found.' });
      return;
    }
    const durationSec = Math.max(0, Number(req.body?.durationSec || 0));
    rec.recordingEndTime = new Date().toISOString();
    rec.videoDurationSec = Math.round(durationSec * 10) / 10;
    rec.uploadStatus = 'uploading';
    rec.completionStatus = 'analysis_pending';
    pushTimeline(rec, 'interview_ended', 'Interview session ended; MP4 transcoding & AI pipeline initiated', rec.videoDurationSec);

    // Kick off async background pipeline (non-blocking)
    void runProcessingPipeline(rec.id);
    res.status(202).json({ recording: rec });
  });

  router.get('/my-recordings', requireAuth, requirePortal('candidate'), (req, res) => {
    const user = getAuthedUser(req);
    const list = repo.interviewRecordings
      .filter((r) => r.candidateEmail.toLowerCase() === user.email.toLowerCase() && r.uploadStatus !== 'deleted')
      .map((r) => ({
        id: r.id,
        jobTitle: r.jobTitle,
        interviewType: r.interviewType,
        recordingFormat: r.recordingFormat,
        videoDurationSec: r.videoDurationSec,
        fileSizeBytes: r.fileSizeBytes,
        completionStatus: r.completionStatus,
        processingStatus: r.processingStatus,
        transcriptionStatus: r.transcriptionStatus,
        aiAnalysisStatus: r.aiAnalysisStatus,
        processingJobs: r.processingJobs,
        lastError: r.lastError,
        createdAt: r.createdAt,
      }));
    res.json({ recordings: list });
  });

  // Lightweight preflight latency ping for candidate camera/mic/network check
  router.get('/preflight', requireAuth, (_req, res) => {
    res.json({ ok: true, serverTime: new Date().toISOString() });
  });

  // Candidate-safe coaching feedback view (strips internal HR notes, raw scores, weights, and reviewer identities)
  router.get('/my-recordings/:id/coaching', requireAuth, requirePortal('candidate'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.candidateEmail.toLowerCase() !== user.email.toLowerCase() || rec.uploadStatus === 'deleted') {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    res.json({ coaching: buildCandidateCoachingSummary(rec) });
  });

  // Candidate data deletion request or Admin cleanup
  router.delete('/:id', requireAuth, (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    const isOwner = user.portal === 'candidate' && rec.candidateEmail.toLowerCase() === user.email.toLowerCase();
    const isAdmin = user.portal === 'admin';
    if (!isOwner && !isAdmin) {
      res.status(403).json({ error: 'Unauthorized to delete this recording.' });
      return;
    }
    deleteRecordingArtifacts(rec.id);
    rec.storageAvailable = false;
    rec.uploadStatus = 'deleted';
    logAccess(rec, user, 'deleted', 'Recording deleted under retention / privacy request');
    addAudit({ id: user.id, name: user.name, portal: user.portal }, 'interview_recording.deleted', 'InterviewRecording', rec.id, 'Secure MP4 artifact deleted');
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // HR & ADMIN INTELLIGENCE CENTER ENDPOINTS
  // -------------------------------------------------------------------------
  router.get('/hr/list', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (_req, res) => {
    const active = repo.interviewRecordings.filter((r) => r.uploadStatus !== 'deleted');
    const scored = active.filter((r) => r.performanceScore);
    res.json({
      kpis: {
        totalRecordings: active.length,
        mp4Ready: active.filter((r) => r.storageAvailable && r.recordingFormat === 'mp4').length,
        analysisCompleted: active.filter((r) => r.aiAnalysisStatus === 'completed').length,
        failedOrPending: active.filter((r) => r.processingStatus === 'failed' || r.transcriptionStatus === 'failed' || r.aiAnalysisStatus === 'failed').length,
        avgScore: scored.length ? Math.round(scored.reduce((a, b) => a + (b.performanceScore?.overallScore || 0), 0) / scored.length) : null,
      },
      weights: repo.interviewScoringWeights,
      recordings: active.map((r) => ({
        id: r.id,
        candidateId: r.candidateId,
        candidateName: r.candidateName,
        jobTitle: r.jobTitle,
        clientName: r.clientName,
        interviewType: r.interviewType,
        recordingFormat: r.recordingFormat,
        storageAvailable: r.storageAvailable,
        fileSizeBytes: r.fileSizeBytes,
        videoDurationSec: r.videoDurationSec,
        completionStatus: r.completionStatus,
        processingStatus: r.processingStatus,
        transcriptionStatus: r.transcriptionStatus,
        aiAnalysisStatus: r.aiAnalysisStatus,
        overallScore: r.performanceScore?.overallScore ?? null,
        hrDecision: r.hrReview?.decision ?? null,
        createdAt: r.createdAt,
      })),
    });
  });

  router.get('/hr/weights/config', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (_req, res) => {
    res.json({ weights: repo.interviewScoringWeights });
  });

  router.put('/hr/weights/config', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const schema = z.object({
      technicalKnowledge: z.number().min(0).max(100),
      answerCorrectness: z.number().min(0).max(100),
      problemSolving: z.number().min(0).max(100),
      answerRelevance: z.number().min(0).max(100),
      answerCompleteness: z.number().min(0).max(100),
      communicationClarity: z.number().min(0).max(100),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'All six evaluation weights must be numbers between 0 and 100.' });
      return;
    }
    const check = validateScoringWeights(parsed.data as ScoringWeightsConfig);
    if (!check.valid) {
      res.status(400).json({ error: `Evaluation weights must sum to 100% (currently ${check.total}%).` });
      return;
    }
    repo.interviewScoringWeights = parsed.data as ScoringWeightsConfig;
    res.json({ weights: repo.interviewScoringWeights });
  });

  router.get('/hr/:id', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: 'Interview recording not found.' });
      return;
    }
    res.json({ recording: rec });
  });

  router.get('/hr/:id/playback-token', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || !rec.storageAvailable) {
      res.status(404).json({ error: 'MP4 recording is not available for playback yet.' });
      return;
    }
    const mode = req.query.mode === 'download' ? 'download' : 'play';
    const signed = signPlaybackToken({ recordingId: rec.id, userId: user.id, mode });
    logAccess(rec, user, mode === 'download' ? 'downloaded' : 'play_token_issued', `Issued 15-min signed ${mode} URL`);
    res.json({
      url: `/api/recordings/stream/${encodeURIComponent(rec.id)}?token=${encodeURIComponent(signed.token)}${mode === 'download' ? '&download=1' : ''}`,
      expiresAt: signed.expiresAt,
    });
  });

  /**
   * Authorized export of comprehensive candidate interview performance report (or redacted client packet) as PDF.
   */
  router.get('/hr/:id/report.pdf', requireAuth, requireConsultancy, requirePermission('interviews:manage'), async (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.uploadStatus === 'deleted') {
      res.status(404).json({ error: 'Interview recording not found.' });
      return;
    }
    const mode: ReportExportMode = req.query.mode === 'client' ? 'client' : 'internal';
    try {
      const pdfBuffer = await generateInterviewReportPdf(rec, user.name, { mode });
      const filename = buildSafeReportFilename(rec, mode);
      logAccess(
        rec,
        user,
        'report_exported',
        mode === 'client'
          ? `Exported client-redacted PDF packet (${filename})`
          : `Exported internal PDF performance report (${filename})`
      );
      addAudit(
        { id: user.id, name: user.name, portal: user.portal },
        'interview_recording.report_exported',
        'InterviewRecording',
        rec.id,
        `Exported ${mode} PDF report for ${rec.candidateName}`
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', pdfBuffer.length);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(pdfBuffer);
    } catch (err) {
      res.status(500).json({ error: `Failed to generate PDF report: ${(err as Error).message}` });
    }
  });

  /**
   * Bulk ZIP export containing individual PDF reports plus a summary CSV comparison matrix.
   */
  router.post('/hr/export-zip', requireAuth, requireConsultancy, requirePermission('interviews:manage'), async (req, res) => {
    const user = getAuthedUser(req);
    const schema = z.object({
      recordingIds: z.array(z.string().min(4).max(80)).min(1).max(25),
      mode: z.enum(['internal', 'client']).default('internal'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select between 1 and 25 recordings to export as a ZIP bundle.' });
      return;
    }
    const mode: ReportExportMode = parsed.data.mode;
    const selected = repo.interviewRecordings.filter(
      (r) => parsed.data.recordingIds.includes(r.id) && r.uploadStatus !== 'deleted'
    );
    if (selected.length === 0) {
      res.status(404).json({ error: 'No matching active recordings found for export.' });
      return;
    }
    try {
      const pdfEntries = await Promise.all(
        selected.map(async (rec) => ({
          rec,
          filename: buildSafeReportFilename(rec, mode),
          buffer: await generateInterviewReportPdf(rec, user.name, { mode }),
        }))
      );
      const csv = buildComparisonCsv(selected, mode);
      const zipName = `nakshatara-${mode === 'client' ? 'client-packets' : 'interview-reports'}-${new Date().toISOString().slice(0, 10)}.zip`;

      selected.forEach((rec) => {
        logAccess(rec, user, 'report_exported', `Included in bulk ${mode} ZIP export (${zipName})`);
      });
      addAudit(
        { id: user.id, name: user.name, portal: user.portal },
        'interview_recording.bulk_zip_exported',
        'InterviewRecording',
        selected[0].id,
        `Exported ${selected.length} ${mode} report(s) in ${zipName}`
      );

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const archive = new ZipArchive({ zlib: { level: 6 } });
      archive.on('error', (err: Error) => {
        if (!res.headersSent) res.status(500).json({ error: err.message });
        else res.end();
      });
      archive.pipe(res);
      for (const entry of pdfEntries) {
        archive.append(entry.buffer, { name: entry.filename });
      }
      archive.append(csv, { name: 'candidate-comparison-summary.csv' });
      await archive.finalize();
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: `Failed to build ZIP bundle: ${(err as Error).message}` });
      }
    }
  });

  /**
   * Dispatch HR/Admin report notification and optional external email webhook.
   */
  router.post('/hr/:id/notify-hr', requireAuth, requireConsultancy, requirePermission('interviews:manage'), async (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.uploadStatus === 'deleted') {
      res.status(404).json({ error: 'Interview recording not found.' });
      return;
    }
    const scoreText = rec.performanceScore ? `Score: ${rec.performanceScore.overallScore}/100` : `Status: ${rec.aiAnalysisStatus}`;
    const count = notifyConsultancyPortals(
      'Interview Report Shared',
      `${user.name} shared ${rec.candidateName}'s interview report (${rec.jobTitle}) — ${scoreText}.`
    );
    const webhookRes = await dispatchOptionalEmailWebhook({
      event: 'interview.report_shared',
      recordingId: rec.id,
      subject: `NAKSHATARA Report: ${rec.candidateName} (${rec.jobTitle})`,
      summary: `${user.name} shared the interview report. ${scoreText}.`,
    });
    logAccess(rec, user, 'reviewed', `Sent HR notification to ${count} team member(s)`);
    res.json({
      ok: true,
      notifiedCount: count,
      externalEmailSent: webhookRes.externalEmailSent,
      channelNote: webhookRes.channelNote,
    });
  });

  /**
   * Short-lived HMAC-authorized MP4 video streaming with HTTP Range seeking support.
   */
  router.get('/stream/:id', (req, res) => {
    let safeId: string;
    try {
      safeId = sanitizeRecordingId(req.params.id);
    } catch {
      res.status(400).json({ error: 'Invalid recording ID.' });
      return;
    }
    const token = String(req.query.token || '');
    const check = verifyPlaybackToken(token, safeId);
    if (!check.valid) {
      res.status(403).json({ error: 'Authorized playback token is missing, invalid, or expired.' });
      return;
    }
    const mp4Path = getFinalMp4Path(safeId);
    if (!fs.existsSync(mp4Path)) {
      res.status(404).json({ error: 'MP4 file not found in secure storage.' });
      return;
    }

    const stat = fs.statSync(mp4Path);
    const total = stat.size;
    const isDownload = req.query.download === '1' && check.mode === 'download';

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, no-store');
    if (isDownload) {
      res.setHeader('Content-Disposition', `attachment; filename="nakshatara-${safeId}.mp4"`);
    }

    const range = req.headers.range;
    if (range) {
      const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
      const start = Math.max(0, parseInt(startStr, 10) || 0);
      const end = endStr ? Math.min(total - 1, parseInt(endStr, 10)) : total - 1;
      if (start >= total || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', end - start + 1);
      fs.createReadStream(mp4Path, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', total);
    fs.createReadStream(mp4Path).pipe(res);
  });

  router.post('/hr/:id/transcript', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || !rec.transcript) {
      res.status(404).json({ error: 'Transcript not available yet.' });
      return;
    }
    const schema = z.object({ correctedTranscript: z.string().min(1).max(30000) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide corrected transcript text.' });
      return;
    }
    rec.transcript.correctedTranscript = parsed.data.correctedTranscript;
    rec.transcript.correctedByName = user.name;
    rec.transcript.correctedAt = new Date().toISOString();
    logAccess(rec, user, 'transcript_edited', 'Authorized HR transcript correction saved (original preserved)');
    res.json({ transcript: rec.transcript });
  });

  router.post('/hr/:id/review', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    const schema = z.object({
      decision: z.enum(['approve_next_round', 'request_another_interview', 'hold', 'reject_documented', 'submit_to_client']),
      notes: z.string().min(3).max(1500),
      additionalEvaluation: z.string().max(1500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please select a decision and enter a documented rationale.' });
      return;
    }
    rec.hrReview = {
      reviewerUserId: user.id,
      reviewerName: user.name,
      decision: parsed.data.decision,
      notes: parsed.data.notes,
      additionalEvaluation: parsed.data.additionalEvaluation,
      reviewedAt: new Date().toISOString(),
    };
    logAccess(rec, user, 'reviewed', `HR recorded decision: ${parsed.data.decision}`);
    addAudit({ id: user.id, name: user.name, portal: user.portal }, 'interview_recording.reviewed', 'InterviewRecording', rec.id, `HR decision ${parsed.data.decision}: ${parsed.data.notes}`);

    // Cross-portal notifications on decision!
    const friendlyDecision = parsed.data.decision.replace(/_/g, ' ');
    notifyConsultancyPortals(
      `HR Decision: ${rec.candidateName}`,
      `${user.name} marked ${rec.candidateName} (${rec.jobTitle}) as "${friendlyDecision}".`
    );
    realtimeHub.recordActivity({
      type: 'interview_scheduled',
      actorName: user.name,
      actorPortal: user.portal,
      summary: `HR decision recorded for ${rec.candidateName} (${rec.jobTitle}): ${friendlyDecision}`,
      entityId: rec.id,
    });
    const candUser = repo.users.find(
      (u) => u.portal === 'candidate' && u.email.toLowerCase() === rec.candidateEmail.toLowerCase()
    );
    if (candUser) {
      const candidateMessages: Record<typeof parsed.data.decision, string> = {
        approve_next_round: `Congratulations! Your interview for ${rec.jobTitle} has been approved to advance to the next round. Recruiting will contact you with scheduling details.`,
        submit_to_client: `Great news — your profile and interview evaluation for ${rec.jobTitle} have been submitted to the client team for review.`,
        request_another_interview: `The recruiting team would like to schedule an additional conversation for ${rec.jobTitle}. Please watch your Interviews tab for updates.`,
        hold: `Your application for ${rec.jobTitle} is currently on hold while the hiring team completes evaluations.`,
        reject_documented: `Thank you for interviewing for ${rec.jobTitle}. After careful review, the team will not be moving forward at this stage.`,
      };
      pushPortalNotification({
        userId: candUser.id,
        portal: 'candidate',
        category: 'interview',
        title: `Interview Status Update: ${rec.jobTitle}`,
        message: candidateMessages[parsed.data.decision],
      });
    }
    void dispatchOptionalEmailWebhook({
      event: 'interview.decision_recorded',
      recordingId: rec.id,
      subject: `HR Decision Recorded: ${rec.candidateName} — ${friendlyDecision}`,
      summary: `${user.name} recorded "${friendlyDecision}" for ${rec.jobTitle}.`,
    });

    res.json({ hrReview: rec.hrReview });
  });

  // HR Video Timeline Bookmarks
  router.post('/hr/:id/bookmarks', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.uploadStatus === 'deleted') {
      res.status(404).json({ error: 'Interview recording not found.' });
      return;
    }
    const schema = z.object({
      timestampSec: z.number().min(0).max(86400),
      label: z.string().min(2).max(160),
      category: z.enum(['strength', 'concern', 'follow_up', 'highlight']).default('highlight'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid timestamp and short bookmark label.' });
      return;
    }
    const bookmark = {
      id: `bm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestampSec: Math.round(parsed.data.timestampSec * 10) / 10,
      label: parsed.data.label.trim(),
      category: parsed.data.category,
      createdByName: user.name,
      createdAt: new Date().toISOString(),
    };
    if (!rec.bookmarks) rec.bookmarks = [];
    rec.bookmarks.push(bookmark);
    rec.bookmarks.sort((a, b) => a.timestampSec - b.timestampSec);
    rec.updatedAt = bookmark.createdAt;
    res.status(201).json({ bookmark, bookmarks: rec.bookmarks });
  });

  router.delete('/hr/:id/bookmarks/:bookmarkId', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.uploadStatus === 'deleted') {
      res.status(404).json({ error: 'Interview recording not found.' });
      return;
    }
    rec.bookmarks = (rec.bookmarks || []).filter((b) => b.id !== req.params.bookmarkId);
    rec.updatedAt = new Date().toISOString();
    res.json({ ok: true, bookmarks: rec.bookmarks });
  });

  router.post('/hr/:id/retry', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    logAccess(rec, user, 'retried', 'HR triggered pipeline retry (existing MP4 preserved)');
    void runProcessingPipeline(rec.id);
    res.status(202).json({ ok: true, recording: rec });
  });

  // -------------------------------------------------------------------------
  // REUSABLE RUBRIC TEMPLATES & INSTANT RE-SCORING
  // -------------------------------------------------------------------------
  router.get('/hr/rubrics/list', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (_req, res) => {
    res.json({ rubrics: repo.rubricTemplates });
  });

  router.post('/hr/rubrics', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const schema = z.object({
      name: z.string().min(2).max(100),
      clientName: z.string().max(120).optional(),
      description: z.string().max(300).optional(),
      weights: z.object({
        technicalKnowledge: z.number().min(0).max(100),
        answerCorrectness: z.number().min(0).max(100),
        problemSolving: z.number().min(0).max(100),
        answerRelevance: z.number().min(0).max(100),
        answerCompleteness: z.number().min(0).max(100),
        communicationClarity: z.number().min(0).max(100),
      }),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a rubric name and valid weights (0–100 each).' });
      return;
    }
    const check = validateScoringWeights(parsed.data.weights as ScoringWeightsConfig);
    if (!check.valid) {
      res.status(400).json({ error: `Rubric weights must sum to 100% (currently ${check.total}%).` });
      return;
    }
    const rubric = {
      id: `rubric_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: parsed.data.name.trim(),
      clientName: parsed.data.clientName?.trim() || undefined,
      description: parsed.data.description?.trim() || undefined,
      weights: parsed.data.weights as ScoringWeightsConfig,
      createdByName: user.name,
      createdAt: new Date().toISOString(),
    };
    repo.rubricTemplates.unshift(rubric);
    res.status(201).json({ rubric });
  });

  router.delete('/hr/rubrics/:id', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const idx = repo.rubricTemplates.findIndex((r) => r.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Rubric template not found.' });
      return;
    }
    repo.rubricTemplates.splice(idx, 1);
    res.json({ ok: true });
  });

  router.post('/hr/:id/rescore', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const rec = repo.interviewRecordings.find((r) => r.id === req.params.id);
    if (!rec || rec.uploadStatus === 'deleted') {
      res.status(404).json({ error: 'Interview recording not found.' });
      return;
    }
    const rubricId = typeof req.body?.rubricId === 'string' ? req.body.rubricId : undefined;
    const rubric = rubricId ? repo.rubricTemplates.find((r) => r.id === rubricId) : undefined;
    const weights = rubric?.weights || repo.interviewScoringWeights;
    try {
      rec.performanceScore = recalculatePerformanceScore(rec, weights);
      rec.updatedAt = new Date().toISOString();
      logAccess(
        rec,
        user,
        'reviewed',
        `Re-scored deterministically using ${rubric ? `"${rubric.name}"` : 'active workspace weights'} → ${rec.performanceScore.overallScore}/100`
      );
      res.json({ performanceScore: rec.performanceScore });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // -------------------------------------------------------------------------
  // EXPIRING REDACTED CLIENT SHORTLIST REVIEW LINKS
  // -------------------------------------------------------------------------
  router.get('/hr/client-links/list', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (_req, res) => {
    res.json({
      links: repo.clientReviewLinks.map(({ passcodeHash, ...rest }) => ({
        ...rest,
        passcodeProtected: Boolean(passcodeHash),
      })),
    });
  });

  router.post('/hr/client-links', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const schema = z.object({
      label: z.string().min(2).max(120),
      clientName: z.string().min(2).max(120),
      recordingIds: z.array(z.string().min(4).max(80)).min(1).max(10),
      ttlHours: z.number().int().min(1).max(336).default(72),
      passcode: z.string().max(32).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a label, client name, and select 1–10 recordings.' });
      return;
    }
    const rawPasscode = parsed.data.passcode?.trim() || '';
    if (rawPasscode && rawPasscode.length < 4) {
      res.status(400).json({ error: 'Optional passcode must be at least 4 characters.' });
      return;
    }
    const validIds = repo.interviewRecordings
      .filter((r) => parsed.data.recordingIds.includes(r.id) && r.uploadStatus !== 'deleted')
      .map((r) => r.id);
    if (validIds.length === 0) {
      res.status(404).json({ error: 'No active recordings matched your selection.' });
      return;
    }
    const id = `crl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const signed = signClientReviewToken({ linkId: id, ttlHours: parsed.data.ttlHours });
    const record = {
      id,
      tokenId: id,
      label: parsed.data.label.trim(),
      clientName: parsed.data.clientName.trim(),
      recordingIds: validIds,
      createdByName: user.name,
      createdAt: new Date().toISOString(),
      expiresAt: signed.expiresAt,
      revoked: false,
      passcodeHash: rawPasscode ? hashPasscode(rawPasscode) : undefined,
      passcodeProtected: Boolean(rawPasscode),
      feedback: [],
    };
    repo.clientReviewLinks.unshift(record);
    addAudit(
      { id: user.id, name: user.name, portal: user.portal },
      'client_review_link.created',
      'ClientReviewLink',
      id,
      `Created expiring ${parsed.data.ttlHours}h${rawPasscode ? ' passcode-protected' : ''} redacted client link for ${record.clientName} (${validIds.length} candidate(s))`
    );
    const { passcodeHash: _stripped, ...safeLink } = record;
    res.status(201).json({
      link: safeLink,
      token: signed.token,
      sharePath: `/client-review/${encodeURIComponent(signed.token)}`,
    });
  });

  router.delete('/hr/client-links/:id', requireAuth, requireConsultancy, requirePermission('interviews:manage'), (req, res) => {
    const link = repo.clientReviewLinks.find((l) => l.id === req.params.id);
    if (!link) {
      res.status(404).json({ error: 'Client review link not found.' });
      return;
    }
    link.revoked = true;
    res.json({ ok: true });
  });

  // PUBLIC (HMAC-Token Gated + Optional Passcode) REDACTED CLIENT REVIEW ENDPOINTS — zero PII, zero HR notes
  router.get('/public/client-review/:token', (req, res) => {
    const check = verifyClientReviewToken(String(req.params.token || ''));
    if (!check.valid || !check.linkId) {
      res.status(403).json({ error: 'This client review link is invalid or has expired.' });
      return;
    }
    const link = repo.clientReviewLinks.find((l) => l.id === check.linkId);
    if (!link || link.revoked || Date.now() > new Date(link.expiresAt).getTime()) {
      res.status(403).json({ error: 'This client review link has expired or been revoked by HR.' });
      return;
    }
    if (link.passcodeHash) {
      const provided = req.header('X-Client-Passcode') || '';
      if (!provided || !verifyPasscode(provided, link.passcodeHash)) {
        res.status(401).json({
          error: provided ? 'Incorrect passcode. Please try again.' : 'Passcode required to unlock this shortlist.',
          passcodeRequired: true,
          label: link.label,
          clientName: link.clientName,
        });
        return;
      }
    }

    const candidates = repo.interviewRecordings
      .filter((r) => link.recordingIds.includes(r.id) && r.uploadStatus !== 'deleted')
      .map((r) => {
        const candidateRef = `Candidate Ref #${r.id.slice(-6).toUpperCase()}`;
        const playToken = r.storageAvailable
          ? signPlaybackToken({ recordingId: r.id, userId: `client:${link.id}`, mode: 'play', ttlMs: 30 * 60_000 })
          : null;
        return {
          recordingId: r.id,
          candidateRef,
          jobTitle: r.jobTitle,
          interviewType: r.interviewType,
          durationSec: r.videoDurationSec,
          analysisReady: r.aiAnalysisStatus === 'completed' && Boolean(r.performanceScore),
          scores: r.aiAnalysisStatus === 'completed' && r.performanceScore
            ? {
                overall: r.performanceScore.overallScore,
                technical: r.performanceScore.technicalScore,
                correctness: r.performanceScore.correctnessScore,
                problemSolving: r.performanceScore.problemSolvingScore,
                relevance: r.performanceScore.relevanceScore,
                completeness: r.performanceScore.completenessScore,
                communication: r.performanceScore.communicationScore,
              }
            : null,
          executiveSummary: r.performanceScore?.executiveSummary || null,
          strengths: r.performanceScore?.strengths || [],
          playbackUrl: playToken
            ? `/api/recordings/stream/${encodeURIComponent(r.id)}?token=${encodeURIComponent(playToken.token)}`
            : null,
          priorFeedback: link.feedback.filter((f) => f.recordingId === r.id),
        };
      });

    res.json({
      label: link.label,
      clientName: link.clientName,
      expiresAt: link.expiresAt,
      candidates,
    });
  });

  router.post('/public/client-review/:token/feedback', (req, res) => {
    const check = verifyClientReviewToken(String(req.params.token || ''));
    if (!check.valid || !check.linkId) {
      res.status(403).json({ error: 'This client review link is invalid or has expired.' });
      return;
    }
    const link = repo.clientReviewLinks.find((l) => l.id === check.linkId);
    if (!link || link.revoked || Date.now() > new Date(link.expiresAt).getTime()) {
      res.status(403).json({ error: 'This client review link has expired or been revoked by HR.' });
      return;
    }
    if (link.passcodeHash) {
      const provided = req.header('X-Client-Passcode') || '';
      if (!provided || !verifyPasscode(provided, link.passcodeHash)) {
        res.status(401).json({
          error: 'Valid passcode required to submit client feedback.',
          passcodeRequired: true,
        });
        return;
      }
    }
    const schema = z.object({
      recordingId: z.string().min(4).max(80),
      response: z.enum(['interested', 'request_interview', 'pass']),
      reviewerName: z.string().min(2).max(100),
      note: z.string().max(800).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !link.recordingIds.includes(parsed.data.recordingId)) {
      res.status(400).json({ error: 'Invalid feedback submission for this shortlist.' });
      return;
    }
    const candidateRef = `Candidate Ref #${parsed.data.recordingId.slice(-6).toUpperCase()}`;
    const item = {
      id: `crf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      recordingId: parsed.data.recordingId,
      candidateRef,
      response: parsed.data.response,
      reviewerName: parsed.data.reviewerName.trim(),
      note: parsed.data.note?.trim() || undefined,
      submittedAt: new Date().toISOString(),
    };
    link.feedback.unshift(item);

    notifyConsultancyPortals(
      `Client Feedback: ${link.clientName}`,
      `${item.reviewerName} responded "${item.response.replace(/_/g, ' ')}" for ${candidateRef} (${link.label}).`
    );
    res.status(201).json({ feedback: item });
  });

  return router;
}
