import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  MessageSquarePlus,
  Mic,
  MicOff,
  Save,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type { Application, Interview } from '../../shared/types.ts';

interface LiveInterviewCopilotProps {
  applications: Application[];
  interviews: Interview[];
  onSavedNote?: () => void;
}

interface TranscriptLine {
  id: string;
  speaker: 'interviewer' | 'candidate';
  text: string;
  time: string;
}

interface DynamicQuestion {
  question: string;
  category: 'technical_deep_dive' | 'behavioral_star' | 'architecture_tradeoff' | 'metric_probe';
  whyAsk: string;
}

interface CopilotAnalysis {
  sentiment: 'positive' | 'neutral' | 'cautious';
  sentimentScore: number;
  confidenceLevel: number;
  engagementSignal: string;
  keyClaims: string[];
  greenFlags: string[];
  probeAreas: string[];
  dynamicQuestions: DynamicQuestion[];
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

const Q_CATEGORY_META: Record<DynamicQuestion['category'], { label: string; cls: string }> = {
  technical_deep_dive: { label: 'Technical', cls: 'bg-[#0095D9]/12 text-[#00699B] border-[#0095D9]/35' },
  behavioral_star: { label: 'Behavioral', cls: 'bg-[#39B54A]/12 text-[#1E7E30] border-[#39B54A]/35' },
  architecture_tradeoff: { label: 'Trade-Off', cls: 'bg-[#0D6472]/12 text-[#0D6472] border-[#0D6472]/35' },
  metric_probe: { label: 'Metrics', cls: 'bg-[#F5C018]/18 text-[#8E6B00] border-[#F5C018]/45' },
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const s = String(reader.result || '');
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : s);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export const LiveInterviewCopilot: React.FC<LiveInterviewCopilotProps> = ({
  applications,
  interviews,
  onSavedNote,
}) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const defaultAppId = interviews[0]?.applicationId || applications[0]?.id || '';
  const [selectedAppId, setSelectedAppId] = useState(defaultAppId);
  const [speaker, setSpeaker] = useState<'candidate' | 'interviewer'>('candidate');
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [draftText, setDraftText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [autoAnalyze, setAutoAnalyze] = useState(true);
  const [askedQuestions, setAskedQuestions] = useState<string[]>([]);
  const [analysis, setAnalysis] = useState<CopilotAnalysis | null>(null);
  const [sentimentTimeline, setSentimentTimeline] = useState<{ idx: string; sentiment: number; confidence: number }[]>([]);
  const [sessionSec, setSessionSec] = useState(0);
  const [micBars, setMicBars] = useState<number[]>(() => new Array(14).fill(12));
  const [micError, setMicError] = useState('');

  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);

  const selectedApp = useMemo(
    () => applications.find((a) => a.id === selectedAppId) || applications[0] || null,
    [applications, selectedAppId]
  );

  const stopMedia = useCallback(() => {
    if (recRef.current) {
      try {
        recRef.current.onend = null;
        recRef.current.stop();
      } catch {
        // ignore
      }
      recRef.current = null;
    }
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      try {
        mediaRecRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (animRef.current) {
      cancelAnimationFrame(animRef.current);
      animRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsListening(false);
    setInterimText('');
    setMicBars(new Array(14).fill(12));
  }, []);

  useEffect(() => () => stopMedia(), [stopMedia]);

  const runAnalysis = useCallback(
    async (customLines?: TranscriptLine[]) => {
      const sourceLines = customLines || lines;
      const transcriptBlob = sourceLines
        .map((l) => `${l.speaker === 'interviewer' ? 'Interviewer' : 'Candidate'}: ${l.text}`)
        .join('\n');
      if (transcriptBlob.trim().length < 10) {
        notify('Capture more transcript first', 'warning', 'Speak or enter a brief candidate response.');
        return;
      }
      setIsAnalyzing(true);
      try {
        const res = await apiFetch<{ analysis: CopilotAnalysis }>('/api/hr/copilot/analyze', {
          method: 'POST',
          body: JSON.stringify({
            applicationId: selectedApp?.id,
            jobTitle: selectedApp?.jobTitle,
            transcript: transcriptBlob,
            alreadyAsked: askedQuestions,
          }),
        });
        setAnalysis(res.analysis);
        setSentimentTimeline((prev) => [
          ...prev.slice(-9),
          {
            idx: `T${prev.length + 1}`,
            sentiment: res.analysis.sentimentScore,
            confidence: res.analysis.confidenceLevel,
          },
        ]);
      } catch (err) {
        notify('Copilot analysis failed', 'error', (err as Error).message);
      } finally {
        setIsAnalyzing(false);
      }
    },
    [apiFetch, askedQuestions, lines, notify, selectedApp]
  );

  const appendLine = useCallback(
    (text: string, spk: 'interviewer' | 'candidate') => {
      const clean = text.trim();
      if (!clean) return;
      const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const newLine: TranscriptLine = {
        id: `cl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        speaker: spk,
        text: clean,
        time,
      };
      setLines((prev) => {
        const next = [...prev, newLine];
        if (autoAnalyze && spk === 'candidate' && clean.split(/\s+/).length >= 8) {
          void runAnalysis(next);
        }
        return next;
      });
    },
    [autoAnalyze, runAnalysis]
  );

  const startLiveCapture = async () => {
    setMicError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone access unavailable in this browser. Type or paste dialogue below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const draw = () => {
        analyser.getByteFrequencyData(data);
        setMicBars(Array.from({ length: 14 }, (_, i) => Math.max(10, Math.round(((data[i % data.length] || 0) / 255) * 100))));
        animRef.current = requestAnimationFrame(draw);
      };
      draw();

      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.start(400);
      mediaRecRef.current = recorder;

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
          let finalStr = '';
          let interimStr = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const phrase = event.results[i][0].transcript;
            if (event.results[i].isFinal) finalStr += `${phrase} `;
            else interimStr += phrase;
          }
          if (finalStr.trim()) {
            appendLine(finalStr, speaker);
          }
          setInterimText(interimStr);
        };
        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed') {
            setMicError('Microphone permission denied. Allow mic access or type dialogue manually.');
          }
        };
        rec.start();
        recRef.current = rec;
      }

      setIsListening(true);
      timerRef.current = window.setInterval(() => setSessionSec((s) => s + 1), 1000);
    } catch (err) {
      setMicError(`Microphone failed: ${(err as Error).message}`);
      stopMedia();
    }
  };

  const stopLiveCapture = async () => {
    const recorder = mediaRecRef.current;
    const prevCount = lines.length;
    const leftover = interimText.trim();
    if (leftover) appendLine(leftover, speaker);

    if (recorder && recorder.state !== 'inactive') {
      const blobPromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' }));
      });
      recorder.stop();
      stopMedia();
      const blob = await blobPromise;

      if (lines.length === prevCount && !leftover && blob.size > 1000) {
        setIsTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await apiFetch<{ transcript: string }>('/api/hr/copilot/transcribe', {
            method: 'POST',
            body: JSON.stringify({ audioBase64, mimeType: blob.type || 'audio/webm' }),
          });
          appendLine(res.transcript, speaker);
          notify('Segment transcribed via Gemini', 'success');
        } catch (err) {
          setMicError((err as Error).message);
        } finally {
          setIsTranscribing(false);
        }
      }
    } else {
      stopMedia();
    }
  };

  const handlePinQuestion = (q: string) => {
    setAskedQuestions((prev) => [...prev, q]);
    appendLine(q, 'interviewer');
    notify('Question logged to transcript', 'success');
  };

  const handleSaveNotes = async () => {
    if (!selectedApp || lines.length === 0) return;
    setSavingNote(true);
    try {
      const summary = [
        `[Live AI Interview Copilot Summary — ${selectedApp.jobTitle}]`,
        analysis
          ? `Sentiment: ${analysis.sentiment.toUpperCase()} (${analysis.sentimentScore}/100) | Confidence: ${analysis.confidenceLevel}/100 | Signal: ${analysis.engagementSignal}`
          : '',
        analysis?.greenFlags?.length ? `Strengths: ${analysis.greenFlags.join('; ')}` : '',
        analysis?.probeAreas?.length ? `Areas to Verify: ${analysis.probeAreas.join('; ')}` : '',
        `Transcript lines captured: ${lines.length}`,
      ]
        .filter(Boolean)
        .join('\n');
      await apiFetch('/api/hr/copilot/save-note', {
        method: 'POST',
        body: JSON.stringify({ applicationId: selectedApp.id, summary }),
      });
      notify('Copilot notes saved to candidate record', 'success');
      onSavedNote?.();
    } catch (err) {
      notify('Unable to save notes', 'error', (err as Error).message);
    } finally {
      setSavingNote(false);
    }
  };

  const sentimentColor = !analysis
    ? 'text-[#526872]'
    : analysis.sentiment === 'positive'
      ? 'text-[#1E7E30]'
      : analysis.sentiment === 'cautious'
        ? 'text-[#A67806]'
        : 'text-[#00699B]';

  return (
    <div className="space-y-5">
      {/* Control Banner */}
      <div className="rounded-2xl bg-[#072D3C] text-white p-5 border border-[#0D6472]/50 shadow-lg space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-[#F5C018] inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> Live AI Interview Copilot · HR Internal Only
            </p>
            <h2 className="text-xl font-bold tracking-tight">
              {selectedApp ? `${selectedApp.candidateName} — ${selectedApp.jobTitle}` : 'Select a Candidate Interview'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedAppId}
              onChange={(e) => {
                setSelectedAppId(e.target.value);
                setAnalysis(null);
              }}
              className="rounded-lg bg-[#0B3C4E] border border-[#0D6472] px-3 py-2 text-xs text-white"
            >
              {applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.candidateName} ({a.jobTitle})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setSpeaker((s) => (s === 'candidate' ? 'interviewer' : 'candidate'))}
              className={`px-3 py-2 rounded-lg text-xs font-semibold border ${
                speaker === 'candidate'
                  ? 'bg-[#39B54A]/20 border-[#39B54A] text-[#A6F2B1]'
                  : 'bg-[#0095D9]/20 border-[#0095D9] text-[#A3E2FF]'
              }`}
            >
              Tag: {speaker === 'candidate' ? 'Candidate' : 'Interviewer'}
            </button>

            {!isListening ? (
              <button
                type="button"
                onClick={startLiveCapture}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#39B54A] hover:bg-[#2F9E3F] text-white"
              >
                <Mic className="w-3.5 h-3.5" /> Start Live Capture
              </button>
            ) : (
              <button
                type="button"
                onClick={stopLiveCapture}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#E02D30] hover:bg-[#C62427] text-white"
              >
                <MicOff className="w-3.5 h-3.5" /> Stop Capture
              </button>
            )}
          </div>
        </div>

        {/* Waveform + Session Controls */}
        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-end gap-1 h-6 w-48">
            {micBars.map((lvl, i) => (
              <div
                key={i}
                className={`flex-1 rounded-sm transition-all duration-100 ${isListening ? 'bg-[#39B54A]' : 'bg-white/20'}`}
                style={{ height: `${lvl}%` }}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#D5E6ED]">
            <span className="inline-flex items-center gap-1.5 font-mono">
              <Clock className="w-3.5 h-3.5 text-[#F5C018]" />
              {String(Math.floor(sessionSec / 60)).padStart(2, '0')}:{String(sessionSec % 60).padStart(2, '0')}
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoAnalyze}
                onChange={(e) => setAutoAnalyze(e.target.checked)}
                className="accent-[#0095D9]"
              />
              Auto-analyze segments
            </label>
            <button
              type="button"
              disabled={isAnalyzing || lines.length === 0}
              onClick={() => runAnalysis()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#0095D9] hover:bg-[#007BB3] text-white font-semibold disabled:opacity-40"
            >
              <Sparkles className="w-3 h-3" /> {isAnalyzing ? 'Analyzing...' : 'Analyze Now'}
            </button>
            <button
              type="button"
              disabled={savingNote || lines.length === 0}
              onClick={handleSaveNotes}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white font-semibold disabled:opacity-40"
            >
              <Save className="w-3 h-3" /> {savingNote ? 'Saving...' : 'Save to Notes'}
            </button>
          </div>
        </div>
      </div>

      {micError && (
        <div className="rounded-xl bg-[#E02D30]/10 border border-[#E02D30]/35 px-4 py-2.5 text-xs text-[#B21F22]">
          {micError}
        </div>
      )}

      {/* 3-Column Live War Room */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT: Live Speech-to-Text Transcript */}
        <section className="xl:col-span-4 bg-white rounded-2xl border border-[#DCE7EE] flex flex-col h-[520px]">
          <header className="px-4 py-3 border-b border-[#E7F0F5] flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#072D3C]">Live Transcript Stream</h3>
            <button
              type="button"
              onClick={() => {
                setLines([]);
                setAnalysis(null);
                setSentimentTimeline([]);
                setAskedQuestions([]);
              }}
              className="text-[11px] text-[#526872] hover:text-[#E02D30] inline-flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" /> Clear
            </button>
          </header>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {lines.length === 0 && !interimText && (
              <p className="text-xs text-[#526872] text-center py-12 leading-relaxed">
                Click <strong>Start Live Capture</strong> for real-time speech transcription, or paste/type a candidate answer below to trigger dynamic follow-up prompting.
              </p>
            )}
            {lines.map((l) => (
              <div
                key={l.id}
                className={`rounded-xl p-3 text-xs space-y-1 border ${
                  l.speaker === 'interviewer'
                    ? 'bg-[#0095D9]/8 border-[#0095D9]/25'
                    : 'bg-[#F4F8FA] border-[#DCE7EE]'
                }`}
              >
                <div className="flex justify-between font-bold text-[10px] uppercase tracking-wider">
                  <span className={l.speaker === 'interviewer' ? 'text-[#00699B]' : 'text-[#1E7E30]'}>
                    {l.speaker}
                  </span>
                  <span className="font-mono text-[#526872]">{l.time}</span>
                </div>
                <p className="text-[#0C232B] leading-relaxed">{l.text}</p>
              </div>
            ))}
            {(interimText || isTranscribing) && (
              <div className="rounded-xl p-3 text-xs border border-dashed border-[#39B54A] bg-[#39B54A]/8 text-[#072D3C]">
                {isTranscribing ? 'Transcribing audio via Gemini 3.5 Transcribe...' : interimText}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!draftText.trim()) return;
              appendLine(draftText, speaker);
              setDraftText('');
            }}
            className="p-3 border-t border-[#E7F0F5] flex gap-2"
          >
            <input
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder={`Add ${speaker} line manually...`}
              className="flex-1 rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-1.5 text-xs text-[#072D3C]"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[#072D3C] text-white text-xs font-semibold"
              aria-label="Append transcript line"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </section>

        {/* CENTER: Dynamic Question Prompter */}
        <section className="xl:col-span-4 bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-4 h-[520px] overflow-y-auto">
          <div>
            <h3 className="text-sm font-bold text-[#072D3C] inline-flex items-center gap-1.5">
              <MessageSquarePlus className="w-4 h-4 text-[#0095D9]" /> Dynamic Question Prompter
            </h3>
            <p className="text-xs text-[#526872] mt-0.5">
              Adaptive, bias-free follow-ups tailored to what the candidate just said.
            </p>
          </div>

          {!analysis ? (
            <div className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-5 text-xs text-[#526872] space-y-2">
              <p className="font-semibold text-[#072D3C]">Starter Icebreaker Prompt</p>
              <p>
                &ldquo;Walk me through the most complex system or workflow you owned end-to-end recently. What trade-offs did you make under constraints?&rdquo;
              </p>
              <button
                type="button"
                onClick={() =>
                  handlePinQuestion(
                    'Walk me through the most complex system or workflow you owned end-to-end recently. What trade-offs did you make under constraints?'
                  )
                }
                className="px-3 py-1 rounded-md bg-[#0095D9] text-white text-[11px] font-semibold"
              >
                Ask &amp; Log
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {analysis.dynamicQuestions.map((q, idx) => {
                const cat = Q_CATEGORY_META[q.category] || Q_CATEGORY_META.technical_deep_dive;
                return (
                  <article
                    key={idx}
                    className="rounded-xl border border-[#DCE7EE] bg-[#F4F8FA]/70 p-4 space-y-2 hover:border-[#0095D9] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${cat.cls}`}>
                        {cat.label}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(q.question);
                            notify('Copied question', 'success');
                          } catch {
                            notify('Copy unavailable', 'warning');
                          }
                        }}
                        className="text-[11px] text-[#526872] hover:text-[#072D3C] inline-flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" /> Copy
                      </button>
                    </div>
                    <p className="text-sm font-semibold text-[#072D3C] leading-snug">{q.question}</p>
                    <p className="text-[11px] text-[#526872]">
                      <strong>Why ask:</strong> {q.whyAsk}
                    </p>
                    <button
                      type="button"
                      onClick={() => handlePinQuestion(q.question)}
                      className="px-3 py-1 rounded-lg bg-[#072D3C] hover:bg-[#0D6472] text-white text-[11px] font-semibold"
                    >
                      Ask &amp; Log to Transcript
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* RIGHT: Live Sentiment & Evidence Radar */}
        <section className="xl:col-span-4 bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-4 h-[520px] overflow-y-auto">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#072D3C] inline-flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-[#39B54A]" /> Real-Time Sentiment Radar
            </h3>
            {analysis && (
              <span className={`text-xs font-bold capitalize ${sentimentColor}`}>
                {analysis.sentiment} · {analysis.engagementSignal}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-3">
              <p className="text-[11px] text-[#526872]">Sentiment Score</p>
              <p className="font-mono text-2xl font-extrabold text-[#072D3C]">
                {analysis ? `${analysis.sentimentScore}` : '—'}
                <span className="text-xs text-[#526872]">/100</span>
              </p>
            </div>
            <div className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-3">
              <p className="text-[11px] text-[#526872]">Response Confidence</p>
              <p className="font-mono text-2xl font-extrabold text-[#0095D9]">
                {analysis ? `${analysis.confidenceLevel}` : '—'}
                <span className="text-xs text-[#526872]">/100</span>
              </p>
            </div>
          </div>

          {sentimentTimeline.length > 0 && (
            <div className="h-[135px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={sentimentTimeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                  <XAxis dataKey="idx" tick={{ fontSize: 10, fill: '#526872' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#526872' }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="sentiment" stroke="#39B54A" fill="#39B54A" fillOpacity={0.18} />
                  <Area type="monotone" dataKey="confidence" stroke="#0095D9" fill="#0095D9" fillOpacity={0.12} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}

          {analysis && (
            <div className="space-y-3 text-xs">
              <div className="space-y-1.5">
                <p className="font-bold text-[#1E7E30]">Verified Green Flags</p>
                {analysis.greenFlags.length === 0 ? (
                  <p className="text-[#526872]">Listening for concrete evidence...</p>
                ) : (
                  analysis.greenFlags.map((g, i) => (
                    <div key={i} className="flex gap-1.5 text-[#0C232B]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#39B54A] shrink-0 mt-0.5" />
                      <span>{g}</span>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-1.5">
                <p className="font-bold text-[#A67806]">Areas to Probe Deeper</p>
                {analysis.probeAreas.length === 0 ? (
                  <p className="text-[#526872]">No ambiguity flags detected yet.</p>
                ) : (
                  analysis.probeAreas.map((p, i) => (
                    <div key={i} className="flex gap-1.5 text-[#0C232B]">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#F5C018] shrink-0 mt-0.5" />
                      <span>{p}</span>
                    </div>
                  ))
                )}
              </div>

              {analysis.keyClaims.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-[#E7F0F5]">
                  <p className="font-bold text-[#072D3C]">Captured Claims / Mentions</p>
                  {analysis.keyClaims.map((c, i) => (
                    <p key={i} className="rounded-lg bg-[#F4F8FA] border border-[#E7F0F5] px-2.5 py-1.5 text-[#0C232B]">
                      {c}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
