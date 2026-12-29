import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Globe2,
  History,
  Plus,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import { ErrorState, LoadingSkeleton } from './StateViews';
import type {
  ClientPolicyRecord,
  EligibilityExtractionResult,
  EligibilityStatus,
  ImmigrationAccessLog,
  VisaCategory,
  VisaWorkAuthRecord,
  WorkAuthorizationStatus,
} from '../../shared/types.ts';

interface OverviewResponse {
  kpis: {
    totalRecords: number;
    verifiedCount: number;
    reviewRequired: number;
    expiringWithin60Days: number;
    expiredCount: number;
    escalatedPolicies: number;
  };
  visaCategories: VisaCategory[];
  visaRecords: VisaWorkAuthRecord[];
  clientPolicies: ClientPolicyRecord[];
  clients: { id: string; name: string; country: string }[];
  candidates: { id: string; name: string; email: string }[];
  accessLogs: ImmigrationAccessLog[];
}

const WORK_AUTH_LABELS: Record<WorkAuthorizationStatus, string> = {
  authorized_unrestricted: 'Authorized (Unrestricted)',
  authorized_employer_specific: 'Authorized (Employer-Specific)',
  authorized_time_limited: 'Authorized (Time-Limited)',
  pending_renewal: 'Pending Renewal',
  requires_sponsorship: 'Requires Sponsorship',
  not_authorized: 'Not Authorized',
};

const statusStyle = (status: string) => {
  if (status === 'verified' || status === 'active') return 'text-[#1D8F59] bg-[#E8F8F0] border-[#BCEAD2]';
  if (status === 'escalated_legal_review' || status === 'not_eligible_after_review' || status === 'expired') {
    return 'text-[#C93628] bg-[#FDECEA] border-[#F6C8C3]';
  }
  if (status === 'review_required') return 'text-[#A67806] bg-[#FFF8E1] border-[#F0D98A]';
  return 'text-[#0D6472] bg-[#E7F3F8] border-[#C5DFE9]';
};

export const GlobalEligibilityModule: React.FC<{ initialTab?: 'visa' | 'policies' | 'extractor' | 'audit' }> = ({
  initialTab = 'visa',
}) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState<'visa' | 'policies' | 'extractor' | 'audit'>(initialTab);
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Visa record review & creation state
  const [selectedVisaId, setSelectedVisaId] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [showAddVisa, setShowAddVisa] = useState(false);
  const [visaForm, setVisaForm] = useState({
    candidateId: '',
    dobConsented: false,
    dateOfBirth: '',
    nationality: '',
    countryOfEmployment: 'United States',
    visaCategory: 'H-1B' as VisaCategory,
    workAuthorizationStatus: 'authorized_employer_specific' as WorkAuthorizationStatus,
    employerTransferRequired: false,
    futureSponsorshipRequired: false,
    expirationDate: '',
    documentNumber: '',
  });
  const [docDraft, setDocDraft] = useState({ docType: 'Work Auth Notice / EAD', fileName: 'document_scan.pdf', rawReference: '', expiresOn: '' });

  // Client policy creation state
  const [showAddPolicy, setShowAddPolicy] = useState(false);
  const [policyForm, setPolicyForm] = useState({
    clientId: '',
    country: 'United States',
    jurisdiction: 'U.S. Federal / State',
    policyTitle: '',
    effectiveDate: '2026-12-28',
    reviewAgeThresholdMax: '',
    workAuthorizationRequired: ['H-1B', 'Green Card / Permanent Resident', 'U.S. Citizen'] as VisaCategory[],
    sponsorshipAvailable: true,
    backgroundCheckLevel: 'standard' as ClientPolicyRecord['backgroundCheckLevel'],
    policyNotes: '',
  });
  const [policyReviewNote, setPolicyReviewNote] = useState('');

  // Gemini AI document extractor state
  const [extractDraft, setExtractDraft] = useState({
    docType: 'I-797A / EAD / Blue Card',
    declaredCountry: 'United States',
    documentText: '',
  });
  const [extractionResult, setExtractionResult] = useState<EligibilityExtractionResult | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<OverviewResponse>('/api/ecosystem/eligibility/overview');
      setData(res);
      setSelectedVisaId((prev) => prev || res.visaRecords[0]?.id || '');
      if (!visaForm.candidateId && res.candidates[0]) {
        setVisaForm((f) => ({ ...f, candidateId: res.candidates[0].id }));
      }
      if (!policyForm.clientId && res.clients[0]) {
        setPolicyForm((f) => ({ ...f, clientId: res.clients[0].id }));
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

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  if (loading && !data) return <LoadingSkeleton rows={6} />;
  if (error || !data) return <ErrorState message={error || 'Failed to load eligibility data.'} onRetry={() => void load()} />;

  const activeVisa = data.visaRecords.find((r) => r.id === selectedVisaId) || data.visaRecords[0] || null;

  const handleSaveVisa = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ record: VisaWorkAuthRecord }>('/api/ecosystem/eligibility/visa-records', {
        method: 'POST',
        body: JSON.stringify({
          ...visaForm,
          dateOfBirth: visaForm.dobConsented && visaForm.dateOfBirth ? visaForm.dateOfBirth : undefined,
          expirationDate: visaForm.expirationDate || undefined,
        }),
      });
      notify('Visa & work authorization saved', 'success', `Status: ${res.record.eligibilityStatus.replace(/_/g, ' ')}`);
      setShowAddVisa(false);
      setSelectedVisaId(res.record.id);
      await load();
    } catch (err) {
      notify('Could not save record', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleVisaDecision = async (status: EligibilityStatus) => {
    if (!activeVisa) return;
    setBusy(true);
    try {
      const note = reviewComment.trim() || `Compliance Officer set status to ${status.replace(/_/g, ' ')} after document check.`;
      await apiFetch(`/api/ecosystem/eligibility/visa-records/${activeVisa.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ eligibilityStatus: status, reviewerComments: note }),
      });
      setReviewComment('');
      notify('Compliance review recorded', 'success');
      await load();
    } catch (err) {
      notify('Review failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVisa) return;
    setBusy(true);
    try {
      await apiFetch(`/api/ecosystem/eligibility/visa-records/${activeVisa.id}/documents`, {
        method: 'POST',
        body: JSON.stringify({
          docType: docDraft.docType,
          fileName: docDraft.fileName,
          rawReference: docDraft.rawReference,
          expiresOn: docDraft.expiresOn || undefined,
        }),
      });
      setDocDraft({ docType: 'Work Auth Notice / EAD', fileName: 'document_scan.pdf', rawReference: '', expiresOn: '' });
      notify('Document metadata attached & masked', 'success');
      await load();
    } catch (err) {
      notify('Document upload failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ policy: ClientPolicyRecord }>('/api/ecosystem/eligibility/policies', {
        method: 'POST',
        body: JSON.stringify({
          ...policyForm,
          reviewAgeThresholdMax: policyForm.reviewAgeThresholdMax ? Number(policyForm.reviewAgeThresholdMax) : undefined,
        }),
      });
      notify(
        res.policy.complianceStatus === 'escalated_legal_review'
          ? 'Policy saved & escalated to Legal Review'
          : 'Client policy saved',
        res.policy.complianceStatus === 'escalated_legal_review' ? 'warning' : 'success'
      );
      setShowAddPolicy(false);
      await load();
    } catch (err) {
      notify('Policy creation failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleReviewPolicy = async (policyId: string, complianceStatus: ClientPolicyRecord['complianceStatus']) => {
    setBusy(true);
    try {
      await apiFetch(`/api/ecosystem/eligibility/policies/${policyId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          complianceStatus,
          reviewerNotes: policyReviewNote.trim() || `Marked ${complianceStatus.replace(/_/g, ' ')} by Compliance review.`,
        }),
      });
      setPolicyReviewNote('');
      notify('Policy decision logged', 'success');
      await load();
    } catch (err) {
      notify('Policy review failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setExtractionResult(null);
    try {
      const res = await apiFetch<{ extraction: EligibilityExtractionResult }>('/api/ecosystem/eligibility/extract-document', {
        method: 'POST',
        body: JSON.stringify({ ...extractDraft, visaRecordId: activeVisa?.id }),
      });
      setExtractionResult(res.extraction);
      notify('AI document extraction complete (advisory)', 'success');
      await load();
    } catch (err) {
      notify('AI extraction failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="glass-panel rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#0D6472] text-xs font-mono uppercase font-semibold">
            <Globe2 className="w-4 h-4" /> Global Compliance &amp; Immigration Intelligence
          </div>
          <h1 className="text-2xl font-bold text-[#063B47] mt-1">Eligibility, Visa &amp; Client Policy Center</h1>
          <p className="text-xs text-[#526872] mt-1 max-w-2xl">
            Rule-based work authorization tracking with expiry alerts, consent-gated DOB records, masked document references, and mandatory legal escalation for potentially unlawful age or jurisdiction restrictions. Advisory only — never replaces qualified immigration counsel.
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47] hover:bg-[#F3F8FB]">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'Tracked Records', val: data.kpis.totalRecords, tone: 'text-[#063B47]' },
          { label: 'Verified', val: data.kpis.verifiedCount, tone: 'text-[#1D8F59]' },
          { label: 'Review Required', val: data.kpis.reviewRequired, tone: 'text-[#A67806]' },
          { label: 'Expiring ≤ 60d', val: data.kpis.expiringWithin60Days, tone: data.kpis.expiringWithin60Days > 0 ? 'text-[#C93628]' : 'text-[#063B47]' },
          { label: 'Expired', val: data.kpis.expiredCount, tone: data.kpis.expiredCount > 0 ? 'text-[#C93628]' : 'text-[#1D8F59]' },
          { label: 'Policy Escalations', val: data.kpis.escalatedPolicies, tone: data.kpis.escalatedPolicies > 0 ? 'text-[#C93628]' : 'text-[#1D8F59]' },
        ].map((k) => (
          <div key={k.label} className="glass-panel rounded-xl p-4">
            <p className="text-[11px] text-[#526872]">{k.label}</p>
            <p className={`font-mono text-2xl font-bold mt-1 tabular-nums ${k.tone}`}>{k.val}</p>
          </div>
        ))}
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'visa', label: 'Visa & Work Auth Queue', icon: ShieldCheck },
          { id: 'policies', label: 'DOB & Client Policies', icon: Scale },
          { id: 'extractor', label: 'AI Document Extractor', icon: Sparkles },
          { id: 'audit', label: 'Access Audit Logs', icon: History },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                active ? 'bg-[#063B47] text-white border-[#063B47]' : 'bg-white text-[#063B47] border-[#DCE7EE] hover:bg-[#F3F8FB]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: VISA & WORK AUTH QUEUE */}
      {tab === 'visa' && (
        <div className="space-y-5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowAddVisa((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#063B47] text-white text-xs font-semibold hover:bg-[#0D6472]"
            >
              <Plus className="w-3.5 h-3.5" /> {showAddVisa ? 'Close Form' : 'Add / Update Visa Record'}
            </button>
          </div>

          {showAddVisa && (
            <form onSubmit={handleSaveVisa} className="glass-panel rounded-2xl p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="md:col-span-3">
                <h3 className="text-sm font-bold text-[#063B47]">Register Visa &amp; Work Authorization Record</h3>
                <p className="text-[11px] text-[#526872]">Document numbers are automatically masked before storage. DOB is optional and strictly consent-gated.</p>
              </div>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Candidate</span>
                <select value={visaForm.candidateId} onChange={(e) => setVisaForm({ ...visaForm, candidateId: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
                  {data.candidates.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.email})</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Country of Employment</span>
                <input value={visaForm.countryOfEmployment} onChange={(e) => setVisaForm({ ...visaForm, countryOfEmployment: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Visa Category</span>
                <select value={visaForm.visaCategory} onChange={(e) => setVisaForm({ ...visaForm, visaCategory: e.target.value as VisaCategory })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
                  {data.visaCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Work Authorization Scope</span>
                <select value={visaForm.workAuthorizationStatus} onChange={(e) => setVisaForm({ ...visaForm, workAuthorizationStatus: e.target.value as WorkAuthorizationStatus })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
                  {Object.entries(WORK_AUTH_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Expiration Date</span>
                <input type="date" value={visaForm.expirationDate} onChange={(e) => setVisaForm({ ...visaForm, expirationDate: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Receipt / Document # (auto-masked)</span>
                <input value={visaForm.documentNumber} onChange={(e) => setVisaForm({ ...visaForm, documentNumber: e.target.value })} placeholder="EAC-26-000-09214" className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
              </label>
              <div className="flex items-center gap-4 md:col-span-2 pt-2">
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={visaForm.dobConsented} onChange={(e) => setVisaForm({ ...visaForm, dobConsented: e.target.checked })} /> Candidate consented to DOB capture</label>
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={visaForm.employerTransferRequired} onChange={(e) => setVisaForm({ ...visaForm, employerTransferRequired: e.target.checked })} /> Employer transfer required</label>
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={visaForm.futureSponsorshipRequired} onChange={(e) => setVisaForm({ ...visaForm, futureSponsorshipRequired: e.target.checked })} /> Future sponsorship needed</label>
              </div>
              {visaForm.dobConsented && (
                <label className="space-y-1">
                  <span className="font-semibold text-[#063B47]">Date of Birth</span>
                  <input type="date" value={visaForm.dateOfBirth} onChange={(e) => setVisaForm({ ...visaForm, dateOfBirth: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
                </label>
              )}
              <div className="md:col-span-3 flex justify-end">
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-[#2BB673] text-white font-bold">
                  Run Eligibility Rules &amp; Save
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="xl:col-span-4 glass-panel rounded-2xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-[#063B47] px-1">Candidates ({data.visaRecords.length})</h3>
              {data.visaRecords.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedVisaId(r.id)}
                  className={`w-full text-left rounded-xl p-3.5 border transition-colors space-y-1.5 ${
                    activeVisa?.id === r.id ? 'bg-[#E7F3F8] border-[#063B47]' : 'bg-[#F3F8FB] border-[#DCE7EE] hover:border-[#0D6472]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#063B47]">{r.candidateName}</span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase ${statusStyle(r.eligibilityStatus)}`}>
                      {r.eligibilityStatus.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#526872]">{r.visaCategory} · {r.countryOfEmployment}</p>
                  <div className="flex items-center justify-between text-[10px] font-mono text-[#0D6472]">
                    <span>Ref: {r.maskedDocumentNumber}</span>
                    {r.daysUntilExpiry !== undefined && (
                      <span className={r.daysUntilExpiry <= 60 ? 'text-[#C93628] font-bold' : ''}>
                        {r.daysUntilExpiry < 0 ? `EXPIRED ${Math.abs(r.daysUntilExpiry)}d` : `${r.daysUntilExpiry}d left`}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>

            <div className="xl:col-span-8 space-y-5">
              {activeVisa && (
                <>
                  <div className="glass-panel rounded-2xl p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-bold text-[#063B47]">{activeVisa.candidateName}</h2>
                        <p className="text-xs text-[#526872]">{activeVisa.visaCategory} · {WORK_AUTH_LABELS[activeVisa.workAuthorizationStatus]} · {activeVisa.countryOfEmployment}</p>
                      </div>
                      <span className={`px-3 py-1 rounded-lg border text-xs font-mono font-bold uppercase ${statusStyle(activeVisa.eligibilityStatus)}`}>
                        {activeVisa.eligibilityStatus.replace(/_/g, ' ')}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3">
                        <p className="text-[10px] font-mono text-[#526872]">MASKED DOC #</p>
                        <p className="font-mono font-bold text-[#063B47] mt-0.5">{activeVisa.maskedDocumentNumber}</p>
                      </div>
                      <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3">
                        <p className="text-[10px] font-mono text-[#526872]">EXPIRATION</p>
                        <p className="font-mono font-bold text-[#063B47] mt-0.5">{activeVisa.expirationDate || 'N/A / Permanent'}</p>
                      </div>
                      <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3">
                        <p className="text-[10px] font-mono text-[#526872]">DOB / AGE (CONSENTED)</p>
                        <p className="font-mono font-bold text-[#063B47] mt-0.5">
                          {activeVisa.dobConsented && activeVisa.computedAge !== undefined ? `${activeVisa.computedAge} yrs` : 'Not consented'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3">
                        <p className="text-[10px] font-mono text-[#526872]">TRANSFER / SPONSOR</p>
                        <p className="font-semibold text-[#063B47] mt-0.5">
                          {activeVisa.employerTransferRequired ? 'Transfer Req.' : activeVisa.futureSponsorshipRequired ? 'Future Sponsor' : 'No Transfer'}
                        </p>
                      </div>
                    </div>

                    {activeVisa.ruleFlags.length > 0 && (
                      <div className="rounded-xl bg-[#FFF8E1] border border-[#F0D98A] p-4 space-y-1.5">
                        <p className="text-xs font-bold text-[#8A6204] flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4" /> Rule Engine Review Alerts ({activeVisa.ruleFlags.length})
                        </p>
                        {activeVisa.ruleFlags.map((flag, i) => (
                          <p key={i} className="text-xs text-[#6B4D03]">• {flag}</p>
                        ))}
                      </div>
                    )}

                    {/* Human Compliance Decision Controls */}
                    <div className="pt-3 border-t border-[#E7F0F5] space-y-2.5">
                      <p className="text-[11px] font-semibold text-[#063B47]">Compliance Officer Review Decision (human authority required)</p>
                      <input
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="Reviewer comments, counsel reference, or follow-up requirement..."
                        className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 text-xs"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={busy} onClick={() => void handleVisaDecision('verified')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2BB673] text-white text-xs font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Mark Verified
                        </button>
                        <button type="button" disabled={busy} onClick={() => void handleVisaDecision('review_required')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F0C43C] text-[#063B47] text-xs font-semibold">
                          <Clock className="w-3.5 h-3.5" /> Hold for Legal Review
                        </button>
                        <button type="button" disabled={busy} onClick={() => void handleVisaDecision('not_eligible_after_review')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E94B3C] text-white text-xs font-semibold">
                          <ShieldAlert className="w-3.5 h-3.5" /> Not Eligible (Reviewed)
                        </button>
                      </div>
                      {activeVisa.reviewerComments && (
                        <p className="text-[11px] text-[#526872] italic">
                          Last note: “{activeVisa.reviewerComments}” {activeVisa.reviewedByName ? `— ${activeVisa.reviewedByName}` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Versioned Supporting Documents */}
                  <div className="glass-panel rounded-2xl p-6 space-y-4">
                    <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#0D6472]" /> Versioned Immigration Document Metadata ({activeVisa.documents.length})
                    </h3>
                    {activeVisa.documents.length > 0 && (
                      <div className="space-y-2">
                        {activeVisa.documents.map((d) => (
                          <div key={d.id} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div>
                              <span className="font-bold text-[#063B47]">{d.docType}</span>
                              <span className="ml-2 font-mono text-[10px] text-[#0D6472]">v{d.version} · {d.maskedReference}</span>
                              <p className="text-[11px] text-[#526872]">{d.fileName} · Uploaded by {d.uploadedByName}</p>
                            </div>
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase ${statusStyle(d.verificationStatus)}`}>
                              {d.verificationStatus}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    <form onSubmit={handleAddDocument} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-[#E7F0F5] text-xs">
                      <input value={docDraft.docType} onChange={(e) => setDocDraft({ ...docDraft, docType: e.target.value })} placeholder="Document type" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
                      <input value={docDraft.fileName} onChange={(e) => setDocDraft({ ...docDraft, fileName: e.target.value })} placeholder="File name" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
                      <input type="date" value={docDraft.expiresOn} onChange={(e) => setDocDraft({ ...docDraft, expiresOn: e.target.value })} className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
                      <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#063B47] text-white font-semibold px-3 py-2">
                        <Upload className="w-3.5 h-3.5" /> Attach v+
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DOB & CLIENT POLICIES */}
      {tab === 'policies' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#526872] max-w-2xl">
              Client-specific policies mentioning age thresholds or citizenship-only restrictions are <strong>automatically escalated for legal/compliance review</strong> and are never used to auto-reject candidates.
            </p>
            <button type="button" onClick={() => setShowAddPolicy((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#063B47] text-white text-xs font-semibold">
              <Plus className="w-3.5 h-3.5" /> {showAddPolicy ? 'Close' : 'Add Client Policy'}
            </button>
          </div>

          {showAddPolicy && (
            <form onSubmit={handleSavePolicy} className="glass-panel rounded-2xl p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Foreign Client</span>
                <select value={policyForm.clientId} onChange={(e) => setPolicyForm({ ...policyForm, clientId: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
                  {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Policy Title</span>
                <input value={policyForm.policyTitle} onChange={(e) => setPolicyForm({ ...policyForm, policyTitle: e.target.value })} placeholder="EU Engineering Compliance Policy" className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Country &amp; Jurisdiction</span>
                <input value={policyForm.jurisdiction} onChange={(e) => setPolicyForm({ ...policyForm, jurisdiction: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Country</span>
                <input value={policyForm.country} onChange={(e) => setPolicyForm({ ...policyForm, country: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Effective Date</span>
                <input type="date" value={policyForm.effectiveDate} onChange={(e) => setPolicyForm({ ...policyForm, effectiveDate: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#063B47]">Upper Age Threshold (triggers legal escalation)</span>
                <input type="number" value={policyForm.reviewAgeThresholdMax} onChange={(e) => setPolicyForm({ ...policyForm, reviewAgeThresholdMax: e.target.value })} placeholder="Leave blank if none" className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
              </label>
              <label className="md:col-span-3 space-y-1">
                <span className="font-semibold text-[#063B47]">Policy Documentation Notes</span>
                <textarea rows={2} value={policyForm.policyNotes} onChange={(e) => setPolicyForm({ ...policyForm, policyNotes: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
              </label>
              <div className="md:col-span-3 flex items-center justify-between">
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={policyForm.sponsorshipAvailable} onChange={(e) => setPolicyForm({ ...policyForm, sponsorshipAvailable: e.target.checked })} /> Client supports visa sponsorship</label>
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-[#2BB673] text-white font-bold">Evaluate &amp; Save Policy</button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-4">
            {data.clientPolicies.map((p) => (
              <div key={p.id} className="glass-panel rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#063B47]">{p.policyTitle}</h3>
                    <p className="text-xs text-[#526872]">{p.clientName} · {p.country} ({p.jurisdiction}) · Effective {p.effectiveDate}</p>
                  </div>
                  <span className={`px-2.5 py-1 rounded border text-[10px] font-mono font-bold uppercase ${statusStyle(p.complianceStatus)}`}>
                    {p.complianceStatus.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-xs text-[#0C232B]">{p.policyNotes}</p>
                {p.conflictFlags.length > 0 && (
                  <div className="rounded-xl bg-[#FDECEA] border border-[#F6C8C3] p-3 space-y-1 text-xs text-[#9E281C]">
                    <p className="font-bold flex items-center gap-1.5"><ShieldAlert className="w-3.5 h-3.5" /> Compliance Escalation Alert</p>
                    {p.conflictFlags.map((f, i) => <p key={i}>• {f}</p>)}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E7F0F5]">
                  <input value={policyReviewNote} onChange={(e) => setPolicyReviewNote(e.target.value)} placeholder="Compliance reviewer rationale..." className="flex-1 min-w-[200px] rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-1.5 text-xs" />
                  <button type="button" disabled={busy} onClick={() => void handleReviewPolicy(p.id, 'active')} className="px-3 py-1.5 rounded-lg bg-[#2BB673] text-white text-xs font-semibold">Approve Active</button>
                  <button type="button" disabled={busy} onClick={() => void handleReviewPolicy(p.id, 'archived')} className="px-3 py-1.5 rounded-lg border border-[#DCE7EE] text-[#063B47] text-xs font-semibold">Archive Non-Compliant</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: GEMINI AI DOCUMENT EXTRACTOR */}
      {tab === 'extractor' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <form onSubmit={handleExtract} className="glass-panel rounded-2xl p-6 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0D6472]" /> AI Immigration Document Extraction (Advisory)
            </h3>
            <p className="text-[#526872]">Paste text from a visa notice, EAD letter, or right-to-work certificate. Receipt numbers are masked automatically; AI never issues legal eligibility verdicts.</p>
            <div className="grid grid-cols-2 gap-3">
              <input value={extractDraft.docType} onChange={(e) => setExtractDraft({ ...extractDraft, docType: e.target.value })} placeholder="Document type" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
              <input value={extractDraft.declaredCountry} onChange={(e) => setExtractDraft({ ...extractDraft, declaredCountry: e.target.value })} placeholder="Employment country" className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
            </div>
            <textarea
              rows={8}
              value={extractDraft.documentText}
              onChange={(e) => setExtractDraft({ ...extractDraft, documentText: e.target.value })}
              placeholder="Paste notice text (e.g. Form I-797A Notice of Action, Class H-1B, Valid From 10/01/2025 to 02/05/2027, Receipt Number EAC-26-000-09214...)"
              className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2"
              required
            />
            <button type="submit" disabled={busy || extractDraft.documentText.trim().length < 20} className="px-4 py-2 rounded-lg bg-[#063B47] text-white font-semibold disabled:opacity-45">
              {busy ? 'Analyzing with Gemini...' : 'Extract Masked Metadata'}
            </button>
          </form>

          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-[#063B47]">Extraction Output</h3>
            {!extractionResult ? (
              <p className="text-xs text-[#526872]">Submit document text on the left to view extracted visa category, masked reference, expiry date, inconsistencies, and counsel review guidance.</p>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3">
                    <p className="text-[10px] font-mono text-[#526872]">CATEGORY</p>
                    <p className="font-bold text-[#063B47]">{extractionResult.detectedVisaCategory}</p>
                  </div>
                  <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3">
                    <p className="text-[10px] font-mono text-[#526872]">MASKED REF</p>
                    <p className="font-mono font-bold text-[#0D6472]">{extractionResult.detectedReferenceMasked}</p>
                  </div>
                  <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3">
                    <p className="text-[10px] font-mono text-[#526872]">EXPIRY DATE</p>
                    <p className="font-mono font-bold text-[#063B47]">{extractionResult.detectedExpiryDate || 'Not found'}</p>
                  </div>
                  <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3">
                    <p className="text-[10px] font-mono text-[#526872]">EMPLOYER-BOUND</p>
                    <p className="font-bold text-[#063B47]">{extractionResult.detectedEmployerBound ? 'Yes — transfer/petition check' : 'No / verify scope'}</p>
                  </div>
                </div>
                {extractionResult.inconsistencies.length > 0 && (
                  <div className="rounded-xl bg-[#FFF8E1] border border-[#F0D98A] p-3 space-y-1">
                    <p className="font-bold text-[#8A6204]">Detected Inconsistencies</p>
                    {extractionResult.inconsistencies.map((item, i) => <p key={i}>• {item}</p>)}
                  </div>
                )}
                <p className="text-[#0C232B]"><strong>Recommended Action:</strong> {extractionResult.recommendedReviewAction}</p>
                <p className="text-[11px] text-[#526872] italic">{extractionResult.disclaimer}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ACCESS AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <h3 className="text-sm font-bold text-[#063B47]">Sensitive Immigration Record Access Trail</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#DCE7EE] text-[10px] font-mono uppercase text-[#526872]">
                  <th className="py-2 pr-4">Timestamp</th>
                  <th className="py-2 pr-4">Actor</th>
                  <th className="py-2 pr-4">Action</th>
                  <th className="py-2 pr-4">Record ID</th>
                  <th className="py-2">Reason</th>
                </tr>
              </thead>
              <tbody>
                {data.accessLogs.map((l) => (
                  <tr key={l.id} className="border-b border-[#E7F0F5]">
                    <td className="py-2.5 pr-4 font-mono text-[#526872]">{new Date(l.accessedAt).toLocaleString()}</td>
                    <td className="py-2.5 pr-4 font-semibold text-[#063B47]">{l.actorName}</td>
                    <td className="py-2.5 pr-4 font-mono uppercase text-[#0D6472]">{l.action}</td>
                    <td className="py-2.5 pr-4 font-mono">{l.visaRecordId}</td>
                    <td className="py-2.5 text-[#0C232B]">{l.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

/** Candidate-facing self-service panel (strictly scoped to caller's own record). */
export const CandidateEligibilitySelfService: React.FC = () => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [record, setRecord] = useState<VisaWorkAuthRecord | null>(null);
  const [categories, setCategories] = useState<VisaCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    dobConsented: false,
    dateOfBirth: '',
    nationality: '',
    countryOfEmployment: 'United States',
    visaCategory: 'H-1B' as VisaCategory,
    workAuthorizationStatus: 'authorized_employer_specific' as WorkAuthorizationStatus,
    employerTransferRequired: false,
    futureSponsorshipRequired: false,
    expirationDate: '',
    documentNumber: '',
  });

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch<{ record: VisaWorkAuthRecord | null; visaCategories: VisaCategory[] }>('/api/ecosystem/eligibility/my-record');
        setRecord(res.record);
        setCategories(res.visaCategories);
        if (res.record) {
          setForm({
            dobConsented: res.record.dobConsented,
            dateOfBirth: res.record.dateOfBirth || '',
            nationality: res.record.nationality || '',
            countryOfEmployment: res.record.countryOfEmployment,
            visaCategory: res.record.visaCategory,
            workAuthorizationStatus: res.record.workAuthorizationStatus,
            employerTransferRequired: res.record.employerTransferRequired,
            futureSponsorshipRequired: res.record.futureSponsorshipRequired,
            expirationDate: res.record.expirationDate || '',
            documentNumber: '',
          });
        }
      } catch (err) {
        notify('Unable to load work authorization', 'error', (err as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, [apiFetch, notify]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ record: VisaWorkAuthRecord }>('/api/ecosystem/eligibility/my-record', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          dateOfBirth: form.dobConsented && form.dateOfBirth ? form.dateOfBirth : undefined,
          expirationDate: form.expirationDate || undefined,
        }),
      });
      setRecord(res.record);
      notify('Work authorization updated (submitted for HR review)', 'success');
    } catch (err) {
      notify('Update failed', 'error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={4} />;

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-6 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h1 className="text-xl font-bold text-[#063B47] flex items-center gap-2">
            <Globe2 className="w-5 h-5 text-[#0D6472]" /> My Work Authorization &amp; Eligibility
          </h1>
          {record && (
            <span className={`px-3 py-1 rounded-lg border text-xs font-mono uppercase font-bold ${statusStyle(record.eligibilityStatus)}`}>
              {record.eligibilityStatus.replace(/_/g, ' ')}
            </span>
          )}
        </div>
        <p className="text-xs text-[#526872]">
          Only you and authorized compliance reviewers can access this record. Document numbers are masked automatically, and DOB is only stored with your explicit consent.
        </p>
      </div>

      <form onSubmit={handleSave} className="glass-panel rounded-2xl p-6 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <label className="space-y-1">
          <span className="font-semibold text-[#063B47]">Target Country of Employment</span>
          <input value={form.countryOfEmployment} onChange={(e) => setForm({ ...form, countryOfEmployment: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#063B47]">Current Visa / Status Category</span>
          <select value={form.visaCategory} onChange={(e) => setForm({ ...form, visaCategory: e.target.value as VisaCategory })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#063B47]">Work Authorization Scope</span>
          <select value={form.workAuthorizationStatus} onChange={(e) => setForm({ ...form, workAuthorizationStatus: e.target.value as WorkAuthorizationStatus })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
            {Object.entries(WORK_AUTH_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#063B47]">Expiration Date</span>
          <input type="date" value={form.expirationDate} onChange={(e) => setForm({ ...form, expirationDate: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#063B47]">Receipt / Document # (masked on save)</span>
          <input value={form.documentNumber} onChange={(e) => setForm({ ...form, documentNumber: e.target.value })} placeholder={record ? `Stored: ${record.maskedDocumentNumber}` : 'Optional reference'} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
        </label>
        <div className="space-y-2 pt-2">
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.employerTransferRequired} onChange={(e) => setForm({ ...form, employerTransferRequired: e.target.checked })} /> I require employer transfer filing</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.futureSponsorshipRequired} onChange={(e) => setForm({ ...form, futureSponsorshipRequired: e.target.checked })} /> I will need future sponsorship</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.dobConsented} onChange={(e) => setForm({ ...form, dobConsented: e.target.checked })} /> I consent to voluntary DOB verification</label>
        </div>
        {form.dobConsented && (
          <label className="space-y-1">
            <span className="font-semibold text-[#063B47]">Date of Birth</span>
            <input type="date" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" />
          </label>
        )}
        <div className="md:col-span-2 flex justify-end">
          <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-lg bg-[#063B47] text-white font-semibold">
            {saving ? 'Saving...' : 'Save Work Authorization'}
          </button>
        </div>
      </form>
    </div>
  );
};
