import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Plus,
  RefreshCw,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import { ErrorState, LoadingSkeleton } from './StateViews';
import type { VendorRecord, VendorSubmissionRecord } from '../../shared/types.ts';

interface EnrichedVendor extends VendorRecord {
  submissionCount: number;
  duplicateCount: number;
  avgQualityScore: number;
  msaDaysLeft?: number;
  shortlistedCount: number;
}

interface VendorsPayload {
  kpis: {
    totalVendors: number;
    activeVendors: number;
    totalSubmissions: number;
    duplicatesCaught: number;
    expiringMsas: number;
  };
  vendors: EnrichedVendor[];
  submissions: VendorSubmissionRecord[];
  requirements: { id: string; title: string; clientName: string }[];
  clients: { id: string; name: string }[];
}

export const VendorManagementModule: React.FC = () => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [data, setData] = useState<VendorsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAddVendor, setShowAddVendor] = useState(false);
  const [showAddSub, setShowAddSub] = useState(false);
  const [aiInsights, setAiInsights] = useState<{
    executiveSummary: string;
    topPerformer: string;
    riskFlags: string[];
    recommendations: string[];
  } | null>(null);

  const [vendorForm, setVendorForm] = useState({
    name: '',
    country: 'United States',
    primaryContactName: '',
    primaryContactEmail: '',
    specializations: 'React, TypeScript, AWS',
    msaNumber: 'MSA-2026-',
    msaExpiresOn: '2027-12-31',
    commissionRatePct: 15,
  });

  const [subForm, setSubForm] = useState({
    vendorId: '',
    requirementId: '',
    candidateName: '',
    candidateEmail: '',
    candidatePhone: '',
    skills: 'Java, Spring Boot, AWS',
    experienceYears: 6,
    billRateHourly: 90,
    currency: 'USD',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<VendorsPayload>('/api/ecosystem/vendors');
      setData(res);
      if (!subForm.vendorId && res.vendors[0]) setSubForm((f) => ({ ...f, vendorId: res.vendors[0].id }));
      if (!subForm.requirementId && res.requirements[0]) setSubForm((f) => ({ ...f, requirementId: res.requirements[0].id }));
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
  if (error || !data) return <ErrorState message={error || 'Unable to load vendors.'} onRetry={() => void load()} />;

  const handleAddVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/ecosystem/vendors', {
        method: 'POST',
        body: JSON.stringify({
          ...vendorForm,
          specializations: vendorForm.specializations.split(',').map((s) => s.trim()).filter(Boolean),
          commissionRatePct: Number(vendorForm.commissionRatePct),
        }),
      });
      setShowAddVendor(false);
      notify('Staffing vendor registered', 'success');
      await load();
    } catch (err) {
      notify('Registration failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAddSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ submission: VendorSubmissionRecord; duplicateWarning: string | null }>(
        `/api/ecosystem/vendors/${subForm.vendorId}/submissions`,
        {
          method: 'POST',
          body: JSON.stringify({
            requirementId: subForm.requirementId,
            candidateName: subForm.candidateName,
            candidateEmail: subForm.candidateEmail,
            candidatePhone: subForm.candidatePhone || undefined,
            skills: subForm.skills.split(',').map((s) => s.trim()).filter(Boolean),
            experienceYears: Number(subForm.experienceYears),
            billRateHourly: Number(subForm.billRateHourly),
            currency: subForm.currency,
          }),
        }
      );
      setShowAddSub(false);
      notify(
        res.duplicateWarning ? 'Duplicate candidate flagged!' : 'Vendor candidate submitted',
        res.duplicateWarning ? 'warning' : 'success',
        res.duplicateWarning || `Quality score: ${res.submission.qualityScore}%`
      );
      await load();
    } catch (err) {
      notify('Submission failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (subId: string, status: VendorSubmissionRecord['status']) => {
    try {
      await apiFetch(`/api/ecosystem/vendors/submissions/${subId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(`Submission marked ${status.replace(/_/g, ' ')}`, 'success');
      await load();
    } catch (err) {
      notify('Status update failed', 'error', (err as Error).message);
    }
  };

  const handleAiInsights = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ insights: NonNullable<typeof aiInsights> }>('/api/ecosystem/vendors/ai-insights', {
        method: 'POST',
      });
      setAiInsights(res.insights);
      notify('Vendor intelligence report ready', 'success');
    } catch (err) {
      notify('AI analysis failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#0D6472] text-xs font-mono uppercase font-semibold">
            <Building2 className="w-4 h-4" /> Subcontractor &amp; Staffing Partners
          </div>
          <h1 className="text-2xl font-bold text-[#063B47] mt-1">Vendor &amp; Subcontractor Management</h1>
          <p className="text-xs text-[#526872] mt-1">
            Track international staffing partners, MSA agreement expirations, duplicate candidate submissions across channels, response times, and AI-assisted vendor performance reviews.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setShowAddVendor((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#063B47] text-white text-xs font-semibold">
            <Plus className="w-3.5 h-3.5" /> Register Vendor
          </button>
          <button type="button" onClick={() => setShowAddSub((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-[#063B47] text-xs font-semibold hover:bg-[#F3F8FB]">
            <UserPlus className="w-3.5 h-3.5" /> Log Submission
          </button>
          <button type="button" disabled={busy} onClick={() => void handleAiInsights()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F0C43C] text-[#063B47] text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5" /> AI Vendor Insights
          </button>
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-[#063B47] text-xs">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Vendors', val: data.kpis.totalVendors, tone: 'text-[#063B47]' },
          { label: 'Active Partners', val: data.kpis.activeVendors, tone: 'text-[#1D8F59]' },
          { label: 'Submissions', val: data.kpis.totalSubmissions, tone: 'text-[#0D6472]' },
          { label: 'Duplicates Caught', val: data.kpis.duplicatesCaught, tone: data.kpis.duplicatesCaught > 0 ? 'text-[#C93628]' : 'text-[#1D8F59]' },
          { label: 'MSAs Expiring ≤ 60d', val: data.kpis.expiringMsas, tone: data.kpis.expiringMsas > 0 ? 'text-[#A67806]' : 'text-[#1D8F59]' },
        ].map((k) => (
          <div key={k.label} className="glass-panel rounded-xl p-4">
            <p className="text-[11px] text-[#526872]">{k.label}</p>
            <p className={`font-mono text-2xl font-bold mt-1 tabular-nums ${k.tone}`}>{k.val}</p>
          </div>
        ))}
      </div>

      {/* AI Vendor Insights */}
      {aiInsights && (
        <div className="glass-panel rounded-2xl p-6 border border-[#F0C43C] space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2"><Sparkles className="w-4 h-4 text-[#A67806]" /> Evidence-Based Vendor Intelligence</h3>
            <span className="text-xs font-mono text-[#1D8F59] font-bold">Top: {aiInsights.topPerformer}</span>
          </div>
          <p className="text-xs text-[#0C232B]">{aiInsights.executiveSummary}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl bg-[#FDECEA] border border-[#F6C8C3] p-3 space-y-1">
              <p className="font-bold text-[#9E281C]">Risk Flags</p>
              {aiInsights.riskFlags.map((r, i) => <p key={i}>• {r}</p>)}
            </div>
            <div className="rounded-xl bg-[#E8F8F0] border border-[#BCEAD2] p-3 space-y-1">
              <p className="font-bold text-[#146B41]">Recommendations</p>
              {aiInsights.recommendations.map((r, i) => <p key={i}>• {r}</p>)}
            </div>
          </div>
        </div>
      )}

      {/* Forms */}
      {showAddVendor && (
        <form onSubmit={handleAddVendor} className="glass-panel rounded-2xl p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <input value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} placeholder="Vendor company name" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
          <input value={vendorForm.country} onChange={(e) => setVendorForm({ ...vendorForm, country: e.target.value })} placeholder="Country" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
          <input value={vendorForm.primaryContactName} onChange={(e) => setVendorForm({ ...vendorForm, primaryContactName: e.target.value })} placeholder="Primary contact name" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
          <input type="email" value={vendorForm.primaryContactEmail} onChange={(e) => setVendorForm({ ...vendorForm, primaryContactEmail: e.target.value })} placeholder="Contact email" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
          <input value={vendorForm.specializations} onChange={(e) => setVendorForm({ ...vendorForm, specializations: e.target.value })} placeholder="Specializations (comma-separated)" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
          <input value={vendorForm.msaNumber} onChange={(e) => setVendorForm({ ...vendorForm, msaNumber: e.target.value })} placeholder="MSA Agreement #" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
          <input type="date" value={vendorForm.msaExpiresOn} onChange={(e) => setVendorForm({ ...vendorForm, msaExpiresOn: e.target.value })} className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
          <input type="number" step="0.5" value={vendorForm.commissionRatePct} onChange={(e) => setVendorForm({ ...vendorForm, commissionRatePct: Number(e.target.value) })} placeholder="Commission %" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
          <button type="submit" disabled={busy} className="rounded-lg bg-[#2BB673] text-white font-bold px-4 py-2">Save Vendor</button>
        </form>
      )}

      {showAddSub && (
        <form onSubmit={handleAddSubmission} className="glass-panel rounded-2xl p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="md:col-span-3 text-[#526872]">
            Automatic duplicate checking compares candidate email and phone against the central candidate database and other vendor submissions.
          </div>
          <select value={subForm.vendorId} onChange={(e) => setSubForm({ ...subForm, vendorId: e.target.value })} className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
            {data.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          <select value={subForm.requirementId} onChange={(e) => setSubForm({ ...subForm, requirementId: e.target.value })} className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
            {data.requirements.map((r) => <option key={r.id} value={r.id}>{r.clientName} — {r.title}</option>)}
          </select>
          <input value={subForm.candidateName} onChange={(e) => setSubForm({ ...subForm, candidateName: e.target.value })} placeholder="Candidate full name" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
          <input type="email" value={subForm.candidateEmail} onChange={(e) => setSubForm({ ...subForm, candidateEmail: e.target.value })} placeholder="Candidate email" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
          <input value={subForm.skills} onChange={(e) => setSubForm({ ...subForm, skills: e.target.value })} placeholder="Skills (comma-separated)" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
          <div className="flex gap-2">
            <input type="number" value={subForm.billRateHourly} onChange={(e) => setSubForm({ ...subForm, billRateHourly: Number(e.target.value) })} placeholder="Rate/hr" className="flex-1 rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
            <select value={subForm.currency} onChange={(e) => setSubForm({ ...subForm, currency: e.target.value })} className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
              <option value="USD">USD</option><option value="EUR">EUR</option><option value="GBP">GBP</option><option value="INR">INR</option>
            </select>
          </div>
          <button type="submit" disabled={busy} className="md:col-span-3 justify-self-end px-4 py-2 rounded-lg bg-[#063B47] text-white font-semibold">Run Duplicate Check &amp; Submit</button>
        </form>
      )}

      {/* Vendor Directory */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {data.vendors.map((v) => (
          <div key={v.id} className="glass-panel rounded-2xl p-5 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#063B47]">{v.name}</h3>
                <p className="text-[#526872]">{v.country} · {v.msaNumber}</p>
              </div>
              <span className={`px-2 py-0.5 rounded font-mono text-[10px] uppercase font-bold ${v.status === 'active' ? 'bg-[#E8F8F0] text-[#1D8F59]' : 'bg-[#FFF8E1] text-[#A67806]'}`}>
                {v.status}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
              <div className="rounded-lg bg-[#F3F8FB] p-2"><p className="text-[9px] text-[#526872]">RESP</p><p className="font-bold text-[#063B47]">{v.avgResponseHours}h</p></div>
              <div className="rounded-lg bg-[#F3F8FB] p-2"><p className="text-[9px] text-[#526872]">QUALITY</p><p className="font-bold text-[#063B47]">{v.avgQualityScore}%</p></div>
              <div className="rounded-lg bg-[#F3F8FB] p-2"><p className="text-[9px] text-[#526872]">DUPES</p><p className={`font-bold ${v.duplicateCount > 0 ? 'text-[#C93628]' : 'text-[#1D8F59]'}`}>{v.duplicateCount}</p></div>
            </div>
            <p className="text-[#526872]">Contact: {v.primaryContactName} ({v.primaryContactEmail})</p>
            <p className="text-[#0D6472]">Skills: {v.specializations.join(', ')}</p>
            {v.msaDaysLeft !== undefined && v.msaDaysLeft <= 60 && (
              <p className="text-[#C93628] font-semibold flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> MSA expires in {v.msaDaysLeft} days</p>
            )}
          </div>
        ))}
      </div>

      {/* Submissions Table */}
      <div className="glass-panel rounded-2xl p-6 space-y-3">
        <h3 className="text-sm font-bold text-[#063B47]">Vendor Candidate Submissions ({data.submissions.length})</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#DCE7EE] text-[10px] font-mono uppercase text-[#526872]">
                <th className="py-2 pr-3">Candidate</th>
                <th className="py-2 pr-3">Vendor</th>
                <th className="py-2 pr-3">Requirement</th>
                <th className="py-2 pr-3">Rate</th>
                <th className="py-2 pr-3">Match</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {data.submissions.map((s) => (
                <tr key={s.id} className="border-b border-[#E7F0F5]">
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-[#063B47]">{s.candidateName}</p>
                    {s.duplicateMatchName && <p className="text-[10px] text-[#C93628] font-semibold">Duplicate of {s.duplicateMatchName}</p>}
                  </td>
                  <td className="py-2.5 pr-3 text-[#526872]">{s.vendorName}</td>
                  <td className="py-2.5 pr-3 text-[#0C232B]">{s.requirementTitle}</td>
                  <td className="py-2.5 pr-3 font-mono">{s.currency} {s.billRateHourly}/hr</td>
                  <td className="py-2.5 pr-3 font-mono font-bold text-[#0D6472]">{s.qualityScore}%</td>
                  <td className="py-2.5 pr-3 font-mono text-[10px] uppercase">{s.status.replace(/_/g, ' ')}</td>
                  <td className="py-2.5">
                    <select
                      value={s.status}
                      onChange={(e) => void handleStatusChange(s.id, e.target.value as VendorSubmissionRecord['status'])}
                      className="rounded border border-[#DCE7EE] bg-[#F3F8FB] px-2 py-1 text-[11px]"
                    >
                      <option value="submitted">submitted</option>
                      <option value="duplicate_flagged">duplicate_flagged</option>
                      <option value="shortlisted">shortlisted</option>
                      <option value="rejected">rejected</option>
                      <option value="placed">placed</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
