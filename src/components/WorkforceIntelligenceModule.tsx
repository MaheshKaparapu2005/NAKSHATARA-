import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  Globe2,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import { ErrorState, LoadingSkeleton } from './StateViews';
import type { WorkforceEngagementSignal } from '../../shared/types.ts';

interface WorkforcePayload {
  skillDemandSupply: { skill: string; openDemand: number; benchSupply: number; gap: number }[];
  countryDistribution: { country: string; candidates: number; activeClients: number }[];
  retentionSignals: WorkforceEngagementSignal[];
  redeploymentMatches: {
    employeeId: string;
    employeeName: string;
    roleTitle: string;
    benchDays: number;
    benchStatus: string;
    bestMatch: {
      requirementId: string;
      requirementTitle: string;
      clientName: string;
      matchPct: number;
      matchedSkills: string[];
      missingSkills: string[];
    } | null;
  }[];
  benchEmployees: { id: string; name: string; roleTitle: string; benchDays: number }[];
}

export const WorkforceIntelligenceModule: React.FC = () => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [data, setData] = useState<WorkforcePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forecast, setForecast] = useState<{
    headline: string;
    shortageSkills: { skill: string; urgency: string; rationale: string }[];
    trainingRecommendations: string[];
    hiringStrategy: string[];
  } | null>(null);
  const [showAddSignal, setShowAddSignal] = useState(false);
  const [signalForm, setSignalForm] = useState({
    employeeId: '',
    consented: true,
    engagementScore: 74,
    workloadIndex: 55,
    feedbackSummary: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<WorkforcePayload>('/api/ecosystem/workforce/overview');
      setData(res);
      if (!signalForm.employeeId && res.benchEmployees[0]) {
        setSignalForm((f) => ({ ...f, employeeId: res.benchEmployees[0].id }));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) return <LoadingSkeleton rows={6} />;
  if (error || !data) return <ErrorState message={error || 'Unable to load workforce intelligence.'} onRetry={() => void load()} />;

  const handleForecast = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ forecast: NonNullable<typeof forecast> }>('/api/ecosystem/workforce/ai-forecast', {
        method: 'POST',
      });
      setForecast(res.forecast);
      notify('Workforce demand forecast generated', 'success');
    } catch (err) {
      notify('Forecast failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSignal = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/ecosystem/workforce/signals', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: signalForm.employeeId,
          consented: true,
          engagementScore: Number(signalForm.engagementScore),
          workloadIndex: Number(signalForm.workloadIndex),
          feedbackSummary: signalForm.feedbackSummary,
        }),
      });
      setShowAddSignal(false);
      setSignalForm((f) => ({ ...f, feedbackSummary: '' }));
      notify('Consented check-in signal saved', 'success');
      await load();
    } catch (err) {
      notify('Could not record signal', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#0D6472] text-xs font-mono uppercase font-semibold">
            <TrendingUp className="w-4 h-4" /> Global Talent, Demand &amp; Retention
          </div>
          <h1 className="text-2xl font-bold text-[#063B47] mt-1">Workforce &amp; Demand Intelligence</h1>
          <p className="text-xs text-[#526872] mt-1 max-w-2xl">
            Compare open foreign client demand against internal bench capacity, forecast emerging skill shortages with AI, track consented retention/workload check-ins (no sensitive personal attributes), and match bench consultants to open requirements.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => void handleForecast()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F0C43C] text-[#063B47] text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5" /> {busy ? 'Forecasting...' : 'AI Demand Predictor'}
          </button>
          <button type="button" onClick={() => setShowAddSignal((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#063B47] text-white text-xs font-semibold">
            <Plus className="w-3.5 h-3.5" /> Log Check-In
          </button>
          <button type="button" onClick={() => void load()} className="inline-flex items-center px-3 py-2 rounded-lg border border-[#DCE7EE] text-[#063B47]">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* AI Forecast Output */}
      {forecast && (
        <div className="glass-panel rounded-2xl p-6 border border-[#F0C43C] space-y-4">
          <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2"><Sparkles className="w-4 h-4 text-[#A67806]" /> {forecast.headline}</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="space-y-2">
              <p className="font-bold text-[#9E281C] uppercase text-[10px] font-mono">Shortage Forecast</p>
              {forecast.shortageSkills.map((s, i) => (
                <div key={i} className="rounded-xl bg-[#FDECEA] border border-[#F6C8C3] p-3">
                  <p className="font-bold text-[#063B47]">{s.skill} <span className="font-mono text-[10px] text-[#C93628]">({s.urgency})</span></p>
                  <p className="text-[#526872] mt-0.5">{s.rationale}</p>
                </div>
              ))}
            </div>
            <div className="rounded-xl bg-[#E7F3F8] border border-[#C5DFE9] p-4 space-y-1.5">
              <p className="font-bold text-[#063B47] uppercase text-[10px] font-mono">Bench Upskilling Plan</p>
              {forecast.trainingRecommendations.map((t, i) => <p key={i}>• {t}</p>)}
            </div>
            <div className="rounded-xl bg-[#E8F8F0] border border-[#BCEAD2] p-4 space-y-1.5">
              <p className="font-bold text-[#146B41] uppercase text-[10px] font-mono">Hiring Strategy</p>
              {forecast.hiringStrategy.map((h, i) => <p key={i}>• {h}</p>)}
            </div>
          </div>
        </div>
      )}

      {/* Demand vs Supply Chart + Country Distribution */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 glass-panel rounded-2xl p-6 space-y-3">
          <h3 className="text-sm font-bold text-[#063B47]">Skill Demand vs. Internal Bench Supply</h3>
          <div className="h-[290px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.skillDemandSupply}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                <XAxis dataKey="skill" tick={{ fontSize: 11, fill: '#526872' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#526872' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="openDemand" name="Open Client Demand" fill="#063B47" radius={[4, 4, 0, 0]} />
                <Bar dataKey="benchSupply" name="Available Bench" fill="#2BB673" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-4 glass-panel rounded-2xl p-6 space-y-3">
          <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2"><Globe2 className="w-4 h-4 text-[#0D6472]" /> Regional Footprint</h3>
          <div className="space-y-2.5 text-xs">
            {data.countryDistribution.map((c) => (
              <div key={c.country} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3 flex items-center justify-between">
                <span className="font-semibold text-[#063B47]">{c.country}</span>
                <div className="flex items-center gap-3 font-mono text-[11px]">
                  <span className="text-[#0D6472]">{c.candidates} talent</span>
                  <span className="text-[#1D8F59]">{c.activeClients} clients</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Log Check-in Form */}
      {showAddSignal && (
        <form onSubmit={handleSaveSignal} className="glass-panel rounded-2xl p-6 grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          <select value={signalForm.employeeId} onChange={(e) => setSignalForm({ ...signalForm, employeeId: e.target.value })} className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
            {data.benchEmployees.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.benchDays}d bench)</option>)}
          </select>
          <input type="number" min={0} max={100} value={signalForm.engagementScore} onChange={(e) => setSignalForm({ ...signalForm, engagementScore: Number(e.target.value) })} placeholder="Engagement (0-100)" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
          <input type="number" min={0} max={100} value={signalForm.workloadIndex} onChange={(e) => setSignalForm({ ...signalForm, workloadIndex: Number(e.target.value) })} placeholder="Workload (0-100)" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
          <input value={signalForm.feedbackSummary} onChange={(e) => setSignalForm({ ...signalForm, feedbackSummary: e.target.value })} placeholder="Consented career/project note" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
          <div className="md:col-span-4 flex items-center justify-between">
            <span className="text-[11px] text-[#526872]">Uses consented engagement, workload, and bench duration only — zero protected personal attributes.</span>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-[#2BB673] text-white font-bold">Record Consented Check-In</button>
          </div>
        </form>
      )}

      {/* Bench Redeployment + Retention Signals */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2"><UserCheck className="w-4 h-4 text-[#0D6472]" /> AI Bench Redeployment Matches</h3>
          <div className="space-y-2.5 text-xs">
            {data.redeploymentMatches.slice(0, 6).map((m) => (
              <div key={m.employeeId} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#063B47]">{m.employeeName} <span className="font-normal text-[#526872]">· {m.benchDays}d on bench</span></span>
                  {m.bestMatch && <span className="font-mono font-bold text-[#1D8F59]">{m.bestMatch.matchPct}% fit</span>}
                </div>
                {m.bestMatch ? (
                  <>
                    <p className="text-[#0D6472] font-semibold">Best match: {m.bestMatch.clientName} — {m.bestMatch.requirementTitle}</p>
                    {m.bestMatch.missingSkills.length > 0 && (
                      <p className="text-[#526872]">Upskill gaps: {m.bestMatch.missingSkills.join(', ')}</p>
                    )}
                  </>
                ) : (
                  <p className="text-[#526872]">No open requirement match yet.</p>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2"><Activity className="w-4 h-4 text-[#A67806]" /> Consented Retention &amp; Workload Signals</h3>
          <div className="space-y-2.5 text-xs">
            {data.retentionSignals.map((s) => (
              <div key={s.id} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#063B47]">{s.employeeName} · <span className="font-normal text-[#526872]">{s.roleTitle}</span></span>
                  <span className={`px-2 py-0.5 rounded font-mono text-[10px] uppercase font-bold ${s.retentionRisk === 'elevated' ? 'bg-[#FDECEA] text-[#C93628]' : s.retentionRisk === 'moderate' ? 'bg-[#FFF8E1] text-[#A67806]' : 'bg-[#E8F8F0] text-[#1D8F59]'}`}>
                    {s.retentionRisk} risk
                  </span>
                </div>
                <p className="font-mono text-[11px] text-[#0D6472]">Engagement {s.engagementScore}% · Workload {s.workloadIndex}% · Bench {s.benchDays}d</p>
                <p className="text-[#0C232B]">{s.feedbackSummary}</p>
                <p className="text-[#526872] italic">Support action: {s.recommendedAction}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
