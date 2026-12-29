import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, Clock, Lock, ShieldCheck, Send, Video } from 'lucide-react';
import { NakshataraLogo } from '../components/NakshataraLogo';
import { ThemeToggle } from '../components/ThemeToggle';

interface ClientCandidateView {
  recordingId: string;
  candidateRef: string;
  jobTitle: string;
  interviewType: string;
  durationSec: number;
  analysisReady: boolean;
  scores: {
    overall: number;
    technical: number;
    correctness: number;
    problemSolving: number;
    relevance: number;
    completeness: number;
    communication: number;
  } | null;
  executiveSummary: string | null;
  strengths: string[];
  playbackUrl: string | null;
  priorFeedback: Array<{
    id: string;
    response: 'interested' | 'request_interview' | 'pass';
    reviewerName: string;
    note?: string;
    submittedAt: string;
  }>;
}

interface ReviewPayload {
  label: string;
  clientName: string;
  expiresAt: string;
  candidates: ClientCandidateView[];
}

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const ClientReviewPage: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<ReviewPayload | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [passcodeRequired, setPasscodeRequired] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [activePasscode, setActivePasscode] = useState('');
  const [passcodeError, setPasscodeError] = useState('');
  const [metaHint, setMetaHint] = useState<{ label?: string; clientName?: string }>({});
  const [reviewerName, setReviewerName] = useState('');
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const load = useCallback(async (overridePasscode?: string) => {
    setLoading(true);
    setError('');
    setPasscodeError('');
    const code = overridePasscode !== undefined ? overridePasscode : activePasscode;
    try {
      const res = await fetch(`/api/recordings/public/client-review/${encodeURIComponent(token)}`, {
        headers: code ? { 'X-Client-Passcode': code } : undefined,
      });
      const payload = (await res.json()) as ReviewPayload & {
        error?: string;
        passcodeRequired?: boolean;
      };
      if (res.status === 401 && payload.passcodeRequired) {
        setPasscodeRequired(true);
        setMetaHint({ label: payload.label, clientName: payload.clientName });
        if (code) setPasscodeError(payload.error || 'Incorrect passcode.');
        setData(null);
        return;
      }
      if (!res.ok) throw new Error(payload.error || 'Link is unavailable.');
      setPasscodeRequired(false);
      if (overridePasscode !== undefined) setActivePasscode(overridePasscode);
      setData(payload);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, activePasscode]);

  useEffect(() => {
    void load();
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const submitFeedback = async (
    recordingId: string,
    response: 'interested' | 'request_interview' | 'pass'
  ) => {
    if (reviewerName.trim().length < 2) {
      setToastMsg('Please enter your name above before submitting feedback.');
      return;
    }
    setSubmittingId(recordingId);
    setToastMsg('');
    try {
      const res = await fetch(
        `/api/recordings/public/client-review/${encodeURIComponent(token)}/feedback`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(activePasscode ? { 'X-Client-Passcode': activePasscode } : {}),
          },
          body: JSON.stringify({
            recordingId,
            response,
            reviewerName: reviewerName.trim(),
            note: notesById[recordingId]?.trim() || undefined,
          }),
        }
      );
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(payload.error || 'Could not submit feedback.');
      setToastMsg('Feedback sent to the recruiting team.');
      setNotesById((prev) => ({ ...prev, [recordingId]: '' }));
      await load();
    } catch (err) {
      setToastMsg((err as Error).message);
    } finally {
      setSubmittingId('');
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F8FB] text-[#0C232B]">
      <header className="bg-[#063B47] text-white border-b-4 border-[#2BB673]">
        <div className="max-w-6xl mx-auto px-6 py-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <NakshataraLogo size={26} variant="dark" showSubline />
            <p className="text-xs text-[#BCEAD2] mt-2 inline-flex items-center gap-1.5 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" /> Redacted Client Shortlist Review Portal
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <ThemeToggle variant="onDark" />
            {data && (
              <div className="text-right text-xs text-white/80 space-y-0.5">
                <p className="font-bold text-white">{data.clientName} — {data.label}</p>
                <p className="inline-flex items-center gap-1 font-mono text-[11px] text-[#F0C43C]">
                  <Clock className="w-3 h-3" /> Expires {new Date(data.expiresAt).toLocaleString()}
                </p>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8 space-y-6">
        {loading && (
          <div className="glass-panel rounded-2xl p-10 text-center text-sm text-[#526872]">
            Loading redacted candidate shortlist…
          </div>
        )}
        {!loading && passcodeRequired && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void load(passcodeInput.trim());
            }}
            className="glass-panel rounded-2xl p-8 max-w-md mx-auto text-center space-y-4 border border-[#DCE7EE]"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#E7F3F8] text-[#063B47] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#063B47]">Passcode Protected Shortlist</h1>
              <p className="text-xs text-[#526872] mt-1">
                {metaHint.clientName ? `${metaHint.clientName} — ${metaHint.label || 'Candidate Shortlist'}` : 'Enter the access passcode shared by your recruiting partner.'}
              </p>
            </div>
            <input
              type="password"
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder="Enter shortlist passcode"
              autoFocus
              className="w-full rounded-xl border border-[#DCE7EE] bg-white px-4 py-2.5 text-sm text-center font-mono"
            />
            {passcodeError && (
              <p className="text-xs font-semibold text-[#C93628]">{passcodeError}</p>
            )}
            <button
              type="submit"
              disabled={passcodeInput.trim().length < 4}
              className="w-full px-4 py-2.5 rounded-xl bg-[#063B47] hover:bg-[#0D6472] text-white text-sm font-bold disabled:opacity-50"
            >
              Unlock Shortlist
            </button>
          </form>
        )}
        {!loading && !passcodeRequired && error && (
          <div className="glass-panel rounded-2xl p-10 text-center space-y-2 border border-[#F6C8C3] bg-[#FDECEA]/60">
            <h1 className="text-lg font-bold text-[#C93628]">Review Link Unavailable</h1>
            <p className="text-xs text-[#526872]">{error}</p>
          </div>
        )}
        {!loading && data && (
          <>
            <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <p className="text-[#526872] max-w-xl">
                Personal contact details and internal HR notes have been redacted. Enter your name below to send hiring feedback directly to the recruiting team.
              </p>
              <label className="flex items-center gap-2 font-semibold text-[#063B47]">
                <span>Your Name:</span>
                <input
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                  placeholder="Hiring Manager Name"
                  className="rounded-lg border border-[#DCE7EE] bg-white px-3 py-1.5 text-xs w-56"
                />
              </label>
            </div>

            {toastMsg && (
              <div className="rounded-xl bg-[#E8F8F0] border border-[#BCEAD2] px-4 py-2.5 text-xs font-semibold text-[#146B41] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> {toastMsg}
              </div>
            )}

            <div className="space-y-6">
              {data.candidates.map((c) => {
                const chartData = c.scores
                  ? [
                      { m: 'Tech', v: c.scores.technical },
                      { m: 'Correct', v: c.scores.correctness },
                      { m: 'Problem', v: c.scores.problemSolving },
                      { m: 'Relev.', v: c.scores.relevance },
                      { m: 'Compl.', v: c.scores.completeness },
                      { m: 'Clarity', v: c.scores.communication },
                    ]
                  : [];
                return (
                  <article key={c.recordingId} className="glass-panel rounded-2xl p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-bold text-[#063B47]">{c.candidateRef}</h2>
                        <p className="text-xs text-[#526872]">
                          {c.jobTitle} · {c.interviewType} · Duration {fmt(c.durationSec)}
                        </p>
                      </div>
                      {c.scores && (
                        <div className="text-right">
                          <p className="text-[10px] font-mono text-[#526872]">WEIGHTED SCORE</p>
                          <p className="font-mono text-2xl font-bold text-[#1D8F59]">{c.scores.overall}/100</p>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                      <div className="space-y-3">
                        {c.playbackUrl ? (
                          <video src={c.playbackUrl} controls className="w-full rounded-xl bg-black max-h-[280px]" />
                        ) : (
                          <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-8 text-center text-xs text-[#526872] space-y-1">
                            <Video className="w-6 h-6 mx-auto text-[#8DA0AA]" />
                            <p>Recording playback is not available for this session.</p>
                          </div>
                        )}
                        {c.executiveSummary && (
                          <p className="text-xs text-[#0C232B] leading-relaxed">{c.executiveSummary}</p>
                        )}
                        {c.strengths.length > 0 && (
                          <div className="rounded-xl bg-[#E8F8F0] border border-[#BCEAD2] p-3 text-xs space-y-1">
                            <p className="font-bold text-[#146B41]">Highlighted Strengths</p>
                            {c.strengths.map((s, i) => (
                              <p key={i}>• {s}</p>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-4">
                        {chartData.length > 0 && (
                          <div className="h-[200px]">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart data={chartData}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                                <XAxis dataKey="m" tick={{ fontSize: 10, fill: '#526872' }} />
                                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#526872' }} />
                                <Tooltip />
                                <Bar dataKey="v" fill="#0D6472" radius={[4, 4, 0, 0]} />
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        )}

                        <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-4 space-y-2.5 text-xs">
                          <p className="font-bold text-[#063B47] flex items-center gap-1.5">
                            <Send className="w-3.5 h-3.5 text-[#0D6472]" /> Send Decision Feedback
                          </p>
                          <textarea
                            rows={2}
                            value={notesById[c.recordingId] || ''}
                            onChange={(e) => setNotesById((prev) => ({ ...prev, [c.recordingId]: e.target.value }))}
                            placeholder="Optional note for recruiting team..."
                            className="w-full rounded-lg border border-[#DCE7EE] bg-white px-3 py-1.5"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={submittingId === c.recordingId}
                              onClick={() => void submitFeedback(c.recordingId, 'request_interview')}
                              className="px-3 py-1.5 rounded-lg bg-[#1D8F59] text-white font-semibold"
                            >
                              Request Interview
                            </button>
                            <button
                              type="button"
                              disabled={submittingId === c.recordingId}
                              onClick={() => void submitFeedback(c.recordingId, 'interested')}
                              className="px-3 py-1.5 rounded-lg bg-[#063B47] text-white font-semibold"
                            >
                              Interested
                            </button>
                            <button
                              type="button"
                              disabled={submittingId === c.recordingId}
                              onClick={() => void submitFeedback(c.recordingId, 'pass')}
                              className="px-3 py-1.5 rounded-lg border border-[#DCE7EE] bg-white text-[#526872] font-semibold"
                            >
                              Pass
                            </button>
                          </div>
                          {c.priorFeedback.length > 0 && (
                            <div className="pt-2 border-t border-[#DCE7EE] space-y-1 text-[11px] text-[#526872]">
                              {c.priorFeedback.map((fb) => (
                                <p key={fb.id}>
                                  <strong className="text-[#063B47]">{fb.reviewerName}</strong>:{' '}
                                  <span className="font-mono uppercase text-[#0D6472]">{fb.response.replace(/_/g, ' ')}</span>
                                  {fb.note ? ` — ${fb.note}` : ''}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </main>
    </div>
  );
};
