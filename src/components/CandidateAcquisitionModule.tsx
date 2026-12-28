import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  GitCompare,
  Layers,
  Link2,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DataTable, type ColumnDef } from './DataTable';
import { EmptyState, ErrorState, LoadingSkeleton, StatusLabel } from './StateViews';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from './ToastProvider';
import type {
  AcquisitionAnalytics,
  BenchMatchResult,
  Candidate,
  CandidateEmployeeConversion,
  CandidateOfferOnboarding,
  CandidateSourceConnector,
  CandidateSourcePlatform,
  ClientInterview,
  ClientRequirement,
  ClientSubmission,
  ClientSubmissionStatus,
  EmployeeReferral,
  ExternalCandidateMatchResult,
  OnboardingStage,
  ReferralRewardPolicy,
  ReferralStatus,
} from '../../shared/types.ts';

export type AcquisitionSection =
  | 'overview'
  | 'candidates'
  | 'sources'
  | 'referrals'
  | 'bulk-import'
  | 'ai-matching'
  | 'submissions'
  | 'interviews'
  | 'onboarding'
  | 'conversions'
  | 'analytics';

interface CandidateAcquisitionModuleProps {
  portal: 'hr' | 'admin';
  section: AcquisitionSection;
  sourceFilterPreset?: string;
}

const ALL_SOURCES: CandidateSourcePlatform[] = [
  'LinkedIn',
  'Indeed',
  'Naukri',
  'Company Career Website',
  'Employee Referral',
  'Direct HR',
  'Campus Recruitment',
  'Recruitment Agency',
  'Walk-in',
  'Other Authorised Source',
];

const ONBOARDING_STAGES: OnboardingStage[] = [
  'client_selected',
  'offer_approval',
  'offer_released',
  'offer_accepted',
  'bgv',
  'documents_pending',
  'onboarding',
  'joining_confirmed',
];

const SAMPLE_CSV = `name,email,phone,location,skills,experienceYears,source,noticePeriodDays
Kiran Deshmukh,kiran.d@ext-mail.in,+91-98111-22334,Bengaluru,Python|FastAPI|PostgreSQL|Docker,5,LinkedIn,15
Pooja Bhatt,pooja.b@ext-mail.in,+91-98222-33445,Hyderabad,React|TypeScript|Node.js,4,Indeed,30`;

export const CandidateAcquisitionModule: React.FC<CandidateAcquisitionModuleProps> = ({
  portal,
  section,
  sourceFilterPreset,
}) => {
  const { apiFetch, user } = useAuth();
  const { navigate } = useRouter();
  const { pipelineRevision } = useRealtime();
  const { notify } = useToast();

  const canSource = Boolean(user?.permissions.includes('candidates:source'));
  const canSubmitReferral = Boolean(user?.permissions.includes('referrals:submit'));
  const canManageReferral = Boolean(user?.permissions.includes('referrals:manage'));
  const canManagePolicy = Boolean(user?.permissions.includes('policies:manage'));
  const canManageSubmissions = Boolean(user?.permissions.includes('submissions:manage'));
  const canApproveSubmissions = Boolean(user?.permissions.includes('submissions:approve'));
  const canConvert = Boolean(user?.permissions.includes('conversion:manage'));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [analytics, setAnalytics] = useState<AcquisitionAnalytics | null>(null);
  const [connectors, setConnectors] = useState<CandidateSourceConnector[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [requirements, setRequirements] = useState<ClientRequirement[]>([]);
  const [referrals, setReferrals] = useState<EmployeeReferral[]>([]);
  const [rewardPolicy, setRewardPolicy] = useState<ReferralRewardPolicy | null>(null);
  const [submissions, setSubmissions] = useState<ClientSubmission[]>([]);
  const [interviews, setInterviews] = useState<ClientInterview[]>([]);
  const [onboardings, setOnboardings] = useState<CandidateOfferOnboarding[]>([]);
  const [conversions, setConversions] = useState<CandidateEmployeeConversion[]>([]);

  // Filter / search
  const [sourceFilter, setSourceFilter] = useState<string>(sourceFilterPreset || 'all');
  const [searchQuery, setSearchQuery] = useState('');

  // Registration form + live duplicate check
  const [showRegisterForm, setShowRegisterForm] = useState(false);
  const [dupWarning, setDupWarning] = useState<{ candidateId: string; name: string; email: string; matchedBy: string[] }[]>([]);
  const [regForm, setRegForm] = useState({
    name: '',
    email: '',
    phone: '',
    location: 'Bengaluru',
    headline: 'Software Engineer',
    source: (sourceFilterPreset && sourceFilterPreset !== 'all' ? sourceFilterPreset : 'LinkedIn') as CandidateSourcePlatform,
    sourceApplicationId: '',
    sourceCampaign: '',
    linkedRequirementId: '',
    totalExperienceYears: 4,
    skillsText: 'Python, FastAPI, PostgreSQL',
    noticePeriodDays: 30,
    expectedSalary: 2200000,
    consentDataProcessing: true,
    consentClientSubmission: false,
    resumeFileName: '',
    resumeText: '',
  });

  // Bulk import state
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [bulkSource, setBulkSource] = useState<CandidateSourcePlatform>('LinkedIn');
  const [bulkResult, setBulkResult] = useState<{
    importedCount: number;
    duplicateCount: number;
    errorCount: number;
    skippedDuplicates: { row: number; name: string; email: string; matchedCandidateId: string }[];
    errors: { row: number; reason: string }[];
  } | null>(null);

  // Referral form
  const [showRefForm, setShowRefForm] = useState(false);
  const [refForm, setRefForm] = useState({
    candidateName: '',
    candidateEmail: '',
    candidatePhone: '',
    skillsText: 'React, TypeScript',
    experienceYears: 4,
    requirementId: '',
    resumeFileName: '',
    comments: '',
  });

  // Dual matching & comparison
  const [selectedReqId, setSelectedReqId] = useState('');
  const [internalMatches, setInternalMatches] = useState<BenchMatchResult[]>([]);
  const [externalMatches, setExternalMatches] = useState<ExternalCandidateMatchResult[]>([]);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [submitTarget, setSubmitTarget] = useState<ExternalCandidateMatchResult | null>(null);
  const [subForm, setSubForm] = useState({ consentVerified: false, summaryForClient: '', submitForApproval: true });

  // Schedule Client Interview modal
  const [intTarget, setIntTarget] = useState<ClientSubmission | null>(null);
  const [intForm, setIntForm] = useState({
    round: 'technical' as 'technical' | 'managerial' | 'hr',
    scheduledAt: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 16),
    meetingLink: 'https://meet.nakshatara.ai/client-round',
    instructions: '',
  });

  useEffect(() => {
    setSourceFilter(sourceFilterPreset || 'all');
  }, [sourceFilterPreset]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [an, co, ca, rq, rf, sb, iv, ob, cv] = await Promise.all([
        apiFetch<AcquisitionAnalytics>('/api/acquisition/analytics'),
        apiFetch<{ connectors: CandidateSourceConnector[] }>('/api/acquisition/connectors'),
        apiFetch<{ candidates: Candidate[] }>('/api/acquisition/candidates'),
        apiFetch<{ requirements: ClientRequirement[] }>('/api/consultancy/requirements'),
        apiFetch<{ referrals: EmployeeReferral[]; policy: ReferralRewardPolicy }>('/api/acquisition/referrals'),
        apiFetch<{ submissions: ClientSubmission[] }>('/api/acquisition/submissions'),
        apiFetch<{ interviews: ClientInterview[] }>('/api/acquisition/interviews'),
        apiFetch<{ onboardings: CandidateOfferOnboarding[] }>('/api/acquisition/onboarding'),
        apiFetch<{ conversions: CandidateEmployeeConversion[] }>('/api/acquisition/conversions'),
      ]);
      setAnalytics(an);
      setConnectors(co.connectors);
      setCandidates(ca.candidates);
      setRequirements(rq.requirements);
      setReferrals(rf.referrals);
      setRewardPolicy(rf.policy);
      setSubmissions(sb.submissions);
      setInterviews(iv.interviews);
      setOnboardings(ob.onboardings);
      setConversions(cv.conversions);
      setSelectedReqId((prev) => prev || rq.requirements[0]?.id || '');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, pipelineRevision]);

  const loadDualMatches = useCallback(
    async (reqId: string) => {
      if (!reqId) return;
      try {
        const res = await apiFetch<{
          internalMatches: BenchMatchResult[];
          externalMatches: ExternalCandidateMatchResult[];
        }>(`/api/acquisition/requirements/${reqId}/dual-matches`);
        setInternalMatches(res.internalMatches);
        setExternalMatches(res.externalMatches);
        setCompareIds([]);
      } catch (err) {
        notify('Unable to load dual matches', 'error', (err as Error).message);
      }
    },
    [apiFetch, notify]
  );

  useEffect(() => {
    if (section === 'ai-matching' && selectedReqId) {
      void loadDualMatches(selectedReqId);
    }
  }, [section, selectedReqId, loadDualMatches]);

  const filteredCandidates = useMemo(() => {
    return candidates.filter((c) => {
      if (sourceFilter && sourceFilter !== 'all') {
        if (!c.source.toLowerCase().includes(sourceFilter.toLowerCase())) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${c.name} ${c.email} ${c.source} ${c.skills.join(' ')} ${c.headline}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [candidates, sourceFilter, searchQuery]);

  const comparedCandidates = useMemo(
    () => externalMatches.filter((m) => compareIds.includes(m.candidateId)),
    [externalMatches, compareIds]
  );

  const handleDuplicateCheck = async () => {
    try {
      const res = await apiFetch<{ duplicates: { candidateId: string; name: string; email: string; matchedBy: string[] }[] }>(
        '/api/acquisition/intake/check-duplicate',
        {
          method: 'POST',
          body: JSON.stringify({ email: regForm.email, phone: regForm.phone, resumeFileName: regForm.resumeFileName }),
        }
      );
      setDupWarning(res.duplicates);
      if (res.duplicates.length === 0) notify('No duplicates detected', 'success', 'Ready for central intake.');
    } catch (err) {
      notify('Duplicate check failed', 'error', (err as Error).message);
    }
  };

  const handleRegisterCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/acquisition/intake/register', {
        method: 'POST',
        body: JSON.stringify({
          ...regForm,
          totalExperienceYears: Number(regForm.totalExperienceYears),
          noticePeriodDays: Number(regForm.noticePeriodDays),
          expectedSalary: Number(regForm.expectedSalary),
          skills: regForm.skillsText.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      notify('Candidate ingested', 'success', `${regForm.name} added from ${regForm.source}.`);
      setShowRegisterForm(false);
      setDupWarning([]);
      setRegForm((p) => ({ ...p, name: '', email: '', phone: '', sourceApplicationId: '', resumeFileName: '', resumeText: '' }));
      void loadAll();
    } catch (err) {
      notify('Intake blocked', 'error', (err as Error).message);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<typeof bulkResult>('/api/acquisition/intake/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ csvText, defaultSource: bulkSource }),
      });
      setBulkResult(res);
      notify('Bulk import finished', 'success', `Imported ${res?.importedCount ?? 0}, skipped ${res?.duplicateCount ?? 0} duplicates.`);
      void loadAll();
    } catch (err) {
      notify('Bulk import failed', 'error', (err as Error).message);
    }
  };

  const handleCreateReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/acquisition/referrals', {
        method: 'POST',
        body: JSON.stringify({
          candidateName: refForm.candidateName,
          candidateEmail: refForm.candidateEmail,
          candidatePhone: refForm.candidatePhone,
          skills: refForm.skillsText.split(',').map((s) => s.trim()).filter(Boolean),
          experienceYears: Number(refForm.experienceYears),
          requirementId: refForm.requirementId || undefined,
          resumeFileName: refForm.resumeFileName || undefined,
          comments: refForm.comments,
        }),
      });
      notify('Employee referral submitted', 'success', `${refForm.candidateName} sent to HR review.`);
      setShowRefForm(false);
      setRefForm({ candidateName: '', candidateEmail: '', candidatePhone: '', skillsText: 'React, TypeScript', experienceYears: 4, requirementId: '', resumeFileName: '', comments: '' });
      void loadAll();
    } catch (err) {
      notify('Referral failed', 'error', (err as Error).message);
    }
  };

  const handleToggleRewardPolicy = async () => {
    if (!rewardPolicy) return;
    try {
      await apiFetch('/api/acquisition/referral-policy', {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !rewardPolicy.enabled }),
      });
      notify(`Referral reward policy ${!rewardPolicy.enabled ? 'enabled' : 'disabled'}`, 'success');
      void loadAll();
    } catch (err) {
      notify('Policy update failed', 'error', (err as Error).message);
    }
  };

  const handleUpdateReferralStatus = async (id: string, status: ReferralStatus) => {
    try {
      await apiFetch(`/api/acquisition/referrals/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify('Referral status updated', 'success', status.replace(/_/g, ' '));
      void loadAll();
    } catch (err) {
      notify('Update failed', 'error', (err as Error).message);
    }
  };

  const handleCreateSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submitTarget || !selectedReqId) return;
    try {
      await apiFetch('/api/acquisition/submissions', {
        method: 'POST',
        body: JSON.stringify({
          requirementId: selectedReqId,
          candidateId: submitTarget.candidateId,
          consentVerified: subForm.consentVerified,
          summaryForClient: subForm.summaryForClient,
          submitForApproval: subForm.submitForApproval,
        }),
      });
      notify('Client submission prepared', 'success', `${submitTarget.name} submitted for client workflow.`);
      setSubmitTarget(null);
      setSubForm({ consentVerified: false, summaryForClient: '', submitForApproval: true });
      void loadAll();
    } catch (err) {
      notify('Submission blocked', 'error', (err as Error).message);
    }
  };

  const handleSubmissionTransition = async (id: string, status: ClientSubmissionStatus, note: string) => {
    try {
      await apiFetch(`/api/acquisition/submissions/${id}/transition`, {
        method: 'POST',
        body: JSON.stringify({ status, note }),
      });
      notify('Submission updated', 'success', status.replace(/_/g, ' '));
      void loadAll();
    } catch (err) {
      notify('Transition blocked', 'error', (err as Error).message);
    }
  };

  const handleScheduleInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!intTarget) return;
    try {
      await apiFetch('/api/acquisition/interviews', {
        method: 'POST',
        body: JSON.stringify({
          submissionId: intTarget.id,
          round: intForm.round,
          scheduledAt: new Date(intForm.scheduledAt).toISOString(),
          meetingLink: intForm.meetingLink,
          instructions: intForm.instructions,
        }),
      });
      notify('Client interview scheduled', 'success', `${intTarget.candidateName} · ${intForm.round}`);
      setIntTarget(null);
      void loadAll();
    } catch (err) {
      notify('Scheduling failed', 'error', (err as Error).message);
    }
  };

  const handleOnboardingStage = async (onb: CandidateOfferOnboarding, stage: OnboardingStage) => {
    try {
      await apiFetch(`/api/acquisition/onboarding/${onb.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ stage }),
      });
      notify('Onboarding stage updated', 'success', `${onb.candidateName} → ${stage.replace(/_/g, ' ')}`);
      void loadAll();
    } catch (err) {
      notify('Update failed', 'error', (err as Error).message);
    }
  };

  const handleToggleChecklist = async (onb: CandidateOfferOnboarding, idx: number) => {
    const next = onb.checklist.map((item, i) => (i === idx ? { ...item, completed: !item.completed } : item));
    try {
      await apiFetch(`/api/acquisition/onboarding/${onb.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ checklist: next }),
      });
      void loadAll();
    } catch (err) {
      notify('Checklist update failed', 'error', (err as Error).message);
    }
  };

  const handleConvertToEmployee = async (onb: CandidateOfferOnboarding, allocateToRequirement: boolean) => {
    try {
      const res = await apiFetch<{ conversion: CandidateEmployeeConversion }>('/api/acquisition/convert', {
        method: 'POST',
        body: JSON.stringify({ onboardingId: onb.id, allocateToRequirement }),
      });
      notify(
        'Converted to internal employee!',
        'success',
        `${res.conversion.candidateName} → ${res.conversion.newEmployeeCode} (${res.conversion.initialBenchStatus}).`
      );
      void loadAll();
    } catch (err) {
      notify('Conversion failed', 'error', (err as Error).message);
    }
  };

  const candidateCols: ColumnDef<Candidate>[] = [
    {
      key: 'name',
      header: 'Candidate',
      sortable: true,
      sortValue: (c) => c.name,
      render: (c) => (
        <div>
          <p className="font-semibold text-[#063B47]">{c.name}</p>
          <p className="text-xs text-[#526872]">{c.email} · {c.location}</p>
        </div>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      sortable: true,
      sortValue: (c) => c.source,
      render: (c) => (
        <div>
          <StatusLabel
            status={c.source}
            tone={c.source.includes('Referral') ? 'success' : c.source.includes('LinkedIn') || c.source === 'Indeed' || c.source === 'Naukri' ? 'info' : 'muted'}
          />
          {c.sourceApplicationId && <p className="text-[10px] font-mono text-[#526872] mt-0.5">{c.sourceApplicationId}</p>}
        </div>
      ),
    },
    {
      key: 'skills',
      header: 'Skills',
      render: (c) => (
        <div className="flex flex-wrap gap-1 max-w-[220px]">
          {c.skills.slice(0, 4).map((s) => (
            <span key={s} className="px-2 py-0.5 rounded bg-[#E7F3F8] text-[#063B47] text-[11px] font-medium">
              {s}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'exp',
      header: 'Exp / Notice',
      align: 'right',
      render: (c) => (
        <span className="font-mono text-xs text-[#063B47] tabular-nums">
          {c.totalExperienceYears}y {typeof c.noticePeriodDays === 'number' ? `· ${c.noticePeriodDays}d` : ''}
        </span>
      ),
    },
    {
      key: 'consent',
      header: 'Consent',
      render: (c) => (
        <StatusLabel
          status={c.convertedEmployeeId ? 'converted employee' : c.consent.clientSubmissionConsent ? 'client ready' : c.consent.dataProcessing ? 'intake ok' : 'pending'}
          tone={c.convertedEmployeeId ? 'success' : c.consent.clientSubmissionConsent ? 'success' : c.consent.dataProcessing ? 'info' : 'warning'}
        />
      ),
    },
  ];

  if (loading) return <LoadingSkeleton />;
  if (error || !analytics) return <ErrorState message={error || 'Unable to load acquisition data.'} onRetry={loadAll} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[#0D6472] bg-[#E7F3F8] border border-[#DCE7EE] px-2.5 py-1 rounded-lg">
            Centralised Intake · Single Candidate Identity
          </span>
          {sourceFilterPreset && sourceFilterPreset !== 'all' && (
            <span className="text-[11px] font-semibold text-[#063B47] bg-[#F0C43C]/25 px-2.5 py-1 rounded-lg">
              Filtered: {sourceFilterPreset}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-[#DCE7EE] text-[#526872] hover:text-[#063B47]"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* OVERVIEW */}
      {section === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Central Candidate Pool', value: analytics.kpis.totalCandidates, icon: Users, color: 'text-[#063B47]' },
              { label: 'Employee Referrals', value: analytics.kpis.totalReferrals, icon: UserPlus, color: 'text-[#1D8F59]', sub: `${analytics.kpis.referralSuccessRate}% success rate` },
              { label: 'Client Submissions', value: analytics.kpis.totalSubmissions, icon: Send, color: 'text-[#0095D9]', sub: `${analytics.kpis.totalInterviews} interviews scheduled` },
              { label: 'Converted Employees', value: analytics.kpis.totalConverted, icon: UserCheck, color: 'text-[#C28F05]', sub: `${analytics.kpis.totalJoined} joining confirmed` },
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div key={kpi.label} className="glass-panel rounded-2xl p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-[#526872]">{kpi.label}</p>
                    <Icon className={`w-4 h-4 ${kpi.color}`} />
                  </div>
                  <p className="font-mono text-2xl font-bold text-[#063B47] mt-2 tabular-nums">{kpi.value}</p>
                  {kpi.sub && <p className="text-[11px] text-[#526872] mt-1">{kpi.sub}</p>}
                </div>
              );
            })}
          </div>

          <div className="glass-panel rounded-2xl p-6">
            <h2 className="text-base font-semibold text-[#063B47] mb-3">End-to-End Consultancy Pipeline</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-center">
              {[
                { label: 'Intake Pool', count: analytics.kpis.totalCandidates, to: portal === 'hr' ? '/hr/acquisition/candidates' : '/admin/acquisition/analytics' },
                { label: 'Referrals', count: analytics.kpis.totalReferrals, to: portal === 'hr' ? '/hr/acquisition/referrals' : '/admin/acquisition/referrals' },
                { label: 'Submissions', count: analytics.kpis.totalSubmissions, to: portal === 'hr' ? '/hr/placement/submissions' : '/admin/acquisition/submissions' },
                { label: 'Interviews', count: analytics.kpis.totalInterviews, to: portal === 'hr' ? '/hr/placement/interviews' : '/admin/acquisition/submissions' },
                { label: 'Selected', count: analytics.kpis.totalSelected, to: portal === 'hr' ? '/hr/placement/onboarding' : '/admin/acquisition/conversions' },
                { label: 'Joined', count: analytics.kpis.totalJoined, to: portal === 'hr' ? '/hr/placement/onboarding' : '/admin/acquisition/conversions' },
                { label: 'Employees', count: analytics.kpis.totalConverted, to: portal === 'hr' ? '/hr/bench/employees' : '/admin/acquisition/conversions' },
              ].map((step) => (
                <button
                  key={step.label}
                  type="button"
                  onClick={() => navigate(step.to)}
                  className="rounded-xl bg-[#F4F8FA] hover:bg-[#E7F3F8] border border-[#DCE7EE] p-3 transition-colors"
                >
                  <p className="font-mono text-xl font-bold text-[#063B47] tabular-nums">{step.count}</p>
                  <p className="text-[11px] font-medium text-[#526872] mt-0.5">{step.label}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-6">
            <h2 className="text-base font-semibold text-[#063B47] mb-4">Applications by Recruitment Source (Live DB)</h2>
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.sourceBreakdown} margin={{ top: 8, right: 12, left: -12, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                  <XAxis dataKey="source" tick={{ fontSize: 10, fill: '#526872' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#526872' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="applications" name="Applications" fill="#063B47" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="submissions" name="Client Submissions" fill="#0095D9" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="selected" name="Selected" fill="#2BB673" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* ALL CANDIDATES & SOURCE FILTERED */}
      {section === 'candidates' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, skill, source..."
                className="w-60 rounded-lg border border-[#DCE7EE] bg-white px-3 py-1.5 text-xs"
              />
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="rounded-lg border border-[#DCE7EE] bg-white px-3 py-1.5 text-xs"
              >
                <option value="all">All Sources ({candidates.length})</option>
                {ALL_SOURCES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            {canSource && (
              <button
                type="button"
                onClick={() => setShowRegisterForm((v) => !v)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-semibold"
              >
                <UserPlus className="w-4 h-4" />
                {showRegisterForm ? 'Close Form' : 'Register Candidate'}
              </button>
            )}
          </div>

          {showRegisterForm && canSource && (
            <form onSubmit={handleRegisterCandidate} className="glass-panel rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#063B47]">Central Candidate Intake Registration</h3>
                <button type="button" onClick={() => void handleDuplicateCheck()} className="text-xs font-semibold text-[#0D6472] hover:underline">
                  Run Duplicate Check
                </button>
              </div>
              {dupWarning.length > 0 && (
                <div className="rounded-xl bg-[#E02D30]/10 border border-[#E02D30]/30 p-3 text-xs text-[#8C181A]">
                  <p className="font-bold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> Possible Duplicate Detected:</p>
                  {dupWarning.map((d) => (
                    <p key={d.candidateId} className="mt-1">
                      {d.name} ({d.email}) — matched by {d.matchedBy.join(', ')} [{d.candidateId}]
                    </p>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input required placeholder="Full name *" value={regForm.name} onChange={(e) => setRegForm({ ...regForm, name: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
                <input required type="email" placeholder="Email *" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
                <input required placeholder="Phone *" value={regForm.phone} onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
                <select value={regForm.source} onChange={(e) => setRegForm({ ...regForm, source: e.target.value as CandidateSourcePlatform })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white">
                  {ALL_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <input placeholder="Location" value={regForm.location} onChange={(e) => setRegForm({ ...regForm, location: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
                <input placeholder="Source App ID (optional)" value={regForm.sourceApplicationId} onChange={(e) => setRegForm({ ...regForm, sourceApplicationId: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white font-mono" />
                <input placeholder="Skills (comma-separated) *" value={regForm.skillsText} onChange={(e) => setRegForm({ ...regForm, skillsText: e.target.value })} className="md:col-span-2 rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
                <input type="number" min={0} step={0.5} placeholder="Exp (yrs)" value={regForm.totalExperienceYears} onChange={(e) => setRegForm({ ...regForm, totalExperienceYears: Number(e.target.value) })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white font-mono" />
                <input type="number" min={0} placeholder="Notice days" value={regForm.noticePeriodDays} onChange={(e) => setRegForm({ ...regForm, noticePeriodDays: Number(e.target.value) })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white font-mono" />
                <input placeholder="Resume filename (e.g. rahul.pdf)" value={regForm.resumeFileName} onChange={(e) => setRegForm({ ...regForm, resumeFileName: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
                <select value={regForm.linkedRequirementId} onChange={(e) => setRegForm({ ...regForm, linkedRequirementId: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white">
                  <option value="">Link Client Requirement (optional)</option>
                  {requirements.map((r) => <option key={r.id} value={r.id}>{r.code} — {r.title}</option>)}
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-4 text-xs text-[#364F59]">
                  <label className="inline-flex items-center gap-1.5">
                    <input type="checkbox" checked={regForm.consentDataProcessing} onChange={(e) => setRegForm({ ...regForm, consentDataProcessing: e.target.checked })} />
                    Data processing consent
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input type="checkbox" checked={regForm.consentClientSubmission} onChange={(e) => setRegForm({ ...regForm, consentClientSubmission: e.target.checked })} />
                    Client submission consent
                  </label>
                </div>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#063B47] text-white text-xs font-semibold">Save to Central Intake</button>
              </div>
            </form>
          )}

          <div className="glass-panel rounded-2xl p-6">
            <DataTable rows={filteredCandidates} columns={candidateCols} />
          </div>
        </div>
      )}

      {/* SOURCES & AUTHORISED ADAPTERS */}
      {section === 'sources' && (
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-5 text-xs text-[#364F59]">
            <p className="font-bold text-[#063B47]">Authorised Integration Policy (Zero Scraping)</p>
            <p className="mt-1">
              External platforms requiring partner approval (LinkedIn, Indeed, Naukri) use documented API/webhook adapters with secure fallback to Bulk CSV Import and manual HR intake.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {connectors.map((conn) => (
              <div key={conn.id} className="glass-panel rounded-2xl p-5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-[#063B47] flex items-center gap-2">
                      <Link2 className="w-4 h-4 text-[#0D6472]" /> {conn.platform}
                    </h3>
                    <p className="text-[11px] text-[#526872] uppercase font-semibold mt-0.5">{conn.mode.replace('_', ' ')}</p>
                  </div>
                  <StatusLabel
                    status={conn.status.replace('_', ' ')}
                    tone={conn.status === 'connected' ? 'success' : conn.status === 'requires_credentials' ? 'warning' : 'info'}
                  />
                </div>
                <p className="text-xs text-[#364F59]">{conn.notes}</p>
                <p className="text-[11px] text-[#526872]"><strong>Approval:</strong> {conn.approvalRequirements}</p>
                {conn.requiredCredentials.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {conn.requiredCredentials.map((cred) => (
                      <code key={cred} className="text-[10px] px-1.5 py-0.5 rounded bg-[#F3F8FB] border border-[#DCE7EE] text-[#063B47]">
                        {cred}
                      </code>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-[#E7F0F5] text-[11px] text-[#526872]">
                  <span className="font-mono">{conn.webhookPath || 'Internal intake'}</span>
                  <span className="font-mono font-bold text-[#063B47]">{conn.ingestedCount} ingested</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* EMPLOYEE REFERRALS */}
      {section === 'referrals' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#063B47]">Employee Referral Management</h2>
              <p className="text-xs text-[#526872]">Employees track safe milestone statuses only — confidential HR notes, salary, and private feedback are stripped.</p>
            </div>
            <div className="flex items-center gap-2">
              {canManagePolicy && rewardPolicy && (
                <button
                  type="button"
                  onClick={() => void handleToggleRewardPolicy()}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                    rewardPolicy.enabled
                      ? 'bg-[#2BB673]/10 border-[#2BB673] text-[#1D8F59]'
                      : 'bg-white border-[#DCE7EE] text-[#526872]'
                  }`}
                >
                  Reward Policy: {rewardPolicy.enabled ? 'ENABLED' : 'DISABLED'}
                </button>
              )}
              {canSubmitReferral && (
                <button
                  type="button"
                  onClick={() => setShowRefForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-semibold"
                >
                  <UserPlus className="w-4 h-4" />
                  {showRefForm ? 'Close Form' : 'Add New Referral'}
                </button>
              )}
            </div>
          </div>

          {rewardPolicy && (
            <div className="glass-panel rounded-xl p-4 text-xs text-[#364F59] flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Incentive Policy:</strong>{' '}
                {rewardPolicy.enabled
                  ? `Active — ₹${rewardPolicy.defaultRewardAmount.toLocaleString('en-IN')} (${rewardPolicy.eligibilityCriteria})`
                  : 'Currently disabled by organisation policy until approved by Admin.'}
              </span>
              <span className="font-mono text-[#526872]">Updated by {rewardPolicy.updatedByName || 'System'}</span>
            </div>
          )}

          {showRefForm && (
            <form onSubmit={handleCreateReferral} className="glass-panel rounded-2xl p-6 grid grid-cols-1 md:grid-cols-3 gap-3">
              <input required placeholder="Candidate full name *" value={refForm.candidateName} onChange={(e) => setRefForm({ ...refForm, candidateName: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              <input required type="email" placeholder="Candidate email *" value={refForm.candidateEmail} onChange={(e) => setRefForm({ ...refForm, candidateEmail: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              <input required placeholder="Candidate phone *" value={refForm.candidatePhone} onChange={(e) => setRefForm({ ...refForm, candidatePhone: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              <input required placeholder="Technical skills (comma-separated) *" value={refForm.skillsText} onChange={(e) => setRefForm({ ...refForm, skillsText: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              <input type="number" min={0} step={0.5} placeholder="Years experience" value={refForm.experienceYears} onChange={(e) => setRefForm({ ...refForm, experienceYears: Number(e.target.value) })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white font-mono" />
              <select value={refForm.requirementId} onChange={(e) => setRefForm({ ...refForm, requirementId: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white">
                <option value="">Select Open Client Requirement</option>
                {requirements.map((r) => <option key={r.id} value={r.id}>{r.code} — {r.title}</option>)}
              </select>
              <input placeholder="Resume filename (e.g. cv.pdf)" value={refForm.resumeFileName} onChange={(e) => setRefForm({ ...refForm, resumeFileName: e.target.value })} className="rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              <input placeholder="Referral comments / endorsement" value={refForm.comments} onChange={(e) => setRefForm({ ...refForm, comments: e.target.value })} className="md:col-span-2 rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              <div className="md:col-span-3 flex justify-end">
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#063B47] text-white text-xs font-semibold">Submit Referral</button>
              </div>
            </form>
          )}

          <div className="glass-panel rounded-2xl p-6">
            <DataTable
              rows={referrals}
              columns={[
                { key: 'cand', header: 'Referred Candidate', render: (r) => <div><p className="font-semibold text-[#063B47]">{r.candidateName}</p><p className="text-xs text-[#526872] font-mono">{r.referralCode} · {r.candidateEmail}</p></div> },
                { key: 'by', header: 'Referred By', render: (r) => <span className="text-xs text-[#364F59]">{r.referringEmployeeName}</span> },
                { key: 'req', header: 'Client Requirement', render: (r) => <span className="text-xs text-[#364F59]">{r.requirementTitle || 'General Talent Pool'}</span> },
                { key: 'reward', header: 'Reward Status', render: (r) => <StatusLabel status={r.rewardStatus.replace(/_/g, ' ')} tone={r.rewardStatus === 'eligible' || r.rewardStatus === 'paid' ? 'success' : 'muted'} /> },
                {
                  key: 'status',
                  header: 'Status',
                  render: (r) =>
                    canManageReferral ? (
                      <select
                        value={r.status}
                        onChange={(e) => void handleUpdateReferralStatus(r.id, e.target.value as ReferralStatus)}
                        className="text-xs rounded-lg border border-[#DCE7EE] px-2 py-1 bg-white"
                      >
                        {(['submitted', 'hr_review_pending', 'screening_completed', 'shortlisted', 'interview_scheduled', 'selected', 'rejected', 'joined'] as ReferralStatus[]).map((st) => (
                          <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
                        ))}
                      </select>
                    ) : (
                      <StatusLabel status={r.status.replace(/_/g, ' ')} tone={r.status === 'joined' || r.status === 'selected' ? 'success' : 'info'} />
                    ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {/* BULK CSV IMPORT */}
      {section === 'bulk-import' && (
        <div className="space-y-6">
          <form onSubmit={handleBulkImport} className="glass-panel rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#063B47] flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-[#0D6472]" /> Bulk Candidate CSV Import
                </h2>
                <p className="text-xs text-[#526872]">Safe fallback for LinkedIn/Indeed/Naukri/Campus exports with automatic duplicate detection.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'nakshatara_candidates_template.csv';
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE7EE] bg-white text-xs font-medium text-[#063B47]"
              >
                <Download className="w-3.5 h-3.5" /> Sample Template
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-semibold text-[#063B47]">Default Source:</label>
              <select value={bulkSource} onChange={(e) => setBulkSource(e.target.value as CandidateSourcePlatform)} className="rounded-lg border border-[#DCE7EE] px-3 py-1.5 text-xs bg-white">
                {ALL_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input
                type="file"
                accept=".csv,.txt"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  file.text().then((txt) => setCsvText(txt));
                }}
                className="text-xs"
              />
            </div>
            <textarea
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-xl border border-[#DCE7EE] p-3 text-xs font-mono bg-[#F8FBFD]"
            />
            <div className="flex justify-end">
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-semibold">
                Validate &amp; Import Candidates
              </button>
            </div>
          </form>

          {bulkResult && (
            <div className="glass-panel rounded-2xl p-6 space-y-3">
              <h3 className="text-sm font-bold text-[#063B47]">Import Summary</h3>
              <div className="flex flex-wrap gap-3 text-xs font-mono">
                <span className="px-3 py-1 rounded bg-[#2BB673]/15 text-[#1D8F59] font-bold">Imported: {bulkResult.importedCount}</span>
                <span className="px-3 py-1 rounded bg-[#F0C43C]/25 text-[#8A6500] font-bold">Duplicates Skipped: {bulkResult.duplicateCount}</span>
                <span className="px-3 py-1 rounded bg-[#E02D30]/10 text-[#E02D30] font-bold">Errors: {bulkResult.errorCount}</span>
              </div>
              {bulkResult.skippedDuplicates.map((d) => (
                <p key={`${d.row}-${d.email}`} className="text-xs text-[#526872]">
                  Row {d.row}: {d.name} ({d.email}) matched existing candidate <span className="font-mono">{d.matchedCandidateId}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* DUAL AI REQUIREMENT MATCHING & COMPARISON */}
      {section === 'ai-matching' && (
        <div className="space-y-6">
          <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1 min-w-[260px]">
              <label className="block text-xs font-semibold text-[#063B47] mb-1">Select Client Requirement for Dual Matching</label>
              <select value={selectedReqId} onChange={(e) => setSelectedReqId(e.target.value)} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white">
                {requirements.map((r) => (
                  <option key={r.id} value={r.id}>{r.code} — {r.title} ({r.clientName})</option>
                ))}
              </select>
            </div>
            <div className="text-xs text-[#526872] max-w-sm">
              Internal employees and external candidates are strictly separated. No candidate is auto-rejected by AI score.
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Internal Matches */}
            <div className="glass-panel rounded-2xl p-5 space-y-3 border-t-4 border-t-[#063B47]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#063B47]">INTERNAL EMPLOYEE MATCHES ({internalMatches.length})</h3>
                <button type="button" onClick={() => navigate(portal === 'admin' ? '/admin/clients/requirements' : '/hr/clients/requirements')} className="text-xs font-semibold text-[#0D6472] hover:underline">
                  Allocate from Bench <ArrowRight className="inline w-3 h-3" />
                </button>
              </div>
              {internalMatches.length === 0 ? (
                <EmptyState title="No available internal matches" description="Check external candidate matches on the right." />
              ) : (
                internalMatches.map((m) => (
                  <div key={m.employeeId} className="rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] p-3.5">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-semibold text-sm text-[#063B47]">{m.name}</p>
                        <p className="text-xs text-[#526872] font-mono">{m.employeeCode} · {m.availableCapacityPercent}% free · Aging {m.benchAgingDays}d</p>
                      </div>
                      <span className="font-mono text-base font-bold text-[#1D8F59]">{m.matchScore}%</span>
                    </div>
                    <p className="text-[11px] text-[#364F59] mt-1.5">Matched: {m.matchedRequiredSkills.join(', ') || 'None'}</p>
                  </div>
                ))
              )}
            </div>

            {/* External Matches */}
            <div className="glass-panel rounded-2xl p-5 space-y-3 border-t-4 border-t-[#0095D9]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#063B47]">EXTERNAL CANDIDATE MATCHES ({externalMatches.length})</h3>
                <span className="text-[11px] font-medium text-[#526872] inline-flex items-center gap-1">
                  <GitCompare className="w-3.5 h-3.5" /> Select up to 3 to compare
                </span>
              </div>
              {externalMatches.slice(0, 8).map((m) => {
                const checked = compareIds.includes(m.candidateId);
                return (
                  <div key={m.candidateId} className="rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setCompareIds((prev) =>
                              prev.includes(m.candidateId)
                                ? prev.filter((id) => id !== m.candidateId)
                                : prev.length < 3
                                ? [...prev, m.candidateId]
                                : prev
                            );
                          }}
                          className="mt-1"
                        />
                        <div>
                          <p className="font-semibold text-sm text-[#063B47]">{m.name}</p>
                          <p className="text-xs text-[#526872]">
                            {m.source} · {m.totalExperienceYears}y exp · {m.noticePeriodDays ?? '—'}d notice
                          </p>
                        </div>
                      </div>
                      <span className={`font-mono text-base font-bold ${m.matchScore >= 80 ? 'text-[#1D8F59]' : 'text-[#0095D9]'}`}>
                        {m.matchScore}%
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className={m.mandatoryEligible ? 'text-[#1D8F59] font-semibold' : 'text-[#C28F05] font-semibold'}>
                        {m.mandatoryEligible ? 'Mandatory Eligible' : `Review: missing ${m.missingRequiredSkills.join(', ') || 'exp'}`}
                      </span>
                      {canManageSubmissions && !m.convertedEmployeeId && (
                        <button
                          type="button"
                          onClick={() => {
                            setSubmitTarget(m);
                            setSubForm({
                              consentVerified: m.consentGranted,
                              summaryForClient: `${m.name} (${m.source}) — ${m.matchScore}% skill fit with ${m.totalExperienceYears} yrs experience. Matched: ${m.matchedRequiredSkills.join(', ')}.`,
                              submitForApproval: true,
                            });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white font-semibold"
                        >
                          Submit to Client
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Side-by-side comparison matrix */}
          {comparedCandidates.length >= 2 && (
            <div className="glass-panel rounded-2xl p-6 overflow-x-auto">
              <h3 className="text-sm font-bold text-[#063B47] mb-3 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#F0C43C]" /> Side-by-Side Candidate Comparison
              </h3>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#DCE7EE] text-left">
                    <th className="py-2 pr-4 text-[#526872]">Criteria</th>
                    {comparedCandidates.map((c) => (
                      <th key={c.candidateId} className="py-2 px-3 text-[#063B47] font-bold">{c.name} ({c.source})</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7F0F5]">
                  <tr><td className="py-2 pr-4 font-semibold">Match Score</td>{comparedCandidates.map((c) => <td key={c.candidateId} className="py-2 px-3 font-mono font-bold text-[#1D8F59]">{c.matchScore}%</td>)}</tr>
                  <tr><td className="py-2 pr-4 font-semibold">Mandatory Eligibility</td>{comparedCandidates.map((c) => <td key={c.candidateId} className="py-2 px-3">{c.mandatoryEligible ? 'Yes' : 'Manual Review'}</td>)}</tr>
                  <tr><td className="py-2 pr-4 font-semibold">Experience</td>{comparedCandidates.map((c) => <td key={c.candidateId} className="py-2 px-3 font-mono">{c.totalExperienceYears} yrs</td>)}</tr>
                  <tr><td className="py-2 pr-4 font-semibold">Notice Period</td>{comparedCandidates.map((c) => <td key={c.candidateId} className="py-2 px-3 font-mono">{c.noticePeriodDays ?? 'TBD'} days</td>)}</tr>
                  <tr><td className="py-2 pr-4 font-semibold">Missing Skills</td>{comparedCandidates.map((c) => <td key={c.candidateId} className="py-2 px-3 text-[#E02D30]">{c.missingRequiredSkills.join(', ') || 'None'}</td>)}</tr>
                  <tr><td className="py-2 pr-4 font-semibold">Consent</td>{comparedCandidates.map((c) => <td key={c.candidateId} className="py-2 px-3">{c.consentGranted ? 'Granted' : 'Pending'}</td>)}</tr>
                </tbody>
              </table>
            </div>
          )}

          {submitTarget && (
            <form onSubmit={handleCreateSubmission} className="fixed inset-0 z-50 bg-[#063B47]/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="w-full max-w-lg bg-white rounded-2xl border border-[#DCE7EE] shadow-2xl p-6 space-y-4">
                <h3 className="text-base font-bold text-[#063B47]">Prepare Client Submission: {submitTarget.name}</h3>
                <textarea required rows={3} value={subForm.summaryForClient} onChange={(e) => setSubForm({ ...subForm, summaryForClient: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] p-3 text-sm" />
                <label className="flex items-center gap-2 text-xs text-[#063B47] font-semibold">
                  <input type="checkbox" checked={subForm.consentVerified} onChange={(e) => setSubForm({ ...subForm, consentVerified: e.target.checked })} />
                  I confirm candidate consent has been obtained prior to client disclosure *
                </label>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setSubmitTarget(null)} className="px-4 py-2 rounded-lg text-xs font-semibold border border-[#DCE7EE]">Cancel</button>
                  <button type="submit" className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#063B47] text-white">Submit for Governance Approval</button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {/* CLIENT SUBMISSIONS */}
      {section === 'submissions' && (
        <div className="glass-panel rounded-2xl p-6">
          <h2 className="text-base font-semibold text-[#063B47] mb-3">Client Candidate Submissions</h2>
          <DataTable
            rows={submissions}
            columns={[
              { key: 'cand', header: 'Candidate / Source', render: (s) => <div><p className="font-semibold text-[#063B47]">{s.candidateName}</p><p className="text-xs text-[#526872]">{s.code} · {s.candidateSource} · {s.matchScore}% fit</p></div> },
              { key: 'req', header: 'Client Requirement', render: (s) => <div><p className="text-xs font-semibold text-[#063B47]">{s.clientName}</p><p className="text-xs text-[#526872] font-mono">{s.requirementCode}</p></div> },
              { key: 'status', header: 'Status', render: (s) => <StatusLabel status={s.status.replace(/_/g, ' ')} tone={s.status === 'selected' ? 'success' : s.status === 'rejected' ? 'error' : 'info'} /> },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (s) => (
                  <div className="inline-flex flex-wrap justify-end gap-1.5">
                    {s.status === 'pending_approval' && canApproveSubmissions && s.submittedByUserId !== user?.id && (
                      <button type="button" onClick={() => void handleSubmissionTransition(s.id, 'approved', 'Approved by Admin for client submission.')} className="px-2.5 py-1 rounded bg-[#2BB673] text-white text-xs font-semibold">
                        Approve
                      </button>
                    )}
                    {s.status === 'approved' && (
                      <button type="button" onClick={() => void handleSubmissionTransition(s.id, 'submitted_to_client', 'Transmitted through authorised client process.')} className="px-2.5 py-1 rounded bg-[#0D6472] text-white text-xs font-semibold">
                        Send to Client
                      </button>
                    )}
                    {['submitted_to_client', 'shortlisted'].includes(s.status) && (
                      <>
                        <button type="button" onClick={() => setIntTarget(s)} className="px-2.5 py-1 rounded bg-[#0095D9] text-white text-xs font-semibold">
                          Schedule Int
                        </button>
                        <button type="button" onClick={() => void handleSubmissionTransition(s.id, 'selected', 'Client confirmed selection.')} className="px-2.5 py-1 rounded bg-[#2BB673] text-white text-xs font-semibold">
                          Mark Selected
                        </button>
                      </>
                    )}
                    {s.status === 'interview_scheduled' && (
                      <button type="button" onClick={() => void handleSubmissionTransition(s.id, 'selected', 'Client selected candidate after interviews.')} className="px-2.5 py-1 rounded bg-[#2BB673] text-white text-xs font-semibold">
                        Mark Selected
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />

          {intTarget && (
            <form onSubmit={handleScheduleInterview} className="fixed inset-0 z-50 bg-[#063B47]/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="w-full max-w-md bg-white rounded-2xl border border-[#DCE7EE] shadow-2xl p-6 space-y-3">
                <h3 className="text-base font-bold text-[#063B47]">Schedule Client Interview: {intTarget.candidateName}</h3>
                <select value={intForm.round} onChange={(e) => setIntForm({ ...intForm, round: e.target.value as 'technical' | 'managerial' | 'hr' })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm">
                  <option value="technical">Technical Round</option>
                  <option value="managerial">Managerial Round</option>
                  <option value="hr">HR Round</option>
                </select>
                <input type="datetime-local" required value={intForm.scheduledAt} onChange={(e) => setIntForm({ ...intForm, scheduledAt: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm font-mono" />
                <input placeholder="Meeting link" value={intForm.meetingLink} onChange={(e) => setIntForm({ ...intForm, meetingLink: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm" />
                <textarea rows={2} placeholder="Interview instructions" value={intForm.instructions} onChange={(e) => setIntForm({ ...intForm, instructions: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm" />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setIntTarget(null)} className="px-4 py-2 rounded-lg text-xs border border-[#DCE7EE]">Cancel</button>
                  <button type="submit" className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#063B47] text-white">Schedule</button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {/* CLIENT INTERVIEWS */}
      {section === 'interviews' && (
        <div className="glass-panel rounded-2xl p-6">
          <h2 className="text-base font-semibold text-[#063B47] mb-3 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#0D6472]" /> Client Interview Schedule &amp; Feedback
          </h2>
          <DataTable
            rows={interviews}
            columns={[
              { key: 'cand', header: 'Candidate', render: (i) => <div><p className="font-semibold text-[#063B47]">{i.candidateName}</p><p className="text-xs text-[#526872]">{i.candidateSource} · {i.clientName}</p></div> },
              { key: 'round', header: 'Round', render: (i) => <StatusLabel status={i.round} tone="info" /> },
              { key: 'time', header: 'Scheduled Time', render: (i) => <span className="font-mono text-xs">{new Date(i.scheduledAt).toLocaleString()}</span> },
              { key: 'status', header: 'Status', render: (i) => <StatusLabel status={i.status} tone={i.status === 'completed' ? 'success' : i.status === 'cancelled' ? 'error' : 'warning'} /> },
              { key: 'decision', header: 'Decision', render: (i) => <StatusLabel status={i.decision || 'pending'} tone={i.decision === 'selected' ? 'success' : i.decision === 'rejected' ? 'error' : 'muted'} /> },
            ]}
          />
        </div>
      )}

      {/* OFFER & ONBOARDING + CONVERT TO EMPLOYEE */}
      {section === 'onboarding' && (
        <div className="space-y-4">
          {onboardings.map((onb) => (
            <div key={onb.id} className="glass-panel rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-mono text-[#0D6472]">{onb.requirementCode} · {onb.clientName} · Source: {onb.candidateSource}</p>
                  <h3 className="text-lg font-bold text-[#063B47]">{onb.candidateName} — {onb.designation}</h3>
                  <p className="text-xs text-[#526872] mt-0.5">
                    {onb.department} · {onb.employmentType} · ₹{onb.proposedSalary.toLocaleString('en-IN')}/yr · Joining: {onb.joiningDate}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={onb.stage}
                    onChange={(e) => void handleOnboardingStage(onb, e.target.value as OnboardingStage)}
                    className="rounded-lg border border-[#DCE7EE] px-3 py-1.5 text-xs bg-white font-semibold text-[#063B47]"
                  >
                    {ONBOARDING_STAGES.map((st) => (
                      <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                  {onb.convertedEmployeeId ? (
                    <StatusLabel status="converted to employee" tone="success" />
                  ) : onb.stage === 'joining_confirmed' && canConvert ? (
                    <div className="inline-flex gap-1.5">
                      <button type="button" onClick={() => void handleConvertToEmployee(onb, true)} className="px-3 py-1.5 rounded-lg bg-[#2BB673] hover:bg-[#1D8F59] text-white text-xs font-semibold">
                        Convert &amp; Allocate
                      </button>
                      <button type="button" onClick={() => void handleConvertToEmployee(onb, false)} className="px-3 py-1.5 rounded-lg bg-[#063B47] text-white text-xs font-semibold">
                        Convert to Bench
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[#526872]">Confirm joining to convert</span>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {onb.checklist.map((item, idx) => (
                  <button
                    key={item.item}
                    type="button"
                    onClick={() => void handleToggleChecklist(onb, idx)}
                    className={`flex items-center gap-2 p-2.5 rounded-lg border text-left text-xs transition-colors ${
                      item.completed ? 'bg-[#2BB673]/10 border-[#2BB673]/40 text-[#063B47]' : 'bg-[#F4F8FA] border-[#DCE7EE] text-[#526872]'
                    }`}
                  >
                    <CheckCircle2 className={`w-4 h-4 shrink-0 ${item.completed ? 'text-[#2BB673]' : 'text-[#9BAEB8]'}`} />
                    <span>{item.item}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* CANDIDATE-TO-EMPLOYEE CONVERSIONS */}
      {section === 'conversions' && (
        <div className="glass-panel rounded-2xl p-6">
          <h2 className="text-base font-semibold text-[#063B47] mb-3 flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#0D6472]" /> Confirmed Candidate-to-Employee Conversions
          </h2>
          {conversions.length === 0 ? (
            <EmptyState
              title="No conversions completed yet"
              description="Open Offer & Onboarding and convert a candidate whose stage is 'joining confirmed' to add them to internal Bench Management."
            />
          ) : (
            <DataTable
              rows={conversions}
              columns={[
                { key: 'name', header: 'Employee / Candidate', render: (c) => <div><p className="font-semibold text-[#063B47]">{c.candidateName}</p><p className="text-xs font-mono text-[#526872]">{c.originalCandidateId} → {c.newEmployeeCode}</p></div> },
                { key: 'source', header: 'Original Source', render: (c) => <StatusLabel status={c.candidateSource} tone="info" /> },
                { key: 'role', header: 'Role / Dept', render: (c) => <span className="text-xs text-[#364F59]">{c.designation} · {c.department}</span> },
                { key: 'bench', header: 'Initial Status', render: (c) => <StatusLabel status={c.initialBenchStatus} tone={c.initialBenchStatus === 'allocated' ? 'success' : 'info'} /> },
                { key: 'client', header: 'Allocation', render: (c) => <span className="text-xs font-mono">{c.allocatedToClientName || 'Internal Bench'}</span> },
              ]}
            />
          )}
        </div>
      )}

      {/* LIVE SOURCE PERFORMANCE ANALYTICS */}
      {section === 'analytics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Referral Success Rate', value: `${analytics.kpis.referralSuccessRate}%`, icon: UserPlus },
              { label: 'Submission Conversion', value: `${analytics.kpis.submissionConversionRate}%`, icon: Send },
              { label: 'Interview → Selection', value: `${analytics.kpis.interviewToSelectionRatio}%`, icon: Layers },
              { label: 'Avg Time to Hire', value: `${analytics.kpis.avgTimeToHireDays}d`, icon: ShieldCheck },
            ].map((k) => {
              const Icon = k.icon;
              return (
                <div key={k.label} className="glass-panel rounded-2xl p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-[#526872] font-medium">{k.label}</p>
                    <Icon className="w-4 h-4 text-[#0D6472]" />
                  </div>
                  <p className="font-mono text-2xl font-bold text-[#063B47] mt-2 tabular-nums">{k.value}</p>
                </div>
              );
            })}
          </div>

          <div className="glass-panel rounded-2xl p-6 overflow-x-auto">
            <h2 className="text-base font-semibold text-[#063B47] mb-4">Source-Wise Funnel Performance (Live Database)</h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#DCE7EE] text-left text-xs font-semibold text-[#526872]">
                  <th className="py-2 pr-4">Source</th>
                  <th className="py-2 pr-3 text-right">Applications</th>
                  <th className="py-2 pr-3 text-right">Screened</th>
                  <th className="py-2 pr-3 text-right">Shortlisted</th>
                  <th className="py-2 pr-3 text-right">Submissions</th>
                  <th className="py-2 pr-3 text-right">Interviews</th>
                  <th className="py-2 pr-3 text-right">Selected</th>
                  <th className="py-2 text-right">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7F0F5]">
                {analytics.sourceBreakdown.map((row) => (
                  <tr key={row.source}>
                    <td className="py-2.5 pr-4 font-semibold text-[#063B47]">{row.source}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{row.applications}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{row.screened}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{row.shortlisted}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{row.submissions}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{row.interviews}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-[#1D8F59] font-bold tabular-nums">{row.selected}</td>
                    <td className="py-2.5 text-right font-mono text-[#0D6472] font-bold tabular-nums">{row.joined}</td>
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
