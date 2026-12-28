import React, { useCallback, useEffect, useState } from 'react';
import { Activity, CheckCircle2, FileBarChart2, RefreshCw, ShieldCheck } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../context/AuthContext';
import type { EmotionLabel, MockInterviewFeedbackReport, MockInterviewSession } from '../../shared/types.ts';

const SIGNAL_STYLES: Record<MockInterviewFeedbackReport['hireSignal'], { label: string; cls: string }> = {
  strong_hire_signal: { label: 'Strong Hire Signal', cls: 'bg-[#39B54A]/14 text-[#1E7E30] border-[#39B54A]/35' },
  hire_signal: { label: 'Hire Signal', cls: 'bg-[#0095D9]/12 text-[#00699B] border-[#0095D9]/35' },
  developing: { label: 'Developing Fit', cls: 'bg-[#F5C018]/18 text-[#8E6B00] border-[#F5C018]/40' },
  needs_practice: { label: 'Needs Practice', cls: 'bg-[#E02D30]/10 text-[#B21F22] border-[#E02D30]/35' },
};

const EMOTION_COLOR: Record<EmotionLabel, string> = {
  confident: '#39B54A',
  calm: '#0095D9',
  enthusiastic: '#F5C018',
  focused: '#0D6472',
  hesitant: '#E07A16',
  stressed: '#E02D30',
  neutral: '#64748B',
};

export const HrMockReportsPanel: React.FC = () => {
  const { apiFetch } = useAuth();
  const [reports, setReports] = useState<MockInterviewSession[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ reports: MockInterviewSession[] }>('/api/hr/mock-interview-reports');
      setReports(res.reports);
      setSelectedId((prev) => prev || res.reports[0]?.id || '');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const active = reports.find((r) => r.id === selectedId) || reports[0] || null;

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-[#DCE7EE] p-8 text-center text-sm text-[#526872]">
        Loading candidate-shared AI mock interview reports...
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white rounded-2xl border border-[#E02D30]/30 p-6 text-sm text-[#B21F22]">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-[#DCE7EE] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#39B54A]" />
          <div>
            <h3 className="text-sm font-bold text-[#072D3C]">Candidate-Shared AI Mock Interview Reports</h3>
            <p className="text-xs text-[#526872]">
              Privacy-first: only completed sessions explicitly opted in by the candidate appear here.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadReports}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[#DCE7EE] text-[#072D3C] hover:border-[#0095D9]"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {reports.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-10 text-center space-y-2">
          <FileBarChart2 className="w-8 h-8 text-[#9BC4D4] mx-auto" />
          <p className="text-sm font-semibold text-[#072D3C]">No shared mock interview reports yet</p>
          <p className="text-xs text-[#526872]">
            When a candidate completes an AI mock interview and chooses &ldquo;Share Report with HR&rdquo;, their structured report and emotion insights appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="space-y-3">
            {reports.map((r) => {
              const sig = r.report ? SIGNAL_STYLES[r.report.hireSignal] : null;
              const isSelected = active?.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedId(r.id)}
                  className={`w-full text-left rounded-xl p-4 border transition-all ${
                    isSelected
                      ? 'bg-[#072D3C] text-white border-[#072D3C] shadow-md'
                      : 'bg-white text-[#072D3C] border-[#DCE7EE] hover:border-[#0095D9]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold">{r.candidateName}</p>
                      <p className={`text-xs ${isSelected ? 'text-[#B8CED8]' : 'text-[#526872]'}`}>{r.jobTitle}</p>
                    </div>
                    <span className={`font-mono text-lg font-extrabold ${isSelected ? 'text-[#F5C018]' : 'text-[#072D3C]'}`}>
                      {r.report?.overallReadinessScore}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-2.5">
                    {sig && !isSelected && (
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${sig.cls}`}>{sig.label}</span>
                    )}
                    {isSelected && sig && (
                      <span className="text-[11px] font-semibold text-[#7AD2F6]">{sig.label}</span>
                    )}
                    <span className={`text-[11px] font-mono ${isSelected ? 'text-[#B8CED8]' : 'text-[#526872]'}`}>
                      {r.report?.emotionProfile.dominantTone} · {r.report?.avgWordsPerMinute} WPM
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {active?.report && (
            <div className="xl:col-span-2 bg-white rounded-2xl border border-[#DCE7EE] p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E7F0F5] pb-4">
                <div>
                  <p className="text-xs font-semibold text-[#0D6472] uppercase tracking-wider">
                    AI Readiness Brief · {active.track}
                  </p>
                  <h4 className="text-xl font-bold text-[#072D3C] mt-0.5">{active.candidateName}</h4>
                  <p className="text-xs text-[#526872]">
                    {active.jobTitle} · <span className="capitalize">{active.difficulty}</span> ·{' '}
                    {new Date(active.completedAt || active.startedAt).toLocaleDateString()}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-3xl font-extrabold text-[#072D3C]">
                    {active.report.overallReadinessScore}<span className="text-base text-[#526872]">/100</span>
                  </p>
                  <span className={`inline-block mt-1 px-2.5 py-0.5 rounded border text-[11px] font-semibold ${SIGNAL_STYLES[active.report.hireSignal].cls}`}>
                    {SIGNAL_STYLES[active.report.hireSignal].label}
                  </span>
                </div>
              </div>

              <p className="text-sm text-[#0C232B] leading-relaxed">{active.report.executiveSummary}</p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Avg Confidence', val: `${active.report.emotionProfile.avgConfidence}%` },
                  { label: 'Avg Clarity', val: `${active.report.emotionProfile.avgClarity}%` },
                  { label: 'Avg Composure', val: `${active.report.emotionProfile.avgComposure}%` },
                  { label: 'Fillers / Pace', val: `${active.report.totalFillerWords} · ${active.report.avgWordsPerMinute}wpm` },
                ].map((m) => (
                  <div key={m.label} className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-3">
                    <p className="text-[11px] text-[#526872]">{m.label}</p>
                    <p className="font-mono text-sm font-bold text-[#072D3C] mt-0.5">{m.val}</p>
                  </div>
                ))}
              </div>

              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={active.report.competencies} layout="vertical" margin={{ left: 10, right: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                    <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: '#526872' }} />
                    <YAxis type="category" dataKey="label" width={160} tick={{ fontSize: 11, fill: '#072D3C' }} />
                    <Tooltip />
                    <Bar dataKey="score" radius={[0, 6, 6, 0]}>
                      {active.report.competencies.map((_, i) => (
                        <Cell key={i} fill={['#072D3C', '#0095D9', '#39B54A', '#0D6472', '#F5C018'][i % 5]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="space-y-2">
                  <p className="font-bold text-[#1E7E30]">Key Strengths</p>
                  {active.report.strengths.map((s, i) => (
                    <div key={i} className="flex gap-2 text-[#0C232B]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#39B54A] shrink-0 mt-0.5" />
                      <span>{s}</span>
                    </div>
                  ))}
                </div>
                <div className="space-y-2">
                  <p className="font-bold text-[#00699B]">Recommended Panel Follow-Up Probes</p>
                  {active.report.recommendedFollowUpQuestions.map((q, i) => (
                    <div key={i} className="flex gap-2 text-[#0C232B]">
                      <Activity className="w-3.5 h-3.5 text-[#0095D9] shrink-0 mt-0.5" />
                      <span>{q}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#E7F0F5] pt-4 space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#526872]">Recorded Transcript Highlights</p>
                {active.turns.map((t) => (
                  <div key={t.id} className="rounded-lg bg-[#F4F8FA] border border-[#E7F0F5] p-3 text-xs">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-bold text-[#072D3C]">
                        {t.speaker === 'agent' ? 'AI Interviewer' : active.candidateName}
                      </span>
                      {t.emotion && (
                        <span
                          className="px-2 py-0.5 rounded font-semibold text-white text-[10px] capitalize"
                          style={{ backgroundColor: EMOTION_COLOR[t.emotion.dominantEmotion] }}
                        >
                          {t.emotion.dominantEmotion} · {t.emotion.confidenceScore}%
                        </span>
                      )}
                    </div>
                    <p className="text-[#0C232B] leading-relaxed">{t.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
