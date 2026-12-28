import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Mic,
  RotateCcw,
  Sparkles,
  Square,
  Video,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';

interface OpenJobOption {
  id: string;
  title: string;
}

interface VideoPracticeFeedback {
  overallScore: number;
  clarityScore: number;
  structureScore: number;
  pacingScore: number;
  presenceScore: number;
  estimatedWpm: number;
  fillerWordCount: number;
  detectedFillers: string[];
  summary: string;
  starBreakdown: {
    situation: boolean;
    task: boolean;
    action: boolean;
    result: boolean;
    note: string;
  };
  strengths: string[];
  improvements: string[];
  suggestedStrongerAnswer: string;
}

interface PracticeTake {
  id: string;
  question: string;
  category: string;
  roleTitle: string;
  transcript: string;
  durationSeconds: number;
  cameraEnabled: boolean;
  feedback: VideoPracticeFeedback;
  createdAt: string;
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

const PROMPT_BANK = [
  {
    category: 'Behavioral',
    question: 'Tell me about a time you resolved a high-pressure production incident or tight deadline conflict. What actions did you own personally?',
  },
  {
    category: 'System Design',
    question: 'How would you design a scalable notification and real-time event delivery system supporting 100k concurrent users?',
  },
  {
    category: 'Technical',
    question: 'Walk me through a tricky performance bottleneck you diagnosed end-to-end and how you measured the improvement.',
  },
  {
    category: 'Leadership',
    question: 'Describe a situation where you disagreed with a technical or product decision. How did you influence the outcome?',
  },
];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const s = String(reader.result || '');
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : s);
    };
    reader.onerror = () => reject(new Error('Failed to encode recording.'));
    reader.readAsDataURL(blob);
  });
}

export const VideoPracticeRoom: React.FC<{ openJobs: OpenJobOption[] }> = ({ openJobs }) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [roleTitle, setRoleTitle] = useState(openJobs[0]?.title || 'Senior Full Stack Engineer');
  const [selectedPromptIdx, setSelectedPromptIdx] = useState(0);
  const [customQuestion, setCustomQuestion] = useState('');
  const [showFramingGuide, setShowFramingGuide] = useState(true);

  const [streamReady, setStreamReady] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [liveCaptions, setLiveCaptions] = useState('');
  const [transcript, setTranscript] = useState('');
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [mediaError, setMediaError] = useState('');

  const [evaluating, setEvaluating] = useState(false);
  const [activeTake, setActiveTake] = useState<PracticeTake | null>(null);
  const [history, setHistory] = useState<PracticeTake[]>([]);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRef = useRef<BrowserSpeechRecognition | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);

  const currentQuestion = customQuestion.trim() || PROMPT_BANK[selectedPromptIdx].question;
  const currentCategory = customQuestion.trim() ? 'Custom' : PROMPT_BANK[selectedPromptIdx].category;

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiFetch<{ takes: PracticeTake[] }>('/api/candidate/video-practice/history');
      setHistory(res.takes);
    } catch {
      // ignore initial history errors
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const stopTracks = useCallback(() => {
    if (speechRef.current) {
      try {
        speechRef.current.onend = null;
        speechRef.current.stop();
      } catch {
        // ignore
      }
      speechRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setStreamReady(false);
    setCameraActive(false);
    setMicLevel(0);
    setRecording(false);
  }, []);

  useEffect(() => {
    return () => {
      stopTracks();
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl, stopTracks]);

  const startDevicePreview = async (withVideo: boolean) => {
    setMediaError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError('Camera/microphone recording is unavailable in this browser. You can still type your answer below for AI coaching.');
      return;
    }
    stopTracks();
    try {
      let stream: MediaStream;
      let hasVideo = withVideo;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: withVideo, audio: true });
      } catch {
        if (!withVideo) throw new Error('Microphone permission denied.');
        stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
        hasVideo = false;
        setMediaError('No webcam detected — switched automatically to Audio-Only practice mode.');
      }

      streamRef.current = stream;
      setStreamReady(true);
      setCameraActive(hasVideo && stream.getVideoTracks().length > 0);
      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = stream;
        void previewVideoRef.current.play().catch(() => {});
      }

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const bins = new Uint8Array(analyser.frequencyBinCount);
      const pump = () => {
        analyser.getByteFrequencyData(bins);
        const avg = bins.reduce((a, b) => a + b, 0) / Math.max(bins.length, 1);
        setMicLevel(Math.min(100, Math.round((avg / 140) * 100)));
        rafRef.current = requestAnimationFrame(pump);
      };
      pump();
    } catch (err) {
      setMediaError(`Device setup failed: ${(err as Error).message}`);
    }
  };

  const handleStartRecording = async () => {
    if (!streamRef.current) {
      await startDevicePreview(true);
      if (!streamRef.current) return;
    }
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
      setRecordedBlob(null);
    }
    setTranscript('');
    setLiveCaptions('');
    setElapsedSec(0);
    setActiveTake(null);

    const stream = streamRef.current;
    const isVid = stream.getVideoTracks().length > 0;
    const preferredMime = isVid
      ? MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm'
      : MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : '';

    chunksRef.current = [];
    const rec = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || (isVid ? 'video/webm' : 'audio/webm') });
      setRecordedBlob(blob);
      const url = URL.createObjectURL(blob);
      setRecordedUrl(url);
    };
    rec.start(400);
    recorderRef.current = rec;

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (SpeechCtor) {
      const sr = new SpeechCtor();
      sr.continuous = true;
      sr.interimResults = true;
      sr.lang = 'en-IN';
      sr.onresult = (event) => {
        let finalSeg = '';
        let interimSeg = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const phrase = event.results[i][0].transcript;
          if (event.results[i].isFinal) finalSeg += `${phrase} `;
          else interimSeg += phrase;
        }
        if (finalSeg.trim()) {
          setTranscript((prev) => `${prev} ${finalSeg}`.trim());
        }
        setLiveCaptions(interimSeg);
      };
      sr.onerror = () => {};
      try {
        sr.start();
        speechRef.current = sr;
      } catch {
        // ignore double-start
      }
    }

    setRecording(true);
    timerRef.current = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
  };

  const handleStopRecording = () => {
    if (speechRef.current) {
      try {
        speechRef.current.stop();
      } catch {
        // ignore
      }
      speechRef.current = null;
    }
    if (liveCaptions.trim()) {
      setTranscript((prev) => `${prev} ${liveCaptions}`.trim());
      setLiveCaptions('');
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
    notify('Recording captured', 'success', 'Review playback or click Analyze with AI Coach.');
  };

  const handleEvaluate = async () => {
    if (transcript.trim().length < 10 && !recordedBlob) {
      notify('Record or type an answer first', 'warning');
      return;
    }
    setEvaluating(true);
    try {
      let audioBase64: string | undefined;
      if (transcript.trim().length < 10 && recordedBlob && recordedBlob.size < 3_200_000) {
        audioBase64 = await blobToBase64(recordedBlob);
      }
      const res = await apiFetch<{ take: PracticeTake }>('/api/candidate/video-practice/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          question: currentQuestion,
          category: currentCategory,
          roleTitle,
          transcript,
          durationSeconds: Math.max(elapsedSec, 15),
          cameraEnabled: cameraActive,
          audioBase64,
          mimeType: recordedBlob?.type || 'audio/webm',
        }),
      });
      setActiveTake(res.take);
      setTranscript(res.take.transcript);
      setHistory((prev) => [res.take, ...prev]);
      notify('AI coaching feedback ready', 'success', `Readiness score: ${res.take.feedback.overallScore}/100`);
    } catch (err) {
      notify('Feedback analysis failed', 'error', (err as Error).message);
    } finally {
      setEvaluating(false);
    }
  };

  const fb = activeTake?.feedback || null;

  return (
    <div className="space-y-6">
      {/* Studio Top Bar */}
      <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#0095D9] inline-flex items-center gap-1.5">
            <Video className="w-3.5 h-3.5" /> Simulated Video Practice Studio
          </p>
          <h2 className="text-lg font-bold text-[#063B47]">Record &amp; Coach Your Interview Answers</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleTitle}
            onChange={(e) => setRoleTitle(e.target.value)}
            className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs text-[#063B47]"
          >
            {openJobs.map((j) => (
              <option key={j.id} value={j.title}>{j.title}</option>
            ))}
            {openJobs.length === 0 && <option value="Senior Full Stack Engineer">Senior Full Stack Engineer</option>}
          </select>
          <button
            type="button"
            onClick={() => setShowFramingGuide((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border ${
              showFramingGuide ? 'bg-[#E7F3F8] border-[#0D6472] text-[#0D6472]' : 'bg-white border-[#DCE7EE] text-[#526872]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" /> Eye-Line Guide
          </button>
        </div>
      </div>

      {mediaError && (
        <div className="rounded-xl bg-[#F5C018]/15 border border-[#F5C018]/45 px-4 py-2.5 text-xs text-[#7D5E00]">
          {mediaError}
        </div>
      )}

      {/* Main Split: Video Stage + Coaching Feedback */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT: Simulated Video Room Stage */}
        <div className="xl:col-span-7 space-y-4">
          <div className="relative rounded-2xl overflow-hidden bg-[#072D3C] border border-[#0D6472]/50 aspect-video shadow-xl">
            {recordedUrl && !recording ? (
              <video
                src={recordedUrl}
                controls
                playsInline
                className="w-full h-full object-cover bg-black"
              />
            ) : (
              <>
                <video
                  ref={previewVideoRef}
                  muted
                  playsInline
                  autoPlay
                  className={`w-full h-full object-cover -scale-x-100 ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
                />
                {!cameraActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-white/80 p-6 text-center space-y-3">
                    <div className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center">
                      {streamReady ? <Mic className="w-7 h-7 text-[#39B54A]" /> : <Camera className="w-7 h-7 text-[#0095D9]" />}
                    </div>
                    <p className="text-sm font-semibold">
                      {streamReady ? 'Audio-Only Practice Active' : 'Camera Preview Off'}
                    </p>
                    <p className="text-xs text-white/60 max-w-sm">
                      Enable your webcam and microphone to simulate a live recruiter video call with framing guide and instant playback.
                    </p>
                  </div>
                )}
              </>
            )}

            {/* Eye-Line Framing Guide Overlay */}
            {showFramingGuide && !recordedUrl && cameraActive && (
              <div className="pointer-events-none absolute inset-0">
                <div className="absolute left-0 right-0 top-1/3 border-t border-dashed border-white/30" />
                <div className="absolute top-0 bottom-0 left-1/2 border-l border-dashed border-white/20" />
                <span className="absolute top-[34%] right-3 text-[10px] font-mono text-white/60">Eye Line</span>
              </div>
            )}

            {/* Simulated AI Interviewer PiP Tile */}
            <div className="absolute top-3 right-3 w-36 rounded-xl bg-[#041D27]/85 backdrop-blur-md border border-white/15 p-2.5 text-white shadow-lg">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#0095D9] to-[#39B54A] flex items-center justify-center text-[11px] font-extrabold">
                  AI
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold truncate">Interviewer Coach</p>
                  <p className="text-[9px] text-[#A6F2B1]">{recording ? 'Listening live...' : 'Ready'}</p>
                </div>
              </div>
            </div>

            {/* Recording Badge & Timer */}
            <div className="absolute top-3 left-3 flex items-center gap-2">
              {recording ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#E02D30] text-white text-[11px] font-bold font-mono">
                  <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                  REC {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:{String(elapsedSec % 60).padStart(2, '0')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/55 text-white text-[11px] font-mono">
                  <Clock className="w-3 h-3 text-[#F5C018]" />
                  {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:{String(elapsedSec % 60).padStart(2, '0')}
                </span>
              )}
            </div>

            {/* Live Captions Bar */}
            {(liveCaptions || recording) && (
              <div className="absolute bottom-3 left-3 right-3 rounded-xl bg-black/65 backdrop-blur-sm px-3.5 py-2 text-xs text-white/95 line-clamp-2">
                {liveCaptions || 'Speak clearly — live captions will appear here as you answer.'}
              </div>
            )}
          </div>

          {/* Studio Controls */}
          <div className="bg-white rounded-2xl border border-[#DCE7EE] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {!streamReady ? (
                <>
                  <button
                    type="button"
                    onClick={() => void startDevicePreview(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#072D3C] hover:bg-[#0D6472] text-white text-xs font-semibold"
                  >
                    <Camera className="w-3.5 h-3.5" /> Enable Camera &amp; Mic
                  </button>
                  <button
                    type="button"
                    onClick={() => void startDevicePreview(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#526872] hover:text-[#063B47]"
                  >
                    <Mic className="w-3.5 h-3.5" /> Audio Only
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={stopTracks}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#526872] hover:text-[#E02D30]"
                >
                  <CameraOff className="w-3.5 h-3.5" /> Stop Preview
                </button>
              )}

              {!recording ? (
                <button
                  type="button"
                  onClick={() => void handleStartRecording()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E02D30] hover:bg-[#C62427] text-white text-xs font-bold"
                >
                  <Video className="w-3.5 h-3.5" /> {recordedUrl ? 'Record New Take' : 'Start Recording'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopRecording}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#072D3C] text-white text-xs font-bold"
                >
                  <Square className="w-3.5 h-3.5 fill-white" /> Stop Recording
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              {/* Mic Level Bar */}
              <div className="hidden sm:flex items-center gap-1.5 text-[10px] font-mono text-[#526872]">
                <Mic className="w-3 h-3" />
                <div className="w-16 h-2 rounded-full bg-[#E7F0F5] overflow-hidden">
                  <div className="h-full bg-[#39B54A] transition-all duration-75" style={{ width: `${micLevel}%` }} />
                </div>
              </div>
              {recordedUrl && (
                <a
                  href={recordedUrl}
                  download={`practice-answer-${Date.now()}.webm`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47] hover:bg-[#F3F8FB]"
                >
                  <Download className="w-3.5 h-3.5" /> Save .webm
                </a>
              )}
              {(recordedUrl || transcript) && (
                <button
                  type="button"
                  onClick={() => {
                    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
                    setRecordedUrl(null);
                    setRecordedBlob(null);
                    setTranscript('');
                    setElapsedSec(0);
                    setActiveTake(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#526872] hover:text-[#063B47]"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset
                </button>
              )}
            </div>
          </div>

          {/* Question Selector + Transcript Editor */}
          <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {PROMPT_BANK.map((p, idx) => (
                <button
                  key={p.category}
                  type="button"
                  onClick={() => {
                    setSelectedPromptIdx(idx);
                    setCustomQuestion('');
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
                    !customQuestion && selectedPromptIdx === idx
                      ? 'bg-[#063B47] border-[#063B47] text-white'
                      : 'bg-[#F4F8FA] border-[#DCE7EE] text-[#526872] hover:text-[#063B47]'
                  }`}
                >
                  {p.category}
                </button>
              ))}
            </div>
            <p className="text-sm font-bold text-[#063B47] leading-snug">&ldquo;{currentQuestion}&rdquo;</p>
            <input
              value={customQuestion}
              onChange={(e) => setCustomQuestion(e.target.value)}
              placeholder="Or type your own custom interview question..."
              className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-1.5 text-xs"
            />
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#526872]">Answer Transcript (auto-captured or editable)</label>
                <span className="font-mono text-[10px] text-[#526872]">{transcript.trim() ? transcript.trim().split(/\s+/).length : 0} words</span>
              </div>
              <textarea
                rows={4}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder="Your spoken answer transcript appears here automatically when recording, or you can paste/edit your answer for AI coaching..."
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3.5 py-2.5 text-xs text-[#0C232B]"
              />
            </div>
            <button
              type="button"
              disabled={evaluating || (transcript.trim().length < 10 && !recordedBlob)}
              onClick={() => void handleEvaluate()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0095D9] hover:bg-[#007BB3] text-white text-xs font-bold disabled:opacity-45"
            >
              <Sparkles className="w-4 h-4" /> {evaluating ? 'Analyzing Recording...' : 'Analyze with AI Coach'}
            </button>
          </div>
        </div>

        {/* RIGHT: AI Coaching Feedback Panel */}
        <div className="xl:col-span-5 space-y-5">
          {!fb ? (
            <div className="bg-white rounded-2xl border border-[#DCE7EE] p-8 text-center space-y-2.5">
              <Sparkles className="w-8 h-8 text-[#0095D9] mx-auto" />
              <h3 className="text-sm font-bold text-[#063B47]">AI Coaching Feedback Awaits</h3>
              <p className="text-xs text-[#526872] leading-relaxed">
                Record your answer on video (or audio/text) and run analysis to receive clarity, structure, pacing (WPM), filler-word counts, STAR coverage, and an upgraded model answer.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-5">
              <div className="flex items-center justify-between border-b border-[#E7F0F5] pb-4">
                <div>
                  <p className="text-[11px] uppercase tracking-wider font-bold text-[#0D6472]">Overall Readiness</p>
                  <p className="text-xs text-[#526872] mt-0.5">{activeTake?.category} · {activeTake?.durationSeconds}s take</p>
                </div>
                <p className="font-mono text-4xl font-extrabold text-[#063B47]">
                  {fb.overallScore}
                  <span className="text-sm text-[#526872]">/100</span>
                </p>
              </div>

              <p className="text-xs text-[#0C232B] leading-relaxed">{fb.summary}</p>

              {/* 4 Score Bars */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                {[
                  { label: 'Clarity', val: fb.clarityScore, color: 'bg-[#0095D9]' },
                  { label: 'Structure', val: fb.structureScore, color: 'bg-[#39B54A]' },
                  { label: 'Pacing', val: fb.pacingScore, color: 'bg-[#F5C018]' },
                  { label: 'Presence', val: fb.presenceScore, color: 'bg-[#0D6472]' },
                ].map((m) => (
                  <div key={m.label} className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-3 space-y-1.5">
                    <div className="flex justify-between font-bold text-[#063B47]">
                      <span>{m.label}</span>
                      <span className="font-mono">{m.val}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#DCE7EE] overflow-hidden">
                      <div className={`h-full rounded-full ${m.color}`} style={{ width: `${m.val}%` }} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Delivery Telemetry: WPM & Fillers */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-3">
                  <p className="text-[10px] text-[#526872] uppercase font-bold">Speaking Pace</p>
                  <p className="font-mono text-lg font-extrabold text-[#063B47]">{fb.estimatedWpm} WPM</p>
                  <p className="text-[10px] text-[#526872]">Ideal: 125–155 WPM</p>
                </div>
                <div className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-3">
                  <p className="text-[10px] text-[#526872] uppercase font-bold">Filler Words</p>
                  <p className="font-mono text-lg font-extrabold text-[#063B47]">{fb.fillerWordCount}</p>
                  <p className="text-[10px] text-[#526872] truncate">{fb.detectedFillers.join(', ') || 'Clean delivery'}</p>
                </div>
              </div>

              {/* STAR Checklist */}
              <div className="rounded-xl border border-[#DCE7EE] p-3.5 space-y-2">
                <p className="text-xs font-bold text-[#063B47]">STAR Framework Check</p>
                <div className="grid grid-cols-4 gap-2 text-center text-[10px] font-bold">
                  {(['situation', 'task', 'action', 'result'] as const).map((k) => {
                    const hit = fb.starBreakdown[k];
                    return (
                      <div
                        key={k}
                        className={`rounded-lg py-1.5 border uppercase ${
                          hit ? 'bg-[#39B54A]/14 border-[#39B54A]/40 text-[#1E7E30]' : 'bg-[#F4F8FA] border-[#DCE7EE] text-[#93AAB5]'
                        }`}
                      >
                        {k}
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#526872]">{fb.starBreakdown.note}</p>
              </div>

              {/* Strengths & Improvements */}
              <div className="space-y-3 text-xs">
                <div className="space-y-1.5">
                  <p className="font-bold text-[#1E7E30]">Strengths</p>
                  {fb.strengths.map((s, i) => (
                    <div key={i} className="flex gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#39B54A] shrink-0 mt-0.5" />
                      <span className="text-[#0C232B]">{s}</span>
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5">
                  <p className="font-bold text-[#A67806]">Coaching Improvements</p>
                  {fb.improvements.map((s, i) => (
                    <div key={i} className="flex gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#F5C018] shrink-0 mt-0.5" />
                      <span className="text-[#0C232B]">{s}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Stronger Answer */}
              <div className="rounded-xl bg-[#072D3C] text-white p-4 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#F5C018]">Stronger Model Answer</p>
                <p className="text-xs leading-relaxed text-[#E2F0F5]">{fb.suggestedStrongerAnswer}</p>
              </div>
            </div>
          )}

          {/* Past Takes History */}
          {history.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#DCE7EE] p-4 space-y-2.5">
              <p className="text-xs font-bold text-[#063B47] px-1">Recent Practice Takes ({history.length})</p>
              <div className="max-h-56 overflow-y-auto space-y-2">
                {history.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTake(t)}
                    className={`w-full text-left rounded-xl p-3 border transition-colors ${
                      activeTake?.id === t.id ? 'bg-[#E7F3F8] border-[#063B47]' : 'bg-[#F4F8FA] border-[#E7F0F5] hover:border-[#0D6472]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#063B47] truncate">{t.category} · {t.roleTitle}</span>
                      <span className="font-mono text-xs font-extrabold text-[#1E7E30] shrink-0">{t.feedback.overallScore}/100</span>
                    </div>
                    <p className="text-[11px] text-[#526872] truncate mt-0.5">{t.question}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
