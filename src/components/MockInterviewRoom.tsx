import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Clock,
  FileBarChart2,
  Gauge,
  Mic,
  MicOff,
  Printer,
  Send,
  Share2,
  Sparkles,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type {
  EmotionLabel,
  EmotionSnapshot,
  MockInterviewFeedbackReport,
  MockInterviewSession,
} from '../../shared/types.ts';

interface OpenJobOption {
  id: string;
  title: string;
  department: string;
  location: string;
  requiredSkills: string[];
}

interface MockInterviewRoomProps {
  openJobs: OpenJobOption[];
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

const EMOTION_META: Record<EmotionLabel, { label: string; color: string; bg: string; text: string }> = {
  confident: { label: 'Confident', color: '#39B54A', bg: 'bg-[#39B54A]/12', text: 'text-[#1E7E30]' },
  calm: { label: 'Calm', color: '#0095D9', bg: 'bg-[#0095D9]/12', text: 'text-[#00699B]' },
  enthusiastic: { label: 'Enthusiastic', color: '#F5C018', bg: 'bg-[#F5C018]/18', text: 'text-[#8E6B00]' },
  focused: { label: 'Focused', color: '#0D6472', bg: 'bg-[#0D6472]/12', text: 'text-[#0D6472]' },
  hesitant: { label: 'Hesitant', color: '#E07A16', bg: 'bg-[#E07A16]/12', text: 'text-[#A35205]' },
  stressed: { label: 'Stressed', color: '#E02D30', bg: 'bg-[#E02D30]/12', text: 'text-[#B21F22]' },
  neutral: { label: 'Neutral', color: '#64748B', bg: 'bg-[#64748B]/12', text: 'text-[#475569]' },
};

const HIRE_SIGNAL_META: Record<MockInterviewFeedbackReport['hireSignal'], { label: string; color: string }> = {
  strong_hire_signal: { label: 'Strong Hire Signal', color: 'text-[#1E7E30] bg-[#39B54A]/14 border-[#39B54A]/35' },
  hire_signal: { label: 'Hire Signal', color: 'text-[#00699B] bg-[#0095D9]/12 border-[#0095D9]/35' },
  developing: { label: 'Developing Fit', color: 'text-[#8E6B00] bg-[#F5C018]/18 border-[#F5C018]/45' },
  needs_practice: { label: 'Needs Practice', color: 'text-[#B21F22] bg-[#E02D30]/10 border-[#E02D30]/35' },
};

const TRACKS = [
  'Backend & System Design',
  'Frontend & Product Engineering',
  'Data Science & ML Systems',
  'Behavioral & Leadership',
  'Full-Stack Architecture',
];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Unable to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export const MockInterviewRoom: React.FC<MockInterviewRoomProps> = ({ openJobs }) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [sessions, setSessions] = useState<MockInterviewSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [activeSession, setActiveSession] = useState<MockInterviewSession | null>(null);
  const [viewMode, setViewMode] = useState<'lobby' | 'room' | 'report'>('lobby');

  // Setup state
  const [selectedJobId, setSelectedJobId] = useState<string>(openJobs[0]?.id || '');
  const [track, setTrack] = useState(TRACKS[0]);
  const [difficulty, setDifficulty] = useState<'foundational' | 'standard' | 'senior'>('standard');
  const [totalQuestions, setTotalQuestions] = useState(4);
  const [sharedWithHr, setSharedWithHr] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [starting, setStarting] = useState(false);

  // Live room state
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [isSpeakingAgent, setIsSpeakingAgent] = useState(false);
  const [audioSource, setAudioSource] = useState<'web_speech' | 'gemini_audio' | 'typed'>('typed');
  const [elapsedAnswerSec, setElapsedAnswerSec] = useState(0);
  const [micLevel, setMicLevel] = useState<number[]>(() => new Array(16).fill(10));
  const [latestEmotion, setLatestEmotion] = useState<EmotionSnapshot | null>(null);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [micError, setMicError] = useState('');

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const answerTimerRef = useRef<number | null>(null);
  const agentAudioRef = useRef<HTMLAudioElement | null>(null);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await apiFetch<{ sessions: MockInterviewSession[] }>('/api/candidate/mock-interviews');
      setSessions(res.sessions);
    } catch (err) {
      notify('Unable to load mock interviews', 'error', (err as Error).message);
    } finally {
      setLoadingSessions(false);
    }
  }, [apiFetch, notify]);

  useEffect(() => {
    loadSessions();
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
  }, [loadSessions]);

  const stopAllMedia = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (answerTimerRef.current) {
      window.clearInterval(answerTimerRef.current);
      answerTimerRef.current = null;
    }
    setIsListening(false);
    setInterimText('');
    setMicLevel(new Array(16).fill(10));
  }, []);

  useEffect(() => {
    return () => {
      stopAllMedia();
      if (agentAudioRef.current) {
        agentAudioRef.current.pause();
      }
    };
  }, [stopAllMedia]);

  const speakAgentQuestion = useCallback(
    async (sessionId: string, text: string) => {
      if (!text.trim()) return;
      setIsSpeakingAgent(true);
      try {
        const res = await apiFetch<{ data: string; mimeType: string }>(
          `/api/candidate/mock-interviews/${sessionId}/speak`,
          {
            method: 'POST',
            body: JSON.stringify({ text }),
          }
        );
        const audio = new Audio(`data:${res.mimeType};base64,${res.data}`);
        agentAudioRef.current = audio;
        audio.onended = () => setIsSpeakingAgent(false);
        audio.onerror = () => setIsSpeakingAgent(false);
        await audio.play();
      } catch {
        // Fallback to browser SpeechSynthesis if Gemini TTS is unavailable
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(text);
          utter.rate = 0.98;
          utter.onend = () => setIsSpeakingAgent(false);
          utter.onerror = () => setIsSpeakingAgent(false);
          window.speechSynthesis.speak(utter);
        } else {
          setIsSpeakingAgent(false);
        }
      }
    },
    [apiFetch]
  );

  const handleStartSession = async () => {
    setStarting(true);
    try {
      const selectedJob = openJobs.find((j) => j.id === selectedJobId);
      const res = await apiFetch<{ session: MockInterviewSession }>('/api/candidate/mock-interviews', {
        method: 'POST',
        body: JSON.stringify({
          jobId: selectedJob?.id,
          jobTitle: selectedJob?.title || 'Software Platform Engineer',
          track,
          difficulty,
          totalQuestions,
          sharedWithHr,
        }),
      });
      setActiveSession(res.session);
      setSessions((prev) => [res.session, ...prev.filter((s) => s.id !== res.session.id)]);
      setTranscript('');
      setInterimText('');
      setElapsedAnswerSec(0);
      setLatestEmotion(null);
      setViewMode('room');
      const firstQ = res.session.turns[0]?.text;
      if (autoSpeak && firstQ) {
        speakAgentQuestion(res.session.id, firstQ);
      }
    } catch (err) {
      notify('Could not start mock interview', 'error', (err as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const startRecording = async () => {
    setMicError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone access is unavailable in this browser. Type your response below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      // Live audio level meter
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(freqData);
        const bars = Array.from({ length: 16 }, (_, idx) => {
          const val = freqData[idx % freqData.length] || 0;
          return Math.max(8, Math.round((val / 255) * 100));
        });
        setMicLevel(bars);
        animFrameRef.current = requestAnimationFrame(tick);
      };
      tick();

      // MediaRecorder clip fallback / Gemini high-accuracy transcription
      audioChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.start(400);
      mediaRecorderRef.current = recorder;

      // Real-time Web Speech API captions when supported
      const win = window as unknown as {
        SpeechRecognition?: new () => BrowserSpeechRecognition;
        webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
      };
      const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (SpeechCtor) {
        const rec = new SpeechCtor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = 'en-IN';
        rec.onresult = (event) => {
          let finalChunk = '';
          let interimChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const phrase = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
              finalChunk += `${phrase} `;
            } else {
              interimChunk += phrase;
            }
          }
          if (finalChunk) {
            setTranscript((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${finalChunk}`.trimStart());
            setAudioSource('web_speech');
          }
          setInterimText(interimChunk);
        };
        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed') {
            setMicError('Microphone permission denied. Allow microphone access or type your answer.');
          }
        };
        rec.onend = () => {
          // Keep capturing silently if MediaRecorder is still active
        };
        rec.start();
        recognitionRef.current = rec;
      }

      setIsListening(true);
      setElapsedAnswerSec(0);
      answerTimerRef.current = window.setInterval(() => {
        setElapsedAnswerSec((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      setMicError(`Microphone access failed: ${(err as Error).message}`);
      stopAllMedia();
    }
  };

  const stopRecordingAndTranscribe = async () => {
    const recorder = mediaRecorderRef.current;
    const hadLiveText = Boolean(transcript.trim() || interimText.trim());
    const mergedInterim = interimText.trim();
    if (mergedInterim) {
      setTranscript((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${mergedInterim}`.trim());
    }

    if (recorder && recorder.state !== 'inactive') {
      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          resolve(blob);
        };
      });
      recorder.stop();
      stopAllMedia();
      const blob = await donePromise;

      // Use Gemini 3.5 Transcribe automatically when live browser captions were empty/unsupported
      if ((!hadLiveText && !mergedInterim) && blob.size > 1000 && activeSession) {
        setIsTranscribingAudio(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await apiFetch<{ transcript: string }>(
            `/api/candidate/mock-interviews/${activeSession.id}/transcribe`,
            {
              method: 'POST',
              body: JSON.stringify({ audioBase64, mimeType: blob.type || 'audio/webm' }),
            }
          );
          setTranscript(res.transcript);
          setAudioSource('gemini_audio');
          notify('Speech transcribed via Gemini', 'success');
        } catch (err) {
          setMicError((err as Error).message);
        } finally {
          setIsTranscribingAudio(false);
        }
      }
    } else {
      stopAllMedia();
    }
  };

  const handleSubmitAnswer = async () => {
    if (!activeSession) return;
    if (isListening) await stopRecordingAndTranscribe();
    const cleanText = transcript.trim();
    if (cleanText.length < 4) {
      notify('Speak or type an answer first', 'warning', 'Minimum 4 characters required.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await apiFetch<{
        session: MockInterviewSession;
        emotion: EmotionSnapshot;
        nextTurn: MockInterviewSession['turns'][number] | null;
        readyToComplete: boolean;
      }>(`/api/candidate/mock-interviews/${activeSession.id}/answer`, {
        method: 'POST',
        body: JSON.stringify({
          transcript: cleanText,
          durationSeconds: elapsedAnswerSec || undefined,
          audioSource,
        }),
      });
      setActiveSession(res.session);
      setSessions((prev) => prev.map((s) => (s.id === res.session.id ? res.session : s)));
      setLatestEmotion(res.emotion);
      setTranscript('');
      setInterimText('');
      setElapsedAnswerSec(0);
      setAudioSource('typed');

      if (autoSpeak && res.nextTurn?.text) {
        speakAgentQuestion(res.session.id, res.nextTurn.text);
      }
      if (res.readyToComplete) {
        notify('All questions answered', 'success', 'Click "Finish & Generate Report" for your full feedback.');
      }
    } catch (err) {
      notify('Answer analysis failed', 'error', (err as Error).message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCompleteSession = async () => {
    if (!activeSession) return;
    if (isListening) stopAllMedia();
    setIsCompleting(true);
    try {
      const res = await apiFetch<{ session: MockInterviewSession; report: MockInterviewFeedbackReport }>(
        `/api/candidate/mock-interviews/${activeSession.id}/complete`,
        { method: 'POST' }
      );
      setActiveSession(res.session);
      setSessions((prev) => prev.map((s) => (s.id === res.session.id ? res.session : s)));
      setViewMode('report');
      notify('Recruiter Feedback Report ready', 'success', `Readiness score: ${res.report.overallReadinessScore}/100`);
    } catch (err) {
      notify('Report generation failed', 'error', (err as Error).message);
    } finally {
      setIsCompleting(false);
    }
  };

  const handleToggleShare = async (session: MockInterviewSession) => {
    try {
      const next = !session.sharedWithHr;
      const res = await apiFetch<{ session: MockInterviewSession }>(
        `/api/candidate/mock-interviews/${session.id}/share`,
        { method: 'PATCH', body: JSON.stringify({ sharedWithHr: next }) }
      );
      setActiveSession(res.session);
      setSessions((prev) => prev.map((s) => (s.id === res.session.id ? res.session : s)));
      notify(
        next ? 'Shared with HR recruiters' : 'Removed from HR visibility',
        'success',
        next ? 'Recruiters can now view this readiness report.' : 'This report is now strictly private to you.'
      );
    } catch (err) {
      notify('Unable to update sharing', 'error', (err as Error).message);
    }
  };

  const currentQuestionTurn = useMemo(() => {
    if (!activeSession) return null;
    return [...activeSession.turns].reverse().find((t) => t.speaker === 'agent') || null;
  }, [activeSession]);

  const candidateTurns = useMemo(
    () => (activeSession ? activeSession.turns.filter((t) => t.speaker === 'candidate') : []),
    [activeSession]
  );

  const emotionTimelineData = useMemo(
    () =>
      candidateTurns.map((t, idx) => ({
        turn: `Q${idx + 1}`,
        Confidence: t.emotion?.confidenceScore || 0,
        Clarity: t.emotion?.clarityScore || 0,
        Composure: t.emotion?.composureScore || 0,
      })),
    [candidateTurns]
  );

  // -------------------------------------------------------------------------
  // REPORT VIEW
  // -------------------------------------------------------------------------
  if (viewMode === 'report' && activeSession?.report) {
    const report = activeSession.report;
    const signal = HIRE_SIGNAL_META[report.hireSignal];
    const domMeta = EMOTION_META[report.emotionProfile.dominantTone];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setViewMode('lobby')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D6472] hover:text-[#072D3C]"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Mock Interview Room
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleToggleShare(activeSession)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                activeSession.sharedWithHr
                  ? 'bg-[#39B54A]/14 border-[#39B54A]/40 text-[#1E7E30]'
                  : 'bg-white border-[#DCE7EE] text-[#072D3C] hover:border-[#0095D9]'
              }`}
            >
              <Share2 className="w-3.5 h-3.5" />
              {activeSession.sharedWithHr ? 'Shared with HR Recruiters' : 'Share Report with HR'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#072D3C] text-white hover:bg-[#0D6472]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Report
            </button>
          </div>
        </div>

        {/* Hero Summary Banner */}
        <section className="rounded-2xl bg-[#072D3C] text-white p-6 sm:p-8 shadow-lg border border-[#0D6472]/40">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-wider text-[#9BC4D4]">
                <span>Automated Recruiter Feedback Report</span>
                <span>·</span>
                <span className="capitalize">{activeSession.difficulty}</span>
                <span>·</span>
                <span>{activeSession.track}</span>
              </div>
              <h2 className="text-2xl font-bold tracking-tight">{activeSession.jobTitle}</h2>
              <p className="text-sm text-[#D5E6ED] leading-relaxed">{report.executiveSummary}</p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <span className={`px-3 py-1 rounded-md border text-xs font-semibold ${signal.color}`}>
                  {signal.label}
                </span>
                <span className={`px-3 py-1 rounded-md text-xs font-semibold ${domMeta.bg} ${domMeta.text}`}>
                  Dominant Tone: {domMeta.label}
                </span>
                <span className="text-xs font-mono text-[#B8CED8]">
                  {report.avgWordsPerMinute} WPM · {report.totalFillerWords} filler words
                </span>
              </div>
            </div>

            <div className="flex items-center gap-5 shrink-0">
              <div className="relative w-28 h-28 flex items-center justify-center rounded-full border-[6px] border-[#0D6472] bg-[#0B3C4E]">
                <div className="text-center">
                  <p className="font-mono text-3xl font-extrabold text-[#F5C018] leading-none">
                    {report.overallReadinessScore}
                  </p>
                  <p className="text-[10px] uppercase tracking-wider text-[#B8CED8] mt-1">Readiness</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-[#DCE7EE] p-6">
            <h3 className="text-sm font-bold text-[#072D3C] mb-1">Competency Evaluation Matrix</h3>
            <p className="text-xs text-[#526872] mb-4">AI-scored from transcript evidence across interview rounds.</p>
            <div className="h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.competencies} layout="vertical" margin={{ left: 10, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: '#526872' }} />
                  <YAxis type="category" dataKey="label" width={165} tick={{ fontSize: 11, fill: '#072D3C' }} />
                  <Tooltip />
                  <Bar dataKey="score" radius={[0, 6, 6, 0]}>
                    {report.competencies.map((_, i) => (
                      <Cell key={i} fill={['#072D3C', '#0095D9', '#39B54A', '#0D6472', '#F5C018'][i % 5]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#DCE7EE] p-6 flex flex-col">
            <h3 className="text-sm font-bold text-[#072D3C] mb-1">Emotion &amp; Tone Profile</h3>
            <p className="text-xs text-[#526872] mb-3">Detected vocal/linguistic state distribution.</p>
            <div className="h-[155px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={report.emotionProfile.distribution}
                    dataKey="count"
                    nameKey="emotion"
                    innerRadius={42}
                    outerRadius={66}
                    paddingAngle={3}
                  >
                    {report.emotionProfile.distribution.map((entry) => (
                      <Cell key={entry.emotion} fill={EMOTION_META[entry.emotion].color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
              {[
                { label: 'Confidence', val: report.emotionProfile.avgConfidence },
                { label: 'Clarity', val: report.emotionProfile.avgClarity },
                { label: 'Composure', val: report.emotionProfile.avgComposure },
                { label: 'Energy', val: report.emotionProfile.avgEnergy },
              ].map((m) => (
                <div key={m.label} className="rounded-lg bg-[#F4F8FA] px-3 py-2 border border-[#E7F0F5]">
                  <p className="text-[11px] text-[#526872]">{m.label}</p>
                  <p className="font-mono font-bold text-[#072D3C]">{m.val}/100</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Qualitative Insights */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#1E7E30]">Verified Strengths</h3>
            <ul className="space-y-2 text-xs text-[#0C232B] leading-relaxed">
              {report.strengths.map((s, i) => (
                <li key={i} className="flex gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#39B54A] shrink-0 mt-0.5" />
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#8E6B00]">Growth Areas</h3>
            <ul className="space-y-2 text-xs text-[#0C232B] leading-relaxed">
              {report.growthAreas.map((g, i) => (
                <li key={i} className="flex gap-2">
                  <Activity className="w-4 h-4 text-[#F5C018] shrink-0 mt-0.5" />
                  <span>{g}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#00699B]">Suggested Panel Follow-Ups</h3>
            <ul className="space-y-2 text-xs text-[#0C232B] leading-relaxed">
              {report.recommendedFollowUpQuestions.map((q, i) => (
                <li key={i} className="border-l-2 border-[#0095D9] pl-2.5">{q}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Turn-by-Turn Transcript */}
        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-6 space-y-4">
          <h3 className="text-sm font-bold text-[#072D3C]">Transcript &amp; Per-Turn Emotion Analysis</h3>
          <div className="space-y-3">
            {activeSession.turns.map((turn) => {
              const em = turn.emotion ? EMOTION_META[turn.emotion.dominantEmotion] : null;
              return (
                <div
                  key={turn.id}
                  className={`rounded-xl p-4 border ${
                    turn.speaker === 'agent'
                      ? 'bg-[#F4F8FA] border-[#DCE7EE]'
                      : 'bg-white border-[#CFE0EA]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-bold text-[#072D3C]">
                      {turn.speaker === 'agent'
                        ? `Aria (AI Interviewer)${turn.focusArea ? ` · ${turn.focusArea}` : ''}`
                        : `Candidate Response${turn.audioSource ? ` · ${turn.audioSource.replace('_', ' ')}` : ''}`}
                    </span>
                    {em && turn.emotion && (
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${em.bg} ${em.text}`}>
                        {em.label} · Conf {turn.emotion.confidenceScore}% · {turn.emotion.wordsPerMinute} WPM
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[#0C232B] leading-relaxed">{turn.text}</p>
                  {turn.emotion?.coachingCue && (
                    <p className="text-xs text-[#0D6472] mt-2 pt-2 border-t border-[#E7F0F5]">
                      Coaching Cue: {turn.emotion.coachingCue}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // LIVE MOCK INTERVIEW ROOM VIEW
  // -------------------------------------------------------------------------
  if (viewMode === 'room' && activeSession) {
    const answeredCount = candidateTurns.length;
    const allAnswered = answeredCount >= activeSession.totalQuestions;

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                stopAllMedia();
                setViewMode('lobby');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#526872] hover:text-[#072D3C]"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Exit Room
            </button>
            <span className="text-xs text-[#DCE7EE]">|</span>
            <span className="text-xs font-semibold text-[#072D3C]">{activeSession.jobTitle}</span>
            <span className="text-xs font-mono text-[#0D6472]">
              Round {Math.min(answeredCount + (allAnswered ? 0 : 1), activeSession.totalQuestions)} / {activeSession.totalQuestions}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoSpeak((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                autoSpeak ? 'bg-[#0095D9]/12 border-[#0095D9]/40 text-[#00699B]' : 'bg-white border-[#DCE7EE] text-[#526872]'
              }`}
            >
              {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              Voice {autoSpeak ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              disabled={answeredCount === 0 || isCompleting}
              onClick={handleCompleteSession}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-[#39B54A] text-white hover:bg-[#2F9E3F] disabled:opacity-45"
            >
              <FileBarChart2 className="w-3.5 h-3.5" />
              {isCompleting ? 'Generating Report...' : 'Finish & Generate Report'}
            </button>
          </div>
        </div>

        {/* 4-Color NISI Top Progress Bar */}
        <div className="h-1.5 w-full rounded-full bg-[#DCE7EE] overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#0095D9] via-[#39B54A] to-[#F5C018] transition-all duration-500"
            style={{ width: `${Math.min(100, Math.round((answeredCount / activeSession.totalQuestions) * 100))}%` }}
          />
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* LEFT: AI Interviewer Stage + Live Transcription */}
          <div className="xl:col-span-2 space-y-5">
            <div className="rounded-2xl bg-[#072D3C] text-white p-6 sm:p-7 border border-[#0D6472]/50 shadow-lg relative overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                <div className="relative shrink-0 flex items-center justify-center">
                  <div
                    className={`w-20 h-20 rounded-2xl bg-[#0B3C4E] border-2 flex items-center justify-center transition-all ${
                      isSpeakingAgent
                        ? 'border-[#0095D9] shadow-[0_0_24px_rgba(0,149,217,0.45)]'
                        : isListening
                          ? 'border-[#39B54A] shadow-[0_0_24px_rgba(57,181,74,0.4)]'
                          : 'border-[#0D6472]'
                    }`}
                  >
                    <Bot className="w-9 h-9 text-[#F5C018]" />
                  </div>
                </div>
                <div className="flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold text-[#7AD2F6]">
                      Aria · AI Interview Agent
                      {currentQuestionTurn?.focusArea ? ` · ${currentQuestionTurn.focusArea}` : ''}
                    </span>
                    {currentQuestionTurn && (
                      <button
                        type="button"
                        onClick={() => speakAgentQuestion(activeSession.id, currentQuestionTurn.text)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#B8CED8] hover:text-white"
                      >
                        <Volume2 className="w-3.5 h-3.5" /> Read Aloud
                      </button>
                    )}
                  </div>
                  <p className="text-base sm:text-lg font-medium leading-relaxed text-white">
                    {allAnswered
                      ? 'Great work completing all interview rounds. Click "Finish & Generate Report" above to produce your automated recruiter feedback report and emotion breakdown.'
                      : currentQuestionTurn?.text}
                  </p>
                </div>
              </div>

              {/* Live Waveform Visualizer */}
              <div className="mt-6 pt-4 border-t border-white/10 flex items-center justify-between gap-4">
                <div className="flex items-end gap-1 h-8 flex-1">
                  {micLevel.map((lvl, idx) => (
                    <div
                      key={idx}
                      className={`flex-1 rounded-sm transition-all duration-100 ${
                        isListening ? 'bg-[#39B54A]' : isSpeakingAgent ? 'bg-[#0095D9]' : 'bg-white/15'
                      }`}
                      style={{ height: `${isListening ? lvl : isSpeakingAgent ? 24 + ((idx * 17) % 55) : 16}%` }}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2 text-xs font-mono text-[#B8CED8] shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{String(Math.floor(elapsedAnswerSec / 60)).padStart(2, '0')}:{String(elapsedAnswerSec % 60).padStart(2, '0')}</span>
                </div>
              </div>
            </div>

            {/* Speech Transcription Control Panel */}
            <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#072D3C]">Live Speech Transcription</h3>
                  <p className="text-xs text-[#526872]">
                    {speechSupported
                      ? 'Streaming Web Speech captions active with Gemini 3.5 Transcribe audio backup.'
                      : 'Record audio for Gemini 3.5 Transcribe or edit/type your response directly.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {!isListening ? (
                    <button
                      type="button"
                      disabled={allAnswered || isTranscribingAudio}
                      onClick={startRecording}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#072D3C] text-white hover:bg-[#0D6472] disabled:opacity-40"
                    >
                      <Mic className="w-3.5 h-3.5 text-[#39B54A]" /> Start Speaking
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopRecordingAndTranscribe}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#E02D30] text-white hover:bg-[#C62427]"
                    >
                      <MicOff className="w-3.5 h-3.5" /> Stop &amp; Transcribe
                    </button>
                  )}
                </div>
              </div>

              {micError && (
                <div className="rounded-lg bg-[#E02D30]/10 border border-[#E02D30]/30 px-3 py-2 text-xs text-[#B21F22]">
                  {micError}
                </div>
              )}

              <div className="relative">
                <textarea
                  rows={5}
                  disabled={allAnswered}
                  value={transcript + (interimText ? `${transcript ? ' ' : ''}${interimText}` : '')}
                  onChange={(e) => {
                    setTranscript(e.target.value);
                    setInterimText('');
                    setAudioSource('typed');
                  }}
                  placeholder={
                    isTranscribingAudio
                      ? 'Transcribing recorded audio with Gemini...'
                      : 'Click "Start Speaking" for real-time speech transcription, or type your response here...'
                  }
                  className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] p-3.5 text-sm text-[#072D3C] focus:outline-none focus:border-[#0095D9] leading-relaxed"
                />
                {isListening && (
                  <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E7E30] bg-[#39B54A]/15 px-2 py-0.5 rounded">
                    <Waves className="w-3 h-3" /> Listening
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono text-[#526872]">
                  {transcript.trim() ? `${transcript.trim().split(/\s+/).length} words` : '0 words'}
                  {isTranscribingAudio ? ' · Gemini transcribing...' : ''}
                </span>
                <button
                  type="button"
                  disabled={allAnswered || isSubmitting || isTranscribingAudio}
                  onClick={handleSubmitAnswer}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-xs font-bold bg-[#0095D9] text-white hover:bg-[#007BB3] disabled:opacity-45"
                >
                  <Send className="w-3.5 h-3.5" />
                  {isSubmitting ? 'Analyzing Emotion & Next Q...' : 'Submit Answer'}
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT: Real-Time Emotion & Delivery Analysis */}
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#072D3C] inline-flex items-center gap-1.5">
                  <Gauge className="w-4 h-4 text-[#0095D9]" /> Live Emotion Analysis
                </h3>
                {latestEmotion && (
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                      EMOTION_META[latestEmotion.dominantEmotion].bg
                    } ${EMOTION_META[latestEmotion.dominantEmotion].text}`}
                  >
                    {EMOTION_META[latestEmotion.dominantEmotion].label}
                  </span>
                )}
              </div>

              {!latestEmotion ? (
                <div className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-4 text-xs text-[#526872] leading-relaxed">
                  Submit your first spoken or written answer to unlock real-time emotion, composure, clarity, filler-word, and speaking-pace telemetry.
                </div>
              ) : (
                <div className="space-y-3">
                  {[
                    { label: 'Confidence', val: latestEmotion.confidenceScore, color: 'bg-[#39B54A]' },
                    { label: 'Clarity', val: latestEmotion.clarityScore, color: 'bg-[#0095D9]' },
                    { label: 'Composure', val: latestEmotion.composureScore, color: 'bg-[#0D6472]' },
                    { label: 'Energy', val: latestEmotion.energyScore, color: 'bg-[#F5C018]' },
                  ].map((m) => (
                    <div key={m.label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[#526872]">{m.label}</span>
                        <span className="font-mono font-bold text-[#072D3C]">{m.val}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#E7F0F5] overflow-hidden">
                        <div className={`h-full ${m.color} transition-all duration-500`} style={{ width: `${m.val}%` }} />
                      </div>
                    </div>
                  ))}
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <div className="rounded-lg bg-[#F4F8FA] p-2.5 border border-[#E7F0F5]">
                      <p className="text-[11px] text-[#526872]">Pace</p>
                      <p className="font-mono text-sm font-bold text-[#072D3C]">{latestEmotion.wordsPerMinute} WPM</p>
                    </div>
                    <div className="rounded-lg bg-[#F4F8FA] p-2.5 border border-[#E7F0F5]">
                      <p className="text-[11px] text-[#526872]">Filler Words</p>
                      <p className="font-mono text-sm font-bold text-[#072D3C]">{latestEmotion.fillerWordCount}</p>
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#0095D9]/10 border border-[#0095D9]/25 p-3 text-xs text-[#072D3C]">
                    <strong className="text-[#00699B]">Coaching Cue:</strong> {latestEmotion.coachingCue}
                  </div>
                </div>
              )}
            </div>

            {emotionTimelineData.length > 0 && (
              <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#526872] mb-3">
                  Session Trajectory
                </h3>
                <div className="h-[160px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={emotionTimelineData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                      <XAxis dataKey="turn" tick={{ fontSize: 11, fill: '#526872' }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#526872' }} />
                      <Tooltip />
                      <Bar dataKey="Confidence" fill="#39B54A" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Clarity" fill="#0095D9" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // SETUP LOBBY + SESSION HISTORY
  // -------------------------------------------------------------------------
  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-[#072D3C] text-white p-6 sm:p-8 border border-[#0D6472]/50 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs uppercase tracking-wider font-semibold text-[#F5C018] inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> AI Agent-Driven Mock Interview Room
            </p>
            <h2 className="text-2xl font-bold tracking-tight">Practice Live with Aria, Your AI Interviewer</h2>
            <p className="text-sm text-[#D5E6ED] leading-relaxed">
              Speak naturally with real-time speech transcription, instant emotion and delivery analysis, adaptive follow-up questions, and an automated recruiter feedback report you choose whether to share with HR.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center shrink-0">
            {[
              { label: 'Live STT', sub: 'Web + Gemini' },
              { label: 'Emotion AI', sub: 'Tone & Pace' },
              { label: 'HR Report', sub: 'Opt-in Share' },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-[#0B3C4E] border border-[#0D6472]/60 px-3.5 py-3">
                <p className="text-xs font-bold text-white">{item.label}</p>
                <p className="text-[11px] text-[#9BC4D4] mt-0.5">{item.sub}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Session Configuration Card */}
      <div className="bg-white rounded-2xl border border-[#DCE7EE] p-6 space-y-5">
        <h3 className="text-base font-bold text-[#072D3C]">Configure Mock Interview</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-[#526872]">Target Role</span>
            <select
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
              className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2 text-sm text-[#072D3C]"
            >
              {openJobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
              {openJobs.length === 0 && <option value="">Software Platform Engineer</option>}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-[#526872]">Interview Track</span>
            <select
              value={track}
              onChange={(e) => setTrack(e.target.value)}
              className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2 text-sm text-[#072D3C]"
            >
              {TRACKS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-[#526872]">Difficulty</span>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as 'foundational' | 'standard' | 'senior')}
              className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2 text-sm text-[#072D3C]"
            >
              <option value="foundational">Foundational</option>
              <option value="standard">Standard</option>
              <option value="senior">Senior / Staff</option>
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-[#526872]">Questions</span>
            <select
              value={totalQuestions}
              onChange={(e) => setTotalQuestions(Number(e.target.value))}
              className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2 text-sm text-[#072D3C]"
            >
              <option value={2}>2 Questions (Quick Warmup)</option>
              <option value={3}>3 Questions</option>
              <option value={4}>4 Questions (Standard)</option>
              <option value={5}>5 Questions (Deep Dive)</option>
              <option value={6}>6 Questions (Full Loop)</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#E7F0F5]">
          <div className="flex flex-wrap items-center gap-5 text-xs text-[#072D3C]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => setAutoSpeak(e.target.checked)}
                className="accent-[#0095D9]"
              />
              <span>Read interviewer questions aloud</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={sharedWithHr}
                onChange={(e) => setSharedWithHr(e.target.checked)}
                className="accent-[#39B54A]"
              />
              <span>Share final feedback report with HR recruiters</span>
            </label>
          </div>
          <button
            type="button"
            disabled={starting}
            onClick={handleStartSession}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg text-sm font-bold bg-[#072D3C] text-white hover:bg-[#0D6472] disabled:opacity-50"
          >
            <Mic className="w-4 h-4 text-[#F5C018]" />
            {starting ? 'Preparing Interview Room...' : 'Enter Mock Interview Room'}
          </button>
        </div>
      </div>

      {/* Previous Sessions & Automated Feedback Reports */}
      <div className="bg-white rounded-2xl border border-[#DCE7EE] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#072D3C]">Your Sessions &amp; Feedback Reports</h3>
          <span className="text-xs font-mono text-[#526872]">{sessions.length} total</span>
        </div>

        {loadingSessions ? (
          <p className="text-xs text-[#526872]">Loading sessions...</p>
        ) : sessions.length === 0 ? (
          <p className="text-xs text-[#526872]">No mock interviews yet. Launch your first session above.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sessions.map((s) => {
              const sig = s.report ? HIRE_SIGNAL_META[s.report.hireSignal] : null;
              return (
                <article
                  key={s.id}
                  className="rounded-xl border border-[#DCE7EE] bg-[#F4F8FA]/60 p-4 flex flex-col justify-between gap-3 hover:border-[#0095D9] transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-[#072D3C]">{s.jobTitle}</h4>
                      {s.report ? (
                        <span className="font-mono text-sm font-extrabold text-[#072D3C]">
                          {s.report.overallReadinessScore}/100
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-[#00699B]">In Progress</span>
                      )}
                    </div>
                    <p className="text-xs text-[#526872]">
                      {s.track} · <span className="capitalize">{s.difficulty}</span> · {new Date(s.startedAt).toLocaleDateString()}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {sig && (
                        <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${sig.color}`}>
                          {sig.label}
                        </span>
                      )}
                      {s.sharedWithHr && (
                        <span className="text-[11px] font-semibold text-[#1E7E30]">Shared with HR</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E7F0F5]">
                    {s.report ? (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSession(s);
                          setViewMode('report');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#072D3C] text-white"
                      >
                        View Feedback Report
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSession(s);
                          const lastEm = [...s.turns].reverse().find((t) => t.emotion)?.emotion || null;
                          setLatestEmotion(lastEm);
                          setViewMode('room');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0095D9] text-white"
                      >
                        Resume Room
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
