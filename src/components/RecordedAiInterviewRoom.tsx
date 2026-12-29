import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cloud,
  Code2,
  Loader2,
  MessageSquareHeart,
  Mic,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Video,
  Wifi,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import {
  signInWithGoogleCloud,
  signOutGoogleCloud,
  subscribeFirebaseAuth,
  syncInterviewSummaryToCloud,
} from '../firebaseSync';
import type {
  CandidateCoachingSummary,
  InterviewRecordingRecord,
  ProcessingJobStage,
} from '../../shared/types.ts';

interface OpenJobOption {
  id: string;
  title: string;
  requiredSkills: string[];
  description: string;
}

interface RecordedAiInterviewRoomProps {
  openJobs?: OpenJobOption[];
}

interface MyRecordingItem {
  id: string;
  jobTitle: string;
  interviewType: string;
  recordingFormat: string;
  videoDurationSec: number;
  fileSizeBytes: number;
  completionStatus: string;
  processingStatus: string;
  transcriptionStatus: string;
  aiAnalysisStatus: string;
  processingJobs: ProcessingJobStage[];
  lastError?: string;
  createdAt: string;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const RecordedAiInterviewRoom: React.FC<RecordedAiInterviewRoomProps> = ({ openJobs = [] }) => {
  const { apiFetch, user } = useAuth();
  const { notify } = useToast();

  const [selectedJobId, setSelectedJobId] = useState('');
  const [jobTitle, setJobTitle] = useState('Senior Full-Stack Engineer');
  const [interviewType, setInterviewType] = useState('Technical AI Interview');
  const [language, setLanguage] = useState('English');
  const [useTailored, setUseTailored] = useState(true);
  const [requiredSkillsText, setRequiredSkillsText] = useState('TypeScript, React, Node.js, PostgreSQL');
  const [jobDescription, setJobDescription] = useState('');
  const [askingFollowUp, setAskingFollowUp] = useState(false);
  const [consent, setConsent] = useState(false);

  // Optional 60s unrecorded warm-up practice question state
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [warmupSecLeft, setWarmupSecLeft] = useState(60);
  const [warmupRunning, setWarmupRunning] = useState(false);

  // Embedded code challenge pad state during recording
  const [codePadOpen, setCodePadOpen] = useState(false);
  const [codeLang, setCodeLang] = useState<'typescript' | 'python' | 'javascript' | 'sql'>('typescript');
  const [codePrompt] = useState('Write a function that deduplicates an array of user objects by email while preserving the most recent updatedAt timestamp.');
  const [codeText, setCodeText] = useState('');
  const [codeSaving, setCodeSaving] = useState(false);
  const [codeSavedAt, setCodeSavedAt] = useState<string | null>(null);

  const [phase, setPhase] = useState<'lobby' | 'recording' | 'processing'>('lobby');
  const [session, setSession] = useState<InterviewRecordingRecord | null>(null);
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [typedNote, setTypedNote] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [uploadedChunks, setUploadedChunks] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [starting, setStarting] = useState(false);
  const [history, setHistory] = useState<MyRecordingItem[]>([]);

  // Preflight check state
  const [preflightActive, setPreflightActive] = useState(false);
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [preflightError, setPreflightError] = useState('');
  const [cameraOk, setCameraOk] = useState<boolean | null>(null);
  const [micOk, setMicOk] = useState<boolean | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [networkRttMs, setNetworkRttMs] = useState<number | null>(null);

  // Coaching feedback state
  const [coachingOpen, setCoachingOpen] = useState(false);
  const [coachingLoading, setCoachingLoading] = useState(false);
  const [coachingData, setCoachingData] = useState<CandidateCoachingSummary | null>(null);

  // Optional Google Cloud Sync state
  const [cloudUser, setCloudUser] = useState<FirebaseUser | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const preflightVideoRef = useRef<HTMLVideoElement | null>(null);
  const preflightStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const seqRef = useRef(0);
  const elapsedRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const uploadChainRef = useRef<Promise<void>>(Promise.resolve());
  const sessionRef = useRef<InterviewRecordingRecord | null>(null);
  sessionRef.current = session;

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((u) => setCloudUser(u));
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!warmupRunning) return;
    const id = window.setInterval(() => {
      setWarmupSecLeft((prev) => {
        if (prev <= 1) {
          setWarmupRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [warmupRunning]);

  const stopPreflight = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    preflightStreamRef.current?.getTracks().forEach((t) => t.stop());
    preflightStreamRef.current = null;
    if (preflightVideoRef.current) {
      preflightVideoRef.current.srcObject = null;
    }
    setPreflightActive(false);
    setMicLevel(0);
  }, []);

  const runPreflightCheck = useCallback(async () => {
    setPreflightBusy(true);
    setPreflightError('');
    setCameraOk(null);
    setMicOk(null);
    setNetworkRttMs(null);
    stopPreflight();

    // 1. Network RTT ping
    try {
      const t0 = performance.now();
      await apiFetch('/api/recordings/preflight');
      setNetworkRttMs(Math.max(1, Math.round(performance.now() - t0)));
    } catch {
      setNetworkRttMs(null);
      setPreflightError('Network check failed. Please verify your connection.');
    }

    // 2. Live camera & mic level meter
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      preflightStreamRef.current = stream;
      setCameraOk(stream.getVideoTracks().some((t) => t.readyState === 'live'));
      setMicOk(stream.getAudioTracks().some((t) => t.readyState === 'live'));
      setPreflightActive(true);

      window.setTimeout(() => {
        if (preflightVideoRef.current && preflightStreamRef.current) {
          preflightVideoRef.current.srcObject = preflightStreamRef.current;
          void preflightVideoRef.current.play().catch(() => {});
        }
      }, 40);

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx && stream.getAudioTracks().length > 0) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
          meterRafRef.current = requestAnimationFrame(tick);
        };
        tick();
      }
    } catch (err) {
      setCameraOk(false);
      setMicOk(false);
      setPreflightError((err as Error).message || 'Camera or microphone permission was denied.');
    } finally {
      setPreflightBusy(false);
    }
  }, [apiFetch, stopPreflight]);

  const handleSelectOpenJob = (jobId: string) => {
    setSelectedJobId(jobId);
    const job = openJobs.find((j) => j.id === jobId);
    if (!job) return;
    setJobTitle(job.title);
    setRequiredSkillsText(job.requiredSkills.join(', '));
    setJobDescription(job.description || '');
    setUseTailored(true);
  };

  const handleOpenCoaching = async (recordingId: string) => {
    setCoachingOpen(true);
    setCoachingLoading(true);
    setCoachingData(null);
    try {
      const res = await apiFetch<{ coaching: CandidateCoachingSummary }>(
        `/api/recordings/my-recordings/${encodeURIComponent(recordingId)}/coaching`
      );
      setCoachingData(res.coaching);
    } catch (err) {
      notify('Coaching feedback unavailable', 'error', (err as Error).message);
      setCoachingOpen(false);
    } finally {
      setCoachingLoading(false);
    }
  };

  const handleToggleCloudSync = async () => {
    setCloudBusy(true);
    try {
      if (cloudUser) {
        await signOutGoogleCloud();
        notify('Google Cloud Sync disconnected', 'success');
      } else {
        await signInWithGoogleCloud();
        notify('Google Cloud Sync enabled', 'success', 'Future interview summaries will sync to your verified cloud profile.');
      }
    } catch (err) {
      notify('Cloud sync unavailable', 'error', (err as Error).message);
    } finally {
      setCloudBusy(false);
    }
  };

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiFetch<{ recordings: MyRecordingItem[] }>('/api/recordings/my-recordings');
      setHistory(res.recordings);
    } catch {
      // ignore transient error
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // Poll processing job status when finalizing
  useEffect(() => {
    if (phase !== 'processing' || !session?.id) return;
    const poll = window.setInterval(async () => {
      try {
        const res = await apiFetch<{ recordings: MyRecordingItem[] }>('/api/recordings/my-recordings');
        setHistory(res.recordings);
        const found = res.recordings.find((r) => r.id === session.id);
        if (found) {
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  recordingFormat: found.recordingFormat as InterviewRecordingRecord['recordingFormat'],
                  videoDurationSec: found.videoDurationSec,
                  fileSizeBytes: found.fileSizeBytes,
                  completionStatus: found.completionStatus as InterviewRecordingRecord['completionStatus'],
                  processingStatus: found.processingStatus as InterviewRecordingRecord['processingStatus'],
                  transcriptionStatus: found.transcriptionStatus as InterviewRecordingRecord['transcriptionStatus'],
                  aiAnalysisStatus: found.aiAnalysisStatus as InterviewRecordingRecord['aiAnalysisStatus'],
                  processingJobs: found.processingJobs,
                  lastError: found.lastError,
                }
              : prev
          );
          if (
            found.aiAnalysisStatus === 'completed' ||
            found.processingStatus === 'failed' ||
            found.transcriptionStatus === 'failed' ||
            found.aiAnalysisStatus === 'failed'
          ) {
            window.clearInterval(poll);
            if (found.aiAnalysisStatus === 'completed') {
              void syncInterviewSummaryToCloud({
                recordingId: found.id,
                candidateName: user?.name || 'Candidate',
                jobTitle: found.jobTitle,
                status: 'completed',
              }).catch(() => {});
            }
          }
        }
      } catch {
        // continue polling
      }
    }, 2500);
    return () => window.clearInterval(poll);
  }, [apiFetch, phase, session?.id, user?.name]);

  // Cleanup camera/mic and preflight on unmount
  useEffect(() => {
    return () => {
      stopPreflight();
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [stopPreflight]);

  // Warn before accidental browser refresh while recording
  useEffect(() => {
    if (phase !== 'recording') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [phase]);

  const uploadChunkWithRetry = useCallback(
    async (recordingId: string, blob: Blob, seq: number) => {
      const arrayBuf = await blob.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const chunkBase64 = btoa(binary);

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await apiFetch(`/api/recordings/${recordingId}/chunk`, {
            method: 'POST',
            body: JSON.stringify({ chunkBase64, sequenceNumber: seq }),
          });
          setUploadedChunks((c) => c + 1);
          setUploadError('');
          return;
        } catch (err) {
          if (attempt === 2) {
            setUploadError(`Chunk #${seq + 1} failed to upload: ${(err as Error).message}`);
          } else {
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
          }
        }
      }
    },
    [apiFetch]
  );

  const handleStart = async () => {
    if (!consent) {
      notify('Consent required', 'warning', 'Please grant explicit recording consent to start.');
      return;
    }
    stopPreflight();
    setStarting(true);
    setMediaError('');
    setUploadError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;

      const mimeCandidates = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
      const chosenMime =
        mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ||
        'video/webm';

      const requiredSkills = requiredSkillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 15);
      const created = await apiFetch<{ recording: InterviewRecordingRecord; questionSource?: string }>(
        '/api/recordings/start',
        {
          method: 'POST',
          body: JSON.stringify({
            recordingConsent: true,
            jobRequirementId: selectedJobId || undefined,
            jobTitle,
            interviewType,
            language,
            mimeType: chosenMime,
            useTailoredQuestions: useTailored,
            requiredSkills,
            jobDescription: jobDescription.trim() || undefined,
          }),
        }
      );
      const rec = created.recording;
      setSession(rec);
      setCurrentQIdx(0);
      setTypedNote('');
      setElapsedSec(0);
      elapsedRef.current = 0;
      seqRef.current = 0;
      setUploadedChunks(0);
      setPhase('recording');

      void syncInterviewSummaryToCloud({
        recordingId: rec.id,
        candidateName: rec.candidateName || user?.name || 'Candidate',
        jobTitle: rec.jobTitle,
        status: 'in_progress',
      }).catch(() => {});

      // Wait briefly for video element mount
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);

      const recorder = new MediaRecorder(stream, {
        mimeType: chosenMime,
        videoBitsPerSecond: 600_000,
        audioBitsPerSecond: 64_000,
      });
      recorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0 && sessionRef.current) {
          const seq = seqRef.current++;
          const id = sessionRef.current.id;
          uploadChainRef.current = uploadChainRef.current.then(() => uploadChunkWithRetry(id, ev.data, seq));
        }
      };
      recorder.start(4000); // Recoverable 4-second segments!

      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSec(elapsedRef.current);
      }, 1000);

      // Mark Q1 start timestamp
      await apiFetch(`/api/recordings/${rec.id}/question-event`, {
        method: 'POST',
        body: JSON.stringify({ questionNumber: 1, action: 'start', timestampSec: 0 }),
      });
      notify('Recording started', 'success', 'Complete video & audio session is now capturing.');
    } catch (err) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      setMediaError((err as Error).message || 'Camera or microphone permission was denied.');
      notify('Unable to start recording', 'error', (err as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const handleNextQuestion = async () => {
    if (!session) return;
    const currentQ = session.questions[currentQIdx];
    const nowSec = elapsedRef.current;
    await apiFetch(`/api/recordings/${session.id}/question-event`, {
      method: 'POST',
      body: JSON.stringify({
        questionNumber: currentQ.questionNumber,
        action: 'end',
        timestampSec: nowSec,
        candidateTypedNotes: typedNote.trim() || undefined,
      }),
    });
    setTypedNote('');

    if (currentQIdx < session.questions.length - 1) {
      const nextIdx = currentQIdx + 1;
      setCurrentQIdx(nextIdx);
      await apiFetch(`/api/recordings/${session.id}/question-event`, {
        method: 'POST',
        body: JSON.stringify({
          questionNumber: session.questions[nextIdx].questionNumber,
          action: 'start',
          timestampSec: nowSec,
        }),
      });
    } else {
      await handleFinish();
    }
  };

  const handleAskFollowUp = async () => {
    if (!session) return;
    const currentQ = session.questions[currentQIdx];
    const notes = typedNote.trim();
    if (notes.length < 3) {
      notify(
        'Add brief notes first',
        'warning',
        'Type a quick summary of your answer so AI can generate a focused follow-up question.'
      );
      return;
    }
    setAskingFollowUp(true);
    try {
      const nowSec = elapsedRef.current;
      const res = await apiFetch<{
        question: InterviewRecordingRecord['questions'][number];
        questions: InterviewRecordingRecord['questions'];
      }>(`/api/recordings/${session.id}/follow-up`, {
        method: 'POST',
        body: JSON.stringify({
          questionNumber: currentQ.questionNumber,
          candidateNotes: notes,
          timestampSec: nowSec,
        }),
      });
      setSession((prev) => (prev ? { ...prev, questions: res.questions } : prev));
      setCurrentQIdx(res.questions.length - 1);
      setTypedNote('');
      await apiFetch(`/api/recordings/${session.id}/question-event`, {
        method: 'POST',
        body: JSON.stringify({ questionNumber: res.question.questionNumber, action: 'start', timestampSec: nowSec }),
      });
      notify('AI follow-up added', 'success', `Switched to follow-up Q${res.question.questionNumber}.`);
    } catch (err) {
      notify('Follow-up unavailable', 'error', (err as Error).message);
    } finally {
      setAskingFollowUp(false);
    }
  };

  const handleFinish = async () => {
    if (!session) return;
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        recorder.addEventListener('stop', () => resolve(), { once: true });
        recorder.stop();
      });
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;

    // Wait for all queued chunks to finish uploading before transcoding!
    await uploadChainRef.current;

    // Record final question end if not recorded
    const lastQ = session.questions[currentQIdx];
    if (lastQ) {
      await apiFetch(`/api/recordings/${session.id}/question-event`, {
        method: 'POST',
        body: JSON.stringify({
          questionNumber: lastQ.questionNumber,
          action: 'end',
          timestampSec: elapsedRef.current,
          candidateTypedNotes: typedNote.trim() || undefined,
        }),
      }).catch(() => {});
    }

    await apiFetch(`/api/recordings/${session.id}/finalize`, {
      method: 'POST',
      body: JSON.stringify({ durationSec: elapsedRef.current }),
    });
    void syncInterviewSummaryToCloud({
      recordingId: session.id,
      candidateName: session.candidateName || user?.name || 'Candidate',
      jobTitle: session.jobTitle,
      status: 'completed',
    }).catch(() => {});
    setPhase('processing');
    notify('Interview ended', 'success', 'FFmpeg MP4 conversion & AI analysis pipeline started.');
    void loadHistory();
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/recordings/${id}`, { method: 'DELETE' });
      notify('Recording deleted permanently', 'success');
      await loadHistory();
    } catch (err) {
      notify('Delete failed', 'error', (err as Error).message);
    }
  };

  const activeQ = session?.questions[currentQIdx];

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#0D6472] text-xs font-mono uppercase font-semibold">
            <Video className="w-4 h-4" /> Full-Session MP4 Video Interview
          </div>
          <h1 className="text-2xl font-bold text-[#063B47] mt-1">Recorded AI Interview Room</h1>
          <p className="text-xs text-[#526872] mt-1 max-w-2xl">
            Every authorized session records video and audio with explicit consent, uploads recoverable segments
            automatically, transcodes to verified H.264/AAC MP4 on the server, transcribes speech, and runs
            content-only semantic evaluation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={cloudBusy}
            onClick={() => void handleToggleCloudSync()}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
              cloudUser
                ? 'bg-[#E8F8F0] border-[#BCEAD2] text-[#146B41]'
                : 'bg-white border-[#DCE7EE] text-[#063B47] hover:bg-[#F3F8FB]'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            {cloudBusy ? 'Connecting…' : cloudUser ? 'Cloud Sync On' : 'Connect Google Sync'}
          </button>
          {phase === 'recording' && (
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#FDECEA] border border-[#F6C8C3] text-[#C93628] font-mono text-xs font-bold">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E94B3C] animate-pulse" />
              REC {formatTime(elapsedSec)} · {uploadedChunks} chunk(s) uploaded
            </div>
          )}
        </div>
      </div>

      {/* PHASE 1: CONSENT & SETUP LOBBY */}
      {phase === 'lobby' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 glass-panel rounded-2xl p-6 space-y-5 text-xs">
            <h2 className="text-base font-bold text-[#063B47]">1. Session Details &amp; Explicit Recording Consent</h2>

            {openJobs.length > 0 && (
              <label className="block space-y-1">
                <span className="font-semibold text-[#063B47]">Assign From Open Job (Optional)</span>
                <select
                  value={selectedJobId}
                  onChange={(e) => handleSelectOpenJob(e.target.value)}
                  className="w-full rounded-lg border border-[#DCE7EE] bg-[#E7F3F8]/60 px-3 py-2 text-[#063B47] font-medium"
                >
                  <option value="">Custom / General Role</option>
                  {openJobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.title}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Target Position</span>
                <input
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Interview Type</span>
                <select
                  value={interviewType}
                  onChange={(e) => setInterviewType(e.target.value)}
                  className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2"
                >
                  <option>Technical AI Interview</option>
                  <option>System Design Interview</option>
                  <option>HR Screening Interview</option>
                  <option>Managerial Interview</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Spoken Language</span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2"
                >
                  {['English', 'Hindi', 'Spanish', 'French', 'German', 'Tamil', 'Telugu'].map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="rounded-xl bg-[#E7F3F8]/60 border border-[#CFE3EA] p-4 space-y-3">
              <label className="flex items-center gap-2 font-semibold text-[#063B47] cursor-pointer">
                <input type="checkbox" checked={useTailored} onChange={(e) => setUseTailored(e.target.checked)} />
                <Sparkles className="w-4 h-4 text-[#0D6472]" />
                Generate AI job-tailored interview questions
              </label>
              {useTailored && (
                <div className="space-y-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#526872]">Key Role Skills (comma-separated)</span>
                    <input
                      value={requiredSkillsText}
                      onChange={(e) => setRequiredSkillsText(e.target.value)}
                      placeholder="React, Node.js, PostgreSQL, AWS"
                      className="w-full rounded-lg border border-[#DCE7EE] bg-white px-3 py-1.5"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#526872]">Optional Job Description Excerpt</span>
                    <textarea
                      rows={2}
                      value={jobDescription}
                      onChange={(e) => setJobDescription(e.target.value)}
                      placeholder="Paste key responsibilities for even sharper role-specific questions..."
                      className="w-full rounded-lg border border-[#DCE7EE] bg-white px-3 py-1.5"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Live Camera, Mic Meter & Network Preflight Check */}
            <div className="rounded-xl bg-white border border-[#DCE7EE] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-[#063B47] flex items-center gap-1.5">
                  <Wifi className="w-4 h-4 text-[#0D6472]" /> Device &amp; Network Preflight Check
                </p>
                <div className="flex items-center gap-2">
                  {preflightActive && (
                    <button
                      type="button"
                      onClick={stopPreflight}
                      className="px-2.5 py-1 rounded-lg border border-[#DCE7EE] text-[11px] font-semibold text-[#526872] hover:text-[#063B47]"
                    >
                      Stop Preview
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={preflightBusy}
                    onClick={() => void runPreflightCheck()}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-[11px] font-semibold disabled:opacity-50"
                  >
                    {preflightBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Camera className="w-3 h-3" />}
                    {preflightActive ? 'Re-run Check' : 'Run Preflight Check'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="rounded-lg bg-[#F3F8FB] px-3 py-2 flex items-center justify-between">
                  <span className="text-[#526872]">Camera</span>
                  <span className={`font-bold ${cameraOk === true ? 'text-[#1D8F59]' : cameraOk === false ? 'text-[#C93628]' : 'text-[#8DA0AA]'}`}>
                    {cameraOk === true ? 'Ready' : cameraOk === false ? 'Blocked' : 'Untested'}
                  </span>
                </div>
                <div className="rounded-lg bg-[#F3F8FB] px-3 py-2 flex items-center justify-between">
                  <span className="text-[#526872]">Microphone</span>
                  <span className={`font-bold ${micOk === true ? 'text-[#1D8F59]' : micOk === false ? 'text-[#C93628]' : 'text-[#8DA0AA]'}`}>
                    {micOk === true ? 'Ready' : micOk === false ? 'Blocked' : 'Untested'}
                  </span>
                </div>
                <div className="rounded-lg bg-[#F3F8FB] px-3 py-2 flex items-center justify-between">
                  <span className="text-[#526872]">Network RTT</span>
                  <span
                    className={`font-mono font-bold ${
                      networkRttMs === null
                        ? 'text-[#8DA0AA]'
                        : networkRttMs < 250
                        ? 'text-[#1D8F59]'
                        : networkRttMs < 600
                        ? 'text-[#A67806]'
                        : 'text-[#C93628]'
                    }`}
                  >
                    {networkRttMs !== null ? `${networkRttMs} ms` : 'Untested'}
                  </span>
                </div>
              </div>

              {preflightActive && (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-1">
                  <div className="sm:col-span-5 rounded-lg overflow-hidden bg-[#041D27] aspect-video">
                    <video ref={preflightVideoRef} muted playsInline className="w-full h-full object-cover scale-x-[-1]" />
                  </div>
                  <div className="sm:col-span-7 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#063B47] inline-flex items-center gap-1">
                        <Mic className="w-3.5 h-3.5 text-[#0D6472]" /> Live Mic Input Level
                      </span>
                      <span className="font-mono text-[#526872]">{micLevel}%</span>
                    </div>
                    <div className="h-3 rounded-full bg-[#E7F0F5] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-75 rounded-full ${
                          micLevel > 75 ? 'bg-[#F0C43C]' : 'bg-[#2BB673]'
                        }`}
                        style={{ width: `${micLevel}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-[#526872]">
                      Speak a short test sentence to confirm the meter moves smoothly before starting.
                    </p>
                  </div>
                </div>
              )}

              {preflightError && (
                <p className="text-[11px] text-[#C93628] flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {preflightError}
                </p>
              )}
            </div>

            <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-4 space-y-2 text-[#0C232B]">
              <p className="font-bold text-[#063B47] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0D6472]" /> Transparent Recording &amp; Fair Evaluation Notice
              </p>
              <ul className="space-y-1 text-[11px] text-[#526872] list-disc pl-4">
                <li>Your camera and microphone are recorded continuously only after you start, with a visible REC indicator.</li>
                <li>Recordings are stored privately as verified MP4 files accessible only via short-lived authorized links to HR reviewers.</li>
                <li>
                  AI evaluates <strong>only your actual spoken/written answer content</strong> — never facial expressions, emotion, accent, or eye contact.
                </li>
                <li>You may request deletion of your recording at any time from your recording history below.</li>
              </ul>
              <label className="flex items-start gap-2.5 pt-2 cursor-pointer font-semibold text-[#063B47]">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
                I grant explicit consent to record my video and audio for this interview and evaluate my transcript.
              </label>
            </div>

            {/* Optional 60s Unrecorded Warm-Up Practice Question */}
            <div className="rounded-xl bg-[#FFFDF5] border border-[#F0D98A] p-4 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-[#063B47]">Optional 60s Warm-Up Practice</p>
                  <p className="text-[11px] text-[#526872]">Nothing is recorded or scored — get comfortable with your mic before starting.</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!warmupOpen) {
                      setWarmupOpen(true);
                      setWarmupSecLeft(60);
                      setWarmupRunning(true);
                    } else {
                      setWarmupOpen(false);
                      setWarmupRunning(false);
                    }
                  }}
                  className="w-full sm:w-auto px-3 py-1.5 rounded-lg border border-[#E5C865] bg-white text-[#8A6204] font-semibold hover:bg-[#FEF7DE]"
                >
                  {warmupOpen ? 'Close Warm-Up' : 'Try Practice Prompt'}
                </button>
              </div>
              {warmupOpen && (
                <div className="rounded-lg bg-white border border-[#F0D98A] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase text-[#8A6204] font-bold">Practice Only · Not Saved</span>
                    <span className="font-mono text-xs font-bold text-[#063B47]">{formatTime(warmupSecLeft)}</span>
                  </div>
                  <p className="text-xs font-medium text-[#063B47]">
                    “In 60 seconds, tell us about one recent engineering project or problem you really enjoyed solving.”
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setWarmupSecLeft(60);
                        setWarmupRunning(true);
                      }}
                      className="px-2.5 py-1 rounded-md border border-[#DCE7EE] text-[11px] font-semibold text-[#063B47]"
                    >
                      Restart 60s
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWarmupOpen(false);
                        setWarmupRunning(false);
                      }}
                      className="px-2.5 py-1 rounded-md bg-[#2BB673] text-white text-[11px] font-semibold"
                    >
                      I’m Ready for Official Interview
                    </button>
                  </div>
                </div>
              )}
            </div>

            {mediaError && (
              <div className="rounded-xl bg-[#FDECEA] border border-[#F6C8C3] p-3 text-[#C93628] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" /> {mediaError}
              </div>
            )}

            <button
              type="button"
              disabled={!consent || starting}
              onClick={() => void handleStart()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#063B47] hover:bg-[#0D6472] text-white text-sm font-bold disabled:opacity-45"
            >
              {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
              {starting ? 'Starting Camera & Session...' : 'Start Recorded AI Interview'}
            </button>
          </div>

          <div className="xl:col-span-5 glass-panel rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#063B47]">My Recorded Interviews ({history.length})</h3>
              <button
                type="button"
                onClick={() => void loadHistory()}
                className="text-[#0D6472] hover:underline text-xs inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-[#526872] py-6 text-center">
                No recordings yet. Start your first recorded AI interview on the left.
              </p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {history.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-[#063B47] truncate">{h.jobTitle}</p>
                        <p className="text-[11px] text-[#526872] font-mono">
                          {h.recordingFormat.toUpperCase()} · {formatTime(h.videoDurationSec)} ·{' '}
                          {h.completionStatus.replace(/_/g, ' ')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDelete(h.id)}
                        className="text-[#C93628] hover:bg-[#FDECEA] p-1.5 rounded-lg"
                        title="Delete my recording"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleOpenCoaching(h.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DCE7EE] hover:border-[#0D6472] text-[11px] font-semibold text-[#063B47]"
                    >
                      <MessageSquareHeart className="w-3.5 h-3.5 text-[#1D8F59]" /> View Coaching Feedback
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PHASE 2: ACTIVE RECORDING */}
      {phase === 'recording' && session && activeQ && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-5 glass-panel rounded-2xl p-4 space-y-3">
            <div className="relative rounded-xl overflow-hidden bg-[#041D27] aspect-video">
              <video ref={videoRef} muted playsInline className="w-full h-full object-cover scale-x-[-1]" />
              <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/70 text-white text-[10px] font-mono flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#E94B3C] animate-pulse" /> RECORDING LIVE
              </div>
              <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-md bg-black/70 text-white text-[11px] font-mono flex items-center gap-1.5">
                <Mic className="w-3 h-3 text-[#2BB673]" /> {formatTime(elapsedSec)}
              </div>
            </div>
            {uploadError && (
              <div className="rounded-lg bg-[#FFF8E1] border border-[#F0D98A] p-2.5 text-[11px] text-[#8A6204]">
                {uploadError}
              </div>
            )}
            <div className="flex items-center justify-between text-[11px] text-[#526872] font-mono px-1">
              <span>Session: {session.id.slice(0, 12)}</span>
              <span>
                Q {currentQIdx + 1} / {session.questions.length}
              </span>
            </div>
          </div>

          <div className="xl:col-span-7 glass-panel rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-2 text-xs font-mono text-[#0D6472]">
              <span>
                QUESTION {activeQ.questionNumber} · {activeQ.category.toUpperCase()}
              </span>
              <span className="uppercase">{activeQ.difficulty}</span>
            </div>
            <h2 className="text-lg font-bold text-[#063B47] leading-snug">{activeQ.question}</h2>
            <p className="text-[11px] text-[#526872]">
              Speak clearly into your microphone. You may optionally jot key bullet notes below as a supplement (never required).
            </p>
            <textarea
              rows={4}
              value={typedNote}
              onChange={(e) => setTypedNote(e.target.value)}
              placeholder="Optional supporting notes, formulas, or architecture points..."
              className="w-full rounded-xl border border-[#DCE7EE] bg-[#F3F8FB] px-4 py-3 text-xs text-[#063B47]"
            />

            {/* Toggleable Embedded Code Challenge Pad */}
            <div className="rounded-xl border border-[#DCE7EE] bg-[#F8FBFD] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setCodePadOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#063B47] hover:text-[#0D6472]"
                >
                  <Code2 className="w-4 h-4 text-[#0D6472]" />
                  {codePadOpen ? 'Hide Code Challenge Pad' : 'Open Embedded Code Challenge Pad'}
                </button>
                {codeSavedAt && (
                  <span className="text-[10px] font-mono text-[#1D8F59] font-semibold">
                    Saved {codeSavedAt}
                  </span>
                )}
              </div>
              {codePadOpen && (
                <div className="space-y-2.5 text-xs">
                  <p className="text-[11px] text-[#526872]">{codePrompt}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={codeLang}
                      onChange={(e) => setCodeLang(e.target.value as 'typescript' | 'python' | 'javascript' | 'sql')}
                      className="rounded-lg border border-[#DCE7EE] bg-white px-2.5 py-1 text-[11px] font-mono font-semibold text-[#063B47]"
                    >
                      <option value="typescript">TypeScript</option>
                      <option value="javascript">JavaScript</option>
                      <option value="python">Python</option>
                      <option value="sql">SQL</option>
                    </select>
                    <button
                      type="button"
                      disabled={codeSaving || codeText.trim().length < 2}
                      onClick={async () => {
                        if (!session) return;
                        setCodeSaving(true);
                        try {
                          await apiFetch(`/api/recordings/${session.id}/code-submission`, {
                            method: 'POST',
                            body: JSON.stringify({
                              language: codeLang,
                              prompt: codePrompt,
                              code: codeText,
                              timestampSec: elapsedRef.current,
                            }),
                          });
                          setCodeSavedAt(formatTime(elapsedRef.current));
                          notify('Code challenge saved', 'success', 'Included in your AI interview evaluation.');
                        } catch (err) {
                          notify('Save failed', 'error', (err as Error).message);
                        } finally {
                          setCodeSaving(false);
                        }
                      }}
                      className="px-3 py-1 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-[11px] font-semibold disabled:opacity-50"
                    >
                      {codeSaving ? 'Saving…' : 'Save Code Solution'}
                    </button>
                  </div>
                  <textarea
                    rows={6}
                    value={codeText}
                    onChange={(e) => setCodeText(e.target.value)}
                    spellCheck={false}
                    placeholder={`// Write your ${codeLang} solution here...`}
                    className="w-full rounded-lg border border-[#DCE7EE] bg-[#041D27] text-[#E6F7F4] font-mono text-[11px] leading-relaxed p-3"
                  />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E7F0F5]">
              <button
                type="button"
                onClick={() => void handleFinish()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#F6C8C3] text-[#C93628] text-xs font-bold hover:bg-[#FDECEA]"
              >
                <Square className="w-3.5 h-3.5" /> End &amp; Finalize MP4 Now
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {session.questions.length < 8 && (
                  <button
                    type="button"
                    disabled={askingFollowUp}
                    onClick={() => void handleAskFollowUp()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#0D6472]/40 bg-[#E7F3F8] hover:bg-[#D5EAF2] text-[#063B47] text-xs font-bold disabled:opacity-50"
                  >
                    {askingFollowUp ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[#0D6472]" />
                    )}
                    {askingFollowUp ? 'Generating…' : 'Ask AI Follow-Up'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleNextQuestion()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-bold"
                >
                  {currentQIdx < session.questions.length - 1
                    ? 'Next Question'
                    : 'Complete Interview & Process MP4'}
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PHASE 3: REAL-TIME PROCESSING PIPELINE */}
      {phase === 'processing' && session && (
        <div className="glass-panel rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#063B47]">Interview Recording Pipeline Status</h2>
              <p className="text-xs text-[#526872] mt-0.5">
                Format: <strong className="uppercase">{session.recordingFormat}</strong> · Duration:{' '}
                <strong>{formatTime(session.videoDurationSec)}</strong> · Status:{' '}
                <strong className="uppercase">{session.completionStatus.replace(/_/g, ' ')}</strong>
              </p>
            </div>
            <div className="flex items-center gap-2">
              {session.aiAnalysisStatus === 'completed' && (
                <button
                  type="button"
                  onClick={() => void handleOpenCoaching(session.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D8F59] text-white text-xs font-semibold"
                >
                  <MessageSquareHeart className="w-3.5 h-3.5" /> View Coaching Feedback
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setPhase('lobby');
                  setSession(null);
                }}
                className="px-4 py-2 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47]"
              >
                Back to Lobby
              </button>
            </div>
          </div>

          {session.lastError && (
            <div className="rounded-xl bg-[#FFF8E1] border border-[#F0D98A] p-4 text-xs text-[#8A6204]">
              <strong>Processing Note:</strong> {session.lastError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {session.processingJobs.map((job) => (
              <div key={job.stage} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3.5 flex items-start gap-3">
                {job.status === 'completed' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#1D8F59] shrink-0 mt-0.5" />
                ) : job.status === 'running' ? (
                  <Loader2 className="w-4 h-4 text-[#0D6472] animate-spin shrink-0 mt-0.5" />
                ) : job.status === 'failed' ? (
                  <AlertTriangle className="w-4 h-4 text-[#C93628] shrink-0 mt-0.5" />
                ) : (
                  <Clock className="w-4 h-4 text-[#8DA0AA] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="font-bold text-[#063B47]">{job.label}</p>
                  <p className="text-[11px] text-[#526872]">{job.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CANDIDATE-SAFE COACHING FEEDBACK MODAL */}
      {coachingOpen && (
        <div className="fixed inset-0 z-50 bg-[#041D27]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#DCE7EE] shadow-2xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 space-y-5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono uppercase font-semibold text-[#1D8F59] inline-flex items-center gap-1.5">
                  <MessageSquareHeart className="w-3.5 h-3.5" /> Candidate Coaching Feedback
                </p>
                <h2 className="text-lg font-bold text-[#063B47] mt-0.5">
                  {coachingData?.jobTitle || 'Loading coaching insights…'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCoachingOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#F3F8FB] text-[#526872]"
                aria-label="Close coaching feedback"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {coachingLoading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-[#526872]">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading your personalized coaching tips…
              </div>
            ) : coachingData ? (
              <div className="space-y-4">
                <p className="text-[#0C232B] leading-relaxed bg-[#F3F8FB] border border-[#DCE7EE] rounded-xl p-3.5">
                  {coachingData.summaryMessage}
                </p>

                {coachingData.status === 'ready' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl bg-[#E8F8F0] border border-[#BCEAD2] p-3.5 space-y-1.5">
                        <p className="font-bold text-[#146B41]">What You Did Well</p>
                        {coachingData.strengths.length > 0 ? (
                          coachingData.strengths.map((s, idx) => <p key={idx}>• {s}</p>)
                        ) : (
                          <p className="text-[#526872]">Clear participation across all recorded prompts.</p>
                        )}
                      </div>
                      <div className="rounded-xl bg-[#FFF8E1] border border-[#F0D98A] p-3.5 space-y-1.5">
                        <p className="font-bold text-[#8A6204]">Areas to Practice Next</p>
                        {coachingData.growthAreas.length > 0 ? (
                          coachingData.growthAreas.map((g, idx) => <p key={idx}>• {g}</p>)
                        ) : (
                          <p className="text-[#526872]">Keep reinforcing concrete production examples.</p>
                        )}
                      </div>
                    </div>

                    {coachingData.questionTips.length > 0 && (
                      <div className="space-y-2.5">
                        <h3 className="text-sm font-bold text-[#063B47]">Question-by-Question Tips</h3>
                        {coachingData.questionTips.map((qt) => (
                          <div key={qt.questionNumber} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3.5 space-y-1.5">
                            <p className="font-mono text-[10px] font-bold text-[#0D6472]">
                              Q{qt.questionNumber} · {qt.category.toUpperCase()}
                            </p>
                            <p className="font-semibold text-[#063B47]">{qt.question}</p>
                            {qt.strengthHighlights.length > 0 && (
                              <p className="text-[#146B41]">
                                <strong>Strength:</strong> {qt.strengthHighlights.join(' · ')}
                              </p>
                            )}
                            {qt.coachingTips.length > 0 && (
                              <p className="text-[#8A6204]">
                                <strong>Tip:</strong> {qt.coachingTips.join(' · ')}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                <div className="rounded-xl border border-[#DCE7EE] p-3 flex items-start gap-2 text-[11px] text-[#526872]">
                  <ShieldCheck className="w-4 h-4 text-[#0D6472] shrink-0 mt-0.5" />
                  <span>{coachingData.fairnessNote}</span>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};

