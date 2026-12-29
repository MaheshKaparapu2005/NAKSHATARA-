import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Code2,
  Eye,
  FileBarChart2,
  Fingerprint,
  IdCard,
  Lock,
  Maximize2,
  Mic,
  MicOff,
  Printer,
  Radar,
  RefreshCw,
  ScanFace,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  Volume2,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from './ToastProvider';
import { ThemeToggle } from './ThemeToggle';
import {
  captureCompressedSnapshot,
  drawFaceTrackingOverlay,
  FaceAndProctorEngine,
  type FaceTrackingResult,
} from '../utils/faceAndProctorEngine';
import type {
  AdaptiveDifficultyLevel,
  IdProofType,
  ProctoredInterviewSession,
  ProctorViolationType,
} from '../../shared/types.ts';

interface OpenJobOption {
  id: string;
  title: string;
}

interface ScheduledInterviewOption {
  id: string;
  jobTitle: string;
  round: string;
  scheduledDate: string;
  scheduledTime: string;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const ID_OPTIONS: { value: IdProofType; label: string; placeholder: string }[] = [
  { value: 'passport', label: 'Passport', placeholder: 'e.g. M1234567' },
  { value: 'aadhaar_masked', label: 'Masked Aadhaar (last 4)', placeholder: 'e.g. XXXX-XXXX-4321' },
  { value: 'driving_license', label: 'Driving License', placeholder: 'e.g. KA01-2020-0012345' },
  { value: 'pan_card', label: 'PAN Card', placeholder: 'e.g. ABCDE1234F' },
  { value: 'govt_employee_id', label: 'Govt / Employee ID', placeholder: 'e.g. EMP-8842' },
  { value: 'college_id', label: 'University / College ID', placeholder: 'e.g. 20CS0142' },
];

const DIFF_BADGE: Record<AdaptiveDifficultyLevel, { label: string; cls: string }> = {
  foundational: { label: 'FOUNDATIONAL', cls: 'bg-[#2896E6]/20 text-[#9AD6FF] border-[#2896E6]/40' },
  standard: { label: 'STANDARD', cls: 'bg-[#2BB673]/20 text-[#8FF2C0] border-[#2BB673]/40' },
  senior: { label: 'SENIOR', cls: 'bg-[#F0C43C]/20 text-[#F9E18B] border-[#F0C43C]/40' },
  staff: { label: 'STAFF / PRINCIPAL', cls: 'bg-[#E94B3C]/25 text-[#FFB4AD] border-[#E94B3C]/50' },
};

function fileToCompressedDataUrl(file: File, maxWidth = 720, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(160, Math.round(img.width * scale));
        canvas.height = Math.max(120, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Could not decode uploaded image.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export const ProctoredAiInterviewRoom: React.FC<{ openJobs: OpenJobOption[] }> = ({ openJobs }) => {
  const { apiFetch } = useAuth();
  const { subscribeProctorWarning } = useRealtime();
  const { notify } = useToast();

  // Lobby & session state
  const [sessions, setSessions] = useState<ProctoredInterviewSession[]>([]);
  const [scheduled, setScheduled] = useState<ScheduledInterviewOption[]>([]);
  const [active, setActive] = useState<ProctoredInterviewSession | null>(null);
  const [view, setView] = useState<'lobby' | 'id_gate' | 'liveness' | 'locked' | 'report'>('lobby');
  const [loading, setLoading] = useState(true);

  // New session form
  const [selectedJobId, setSelectedJobId] = useState(openJobs[0]?.id || '');
  const [selectedInterviewId, setSelectedInterviewId] = useState('');
  const [totalQuestions, setTotalQuestions] = useState(4);
  const [maxStrikes, setMaxStrikes] = useState(3);
  const [startingDifficulty, setStartingDifficulty] = useState<AdaptiveDifficultyLevel>('standard');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [creating, setCreating] = useState(false);

  // ID Verification state
  const [idType, setIdType] = useState<IdProofType>('passport');
  const [declaredIdNumber, setDeclaredIdNumber] = useState('');
  const [idImageDataUrl, setIdImageDataUrl] = useState<string | null>(null);
  const [selfieDataUrl, setSelfieDataUrl] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState(false);
  const [idError, setIdError] = useState('');

  // Camera / CV / Audio live refs & state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const engineRef = useRef<FaceAndProctorEngine | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const speechRef = useRef<BrowserSpeechRecognition | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [mediaErr, setMediaErr] = useState('');
  const [trackState, setTrackState] = useState<FaceTrackingResult>({
    faceCount: 0,
    boxes: [],
    gazeStatus: 'off_frame',
    headPoseScore: 0,
    lightingScore: 0,
    cameraBlocked: false,
    motionEnergy: 0,
    trackerMode: 'cv_hybrid',
  });
  const [audioLevel, setAudioLevel] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Liveness steps
  const [centerDone, setCenterDone] = useState(false);
  const [leftDone, setLeftDone] = useState(false);
  const [rightDone, setRightDone] = useState(false);
  const [motionDone, setMotionDone] = useState(false);
  const [singleScreenConfirmed, setSingleScreenConfirmed] = useState(false);
  const [savingLiveness, setSavingLiveness] = useState(false);
  const [startingRoom, setStartingRoom] = useState(false);

  // Locked room interview state
  const [roomTab, setRoomTab] = useState<'interview' | 'code'>('interview');
  const [answerText, setAnswerText] = useState('');
  const [answerSource, setAnswerSource] = useState<'web_speech' | 'typed'>('typed');
  const [listening, setListening] = useState(false);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [turnElapsed, setTurnElapsed] = useState(0);
  const [sessionElapsed, setSessionElapsed] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [lastTurnFeedback, setLastTurnFeedback] = useState<{ score: number; note: string; diffShift: string } | null>(null);
  const [codeDraft, setCodeDraft] = useState('');
  const [submittingCode, setSubmittingCode] = useState(false);
  const [auditingFrame, setAuditingFrame] = useState(false);
  const [autoVisionScan, setAutoVisionScan] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [activeWarningBanner, setActiveWarningBanner] = useState<{ id: string; senderName: string; message: string } | null>(null);
  const [violationModal, setViolationModal] = useState<{ title: string; detail: string; strike: number; max: number; trust: number } | null>(null);
  const [watermarkTick, setWatermarkTick] = useState(() => new Date().toLocaleTimeString());

  // Consecutive anomaly timers so transient blips don't spam violations
  const noFaceTicksRef = useRef(0);
  const multiFaceTicksRef = useRef(0);
  const lookingAwayTicksRef = useRef(0);
  const blockedTicksRef = useRef(0);
  const audioAnomalyTicksRef = useRef(0);
  const lastViolationAtRef = useRef<Record<string, number>>({});
  const violationPendingRef = useRef(false);
  const activeRef = useRef<ProctoredInterviewSession | null>(null);
  activeRef.current = active;
  const viewRef = useRef(view);
  viewRef.current = view;

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ sessions: ProctoredInterviewSession[]; scheduledInterviews: ScheduledInterviewOption[] }>(
        '/api/proctored/candidate/sessions'
      );
      setSessions(res.sessions);
      setScheduled(res.scheduledInterviews);
    } catch (err) {
      notify('Unable to load proctored interviews', 'error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  // Listen to live HR proctor warnings via SSE even inside Lockdown Mode
  useEffect(() => {
    return subscribeProctorWarning(({ sessionId, warning }) => {
      if (activeRef.current && activeRef.current.id === sessionId) {
        setActiveWarningBanner({ id: warning.id, senderName: warning.senderName, message: warning.message });
        notify(`Live Proctor Message from ${warning.senderName}`, 'warning', warning.message);
      }
    });
  }, [subscribeProctorWarning, notify]);

  const stopCamera = useCallback(() => {
    if (speechRef.current) {
      try {
        speechRef.current.onend = null;
        speechRef.current.stop();
      } catch {
        // ignore
      }
      speechRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
      analyserRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    engineRef.current?.dispose();
    engineRef.current = null;
    setCameraReady(false);
    setListening(false);
  }, []);

  const startCamera = useCallback(async () => {
    setMediaErr('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaErr('Webcam/microphone access is not available in this browser.');
      return false;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: true,
      });
      streamRef.current = stream;
      engineRef.current = new FaceAndProctorEngine();
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      analyserRef.current = analyser;
      setCameraReady(true);
      return true;
    } catch (err) {
      setMediaErr(`Camera/mic permission needed: ${(err as Error).message}`);
      return false;
    }
  }, [stopCamera]);

  // Attach live stream whenever view switches with a mounted <video>
  useEffect(() => {
    if (cameraReady && streamRef.current && videoRef.current && videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [view, cameraReady]);

  useEffect(() => {
    return () => {
      stopCamera();
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, [stopCamera]);

  // Log violation to server with per-type debounce
  const reportViolation = useCallback(
    async (type: ProctorViolationType, description: string, withSnapshot = false) => {
      const sess = activeRef.current;
      if (!sess || viewRef.current !== 'locked') return;
      if (sess.status === 'completed' || sess.status === 'terminated_integrity') return;

      const now = Date.now();
      const last = lastViolationAtRef.current[type] || 0;
      if (now - last < 4000 || violationPendingRef.current) return;
      lastViolationAtRef.current[type] = now;
      violationPendingRef.current = true;

      try {
        const snapshot = withSnapshot && videoRef.current
          ? captureCompressedSnapshot(videoRef.current, 420, 0.6, true) || undefined
          : undefined;
        const res = await apiFetch<{ session: ProctoredInterviewSession; event: { severity: string; description: string } }>(
          `/api/proctored/candidate/sessions/${sess.id}/violation`,
          {
            method: 'POST',
            body: JSON.stringify({
              type,
              description,
              snapshotDataUrl: snapshot,
              telemetry: {
                faceCount: trackState.faceCount,
                gazeStatus: trackState.gazeStatus,
                audioLevel,
                windowFocused: document.hasFocus(),
                fullscreenActive: Boolean(document.fullscreenElement),
              },
            }),
          }
        );
        setActive(res.session);
        if (res.session.status === 'paused_violation' || res.session.status === 'terminated_integrity') {
          setViolationModal({
            title: res.session.status === 'terminated_integrity' ? 'Interview Locked — Max Strikes Reached' : 'Malpractice / Focus Alert Logged',
            detail: description,
            strike: res.session.strikeCount,
            max: res.session.maxStrikes,
            trust: res.session.trustScore,
          });
        } else {
          notify('Integrity event recorded', 'warning', description);
        }
      } catch {
        // ignore transient network errors
      } finally {
        violationPendingRef.current = false;
      }
    },
    [apiFetch, audioLevel, notify, trackState.faceCount, trackState.gazeStatus]
  );

  // Continuous Real-Time Face Tracking + Liveness + Audio Monitor loop
  useEffect(() => {
    if (!cameraReady || (view !== 'liveness' && view !== 'locked' && view !== 'id_gate')) return;

    const audioBins = new Uint8Array(32);
    const interval = window.setInterval(async () => {
      if (analyserRef.current) {
        analyserRef.current.getByteFrequencyData(audioBins);
        const avg = audioBins.reduce((s, v) => s + v, 0) / audioBins.length;
        const level = Math.min(100, Math.round((avg / 145) * 100));
        setAudioLevel(level);

        if (viewRef.current === 'locked' && !listening && level > 78) {
          audioAnomalyTicksRef.current += 1;
          if (audioAnomalyTicksRef.current >= 5) {
            audioAnomalyTicksRef.current = 0;
            void reportViolation('audio_anomaly', 'Sustained loud background voice or audio spike detected while muted.', false);
          }
        } else {
          audioAnomalyTicksRef.current = 0;
        }
      }

      if (!videoRef.current || !engineRef.current) return;
      const result = await engineRef.current.analyze(videoRef.current);
      setTrackState(result);

      if (overlayCanvasRef.current) {
        drawFaceTrackingOverlay(
          overlayCanvasRef.current,
          result,
          viewRef.current === 'locked' ? 'PROCTOR LOCK' : 'FACE TRACK'
        );
      }

      // Auto-advance Liveness Challenge steps
      if (viewRef.current === 'liveness' && !result.cameraBlocked) {
        if (result.faceCount === 1 && result.gazeStatus === 'center') setCenterDone(true);
        if (result.faceCount === 1 && result.gazeStatus === 'left') setLeftDone(true);
        if (result.faceCount === 1 && result.gazeStatus === 'right') setRightDone(true);
        if (result.faceCount === 1 && result.motionEnergy >= 9) setMotionDone(true);
      }

      // Continuous malpractice detection during locked interview
      const sess = activeRef.current;
      if (viewRef.current === 'locked' && sess && sess.status === 'live') {
        if (result.cameraBlocked) {
          blockedTicksRef.current += 1;
          if (blockedTicksRef.current >= 3) {
            blockedTicksRef.current = 0;
            void reportViolation('camera_blocked', 'Camera lens appears dark or obstructed.', true);
          }
        } else blockedTicksRef.current = 0;

        if (result.faceCount === 0 && !result.cameraBlocked) {
          noFaceTicksRef.current += 1;
          if (noFaceTicksRef.current >= 7) {
            noFaceTicksRef.current = 0;
            void reportViolation('no_face', 'No candidate face detected in front of the camera for over 5 seconds.', true);
          }
        } else noFaceTicksRef.current = 0;

        if (result.faceCount > 1) {
          multiFaceTicksRef.current += 1;
          if (multiFaceTicksRef.current >= 3) {
            multiFaceTicksRef.current = 0;
            void reportViolation('multiple_faces', `${result.faceCount} faces detected inside the interview frame simultaneously.`, true);
          }
        } else multiFaceTicksRef.current = 0;

        if (result.faceCount === 1 && result.gazeStatus !== 'center') {
          lookingAwayTicksRef.current += 1;
          if (lookingAwayTicksRef.current >= 9) {
            lookingAwayTicksRef.current = 0;
            void reportViolation('looking_away', `Sustained gaze directed ${result.gazeStatus} away from the screen.`, true);
          }
        } else lookingAwayTicksRef.current = 0;
      }
    }, 750);

    return () => window.clearInterval(interval);
  }, [cameraReady, listening, reportViolation, view]);

  // Periodic server telemetry heartbeat & watermark clock
  useEffect(() => {
    if (view !== 'locked' || !active) return;
    const id = window.setInterval(() => {
      setSessionElapsed((s) => s + 1);
      setTurnElapsed((s) => s + 1);
      setWatermarkTick(new Date().toLocaleTimeString());
    }, 1000);

    const hb = window.setInterval(() => {
      if (!activeRef.current) return;
      void apiFetch(`/api/proctored/candidate/sessions/${activeRef.current.id}/telemetry`, {
        method: 'POST',
        body: JSON.stringify({
          faceCount: trackState.faceCount,
          gazeStatus: trackState.gazeStatus,
          headPoseScore: trackState.headPoseScore,
          lightingScore: trackState.lightingScore,
          audioLevel,
          cameraBlocked: trackState.cameraBlocked,
          fullscreenActive: Boolean(document.fullscreenElement),
          windowFocused: document.hasFocus(),
          trackerMode: trackState.trackerMode,
        }),
      }).catch(() => {});
    }, 5000);

    return () => {
      window.clearInterval(id);
      window.clearInterval(hb);
    };
  }, [active, apiFetch, audioLevel, trackState, view]);

  // Fullscreen & Window Lockdown Security Guards (active ONLY inside 'locked' view)
  useEffect(() => {
    if (view !== 'locked') return;

    const handleVisibility = () => {
      if (document.hidden) {
        void reportViolation('tab_switch', 'Candidate switched away from the locked interview tab.', true);
      }
    };
    const handleBlur = () => {
      void reportViolation('window_blur', 'Interview window lost OS/browser focus.', true);
    };
    const handleFullscreen = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!fs && activeRef.current?.status === 'live') {
        void reportViolation('fullscreen_exit', 'Candidate exited mandatory fullscreen lockdown mode.', true);
      }
    };
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      void reportViolation('right_click_attempt', 'Right-click context menu blocked during locked interview.', false);
    };
    const handleCopyPaste = (e: ClipboardEvent) => {
      e.preventDefault();
      void reportViolation('copy_paste_attempt', `Clipboard action (${e.type}) blocked inside locked interview.`, false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const blocked =
        k === 'f12' ||
        k === 'printscreen' ||
        (ctrl && e.shiftKey && ['i', 'j', 'c', 's', '3', '4', '5'].includes(k)) ||
        (ctrl && ['u', 'p', 's'].includes(k));
      if (blocked) {
        e.preventDefault();
        e.stopPropagation();
        void reportViolation('shortcut_blocked', `Restricted shortcut (${e.key}) blocked in lockdown mode.`, false);
      }
    };
    const handleResize = () => {
      if (window.outerWidth - window.innerWidth > 220 || window.outerHeight - window.innerHeight > 220) {
        void reportViolation('devtools_heuristic', 'Large docked viewport change detected (possible DevTools panel).', false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreen);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopyPaste);
    document.addEventListener('cut', handleCopyPaste);
    document.addEventListener('paste', handleCopyPaste);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreen);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopyPaste);
      document.removeEventListener('cut', handleCopyPaste);
      document.removeEventListener('paste', handleCopyPaste);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [reportViolation, view]);

  // Optional periodic AI Vision frame audit inside locked room
  useEffect(() => {
    if (view !== 'locked' || !autoVisionScan || !cameraReady || !active) return;
    const id = window.setInterval(() => {
      if (activeRef.current?.status === 'live') {
        void handleRunVisionAudit(true);
      }
    }, 45000);
    return () => window.clearInterval(id);
  });

  const enterFullscreenLock = async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      }
    } catch {
      // Iframes may block requestFullscreen; our fixed full-viewport lockdown shell still enforces focus/copy/tab guards!
      setIsFullscreen(false);
    }
  };

  // ---------------- Action Handlers ----------------

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentAccepted) {
      notify('Consent required', 'warning', 'Accept the biometric, ID proof, and lockdown monitoring notice to proceed.');
      return;
    }
    setCreating(true);
    try {
      const selectedJob = openJobs.find((j) => j.id === selectedJobId);
      const res = await apiFetch<{ session: ProctoredInterviewSession }>('/api/proctored/candidate/sessions', {
        method: 'POST',
        body: JSON.stringify({
          interviewId: selectedInterviewId || undefined,
          jobId: selectedJobId || undefined,
          jobTitle: selectedJob?.title,
          totalQuestions,
          maxStrikes,
          startingDifficulty,
          consentAccepted: true,
        }),
      });
      setActive(res.session);
      setSessions((prev) => [res.session, ...prev]);
      setIdImageDataUrl(null);
      setSelfieDataUrl(null);
      setDeclaredIdNumber('');
      setCenterDone(false);
      setLeftDone(false);
      setRightDone(false);
      setMotionDone(false);
      setView('id_gate');
      void startCamera();
    } catch (err) {
      notify('Could not create session', 'error', (err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleCaptureIdFromCam = () => {
    if (!videoRef.current) return;
    const snap = captureCompressedSnapshot(videoRef.current, 720, 0.82, false);
    if (snap) {
      setIdImageDataUrl(snap);
      notify('ID proof captured', 'success', 'Ensure text and portrait are clear and glare-free.');
    }
  };

  const handleCaptureSelfieFromCam = () => {
    if (!videoRef.current) return;
    const snap = captureCompressedSnapshot(videoRef.current, 640, 0.82, true);
    if (snap) {
      setSelfieDataUrl(snap);
      notify('Live selfie captured', 'success');
    }
  };

  const handleIdUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await fileToCompressedDataUrl(file);
      setIdImageDataUrl(url);
      notify('ID image loaded', 'success', file.name);
    } catch (err) {
      notify('Upload failed', 'error', (err as Error).message);
    }
  };

  const handleVerifyId = async (mode: 'gemini_vision' | 'manual_hr_review') => {
    if (!active) return;
    if (declaredIdNumber.trim().length < 4) {
      setIdError('Enter at least the last 4 characters of your ID number.');
      return;
    }
    if (mode === 'gemini_vision' && (!idImageDataUrl || !selfieDataUrl)) {
      setIdError('Capture or upload your ID card AND capture a live webcam selfie first.');
      return;
    }
    setIdError('');
    setVerifyingId(true);
    try {
      const res = await apiFetch<{ session: ProctoredInterviewSession }>(
        `/api/proctored/candidate/sessions/${active.id}/verify-id`,
        {
          method: 'POST',
          body: JSON.stringify({
            idType,
            declaredIdNumber: declaredIdNumber.trim(),
            idImageDataUrl: idImageDataUrl || undefined,
            selfieDataUrl: selfieDataUrl || undefined,
            mode,
          }),
        }
      );
      setActive(res.session);
      const rec = res.session.idVerification?.aiRecommendation;
      notify(
        mode === 'gemini_vision' ? 'AI Identity Verification Complete' : 'Queued for Human HR Verification',
        rec === 'retake_required' ? 'warning' : 'success',
        res.session.idVerification?.aiRationale
      );
    } catch (err) {
      setIdError((err as Error).message);
    } finally {
      setVerifyingId(false);
    }
  };

  const handleCompleteLiveness = async () => {
    if (!active) return;
    if (!singleScreenConfirmed) {
      notify('Confirm single-monitor rule', 'warning');
      return;
    }
    setSavingLiveness(true);
    try {
      const score = [centerDone, leftDone, rightDone, motionDone].filter(Boolean).length * 25;
      const res = await apiFetch<{ session: ProctoredInterviewSession }>(
        `/api/proctored/candidate/sessions/${active.id}/liveness`,
        {
          method: 'POST',
          body: JSON.stringify({
            centerHoldCompleted: centerDone,
            turnLeftCompleted: leftDone,
            turnRightCompleted: rightDone,
            blinkOrMotionCompleted: motionDone,
            livenessScore: score,
            environmentCheck: {
              cameraOk: cameraReady,
              micOk: true,
              fullscreenReady: Boolean(document.documentElement.requestFullscreen),
              lightingScore: trackState.lightingScore || 75,
              noiseFloorLevel: audioLevel,
              singleScreenConfirmed,
            },
          }),
        }
      );
      setActive(res.session);
      notify('Liveness verified', 'success', 'Ready to enter Locked AI Interview Mode.');
    } catch (err) {
      notify('Could not save liveness check', 'error', (err as Error).message);
    } finally {
      setSavingLiveness(false);
    }
  };

  const handleEnterLockedInterview = async () => {
    if (!active) return;
    setStartingRoom(true);
    try {
      await enterFullscreenLock();
      const res = await apiFetch<{ session: ProctoredInterviewSession }>(
        `/api/proctored/candidate/sessions/${active.id}/start`,
        { method: 'POST' }
      );
      setActive(res.session);
      setCodeDraft(res.session.codeChallenge?.starterCode || '');
      setTurnElapsed(0);
      setSessionElapsed(0);
      setRoomTab('interview');
      setView('locked');
      notify('Lockdown Mode Active', 'info', 'All windows, tabs, and clipboard actions are now monitored.');
    } catch (err) {
      notify('Failed to start interview', 'error', (err as Error).message);
    } finally {
      setStartingRoom(false);
    }
  };

  const handleResumeAfterViolation = async () => {
    if (!active) return;
    if (active.status === 'terminated_integrity') {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      setViolationModal(null);
      setView('report');
      stopCamera();
      return;
    }
    try {
      await enterFullscreenLock();
      const res = await apiFetch<{ session: ProctoredInterviewSession }>(
        `/api/proctored/candidate/sessions/${active.id}/resume`,
        { method: 'POST' }
      );
      setActive(res.session);
      setViolationModal(null);
    } catch (err) {
      notify('Cannot resume', 'error', (err as Error).message);
    }
  };

  const handleRunVisionAudit = async (silent = false) => {
    if (!active || !videoRef.current) return;
    const snap = captureCompressedSnapshot(videoRef.current, 560, 0.72, false);
    if (!snap) return;
    if (!silent) setAuditingFrame(true);
    try {
      const res = await apiFetch<{
        session: ProctoredInterviewSession;
        audit: { flagged: boolean; summary: string; suspiciousObjects: string[] };
      }>(`/api/proctored/candidate/sessions/${active.id}/frame-audit`, {
        method: 'POST',
        body: JSON.stringify({ frameDataUrl: snap }),
      });
      setActive(res.session);
      if (res.audit.flagged) {
        if (res.session.status === 'paused_violation' || res.session.status === 'terminated_integrity') {
          setViolationModal({
            title: 'AI Vision Malpractice Detection Alert',
            detail: res.audit.summary,
            strike: res.session.strikeCount,
            max: res.session.maxStrikes,
            trust: res.session.trustScore,
          });
        } else {
          notify('AI Vision Alert', 'warning', res.audit.summary);
        }
      } else if (!silent) {
        notify('AI Vision Scan Clear', 'success', res.audit.summary);
      }
    } catch (err) {
      if (!silent) notify('AI frame scan unavailable', 'warning', (err as Error).message);
    } finally {
      if (!silent) setAuditingFrame(false);
    }
  };

  const toggleDictation = () => {
    if (listening && speechRef.current) {
      speechRef.current.stop();
      speechRef.current = null;
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      notify('Live dictation unavailable', 'warning', 'Please type your answer in the editor below.');
      return;
    }
    const sr = new Ctor();
    sr.continuous = true;
    sr.interimResults = true;
    sr.lang = 'en-IN';
    sr.onresult = (ev) => {
      let finals = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) finals += `${ev.results[i][0].transcript} `;
      }
      if (finals.trim()) {
        setAnswerSource('web_speech');
        setAnswerText((prev) => `${prev} ${finals}`.trim());
      }
    };
    sr.onerror = () => setListening(false);
    sr.onend = () => setListening(false);
    try {
      sr.start();
      speechRef.current = sr;
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const handleSpeakQuestion = async (text: string) => {
    if (!active || speaking) return;
    setSpeaking(true);
    try {
      const res = await apiFetch<{ data: string; mimeType: string }>(
        `/api/proctored/candidate/sessions/${active.id}/speak`,
        { method: 'POST', body: JSON.stringify({ text }) }
      );
      const audio = new Audio(`data:${res.mimeType};base64,${res.data}`);
      ttsAudioRef.current = audio;
      audio.onended = () => setSpeaking(false);
      audio.onerror = () => setSpeaking(false);
      await audio.play();
    } catch (err) {
      setSpeaking(false);
      notify('Voice readout unavailable', 'warning', (err as Error).message);
    }
  };

  const handleSubmitAnswer = async () => {
    if (!active || answerText.trim().length < 8) {
      notify('Write or speak a fuller answer first', 'warning');
      return;
    }
    if (listening && speechRef.current) {
      speechRef.current.stop();
      setListening(false);
    }
    const prevDiff = active.adaptiveDifficulty;
    setSubmittingAnswer(true);
    try {
      const res = await apiFetch<{
        session: ProctoredInterviewSession;
        scored: { aiScore: number; evidenceNote: string };
        nextDifficulty: AdaptiveDifficultyLevel;
        nextQuestionGenerated: boolean;
      }>(`/api/proctored/candidate/sessions/${active.id}/answer`, {
        method: 'POST',
        body: JSON.stringify({
          answer: answerText.trim(),
          transcriptSource: answerSource,
          elapsedSeconds: turnElapsed,
        }),
      });
      setActive(res.session);
      setAnswerText('');
      setAnswerSource('typed');
      setTurnElapsed(0);
      const shift =
        res.nextDifficulty !== prevDiff
          ? `Difficulty shifted: ${prevDiff} → ${res.nextDifficulty}`
          : `Difficulty maintained: ${res.nextDifficulty}`;
      setLastTurnFeedback({ score: res.scored.aiScore, note: res.scored.evidenceNote, diffShift: shift });
      notify(`Answer scored ${res.scored.aiScore}/100`, 'success', shift);
      if (!res.nextQuestionGenerated && res.session.codeChallenge && !res.session.codeChallenge.submission) {
        setRoomTab('code');
        notify('All questions answered', 'info', 'Complete the optional live coding challenge or finish interview.');
      }
    } catch (err) {
      notify('Answer evaluation failed', 'error', (err as Error).message);
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleSubmitCode = async () => {
    if (!active || !codeDraft.trim()) return;
    setSubmittingCode(true);
    try {
      const res = await apiFetch<{ session: ProctoredInterviewSession }>(
        `/api/proctored/candidate/sessions/${active.id}/code-submit`,
        { method: 'POST', body: JSON.stringify({ submission: codeDraft }) }
      );
      setActive(res.session);
      notify('Code evaluated', 'success', `Score: ${res.session.codeChallenge?.aiScore}/100`);
    } catch (err) {
      notify('Code review failed', 'error', (err as Error).message);
    } finally {
      setSubmittingCode(false);
    }
  };

  const handleFinishSession = async () => {
    if (!active) return;
    setCompleting(true);
    try {
      const res = await apiFetch<{ session: ProctoredInterviewSession }>(
        `/api/proctored/candidate/sessions/${active.id}/complete`,
        { method: 'POST' }
      );
      setActive(res.session);
      setSessions((prev) => [res.session, ...prev.filter((s) => s.id !== res.session.id)]);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      stopCamera();
      setView('report');
      notify('Integrity & AI Report Ready', 'success');
    } catch (err) {
      notify('Report generation failed', 'error', (err as Error).message);
    } finally {
      setCompleting(false);
    }
  };

  const handleAckWarning = async () => {
    if (!active || !activeWarningBanner) return;
    try {
      await apiFetch(`/api/proctored/candidate/sessions/${active.id}/warnings/${activeWarningBanner.id}/ack`, {
        method: 'POST',
      });
    } catch {
      // ignore
    }
    setActiveWarningBanner(null);
  };

  const currentTurn = active?.turns[active.turns.length - 1];
  const allQuestionsAnswered = Boolean(active && active.turns.length >= active.totalQuestions && currentTurn?.candidateAnswer);
  const allLivenessDone = centerDone && leftDone && rightDone && motionDone;
  const formatClock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  // =========================================================================
  // VIEW 4: FULLSCREEN WINDOW-LOCKED AI PROCTORED INTERVIEW
  // =========================================================================
  if (view === 'locked' && active) {
    return (
      <div className="fixed inset-0 z-[9990] bg-[#041D27] text-white flex flex-col overflow-hidden select-none">
        {/* Moving Anti-Leak Dynamic Watermark */}
        <div className="pointer-events-none fixed inset-0 z-[9991] overflow-hidden opacity-[0.06] flex flex-wrap gap-16 p-10 -rotate-12 items-center justify-center">
          {Array.from({ length: 12 }).map((_, idx) => (
            <span key={idx} className="font-mono text-xs tracking-widest whitespace-nowrap">
              {active.candidateName.toUpperCase()} • {active.sessionCode} • {watermarkTick}
            </span>
          ))}
        </div>

        {/* Locked Command Bar */}
        <header className="relative z-[9992] h-14 px-5 bg-[#063B47] border-b border-white/15 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#E94B3C] text-white text-[10px] font-bold font-mono tracking-wide shrink-0">
              <Lock className="w-3 h-3" /> LOCKDOWN ACTIVE
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold truncate">{active.jobTitle}</p>
              <p className="text-[10px] font-mono text-[#A8C9D4]">{active.sessionCode} · {isFullscreen ? 'FULLSCREEN LOCKED' : 'VIEWPORT LOCKED'}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 font-mono text-xs">
            <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/30 border border-white/10">
              <ShieldCheck className="w-3.5 h-3.5 text-[#2BB673]" />
              <span>TRUST</span>
              <span className={active.trustScore >= 80 ? 'text-[#2BB673] font-bold' : active.trustScore >= 55 ? 'text-[#F0C43C] font-bold' : 'text-[#E94B3C] font-bold'}>
                {active.trustScore}%
              </span>
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/30 border border-white/10">
              <ShieldAlert className={`w-3.5 h-3.5 ${active.strikeCount > 0 ? 'text-[#E94B3C]' : 'text-[#A8C9D4]'}`} />
              <span>STRIKES {active.strikeCount}/{active.maxStrikes}</span>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-black/30 border border-white/10 text-[#F0C43C]">
              {formatClock(sessionElapsed)}
            </span>
            <ThemeToggle variant="onDark" />
            {!isFullscreen && (
              <button
                type="button"
                onClick={() => void enterFullscreenLock()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#2896E6] text-white text-[11px] font-sans font-semibold hover:opacity-90"
              >
                <Maximize2 className="w-3 h-3" /> Lock Fullscreen
              </button>
            )}
          </div>
        </header>

        {/* Live HR Proctor Warning Banner */}
        {activeWarningBanner && (
          <div className="relative z-[9993] bg-[#F0C43C] text-[#063B47] px-5 py-2.5 flex items-center justify-between gap-4 text-xs font-semibold">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Live Proctor ({activeWarningBanner.senderName}): {activeWarningBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => void handleAckWarning()}
              className="px-3 py-1 rounded-md bg-[#063B47] text-white text-[11px] shrink-0"
            >
              Acknowledge
            </button>
          </div>
        )}

        {/* Main Locked Workspace */}
        <div className="relative z-[9992] flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Adaptive AI Interview + Live Code Sandbox */}
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg bg-white/8 border border-white/12 p-1">
                <button
                  type="button"
                  onClick={() => setRoomTab('interview')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold ${
                    roomTab === 'interview' ? 'bg-[#0D6472] text-white' : 'text-[#A8C9D4] hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" /> Adaptive Interview ({Math.min(active.turns.length, active.totalQuestions)}/{active.totalQuestions})
                </button>
                {active.codeChallenge && (
                  <button
                    type="button"
                    onClick={() => setRoomTab('code')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold ${
                      roomTab === 'code' ? 'bg-[#0D6472] text-white' : 'text-[#A8C9D4] hover:text-white'
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" /> Live Code Pad
                    {active.codeChallenge.submission && <CheckCircle2 className="w-3 h-3 text-[#2BB673]" />}
                  </button>
                )}
              </div>

              <span className={`px-2.5 py-1 rounded-md border text-[10px] font-mono font-bold ${DIFF_BADGE[active.adaptiveDifficulty].cls}`}>
                {DIFF_BADGE[active.adaptiveDifficulty].label}
              </span>
            </div>

            {roomTab === 'interview' ? (
              <div className="space-y-4">
                {!allQuestionsAnswered && currentTurn ? (
                  <div className="rounded-2xl bg-[#063B47]/90 border border-white/15 p-6 space-y-5 shadow-2xl">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A8C9D4]">
                      <span className="font-mono uppercase">Question {currentTurn.turnNumber} of {active.totalQuestions} · {currentTurn.focusArea}</span>
                      <button
                        type="button"
                        disabled={speaking}
                        onClick={() => void handleSpeakQuestion(currentTurn.question)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white text-[11px] font-medium"
                      >
                        <Volume2 className="w-3.5 h-3.5" /> {speaking ? 'Speaking...' : 'Read Aloud'}
                      </button>
                    </div>
                    <h2 className="text-xl font-bold text-white leading-snug">{currentTurn.question}</h2>

                    {lastTurnFeedback && (
                      <div className="rounded-xl bg-[#2BB673]/12 border border-[#2BB673]/30 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[#9CF7C6]">Previous answer scored <strong>{lastTurnFeedback.score}/100</strong> — {lastTurnFeedback.note}</span>
                        <span className="font-mono text-[10px] text-[#F0C43C]">{lastTurnFeedback.diffShift}</span>
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-[#A8C9D4]">
                        <span>Your Answer (Clipboard Paste Blocked in Lockdown)</span>
                        <span className="font-mono">{formatClock(turnElapsed)}</span>
                      </div>
                      <textarea
                        rows={6}
                        value={answerText}
                        onChange={(e) => {
                          setAnswerText(e.target.value);
                          setAnswerSource('typed');
                        }}
                        placeholder="Click Speak Answer to dictate live or type your structured technical response..."
                        className="w-full rounded-xl bg-[#041D27] border border-white/20 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#2BB673] select-text"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={toggleDictation}
                        className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold ${
                          listening ? 'bg-[#E94B3C] text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                        }`}
                      >
                        {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                        {listening ? 'Stop Live Dictation' : 'Speak Answer'}
                      </button>

                      <button
                        type="button"
                        disabled={submittingAnswer || answerText.trim().length < 8}
                        onClick={() => void handleSubmitAnswer()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2BB673] hover:bg-[#239C62] text-white text-xs font-bold disabled:opacity-45"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {submittingAnswer ? 'Scoring & Adapting...' : active.turns.length < active.totalQuestions ? 'Submit & Next Adaptive Question' : 'Submit Final Answer'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#063B47]/90 border border-[#2BB673]/40 p-8 text-center space-y-4">
                    <CheckCircle2 className="w-10 h-10 text-[#2BB673] mx-auto" />
                    <h2 className="text-xl font-bold text-white">All Adaptive Interview Questions Completed</h2>
                    <p className="text-xs text-[#C7DFE7] max-w-md mx-auto">
                      {active.codeChallenge && !active.codeChallenge.submission
                        ? 'You may complete the Live Code Pad challenge before generating your final Competency & Integrity Certificate.'
                        : 'Ready to finalize your session and generate your AI Integrity & Competency Scorecard.'}
                    </p>
                    <div className="flex flex-wrap justify-center gap-3">
                      {active.codeChallenge && !active.codeChallenge.submission && (
                        <button
                          type="button"
                          onClick={() => setRoomTab('code')}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2896E6] text-white text-xs font-bold"
                        >
                          <Code2 className="w-4 h-4" /> Open Live Code Pad
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={completing}
                        onClick={() => void handleFinishSession()}
                        className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#2BB673] text-white text-xs font-bold disabled:opacity-50"
                      >
                        <FileBarChart2 className="w-4 h-4" /> {completing ? 'Generating Report...' : 'Finish & Generate Integrity Report'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Past Answered Turns Summary */}
                {active.turns.some((t) => t.candidateAnswer) && (
                  <div className="rounded-xl bg-white/5 border border-white/10 p-4 space-y-2">
                    <p className="text-[11px] font-mono uppercase text-[#A8C9D4]">Answered Turns</p>
                    {active.turns.filter((t) => t.candidateAnswer).map((t) => (
                      <div key={t.turnNumber} className="flex items-center justify-between gap-3 text-xs py-1.5 border-b border-white/10 last:border-b-0">
                        <span className="truncate text-white/90">Q{t.turnNumber} ({t.difficulty}): {t.focusArea}</span>
                        <span className="font-mono text-[#2BB673] shrink-0">{t.aiScore}/100</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : active.codeChallenge ? (
              <div className="rounded-2xl bg-[#063B47]/90 border border-white/15 p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono uppercase text-[#F0C43C]">Live Coding Challenge · {active.codeChallenge.language}</span>
                  {active.codeChallenge.aiScore !== undefined && (
                    <span className="font-mono text-xs font-bold text-[#2BB673]">Score: {active.codeChallenge.aiScore}/100</span>
                  )}
                </div>
                <p className="text-sm text-white leading-relaxed">{active.codeChallenge.prompt}</p>
                <textarea
                  rows={12}
                  value={codeDraft}
                  onChange={(e) => setCodeDraft(e.target.value)}
                  className="w-full rounded-xl bg-[#021218] border border-white/20 p-4 font-mono text-xs text-[#A8F5C8] focus:outline-none focus:border-[#2896E6] select-text"
                />
                {active.codeChallenge.correctnessSummary && (
                  <div className="rounded-xl bg-black/35 border border-[#2BB673]/30 p-3.5 text-xs space-y-1">
                    <p className="font-semibold text-[#8FF2C0]">{active.codeChallenge.correctnessSummary}</p>
                    <p className="text-[#C7DFE7]">Complexity: {active.codeChallenge.complexityNote}</p>
                  </div>
                )}
                <div className="flex flex-wrap justify-between gap-3">
                  <button
                    type="button"
                    disabled={submittingCode}
                    onClick={() => void handleSubmitCode()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2896E6] text-white text-xs font-bold disabled:opacity-45"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> {submittingCode ? 'Evaluating Code...' : 'Submit Code for AI Review'}
                  </button>
                  <button
                    type="button"
                    disabled={completing}
                    onClick={() => void handleFinishSession()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2BB673] text-white text-xs font-bold disabled:opacity-45"
                  >
                    {completing ? 'Generating Report...' : 'Finish Interview'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {/* Right: Real-Time Face Tracking HUD + Malpractice Telemetry Feed */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl bg-[#063B47] border border-white/15 overflow-hidden shadow-xl">
              <div className="relative aspect-[4/3] bg-black">
                <video ref={videoRef} muted autoPlay playsInline className="w-full h-full object-cover -scale-x-100" />
                <canvas ref={overlayCanvasRef} width={320} height={240} className="absolute inset-0 w-full h-full pointer-events-none" />
                <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2 py-0.5 rounded bg-black/70 text-[10px] font-mono">
                  <span className={`w-1.5 h-1.5 rounded-full ${trackState.faceCount === 1 && !trackState.cameraBlocked ? 'bg-[#2BB673]' : 'bg-[#E94B3C] animate-pulse'}`} />
                  {trackState.trackerMode === 'native_face_detector' ? 'NATIVE AI TRACK' : 'CV HYBRID TRACK'}
                </div>
              </div>
              <div className="p-3.5 grid grid-cols-3 gap-2 text-center font-mono text-[10px]">
                <div className="rounded-lg bg-black/30 p-2">
                  <p className="text-[#93AAB5]">FACES</p>
                  <p className={`text-sm font-bold ${trackState.faceCount === 1 ? 'text-[#2BB673]' : 'text-[#E94B3C]'}`}>{trackState.faceCount}</p>
                </div>
                <div className="rounded-lg bg-black/30 p-2">
                  <p className="text-[#93AAB5]">GAZE</p>
                  <p className={`text-xs font-bold uppercase ${trackState.gazeStatus === 'center' ? 'text-[#2BB673]' : 'text-[#F0C43C]'}`}>{trackState.gazeStatus}</p>
                </div>
                <div className="rounded-lg bg-black/30 p-2">
                  <p className="text-[#93AAB5]">LIGHT</p>
                  <p className="text-sm font-bold text-[#9AD6FF]">{trackState.lightingScore}%</p>
                </div>
              </div>
              <div className="px-3.5 pb-3.5 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono text-[#A8C9D4]">
                  <span>MIC LEVEL</span>
                  <div className="w-28 h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div className={`h-full transition-all ${audioLevel > 75 ? 'bg-[#E94B3C]' : 'bg-[#2BB673]'}`} style={{ width: `${audioLevel}%` }} />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={auditingFrame}
                    onClick={() => void handleRunVisionAudit(false)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0D6472] hover:bg-[#1B8FA1] text-white text-[11px] font-semibold"
                  >
                    <Radar className="w-3.5 h-3.5" /> {auditingFrame ? 'Scanning...' : 'AI Anti-Cheat Scan'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoVisionScan((v) => !v)}
                    className={`px-2.5 py-2 rounded-lg text-[10px] font-mono border ${
                      autoVisionScan ? 'bg-[#2BB673]/20 border-[#2BB673]/50 text-[#8FF2C0]' : 'border-white/15 text-[#A8C9D4]'
                    }`}
                  >
                    AUTO: {autoVisionScan ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            </div>

            {/* Live Integrity Feed */}
            <div className="rounded-2xl bg-[#063B47] border border-white/15 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-mono uppercase text-[#A8C9D4]">Live Proctor Log ({active.violations.length})</p>
                {active.idVerification && (
                  <span className="text-[10px] font-mono text-[#2BB673]">ID: {active.idVerification.faceMatchConfidence}%</span>
                )}
              </div>
              {active.violations.length === 0 ? (
                <p className="text-xs text-[#8FF2C0] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Clean session — zero malpractice events.
                </p>
              ) : (
                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {active.violations.slice(0, 8).map((v) => (
                    <div key={v.id} className="rounded-lg bg-black/30 border border-white/10 p-2 text-[11px]">
                      <div className="flex items-center justify-between font-mono text-[10px]">
                        <span className={v.severity === 'critical' || v.severity === 'high' ? 'text-[#FF8C82]' : 'text-[#F0C43C]'}>
                          {v.type.replace(/_/g, ' ').toUpperCase()}
                        </span>
                        <span className="text-[#93AAB5]">-{100 - v.trustScoreAfter > 0 ? `Trust ${v.trustScoreAfter}%` : ''}</span>
                      </div>
                      <p className="text-[#D5E6ED] mt-0.5">{v.description}</p>
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                disabled={completing}
                onClick={() => void handleFinishSession()}
                className="w-full py-2 rounded-lg border border-white/20 hover:bg-white/10 text-xs font-semibold text-white"
              >
                {completing ? 'Closing & Generating Report...' : 'End Interview & Generate Report'}
              </button>
            </div>
          </div>
        </div>

        {/* Strike / Max-Strike Freeze Modal */}
        {violationModal && (
          <div className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-md flex items-center justify-center p-6">
            <div className="max-w-md w-full rounded-2xl bg-[#072D3C] border-2 border-[#E94B3C] p-6 space-y-4 text-center shadow-2xl">
              <div className="w-12 h-12 rounded-full bg-[#E94B3C]/20 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6 text-[#E94B3C]" />
              </div>
              <h3 className="text-lg font-bold text-white">{violationModal.title}</h3>
              <p className="text-xs text-[#D5E6ED] leading-relaxed">{violationModal.detail}</p>
              <div className="grid grid-cols-2 gap-3 font-mono text-xs">
                <div className="rounded-lg bg-black/40 p-2.5">
                  <p className="text-[10px] text-[#93AAB5]">STRIKES</p>
                  <p className="text-base font-bold text-[#E94B3C]">{violationModal.strike} / {violationModal.max}</p>
                </div>
                <div className="rounded-lg bg-black/40 p-2.5">
                  <p className="text-[10px] text-[#93AAB5]">TRUST SCORE</p>
                  <p className="text-base font-bold text-[#F0C43C]">{violationModal.trust}%</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleResumeAfterViolation()}
                className="w-full py-2.5 rounded-xl bg-[#2BB673] hover:bg-[#239C62] text-white text-xs font-bold"
              >
                {active.status === 'terminated_integrity' ? 'Exit to Integrity Report' : 'Acknowledge, Re-Lock Fullscreen & Resume'}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 1–3 & REPORT (inside Candidate Portal layout)
  // =========================================================================
  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl bg-[#063B47] text-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border border-[#0D6472]">
        <div className="space-y-1">
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#F0C43C] inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" /> Enterprise Proctored AI Interview Suite
          </p>
          <h2 className="text-lg font-bold text-white">Real-Time ID Proof, Face Tracking, Lockdown &amp; Adaptive AI Interview</h2>
          <p className="text-xs text-[#C7DFE7]">
            Biometric ID verification, active liveness check, fullscreen window lock, AI malpractice vision audits, adaptive difficulty questioning, and live coding.
          </p>
        </div>
        {view !== 'lobby' && (
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setView('lobby');
              void loadSessions();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Sessions
          </button>
        )}
      </div>

      {/* LOBBY */}
      {view === 'lobby' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleCreateSession} className="xl:col-span-7 glass-panel rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#063B47]">Start Verified Proctored AI Interview</h3>
              <span className="text-[11px] font-mono text-[#0D6472]">3-Step Security Gate</span>
            </div>

            {scheduled.length > 0 && (
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#526872]">Link to Scheduled Interview (Optional)</label>
                <select
                  value={selectedInterviewId}
                  onChange={(e) => setSelectedInterviewId(e.target.value)}
                  className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs text-[#063B47]"
                >
                  <option value="">Standalone Proctored AI Interview</option>
                  {scheduled.map((iv) => (
                    <option key={iv.id} value={iv.id}>
                      {iv.jobTitle} — {iv.round} ({iv.scheduledDate} {iv.scheduledTime})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-[#526872] block mb-1">Target Role</label>
                <select
                  value={selectedJobId}
                  onChange={(e) => setSelectedJobId(e.target.value)}
                  className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs text-[#063B47]"
                >
                  {openJobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.title}</option>
                  ))}
                  {openJobs.length === 0 && <option value="">Senior Software Engineer</option>}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#526872] block mb-1">Starting Difficulty (Adaptive)</label>
                <select
                  value={startingDifficulty}
                  onChange={(e) => setStartingDifficulty(e.target.value as AdaptiveDifficultyLevel)}
                  className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs text-[#063B47]"
                >
                  <option value="foundational">Foundational</option>
                  <option value="standard">Standard</option>
                  <option value="senior">Senior</option>
                  <option value="staff">Staff / Principal</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#526872] block mb-1">Adaptive Questions</label>
                <select
                  value={totalQuestions}
                  onChange={(e) => setTotalQuestions(Number(e.target.value))}
                  className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs text-[#063B47]"
                >
                  <option value={3}>3 Questions + Coding</option>
                  <option value={4}>4 Questions + Coding</option>
                  <option value={5}>5 Questions + Coding</option>
                  <option value={6}>6 Questions + Coding</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#526872] block mb-1">Integrity Strike Limit</label>
                <select
                  value={maxStrikes}
                  onChange={(e) => setMaxStrikes(Number(e.target.value))}
                  className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs text-[#063B47]"
                >
                  <option value={2}>Strict (2 strikes)</option>
                  <option value={3}>Standard (3 strikes)</option>
                  <option value={5}>Relaxed (5 strikes)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
              {[
                { icon: IdCard, label: 'ID Proof + Face Match' },
                { icon: ScanFace, label: 'Active Liveness' },
                { icon: Lock, label: 'Fullscreen Lock' },
                { icon: Radar, label: 'AI Cheat Detection' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.label} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3 flex flex-col gap-1.5 text-[#063B47] font-medium">
                    <Icon className="w-4 h-4 text-[#0D6472]" />
                    <span>{item.label}</span>
                  </div>
                );
              })}
            </div>

            <label className="flex items-start gap-2.5 rounded-xl bg-[#E7F3F8] border border-[#0D6472]/25 p-3.5 text-xs text-[#063B47] cursor-pointer">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-0.5 accent-[#0D6472]"
              />
              <span>
                I consent to live camera/microphone monitoring, masked ID proof verification, face tracking telemetry, and window-lock integrity checks for this interview. ID numbers are masked (`XXXX-XXXX-1234`), and human HR reviews every flagged decision.
              </span>
            </label>

            <button
              type="submit"
              disabled={creating || !consentAccepted}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-bold disabled:opacity-45"
            >
              <Fingerprint className="w-4 h-4" /> {creating ? 'Preparing Gate...' : 'Begin ID Verification & Check-In'}
            </button>
          </form>

          {/* Past Sessions */}
          <div className="xl:col-span-5 glass-panel rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#063B47]">My Proctored Sessions</h3>
              <button type="button" onClick={() => void loadSessions()} className="text-xs text-[#0D6472] inline-flex items-center gap-1">
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>
            {loading ? (
              <p className="text-xs text-[#526872]">Loading sessions...</p>
            ) : sessions.length === 0 ? (
              <p className="text-xs text-[#526872] py-6 text-center">No proctored interviews taken yet.</p>
            ) : (
              <div className="space-y-2.5">
                {sessions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setActive(s);
                      if (s.aiSummaryReport || s.status === 'completed' || s.status === 'terminated_integrity') {
                        setView('report');
                      } else if (!s.idVerification) {
                        setView('id_gate');
                        void startCamera();
                      } else {
                        setView('liveness');
                        void startCamera();
                      }
                    }}
                    className="w-full text-left rounded-xl border border-[#DCE7EE] bg-[#F3F8FB] hover:border-[#0D6472] p-3.5 space-y-1.5 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#063B47] truncate">{s.jobTitle}</span>
                      <span className="font-mono text-xs font-bold text-[#1D8F59]">Trust {s.trustScore}%</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#526872]">
                      <span>{s.sessionCode}</span>
                      <span className="uppercase">{s.status.replace(/_/g, ' ')}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 1: REAL-TIME ID PROOF + SELFIE FACE MATCH GATE */}
      {view === 'id_gate' && active && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono uppercase font-bold text-[#0D6472]">Step 1 of 2 · Live Camera Feed</span>
              <span className="text-[11px] font-mono text-[#526872]">{active.sessionCode}</span>
            </div>
            {mediaErr && (
              <div className="rounded-lg bg-[#E94B3C]/10 border border-[#E94B3C]/30 p-3 text-xs text-[#B5281B]">{mediaErr}</div>
            )}
            <div className="relative rounded-xl overflow-hidden bg-[#041D27] aspect-[4/3]">
              <video ref={videoRef} muted autoPlay playsInline className="w-full h-full object-cover -scale-x-100" />
              <canvas ref={overlayCanvasRef} width={320} height={240} className="absolute inset-0 w-full h-full pointer-events-none" />
              {!cameraReady && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white p-4 text-center">
                  <Camera className="w-8 h-8 text-[#2896E6]" />
                  <button type="button" onClick={() => void startCamera()} className="px-4 py-2 rounded-lg bg-[#2BB673] text-xs font-bold">
                    Enable Camera &amp; Mic
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!cameraReady}
                onClick={handleCaptureIdFromCam}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#063B47] text-white text-xs font-semibold disabled:opacity-40"
              >
                <IdCard className="w-3.5 h-3.5" /> Capture ID Card
              </button>
              <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47] cursor-pointer hover:bg-[#F3F8FB]">
                <Upload className="w-3.5 h-3.5" /> Upload ID
                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleIdUpload} />
              </label>
              <button
                type="button"
                disabled={!cameraReady}
                onClick={handleCaptureSelfieFromCam}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0D6472] text-white text-xs font-semibold disabled:opacity-40"
              >
                <Camera className="w-3.5 h-3.5" /> Capture Live Selfie
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-[#DCE7EE] bg-[#F3F8FB] p-2 text-center space-y-1">
                <p className="text-[10px] font-mono text-[#526872]">ID PROOF SNAPSHOT</p>
                {idImageDataUrl ? (
                  <img src={idImageDataUrl} alt="Captured ID proof" className="w-full h-28 object-cover rounded-lg" />
                ) : (
                  <div className="h-28 flex items-center justify-center text-[11px] text-[#93AAB5]">Not captured</div>
                )}
              </div>
              <div className="rounded-xl border border-[#DCE7EE] bg-[#F3F8FB] p-2 text-center space-y-1">
                <p className="text-[10px] font-mono text-[#526872]">LIVE SELFIE</p>
                {selfieDataUrl ? (
                  <img src={selfieDataUrl} alt="Captured live selfie" className="w-full h-28 object-cover rounded-lg" />
                ) : (
                  <div className="h-28 flex items-center justify-center text-[11px] text-[#93AAB5]">Not captured</div>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-[#063B47]">Government / Official ID Proof Verification</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[#526872] block mb-1">ID Document Type</label>
                <select
                  value={idType}
                  onChange={(e) => setIdType(e.target.value as IdProofType)}
                  className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs text-[#063B47]"
                >
                  {ID_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#526872] block mb-1">ID Number (auto-masked)</label>
                <input
                  value={declaredIdNumber}
                  onChange={(e) => setDeclaredIdNumber(e.target.value)}
                  placeholder={ID_OPTIONS.find((o) => o.value === idType)?.placeholder}
                  className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs font-mono text-[#063B47]"
                />
              </div>
            </div>

            {idError && (
              <div className="rounded-lg bg-[#E94B3C]/10 border border-[#E94B3C]/30 p-3 text-xs text-[#B5281B]">{idError}</div>
            )}

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={verifyingId}
                onClick={() => void handleVerifyId('gemini_vision')}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2BB673] hover:bg-[#239C62] text-white text-xs font-bold disabled:opacity-45"
              >
                <ScanFace className="w-4 h-4" /> {verifyingId ? 'Comparing ID & Face...' : 'Verify Identity with AI Vision'}
              </button>
              <button
                type="button"
                disabled={verifyingId}
                onClick={() => void handleVerifyId('manual_hr_review')}
                className="px-4 py-2.5 rounded-xl border border-[#DCE7EE] hover:bg-[#F3F8FB] text-xs font-semibold text-[#063B47] disabled:opacity-45"
              >
                Manual HR Queue
              </button>
            </div>

            {active.idVerification && (
              <div className="rounded-xl border border-[#DCE7EE] bg-[#F3F8FB] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#063B47] inline-flex items-center gap-1.5">
                    {active.idVerification.aiRecommendation === 'approved_for_entry' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#2BB673]" />
                    ) : active.idVerification.aiRecommendation === 'retake_required' ? (
                      <XCircle className="w-4 h-4 text-[#E94B3C]" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-[#A67806]" />
                    )}
                    Verdict: {active.idVerification.aiRecommendation.replace(/_/g, ' ').toUpperCase()}
                  </span>
                  <span className="font-mono text-xs font-bold text-[#0D6472]">
                    {active.idVerification.verificationMode === 'gemini_vision'
                      ? `${active.idVerification.faceMatchConfidence}% Match`
                      : 'HR Review'}
                  </span>
                </div>
                <p className="text-xs text-[#0C232B]">{active.idVerification.aiRationale}</p>
                <div className="flex flex-wrap gap-3 text-[11px] font-mono text-[#526872]">
                  <span>Masked: {active.idVerification.maskedIdNumber}</span>
                  <span>Name Match: {active.idVerification.nameMatchesCandidate ? 'YES' : 'CHECK'}</span>
                  <span>Sharpness: {active.idVerification.glareOrBlurScore}%</span>
                </div>
                <button
                  type="button"
                  onClick={() => setView('liveness')}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-bold"
                >
                  Continue to Active Liveness Check <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 2: ACTIVE LIVENESS & ENVIRONMENT CALIBRATION */}
      {view === 'liveness' && active && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono uppercase font-bold text-[#0D6472]">Step 2 of 2 · Active Liveness Tracking</span>
              <span className="text-[11px] font-mono text-[#526872]">
                {trackState.trackerMode === 'native_face_detector' ? 'Native FaceDetector' : 'Hybrid CV Tracker'}
              </span>
            </div>
            <div className="relative rounded-xl overflow-hidden bg-[#041D27] aspect-[4/3]">
              <video ref={videoRef} muted autoPlay playsInline className="w-full h-full object-cover -scale-x-100" />
              <canvas ref={overlayCanvasRef} width={320} height={240} className="absolute inset-0 w-full h-full pointer-events-none" />
            </div>
            <div className="grid grid-cols-3 gap-3 text-center text-xs">
              <div className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] p-2.5">
                <p className="text-[10px] text-[#526872]">LIGHTING</p>
                <p className="font-mono font-bold text-[#063B47]">{trackState.lightingScore}%</p>
              </div>
              <div className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] p-2.5">
                <p className="text-[10px] text-[#526872]">MIC FLOOR</p>
                <p className="font-mono font-bold text-[#063B47]">{audioLevel}%</p>
              </div>
              <div className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] p-2.5">
                <p className="text-[10px] text-[#526872]">FACES</p>
                <p className={`font-mono font-bold ${trackState.faceCount === 1 ? 'text-[#1D8F59]' : 'text-[#E94B3C]'}`}>{trackState.faceCount}</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-[#063B47]">Anti-Spoofing Liveness Checklist</h3>
            <p className="text-xs text-[#526872]">Move naturally in front of your webcam to automatically complete each check:</p>
            <div className="space-y-2.5">
              {[
                { label: '1. Center your face inside the reticle', done: centerDone },
                { label: '2. Turn your head slightly LEFT', done: leftDone },
                { label: '3. Turn your head slightly RIGHT', done: rightDone },
                { label: '4. Blink or nod naturally (motion check)', done: motionDone },
              ].map((step) => (
                <div
                  key={step.label}
                  className={`flex items-center justify-between rounded-xl px-4 py-3 text-xs font-medium border ${
                    step.done ? 'bg-[#E7F6EF] border-[#2BB673]/40 text-[#063B47]' : 'bg-[#F3F8FB] border-[#DCE7EE] text-[#526872]'
                  }`}
                >
                  <span>{step.label}</span>
                  {step.done ? <CheckCircle2 className="w-4 h-4 text-[#2BB673]" /> : <Eye className="w-4 h-4 text-[#93AAB5]" />}
                </div>
              ))}
            </div>

            <label className="flex items-start gap-2.5 text-xs text-[#063B47] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={singleScreenConfirmed}
                onChange={(e) => setSingleScreenConfirmed(e.target.checked)}
                className="mt-0.5 accent-[#0D6472]"
              />
              <span>I confirm I am using a single display with no phones, notes, or other persons present.</span>
            </label>

            {!active.livenessCheck?.passed ? (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={savingLiveness || !singleScreenConfirmed || !allLivenessDone}
                  onClick={() => void handleCompleteLiveness()}
                  className="w-full py-2.5 rounded-xl bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-bold disabled:opacity-45"
                >
                  {savingLiveness ? 'Saving Liveness...' : allLivenessDone ? 'Confirm Liveness & Unlock Room' : 'Complete All 4 Head/Motion Checks'}
                </button>
                {!allLivenessDone && (
                  <button
                    type="button"
                    onClick={() => {
                      setCenterDone(true);
                      setLeftDone(true);
                      setRightDone(true);
                      setMotionDone(true);
                    }}
                    className="w-full py-1.5 text-[11px] text-[#526872] hover:text-[#063B47] underline"
                  >
                    Camera angle narrow? Mark accessibility bypass for HR review
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled={startingRoom}
                onClick={() => void handleEnterLockedInterview()}
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#2BB673] hover:bg-[#239C62] text-white text-xs font-bold shadow-md disabled:opacity-50"
              >
                <Lock className="w-4 h-4" /> {startingRoom ? 'Locking Window & Starting AI...' : 'Enter Fullscreen Locked AI Interview'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* FINAL REPORT / INTEGRITY CERTIFICATE */}
      {view === 'report' && active && (
        <div className="glass-panel rounded-2xl p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DCE7EE] pb-5">
            <div>
              <p className="text-[11px] font-mono uppercase text-[#0D6472]">NAKSHATARA AI · Integrity &amp; Competency Certificate</p>
              <h3 className="text-xl font-bold text-[#063B47] mt-1">{active.jobTitle}</h3>
              <p className="text-xs text-[#526872] mt-0.5">{active.candidateName} · {active.sessionCode} · Adaptive Level: {active.adaptiveDifficulty.toUpperCase()}</p>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-[10px] font-mono text-[#526872]">READINESS</p>
                <p className="font-mono text-2xl font-bold text-[#063B47]">{active.aiSummaryReport?.overallReadinessScore ?? '—'}/100</p>
              </div>
              <div className="text-right pl-3 border-l border-[#DCE7EE]">
                <p className="text-[10px] font-mono text-[#526872]">TRUST SCORE</p>
                <p className={`font-mono text-2xl font-bold ${active.trustScore >= 80 ? 'text-[#1D8F59]' : active.trustScore >= 55 ? 'text-[#A67806]' : 'text-[#E94B3C]'}`}>
                  {active.trustScore}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47] hover:bg-[#F3F8FB]"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
            </div>
          </div>

          {active.aiSummaryReport && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-4 space-y-1.5">
                  <p className="text-xs font-bold text-[#063B47]">Executive Summary (Advisory for HR Panel)</p>
                  <p className="text-xs text-[#0C232B] leading-relaxed">{active.aiSummaryReport.executiveSummary}</p>
                </div>
                <div className="rounded-xl bg-[#E7F6EF] border border-[#2BB673]/30 p-4 space-y-1.5">
                  <p className="text-xs font-bold text-[#063B47]">Integrity &amp; Identity Narrative</p>
                  <p className="text-xs text-[#0C232B] leading-relaxed">{active.aiSummaryReport.integrityNarrative}</p>
                </div>
              </div>
              <div className="space-y-3">
                <p className="text-xs font-bold text-[#063B47]">Competency Breakdown</p>
                {active.aiSummaryReport.competencies.map((c) => (
                  <div key={c.label} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[#063B47]">{c.label}</span>
                      <span className="font-mono font-bold text-[#0D6472]">{c.score}/100</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#E7F0F5] overflow-hidden">
                      <div className="h-full rounded-full bg-[#0D6472]" style={{ width: `${c.score}%` }} />
                    </div>
                    <p className="text-[11px] text-[#526872]">{c.observation}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-[#DCE7EE] pt-4">
            <p className="text-xs font-bold text-[#063B47] mb-2">Violation Timeline ({active.violations.length})</p>
            {active.violations.length === 0 ? (
              <p className="text-xs text-[#1D8F59]">Zero integrity violations recorded during this session.</p>
            ) : (
              <div className="space-y-2">
                {active.violations.map((v) => (
                  <div key={v.id} className="flex items-center justify-between gap-3 rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs">
                    <span><strong className="font-mono text-[#B5281B]">{v.type.replace(/_/g, ' ')}</strong> — {v.description}</span>
                    <span className="font-mono text-[11px] text-[#526872] shrink-0">{new Date(v.timestamp).toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
