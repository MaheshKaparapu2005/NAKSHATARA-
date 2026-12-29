import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Copy,
  Download,
  FileSignature,
  FileText,
  Printer,
  Scale,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { StatusLabel } from './StateViews';
import { useToast } from './ToastProvider';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { PostHireOnboardingHub } from './PostHireOnboardingHub';
import type { Application, Approval, Offer, OfferScorecardLink } from '../../shared/types.ts';

interface OfferStudioProps {
  applications: Application[];
  offers: Offer[];
  approvals: Approval[];
  onCreateOffer: (payload: {
    applicationId: string;
    annualCompensation: number;
    bonusPercent: number;
    equityGrant?: string;
    joiningDate: string;
    location: string;
  }) => Promise<void>;
  onDraftLetter: (payload: {
    candidateName: string;
    jobTitle: string;
    department: string;
    location: string;
    annualCompensation: number;
    bonusPercent: number;
    equityGrant?: string;
    joiningDate: string;
  }) => Promise<{ letter: string; source: string }>;
  onReleaseOffer: (offerId: string, letterText?: string) => Promise<void>;
  onDownloadPdf?: (offerId: string, candidateName: string) => Promise<void>;
  onDecideApproval: (approvalId: string, status: 'approved' | 'rejected') => Promise<void>;
}

export const OfferStudio: React.FC<OfferStudioProps> = ({
  applications,
  offers,
  approvals,
  onCreateOffer,
  onDraftLetter,
  onReleaseOffer,
  onDownloadPdf,
  onDecideApproval,
}) => {
  const { notify } = useToast();
  const { apiFetch } = useAuth();
  const { navigate } = useRouter();
  const [selectedAppId, setSelectedAppId] = useState(applications[0]?.id || '');
  const [annualCompensation, setAnnualCompensation] = useState(2200000);
  const [bonusPercent, setBonusPercent] = useState(12);
  const [equityGrant, setEquityGrant] = useState('4,000 RSUs (4-yr vesting)');
  const [joiningDate, setJoiningDate] = useState('2027-01-18');
  const [location, setLocation] = useState('Bengaluru (Hybrid)');
  const [creating, setCreating] = useState(false);

  const [drafting, setDrafting] = useState(false);
  const [letterDraft, setLetterDraft] = useState('');
  const [letterSource, setLetterSource] = useState('');
  const [previewOfferId, setPreviewOfferId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [scoreLinks, setScoreLinks] = useState<Record<string, OfferScorecardLink>>({});
  const [compSuggestions, setCompSuggestions] = useState<
    Record<string, { suggestedAmount: number; tier: string; percentile: number }>
  >({});

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{
          links: OfferScorecardLink[];
          suggestions: Record<string, { suggestedAmount: number; tier: string; percentile: number }>;
        }>('/api/hr/offers/scorecard-links');
        if (!active) return;
        const map: Record<string, OfferScorecardLink> = {};
        for (const l of res.links || []) map[l.applicationId] = l;
        setScoreLinks(map);
        setCompSuggestions(res.suggestions || {});
      } catch {
        // Non-blocking enrichment
      }
    })();
    return () => {
      active = false;
    };
  }, [apiFetch]);

  const selectedApp = applications.find((a) => a.id === selectedAppId) || applications[0];
  const selectedScore = selectedApp ? scoreLinks[selectedApp.id] : undefined;
  const selectedSuggestion = selectedApp ? compSuggestions[selectedApp.id] : undefined;

  const compBreakdown = useMemo(() => {
    const fixedBase = Math.round(annualCompensation * 0.72);
    const variableAllowances = annualCompensation - fixedBase;
    const bonusAmount = Math.round((annualCompensation * bonusPercent) / 100);
    const totalAnnual = annualCompensation + bonusAmount;
    const monthlyGross = Math.round(annualCompensation / 12);
    return { fixedBase, variableAllowances, bonusAmount, totalAnnual, monthlyGross };
  }, [annualCompensation, bonusPercent]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;
    setCreating(true);
    try {
      await onCreateOffer({
        applicationId: selectedApp.id,
        annualCompensation,
        bonusPercent,
        equityGrant: equityGrant.trim() || undefined,
        joiningDate,
        location,
      });
    } finally {
      setCreating(false);
    }
  };

  const handleGenerateLetter = async (target?: {
    offerId?: string;
    candidateName: string;
    jobTitle: string;
    department: string;
    location: string;
    annualCompensation: number;
    bonusPercent: number;
    equityGrant?: string;
    joiningDate: string;
    existingLetter?: string;
  }) => {
    setPreviewOfferId(target?.offerId || null);
    if (target?.existingLetter) {
      setLetterDraft(target.existingLetter);
      setLetterSource('saved');
      setPreviewOpen(true);
      return;
    }
    const payload = target || (selectedApp && {
      candidateName: selectedApp.candidateName,
      jobTitle: selectedApp.jobTitle,
      department: selectedApp.department,
      location,
      annualCompensation,
      bonusPercent,
      equityGrant: equityGrant.trim() || undefined,
      joiningDate,
    });
    if (!payload) return;
    setDrafting(true);
    try {
      const res = await onDraftLetter(payload);
      setLetterDraft(res.letter);
      setLetterSource(res.source);
      setPreviewOpen(true);
      notify('Offer letter drafted', 'success', res.source === 'gemini' ? 'Generated with AI' : 'Generated from corporate template');
    } finally {
      setDrafting(false);
    }
  };

  const copyLetter = async () => {
    try {
      await navigator.clipboard.writeText(letterDraft);
      notify('Offer letter copied', 'success');
    } catch {
      notify('Copy failed', 'warning');
    }
  };

  const pendingApprovals = approvals.filter((a) => a.status === 'pending').length;
  const releasedCount = offers.filter((o) => o.status === 'released' || o.status === 'accepted').length;

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { label: 'Total Offers', value: offers.length, sub: 'Draft, pending & released', icon: Award, bg: 'bg-[#E7F3F8]', color: 'text-[#072D3C]' },
          { label: 'Pending Approvals', value: pendingApprovals, sub: 'Awaiting hiring sign-off', icon: FileText, bg: 'bg-[#FEF7DE]', color: 'text-[#A67806]' },
          { label: 'Released / Accepted', value: releasedCount, sub: 'Active candidate offers', icon: CheckCircle2, bg: 'bg-[#E7F6EF]', color: 'text-[#21963A]' },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="glass-panel rounded-2xl p-5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#526872]">{k.label}</p>
                <p className="font-mono text-2xl font-bold text-[#072D3C] tabular-nums mt-0.5">{k.value}</p>
                <p className="text-[11px] text-[#6B808A] mt-0.5">{k.sub}</p>
              </div>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${k.bg}`}>
                <Icon className={`w-5 h-5 ${k.color}`} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Offer Builder + Compensation Breakdown Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSubmit} className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E7F0F5]">
            <div>
              <h2 className="text-base font-bold text-[#072D3C]">Offer Letter &amp; Compensation Builder</h2>
              <p className="text-xs text-[#526872]">Draft compliant offers, preview AI letters, and route for approval</p>
            </div>
            <button
              type="button"
              disabled={drafting || !selectedApp}
              onClick={() => handleGenerateLetter()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[#0095D9] hover:bg-[#0082BF] text-white disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {drafting ? 'Drafting...' : 'Draft Letter with AI'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#072D3C] mb-1">Candidate &amp; Role</label>
              <select
                value={selectedAppId}
                onChange={(e) => setSelectedAppId(e.target.value)}
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2.5 text-sm text-[#072D3C]"
              >
                {applications.map((a) => {
                  const sc = scoreLinks[a.id];
                  return (
                    <option key={a.id} value={a.id}>
                      {a.candidateName} — {a.jobTitle} ({a.stage.replace('_', ' ')}){sc ? ` · Panel ${sc.weightedScore}/100` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#072D3C] mb-1">Annual Fixed CTC (INR)</label>
              <input
                type="number"
                min={300000}
                step={50000}
                required
                value={annualCompensation}
                onChange={(e) => setAnnualCompensation(Number(e.target.value))}
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2.5 text-sm font-mono text-[#072D3C]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#072D3C] mb-1">Target Bonus (%)</label>
              <input
                type="number"
                min={0}
                max={50}
                required
                value={bonusPercent}
                onChange={(e) => setBonusPercent(Number(e.target.value))}
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2.5 text-sm font-mono text-[#072D3C]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#072D3C] mb-1">Joining Date</label>
              <input
                type="date"
                required
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2.5 text-sm text-[#072D3C]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#072D3C] mb-1">Work Location</label>
              <input
                required
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2.5 text-sm text-[#072D3C]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#072D3C] mb-1">Equity / Stock Grant (optional)</label>
              <input
                value={equityGrant}
                onChange={(e) => setEquityGrant(e.target.value)}
                placeholder="e.g., 4,000 RSUs (4-year vest)"
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2.5 text-sm text-[#072D3C]"
              />
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="submit"
              disabled={creating || !selectedApp}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#072D3C] hover:bg-[#0D4A5E] text-white disabled:opacity-50"
            >
              <Send className="w-4 h-4 text-[#F5C018]" />
              {creating ? 'Submitting...' : 'Submit Offer for Approval'}
            </button>
          </div>
        </form>

        {/* Live Compensation Breakdown Card */}
        <div className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4">
          <div>
            <h3 className="text-base font-bold text-[#072D3C]">Live Package Summary</h3>
            <p className="text-xs text-[#526872]">Estimated annual &amp; monthly CTC structure</p>
          </div>
          <div className="rounded-xl bg-[#072D3C] text-white p-5">
            <p className="text-[11px] uppercase tracking-wider text-[#B8CED8]">Total Target Compensation</p>
            <p className="font-mono text-3xl font-extrabold tabular-nums mt-1">
              ₹{compBreakdown.totalAnnual.toLocaleString('en-IN')}
            </p>
            <p className="text-xs text-[#B8CED8] mt-1">
              Monthly gross (fixed): <strong className="text-white font-mono">₹{compBreakdown.monthlyGross.toLocaleString('en-IN')}</strong>
            </p>
          </div>
          <div className="space-y-3 text-xs">
            {[
              { label: 'Base Salary (72%)', amount: compBreakdown.fixedBase, pct: 72, color: '#072D3C' },
              { label: 'Allowances & PF (28%)', amount: compBreakdown.variableAllowances, pct: 28, color: '#0095D9' },
              { label: `Performance Bonus (${bonusPercent}%)`, amount: compBreakdown.bonusAmount, pct: Math.min(100, bonusPercent * 2), color: '#39B54A' },
            ].map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#526872] font-medium">{row.label}</span>
                  <span className="font-mono font-bold text-[#072D3C]">₹{row.amount.toLocaleString('en-IN')}</span>
                </div>
                <div className="h-2 rounded-full bg-[#E7F0F5] overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${row.pct}%`, backgroundColor: row.color }} />
                </div>
              </div>
            ))}
          </div>
          {selectedScore && (
            <div className="rounded-xl border border-[#CFE3EA] dark:border-[#244454] bg-[#E7F3F8] dark:bg-[#122630] p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#063B47] dark:text-[#E6F0F4]">
                  <Scale className="w-3.5 h-3.5 text-[#0D6472] dark:text-[#66C7DC]" />
                  Panel Scorecard: {selectedScore.weightedScore}/100
                </span>
                <button
                  type="button"
                  onClick={() => navigate('/hr/scorecards')}
                  className="text-[11px] font-bold text-[#0D6472] dark:text-[#66C7DC] hover:underline"
                >
                  Open Panel
                </button>
              </div>
              <p className="text-[11px] text-[#526872]">
                Consensus: <strong className="uppercase">{selectedScore.consensus.replace(/_/g, ' ')}</strong> ({selectedScore.totalVotes} vote(s) · {selectedScore.overallAverage}/5)
              </p>
              {selectedSuggestion && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[#063B47] dark:text-[#C5DBE4]">
                    Advisory band: <strong>{selectedSuggestion.tier}</strong> (₹{selectedSuggestion.suggestedAmount.toLocaleString('en-IN')})
                  </span>
                  <button
                    type="button"
                    onClick={() => setAnnualCompensation(selectedSuggestion.suggestedAmount)}
                    className="px-2 py-0.5 rounded bg-[#0D6472] text-white text-[10px] font-bold hover:bg-[#063B47]"
                  >
                    Apply
                  </button>
                </div>
              )}
            </div>
          )}
          {equityGrant && (
            <p className="text-xs text-[#0C232B] pt-2 border-t border-[#E7F0F5]">
              <strong className="text-[#072D3C]">Equity:</strong> {equityGrant}
            </p>
          )}
        </div>
      </div>

      {/* Pending Approvals */}
      <div className="glass-panel rounded-2xl p-6 space-y-3">
        <h2 className="text-base font-bold text-[#072D3C]">Approval Queue</h2>
        {approvals.length === 0 ? (
          <p className="text-xs text-[#526872]">No approval items right now.</p>
        ) : (
          approvals.map((ap) => (
            <div key={ap.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 border-b border-[#E7F0F5] last:border-b-0">
              <div>
                <p className="text-sm font-semibold text-[#072D3C]">{ap.title}</p>
                <p className="text-xs text-[#526872] mt-0.5">{ap.summary}</p>
              </div>
              {ap.status === 'pending' ? (
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onDecideApproval(ap.id, 'approved')}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#39B54A] hover:bg-[#2F9E3F] text-white"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => onDecideApproval(ap.id, 'rejected')}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-[#E02D30]/40 text-[#C62427] hover:bg-[#E02D30]/10"
                  >
                    Reject
                  </button>
                </div>
              ) : (
                <StatusLabel status={ap.status} tone={ap.status === 'approved' ? 'success' : 'error'} />
              )}
            </div>
          ))
        )}
      </div>

      {/* Active Offers Table */}
      <div className="glass-panel rounded-2xl p-6 overflow-x-auto">
        <h2 className="text-base font-bold text-[#072D3C] mb-4">Active Offers</h2>
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="border-b border-[#DCE7EE] text-[#526872]">
              <th className="pb-2.5 font-semibold">Candidate</th>
              <th className="pb-2.5 font-semibold">Location</th>
              <th className="pb-2.5 font-semibold text-right">Annual CTC</th>
              <th className="pb-2.5 font-semibold text-right">Joining Date</th>
              <th className="pb-2.5 font-semibold">Status</th>
              <th className="pb-2.5 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E7F0F5]">
            {offers.map((o) => (
              <tr key={o.id} className="hover:bg-[#F8FBFD]">
                <td className="py-3">
                  <p className="font-bold text-[#072D3C]">{o.candidateName}</p>
                  <p className="text-[11px] text-[#526872]">{o.jobTitle}</p>
                  {scoreLinks[o.applicationId] && (
                    <span className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded bg-[#E7F3F8] dark:bg-[#133240] text-[10px] font-mono font-bold text-[#0D6472] dark:text-[#7FD1E3]">
                      <Scale className="w-2.5 h-2.5" /> Panel {scoreLinks[o.applicationId].weightedScore}/100
                    </span>
                  )}
                </td>
                <td className="py-3 text-[#526872]">{o.location}</td>
                <td className="py-3 text-right font-mono font-bold text-[#072D3C]">
                  ₹{o.annualCompensation.toLocaleString('en-IN')}
                </td>
                <td className="py-3 text-right font-mono text-[#526872]">{o.joiningDate}</td>
                <td className="py-3 space-y-1">
                  <StatusLabel
                    status={o.status}
                    tone={o.status === 'released' || o.status === 'accepted' ? 'success' : o.status === 'declined' ? 'error' : 'warning'}
                  />
                  {o.status === 'accepted' && o.signedByName && (
                    <p className="text-[10px] font-mono text-[#1D8F59] flex items-center gap-1">
                      <FileSignature className="w-3 h-3 shrink-0" />
                      E-signed by {o.signedByName}
                      {o.signatureHash ? ` · ${o.signatureHash.slice(0, 8)}` : ''}
                    </p>
                  )}
                  {o.status === 'declined' && o.declinedReason && (
                    <p className="text-[10px] text-[#C62427] max-w-[180px] truncate" title={o.declinedReason}>
                      {o.declinedReason}
                    </p>
                  )}
                </td>
                <td className="py-3 text-right">
                  <div className="inline-flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleGenerateLetter({
                          offerId: o.id,
                          candidateName: o.candidateName,
                          jobTitle: o.jobTitle,
                          department: o.department,
                          location: o.location,
                          annualCompensation: o.annualCompensation,
                          bonusPercent: o.bonusPercent,
                          equityGrant: o.equityGrant,
                          joiningDate: o.joiningDate,
                          existingLetter: o.letterText,
                        })
                      }
                      className="px-2.5 py-1 rounded-lg border border-[#DCE7EE] bg-white text-[11px] font-semibold text-[#072D3C] hover:border-[#0095D9]"
                    >
                      Preview Letter
                    </button>
                    {onDownloadPdf && (
                      <button
                        type="button"
                        onClick={() => void onDownloadPdf(o.id, o.candidateName)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DCE7EE] bg-white text-[11px] font-semibold text-[#0D6472] hover:border-[#0D6472]"
                      >
                        <Download className="w-3 h-3" /> PDF
                      </button>
                    )}
                    {o.status !== 'released' && o.status !== 'accepted' && (
                      <button
                        type="button"
                        onClick={() => onReleaseOffer(o.id, o.letterText)}
                        className="px-2.5 py-1 rounded-lg bg-[#072D3C] hover:bg-[#0D4A5E] text-white text-[11px] font-semibold"
                      >
                        Release Offer
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Post-Hire Onboarding Checklists & Bench Transition */}
      <PostHireOnboardingHub />

      {/* Printable Offer Letter Preview Modal */}
      {previewOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#072D3C]/55 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[88vh] flex flex-col shadow-2xl border border-[#DCE7EE] overflow-hidden">
            <header className="bg-[#072D3C] text-white px-6 py-4 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base font-bold">Corporate Offer Letter Preview</h3>
                <p className="text-[11px] text-[#B8CED8]">
                  {letterSource === 'gemini' ? 'Drafted by AI · Ready for legal review' : 'Generated from NISI corporate template'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </header>
            <div className="flex-1 overflow-y-auto p-6 bg-[#F4F8FA]">
              <div className="bg-white rounded-xl border border-[#DCE7EE] p-6 sm:p-8 shadow-xs">
                <div className="grid grid-cols-4 h-1 w-full rounded-full overflow-hidden mb-5">
                  <span className="bg-[#E02D30]" />
                  <span className="bg-[#0095D9]" />
                  <span className="bg-[#39B54A]" />
                  <span className="bg-[#F5C018]" />
                </div>
                <textarea
                  value={letterDraft}
                  onChange={(e) => setLetterDraft(e.target.value)}
                  rows={18}
                  className="w-full text-xs sm:text-sm text-[#0C232B] leading-relaxed font-sans outline-none resize-none"
                />
              </div>
            </div>
            <footer className="px-6 py-3.5 border-t border-[#DCE7EE] bg-white flex flex-wrap justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={copyLetter}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-[#DCE7EE] text-[#072D3C] hover:border-[#0095D9]"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Text
              </button>
              {previewOfferId && onDownloadPdf && (
                <button
                  type="button"
                  onClick={() => {
                    const target = offers.find((o) => o.id === previewOfferId);
                    void onDownloadPdf(previewOfferId, target?.candidateName || 'candidate');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-[#0D6472] text-[#0D6472] hover:bg-[#E7F3F8]"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF
                </button>
              )}
              {previewOfferId &&
                offers.find((o) => o.id === previewOfferId)?.status !== 'released' &&
                offers.find((o) => o.id === previewOfferId)?.status !== 'accepted' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onReleaseOffer(previewOfferId, letterDraft);
                      setPreviewOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#2BB673] hover:bg-[#239C62] text-white"
                  >
                    <Send className="w-3.5 h-3.5" /> Save &amp; Release Offer
                  </button>
                )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#072D3C] hover:bg-[#0D4A5E] text-white"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
};
