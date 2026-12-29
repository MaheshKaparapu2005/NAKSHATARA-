import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  IdCard,
  Lock,
  Printer,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from './ToastProvider';
import type { ProctoredInterviewSession } from '../../shared/types.ts';

interface ProctorSummary {
  total: number;
  liveNow: number;
  flaggedOrReview: number;
  avgTrustScore: number;
  totalViolations: number;
}

export const HrProctorMonitor: React.FC = () => {
  const { apiFetch } = useAuth();
  const { proctorRevision } = useRealtime();
  const { notify } = useToast();

  const [sessions, setSessions] = useState<ProctoredInterviewSession[]>([]);
  const [summary, setSummary] = useState<ProctorSummary | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [warningMsg, setWarningMsg] = useState('');
  const [decisionNote, setDecisionNote] = useState('');
  const [idNote, setIdNote] = useState('');
  const [busy, setBusy] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ sessions: ProctoredInterviewSession[]; summary: ProctorSummary }>(
        '/api/proctored/hr/sessions'
      );
      setSessions(res.sessions);
      setSummary(res.summary);
      setSelectedId((prev) => prev || res.sessions[0]?.id || '');
    } catch (err) {
      notify('Unable to load proctored sessions', 'error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  // Real-time SSE refresh whenever a candidate triggers a violation or sends telemetry
  useEffect(() => {
    if (proctorRevision > 0) void loadSessions();
  }, [proctorRevision, loadSessions]);

  const active = sessions.find((s) => s.id === selectedId) || sessions[0] || null;

  const handleReviewId = async (status: 'verified' | 'flagged' | 'rejected') => {
    if (!active) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ session: ProctoredInterviewSession }>(
        `/api/proctored/hr/sessions/${active.id}/review-id`,
        { method: 'POST', body: JSON.stringify({ status, note: idNote.trim() }) }
      );
      setSessions((prev) => prev.map((s) => (s.id === active.id ? res.session : s)));
      setIdNote('');
      notify(`ID marked ${status}`, 'success');
    } catch (err) {
      notify('ID review failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSendLiveWarning = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || warningMsg.trim().length < 3) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ session: ProctoredInterviewSession }>(
        `/api/proctored/hr/sessions/${active.id}/warn`,
        { method: 'POST', body: JSON.stringify({ message: warningMsg.trim() }) }
      );
      setSessions((prev) => prev.map((s) => (s.id === active.id ? res.session : s)));
      setWarningMsg('');
      notify('Live warning pushed to candidate screen', 'success');
    } catch (err) {
      notify('Could not send warning', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleHrDecision = async (decision: 'approved' | 'flag_manual_review' | 'retest_required') => {
    if (!active) return;
    const note = decisionNote.trim() || `HR recorded ${decision.replace(/_/g, ' ')} after reviewing ID & integrity timeline.`;
    setBusy(true);
    try {
      const res = await apiFetch<{ session: ProctoredInterviewSession }>(
        `/api/proctored/hr/sessions/${active.id}/hr-decision`,
        { method: 'POST', body: JSON.stringify({ decision, note }) }
      );
      setSessions((prev) => prev.map((s) => (s.id === active.id ? res.session : s)));
      setDecisionNote('');
      notify('HR decision saved', 'success', note);
    } catch (err) {
      notify('Decision failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const trustColor = (score: number) =>
    score >= 80 ? 'text-[#1D8F59]' : score >= 55 ? 'text-[#A67806]' : 'text-[#C93628]';

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { label: 'Total Sessions', val: summary.total, tone: 'text-[#063B47]' },
            { label: 'Live Locked Now', val: summary.liveNow, tone: 'text-[#0D6472]' },
            { label: 'Flagged / Review', val: summary.flaggedOrReview, tone: summary.flaggedOrReview > 0 ? 'text-[#C93628]' : 'text-[#1D8F59]' },
            { label: 'Avg Trust Score', val: `${summary.avgTrustScore}%`, tone: trustColor(summary.avgTrustScore) },
            { label: 'Logged Violations', val: summary.totalViolations, tone: 'text-[#A67806]' },
          ].map((k) => (
            <div key={k.label} className="glass-panel rounded-xl p-4">
              <p className="text-[11px] text-[#526872]">{k.label}</p>
              <p className={`font-mono text-2xl font-bold mt-1 tabular-nums ${k.tone}`}>{k.val}</p>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Session Queue */}
        <div className="xl:col-span-4 glass-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-bold text-[#063B47]">Proctored Sessions</h3>
            <button type="button" onClick={() => void loadSessions()} className="inline-flex items-center gap-1 text-xs text-[#0D6472] hover:underline">
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          {sessions.length === 0 ? (
            <p className="text-xs text-[#526872] py-6 text-center">No proctored AI interview sessions yet.</p>
          ) : (
            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
              {sessions.map((s) => {
                const isSelected = active?.id === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    className={`w-full text-left rounded-xl p-3.5 border transition-colors space-y-1.5 ${
                      isSelected ? 'bg-[#E7F3F8] border-[#063B47]' : 'bg-[#F3F8FB] border-[#DCE7EE] hover:border-[#0D6472]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#063B47] truncate">{s.candidateName}</span>
                      <span className={`font-mono text-xs font-bold ${trustColor(s.trustScore)}`}>{s.trustScore}%</span>
                    </div>
                    <p className="text-[11px] text-[#526872] truncate">{s.jobTitle}</p>
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="text-[#0D6472]">{s.sessionCode}</span>
                      <span className={s.status === 'live' ? 'text-[#1D8F59] font-bold' : s.status === 'terminated_integrity' || s.status === 'under_hr_review' ? 'text-[#C93628] font-bold' : 'text-[#526872]'}>
                        {s.status.replace(/_/g, ' ').toUpperCase()}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[10px] text-[#526872]">
                      <span>Strikes: {s.strikeCount}/{s.maxStrikes}</span>
                      <span>Alerts: {s.violations.length}</span>
                      <span>ID: {s.idVerification?.hrOverrideStatus || 'pending'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Detailed Inspector */}
        <div className="xl:col-span-8 space-y-5">
          {!active ? (
            <div className="glass-panel rounded-2xl p-10 text-center text-sm text-[#526872]">
              Select a proctored session to inspect ID proof, face tracking telemetry, violations, and AI assessment.
            </div>
          ) : (
            <>
              {/* Header */}
              <div className="glass-panel rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-bold text-[#063B47]">{active.candidateName}</h2>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#063B47] text-white text-[10px] font-mono">
                        <Lock className="w-2.5 h-2.5" /> {active.sessionCode}
                      </span>
                    </div>
                    <p className="text-xs text-[#526872] mt-0.5">
                      {active.jobTitle} · Adaptive Depth: <strong className="uppercase">{active.adaptiveDifficulty}</strong> · Status: <strong className="uppercase">{active.status.replace(/_/g, ' ')}</strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="text-[10px] font-mono text-[#526872]">TRUST</p>
                      <p className={`font-mono text-2xl font-bold ${trustColor(active.trustScore)}`}>{active.trustScore}%</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47] hover:bg-[#F3F8FB]"
                    >
                      <Printer className="w-3.5 h-3.5" /> Export
                    </button>
                  </div>
                </div>

                {/* Live HR-to-Candidate Warning Sender */}
                <form onSubmit={handleSendLiveWarning} className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-[#E7F0F5]">
                  <input
                    value={warningMsg}
                    onChange={(e) => setWarningMsg(e.target.value)}
                    placeholder="Push a live warning message directly into candidate's locked interview window..."
                    className="flex-1 rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-xs text-[#063B47]"
                  />
                  <button
                    type="submit"
                    disabled={busy || warningMsg.trim().length < 3}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#F0C43C] hover:bg-[#DEB229] text-[#063B47] text-xs font-bold disabled:opacity-45 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" /> Send Live Alert
                  </button>
                </form>
              </div>

              {/* ID Proof & Biometric Verification Review */}
              {active.idVerification && (
                <div className="glass-panel rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#063B47] inline-flex items-center gap-2">
                      <IdCard className="w-4 h-4 text-[#0D6472]" /> Identity Proof &amp; Face Match Review
                    </h3>
                    <span className="font-mono text-xs font-bold text-[#0D6472]">
                      AI Recommendation: {active.idVerification.aiRecommendation.replace(/_/g, ' ').toUpperCase()}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3 space-y-1">
                      <p className="text-[10px] font-mono text-[#526872]">DOCUMENT &amp; MASKED ID</p>
                      <p className="font-semibold text-[#063B47]">{active.idVerification.detectedIdType || active.idVerification.idType}</p>
                      <p className="font-mono text-[#0D6472]">{active.idVerification.maskedIdNumber || active.idVerification.declaredIdNumberMasked}</p>
                    </div>
                    <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3 space-y-1">
                      <p className="text-[10px] font-mono text-[#526872]">FACE MATCH SCORE</p>
                      <p className="font-mono text-xl font-bold text-[#063B47]">{active.idVerification.faceMatchConfidence}%</p>
                      <p className="text-[#526872]">Verdict: {active.idVerification.faceMatchVerdict.replace(/_/g, ' ')}</p>
                    </div>
                    <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3 space-y-1">
                      <p className="text-[10px] font-mono text-[#526872]">HR OVERRIDE STATUS</p>
                      <p className="font-bold uppercase text-[#063B47]">{active.idVerification.hrOverrideStatus}</p>
                      <p className="text-[#526872]">{active.idVerification.hrOverrideByName ? `By ${active.idVerification.hrOverrideByName}` : 'Awaiting review'}</p>
                    </div>
                  </div>

                  {(active.idVerification.idCardThumbnailUrl || active.idVerification.selfieThumbnailUrl) && (
                    <div className="grid grid-cols-2 gap-4">
                      {active.idVerification.idCardThumbnailUrl && (
                        <div>
                          <p className="text-[10px] font-mono text-[#526872] mb-1">ID PROOF IMAGE</p>
                          <img src={active.idVerification.idCardThumbnailUrl} alt="Candidate ID proof" className="w-full h-40 object-cover rounded-xl border border-[#DCE7EE]" />
                        </div>
                      )}
                      {active.idVerification.selfieThumbnailUrl && (
                        <div>
                          <p className="text-[10px] font-mono text-[#526872] mb-1">LIVE SELFIE</p>
                          <img src={active.idVerification.selfieThumbnailUrl} alt="Candidate selfie" className="w-full h-40 object-cover rounded-xl border border-[#DCE7EE]" />
                        </div>
                      )}
                    </div>
                  )}

                  <p className="text-xs text-[#0C232B]">{active.idVerification.aiRationale}</p>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E7F0F5]">
                    <input
                      value={idNote}
                      onChange={(e) => setIdNote(e.target.value)}
                      placeholder="Optional ID verification note..."
                      className="flex-1 min-w-[200px] rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-1.5 text-xs"
                    />
                    <button type="button" disabled={busy} onClick={() => void handleReviewId('verified')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2BB673] text-white text-xs font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Verify ID
                    </button>
                    <button type="button" disabled={busy} onClick={() => void handleReviewId('flagged')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F0C43C] text-[#063B47] text-xs font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" /> Flag
                    </button>
                    <button type="button" disabled={busy} onClick={() => void handleReviewId('rejected')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E94B3C] text-white text-xs font-semibold">
                      <XCircle className="w-3.5 h-3.5" /> Reject ID
                    </button>
                  </div>
                </div>
              )}

              {/* Malpractice & Violation Timeline */}
              <div className="glass-panel rounded-2xl p-6 space-y-3">
                <h3 className="text-sm font-bold text-[#063B47] inline-flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-[#C93628]" /> Malpractice &amp; Integrity Events ({active.violations.length})
                </h3>
                {active.violations.length === 0 ? (
                  <p className="text-xs text-[#1D8F59] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" /> Clean session — no integrity alerts triggered.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {active.violations.map((v) => (
                      <div key={v.id} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                            <span className={`font-bold ${v.severity === 'critical' || v.severity === 'high' ? 'text-[#C93628]' : 'text-[#A67806]'}`}>
                              {v.severity.toUpperCase()}
                            </span>
                            <span className="text-[#063B47] font-semibold">{v.type.replace(/_/g, ' ')}</span>
                            <span className="text-[#526872]">Strike {v.strikeCountAfter} · Trust {v.trustScoreAfter}%</span>
                          </div>
                          <p className="text-xs text-[#0C232B]">{v.description}</p>
                        </div>
                        {v.snapshotDataUrl && (
                          <img src={v.snapshotDataUrl} alt="Violation evidence" className="w-24 h-16 object-cover rounded-lg border border-[#DCE7EE] shrink-0" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Adaptive Q&A + Code Sandbox Review */}
              {active.turns.length > 0 && (
                <div className="glass-panel rounded-2xl p-6 space-y-4">
                  <h3 className="text-sm font-bold text-[#063B47]">Adaptive Interview Transcript ({active.turns.length})</h3>
                  <div className="space-y-3">
                    {active.turns.map((t) => (
                      <div key={t.turnNumber} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-4 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between font-mono text-[10px] text-[#0D6472]">
                          <span>Q{t.turnNumber} · {t.difficulty.toUpperCase()} · {t.focusArea}</span>
                          {t.aiScore !== undefined && <span className="font-bold text-[#1D8F59]">{t.aiScore}/100</span>}
                        </div>
                        <p className="font-semibold text-[#063B47]">{t.question}</p>
                        {t.candidateAnswer && <p className="text-[#0C232B] leading-relaxed">{t.candidateAnswer}</p>}
                        {t.evidenceNote && <p className="text-[11px] text-[#526872] italic">{t.evidenceNote}</p>}
                      </div>
                    ))}
                  </div>

                  {active.codeChallenge?.submission && (
                    <div className="rounded-xl border border-[#DCE7EE] bg-[#041D27] text-white p-4 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[#F0C43C]">
                          <Code2 className="w-3.5 h-3.5" /> Live Code Challenge ({active.codeChallenge.language})
                        </span>
                        <span className="font-mono font-bold text-[#2BB673]">{active.codeChallenge.aiScore}/100</span>
                      </div>
                      <pre className="text-[11px] font-mono text-[#A8F5C8] overflow-x-auto whitespace-pre-wrap">{active.codeChallenge.submission}</pre>
                      <p className="text-xs text-[#C7DFE7]">{active.codeChallenge.correctnessSummary}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Final Human Decision Panel */}
              <div className="glass-panel rounded-2xl p-6 space-y-3 border border-[#0D6472]/30">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#063B47] inline-flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#0D6472]" /> Human HR Integrity &amp; Panel Decision
                  </h3>
                  {active.hrReviewDecision && (
                    <span className="font-mono text-xs font-bold uppercase text-[#1D8F59]">
                      {active.hrReviewDecision.replace(/_/g, ' ')}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#526872]">
                  AI recommendations and trust scores are strictly advisory. HR records the final outcome.
                </p>
                <input
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="Enter HR rationale for approval, manual review, or retest..."
                  className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-xs text-[#063B47]"
                />
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => void handleHrDecision('approved')} className="px-4 py-2 rounded-lg bg-[#2BB673] text-white text-xs font-bold">
                    Approve Integrity &amp; Advance
                  </button>
                  <button type="button" disabled={busy} onClick={() => void handleHrDecision('flag_manual_review')} className="px-4 py-2 rounded-lg bg-[#F0C43C] text-[#063B47] text-xs font-bold">
                    Hold for Panel Review
                  </button>
                  <button type="button" disabled={busy} onClick={() => void handleHrDecision('retest_required')} className="px-4 py-2 rounded-lg bg-[#E94B3C] text-white text-xs font-bold">
                    Request Re-Interview
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
