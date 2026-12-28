import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type { Job } from '../../shared/types.ts';

interface FairnessAuditData {
  fairnessIndex: number;
  totalApplicationsAudited: number;
  excludedProtectedCharacteristics: string[];
  deterministicScoringEnforced: boolean;
  blindScreeningAvailable: boolean;
  sourceParity: {
    source: string;
    total: number;
    progressed: number;
    selectionRate: number;
    avgMatchScore: number;
    impactRatio: number;
    status: 'pass' | 'watch' | 'insufficient_sample';
  }[];
  departmentParity: {
    department: string;
    total: number;
    progressed: number;
    selectionRate: number;
    avgMatchScore: number;
  }[];
  overrideFlags: {
    applicationId: string;
    candidateName: string;
    jobTitle: string;
    stage: string;
    matchPercentage: number;
    note: string;
  }[];
  auditedAt: string;
}

interface BiasScanResult {
  inclusionScore: number;
  summary: string;
  flags: {
    phrase: string;
    category: 'gendered' | 'age' | 'exclusionary' | 'jargon' | 'credential_inflation';
    severity: 'low' | 'medium' | 'high';
    suggestion: string;
    rationale: string;
  }[];
  rewrittenDescription: string;
}

interface FairnessAuditLabProps {
  jobs: Job[];
}

export const FairnessAuditLab: React.FC<FairnessAuditLabProps> = ({ jobs }) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [audit, setAudit] = useState<FairnessAuditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // JD Bias Scanner state
  const [selectedJobId, setSelectedJobId] = useState<string>(jobs[0]?.id || 'custom');
  const [jdTitle, setJdTitle] = useState(jobs[0]?.title || 'Senior Backend Engineer');
  const [jdText, setJdText] = useState(
    jobs[0]?.description ||
      'We are looking for a young, energetic rockstar ninja developer who fits our bro-culture startup team and can work aggressively under tight deadlines.'
  );
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<BiasScanResult | null>(null);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<FairnessAuditData>('/api/hr/fairness/audit');
      setAudit(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadAudit();
  }, [loadAudit]);

  const handleSelectJob = (id: string) => {
    setSelectedJobId(id);
    setScanResult(null);
    if (id === 'custom') return;
    const found = jobs.find((j) => j.id === id);
    if (found) {
      setJdTitle(found.title);
      setJdText(found.description);
    }
  };

  const handleScanJd = async () => {
    setScanning(true);
    try {
      const found = jobs.find((j) => j.id === selectedJobId);
      const res = await apiFetch<BiasScanResult>('/api/hr/fairness/scan-jd', {
        method: 'POST',
        body: JSON.stringify({
          jobId: found?.id,
          title: jdTitle,
          description: jdText,
          skills: found?.requiredSkills || [],
        }),
      });
      setScanResult(res);
      notify('JD inclusion scan complete', 'success', `Inclusion score: ${res.inclusionScore}/100`);
    } catch (err) {
      notify('Scan failed', 'error', (err as Error).message);
    } finally {
      setScanning(false);
    }
  };

  const copyCleanJd = async () => {
    if (!scanResult?.rewrittenDescription) return;
    try {
      await navigator.clipboard.writeText(scanResult.rewrittenDescription);
      notify('Copied inclusive JD rewrite', 'success');
    } catch {
      notify('Copy unavailable', 'warning', 'Select and copy the text manually.');
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-[#DCE7EE] p-8 text-sm text-[#526872]">
        Running live fairness &amp; selection parity audit...
      </div>
    );
  }

  if (error || !audit) {
    return (
      <div className="bg-white rounded-2xl border border-[#E02D30]/35 p-6 text-sm text-[#B21F22]">
        {error || 'Unable to compute fairness audit.'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Executive Banner */}
      <section className="rounded-2xl bg-[#072D3C] text-white p-6 sm:p-7 border border-[#0D6472]/50 shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs uppercase tracking-wider font-semibold text-[#39B54A] inline-flex items-center gap-1.5">
            <Scale className="w-3.5 h-3.5" /> Responsible AI · Four-Fifths Parity &amp; Bias Lab
          </p>
          <h2 className="text-2xl font-bold tracking-tight">Fairness &amp; Inclusion Audit Center</h2>
          <p className="text-sm text-[#D5E6ED] leading-relaxed">
            Live statistical verification across sourcing channels, departments, and human stage overrides — paired with an AI Job Description Inclusion Scanner to eliminate exclusionary wording before roles go live.
          </p>
        </div>
        <div className="flex items-center gap-5 shrink-0">
          <div className="w-24 h-24 rounded-2xl bg-[#0B3C4E] border-2 border-[#39B54A] flex flex-col items-center justify-center">
            <span className="font-mono text-3xl font-extrabold text-[#F5C018] leading-none">
              {audit.fairnessIndex}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-[#B8CED8] mt-1">Parity Index</span>
          </div>
          <button
            type="button"
            onClick={loadAudit}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Re-Audit
          </button>
        </div>
      </section>

      {/* Top Parity KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-4">
          <p className="text-[11px] font-medium text-[#526872]">Applications Audited</p>
          <p className="font-mono text-2xl font-bold text-[#072D3C] mt-1">{audit.totalApplicationsAudited}</p>
          <p className="text-[11px] text-[#39B54A] mt-0.5">Live pipeline snapshot</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-4">
          <p className="text-[11px] font-medium text-[#526872]">Protected Fields Locked</p>
          <p className="font-mono text-2xl font-bold text-[#0095D9] mt-1">{audit.excludedProtectedCharacteristics.length}</p>
          <p className="text-[11px] text-[#526872] mt-0.5">Excluded from scoring</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-4">
          <p className="text-[11px] font-medium text-[#526872]">Override Drift Flags</p>
          <p className={`font-mono text-2xl font-bold mt-1 ${audit.overrideFlags.length > 0 ? 'text-[#A67806]' : 'text-[#21963A]'}`}>
            {audit.overrideFlags.length}
          </p>
          <p className="text-[11px] text-[#526872] mt-0.5">Score vs stage check</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-4">
          <p className="text-[11px] font-medium text-[#526872]">Scoring Governance</p>
          <p className="text-sm font-bold text-[#1E7E30] mt-2 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" /> Deterministic
          </p>
          <p className="text-[11px] text-[#526872] mt-0.5">LLM never alters scores</p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-6">
          <h3 className="text-sm font-bold text-[#072D3C]">Source Channel Selection Parity (Four-Fifths Rule)</h3>
          <p className="text-xs text-[#526872] mb-4">
            Adverse impact ratio benchmark = 0.80. Channels below 0.80 warrant manual funnel review.
          </p>
          <div className="h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={audit.sourceParity} margin={{ right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                <XAxis dataKey="source" tick={{ fontSize: 11, fill: '#072D3C' }} />
                <YAxis domain={[0, 1.1]} tick={{ fontSize: 11, fill: '#526872' }} />
                <Tooltip />
                <ReferenceLine y={0.8} stroke="#E02D30" strokeDasharray="4 4" label={{ value: '0.80 threshold', fill: '#E02D30', fontSize: 10 }} />
                <Bar dataKey="impactRatio" name="Impact Ratio" radius={[6, 6, 0, 0]}>
                  {audit.sourceParity.map((row) => (
                    <Cell
                      key={row.source}
                      fill={row.status === 'watch' ? '#F5C018' : row.status === 'pass' ? '#39B54A' : '#0095D9'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-6 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[#072D3C]">Department Progression Rates &amp; Override Alerts</h3>
            <p className="text-xs text-[#526872]">Selection rate vs. average deterministic rule score.</p>
          </div>
          <div className="space-y-3">
            {audit.departmentParity.map((d) => (
              <div key={d.department} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-[#072D3C]">{d.department} ({d.progressed}/{d.total})</span>
                  <span className="font-mono text-[#0D6472]">{d.selectionRate}% progressed · avg {d.avgMatchScore}%</span>
                </div>
                <div className="h-2 rounded-full bg-[#E7F0F5] overflow-hidden">
                  <div className="h-full bg-[#0095D9]" style={{ width: `${d.selectionRate}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-[#E7F0F5] space-y-2">
            <p className="text-xs font-bold text-[#072D3C]">Human Override Drift Check</p>
            {audit.overrideFlags.length === 0 ? (
              <p className="text-xs text-[#1E7E30] inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Zero unexplained stage overrides detected.
              </p>
            ) : (
              audit.overrideFlags.map((flag) => (
                <div key={flag.applicationId} className="rounded-lg bg-[#FEF7DE] border border-[#F5C018]/50 p-3 text-xs">
                  <div className="flex justify-between font-semibold text-[#072D3C]">
                    <span>{flag.candidateName} · {flag.jobTitle}</span>
                    <span className="font-mono">{flag.matchPercentage}% · {flag.stage}</span>
                  </div>
                  <p className="text-[#526872] mt-0.5">{flag.note}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Gemini JD Bias & Inclusion Scanner */}
      <div className="bg-white rounded-2xl border border-[#DCE7EE] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#072D3C] inline-flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0095D9]" /> AI Job Description Bias &amp; Inclusion Scanner
            </h3>
            <p className="text-xs text-[#526872] mt-0.5">
              Detect gendered wording, age-coded phrases, exclusionary idioms, or inflated credential gates before publishing.
            </p>
          </div>
          <select
            value={selectedJobId}
            onChange={(e) => handleSelectJob(e.target.value)}
            className="rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-1.5 text-xs text-[#072D3C]"
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                Load: {j.title}
              </option>
            ))}
            <option value="custom">Custom Draft Text</option>
          </select>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-3">
            <input
              value={jdTitle}
              onChange={(e) => setJdTitle(e.target.value)}
              placeholder="Role Title"
              className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2 text-sm text-[#072D3C]"
            />
            <textarea
              rows={7}
              value={jdText}
              onChange={(e) => setJdText(e.target.value)}
              placeholder="Paste job description text to audit for unconscious bias..."
              className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] p-3 text-sm text-[#072D3C] leading-relaxed"
            />
            <button
              type="button"
              disabled={scanning || jdText.trim().length < 20}
              onClick={handleScanJd}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-bold bg-[#072D3C] text-white hover:bg-[#0D6472] disabled:opacity-45"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F5C018]" />
              {scanning ? 'Scanning Language...' : 'Run Bias & Inclusion Scan'}
            </button>
          </div>

          <div className="rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] p-5 space-y-4">
            {!scanResult ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-[#526872] py-10 space-y-2">
                <Scale className="w-8 h-8 text-[#9BC4D4]" />
                <p>Click &ldquo;Run Bias &amp; Inclusion Scan&rdquo; to inspect wording risks and generate an inclusive rewrite.</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-[#DCE7EE] pb-3">
                  <div>
                    <p className="text-xs font-semibold text-[#526872] uppercase tracking-wider">Inclusion Score</p>
                    <p className="text-xs text-[#0C232B] mt-0.5">{scanResult.summary}</p>
                  </div>
                  <span
                    className={`font-mono text-3xl font-extrabold ml-4 ${
                      scanResult.inclusionScore >= 85
                        ? 'text-[#21963A]'
                        : scanResult.inclusionScore >= 65
                          ? 'text-[#A67806]'
                          : 'text-[#C62427]'
                    }`}
                  >
                    {scanResult.inclusionScore}
                  </span>
                </div>

                {scanResult.flags.length === 0 ? (
                  <p className="text-xs text-[#1E7E30] inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> Clean, inclusive job language — zero bias flags detected.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {scanResult.flags.map((f, i) => (
                      <div key={i} className="rounded-lg bg-white border border-[#DCE7EE] p-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#C62427] inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> &ldquo;{f.phrase}&rdquo;
                          </span>
                          <span className="text-[10px] uppercase font-semibold text-[#526872]">
                            {f.category.replace('_', ' ')} · {f.severity}
                          </span>
                        </div>
                        <p className="text-[#1E7E30] mt-1">→ Replace with: <strong>{f.suggestion}</strong></p>
                        <p className="text-[#526872] text-[11px] mt-0.5">{f.rationale}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2 pt-2 border-t border-[#DCE7EE]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#072D3C]">Inclusive Rewritten Draft</span>
                    <button
                      type="button"
                      onClick={copyCleanJd}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0095D9] hover:underline"
                    >
                      <Copy className="w-3 h-3" /> Copy Clean JD
                    </button>
                  </div>
                  <p className="text-xs text-[#0C232B] leading-relaxed bg-white rounded-lg border border-[#DCE7EE] p-3 whitespace-pre-wrap max-h-36 overflow-y-auto">
                    {scanResult.rewrittenDescription}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Excluded Protected Fields Audit Footer */}
      <div className="rounded-xl bg-white border border-[#DCE7EE] px-5 py-3.5 text-xs text-[#526872]">
        <strong className="text-[#072D3C]">Verified Excluded Attributes:</strong>{' '}
        {audit.excludedProtectedCharacteristics.join(' · ')}
      </div>
    </div>
  );
};
