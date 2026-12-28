import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  FilePlus2,
  Layers,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  X,
  XCircle,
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
import { ConfirmDialog } from './ConfirmDialog';
import { EmptyState, ErrorState, LoadingSkeleton, StatusLabel } from './StateViews';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from './ToastProvider';
import type {
  AllocationRequest,
  BenchMatchResult,
  ClientAccount,
  ClientRequirement,
  ConsultancyOverview,
} from '../../shared/types.ts';

type ClientRow = ClientAccount & {
  totalRequirements: number;
  openRequirements: number;
  openHeadcountGap: number;
};

interface ClientRequirementsModuleProps {
  portal: 'hr' | 'admin';
  section: 'overview' | 'accounts' | 'requirements' | 'allocations';
}

const formatCurrencyINR = (val: number) => {
  if (val >= 100000) return `₹${(val / 100000).toFixed(1)}L`;
  return `₹${val.toLocaleString('en-IN')}`;
};

const priorityTone = (priority: ClientRequirement['priority']) => {
  if (priority === 'critical') return 'error' as const;
  if (priority === 'high') return 'warning' as const;
  if (priority === 'medium') return 'info' as const;
  return 'muted' as const;
};

const reqStatusTone = (status: ClientRequirement['status']) => {
  if (status === 'fulfilled') return 'success' as const;
  if (status === 'partially_fulfilled') return 'info' as const;
  if (status === 'open') return 'warning' as const;
  return 'muted' as const;
};

export const ClientRequirementsModule: React.FC<ClientRequirementsModuleProps> = ({ portal, section }) => {
  const { apiFetch, user } = useAuth();
  const { navigate } = useRouter();
  const { pipelineRevision } = useRealtime();
  const { notify } = useToast();

  const canManageClients = Boolean(user?.permissions.includes('clients:manage'));
  const canManageRequirements = Boolean(user?.permissions.includes('requirements:manage'));
  const canRequestAllocation = Boolean(user?.permissions.includes('allocations:request'));
  const canApproveAllocation = Boolean(user?.permissions.includes('allocations:approve'));
  const canManageBench = Boolean(user?.permissions.includes('bench:manage'));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [overview, setOverview] = useState<ConsultancyOverview | null>(null);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [requirements, setRequirements] = useState<ClientRequirement[]>([]);
  const [allocations, setAllocations] = useState<AllocationRequest[]>([]);

  // Client creation
  const [showClientForm, setShowClientForm] = useState(false);
  const [clientForm, setClientForm] = useState({
    name: '',
    industry: '',
    region: '',
    accountManager: '',
    contactName: '',
    contactEmail: '',
    status: 'active' as 'active' | 'on_hold' | 'inactive',
  });

  // Requirement creation
  const [showReqForm, setShowReqForm] = useState(false);
  const [reqForm, setReqForm] = useState({
    clientId: '',
    title: '',
    department: 'Platform Engineering',
    location: 'Bengaluru',
    workMode: 'Hybrid' as 'Onsite' | 'Hybrid' | 'Remote',
    requiredSkillsText: 'Python, FastAPI, PostgreSQL',
    preferredSkillsText: 'Docker, AWS',
    minExperienceYears: 4,
    headcountNeeded: 1,
    billingRateMonthly: 350000,
    targetStartDate: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
    priority: 'high' as ClientRequirement['priority'],
    description: '',
  });

  // Internal Bench Matching panel state
  const [matchTargetReq, setMatchTargetReq] = useState<ClientRequirement | null>(null);
  const [matches, setMatches] = useState<BenchMatchResult[]>([]);
  const [matchLoading, setMatchLoading] = useState(false);
  const [includeAllocatedInMatch, setIncludeAllocatedInMatch] = useState(false);
  const [requestingEmp, setRequestingEmp] = useState<BenchMatchResult | null>(null);
  const [allocForm, setAllocForm] = useState({
    allocationPercentRequested: 100,
    proposedStartDate: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    justification: '',
  });

  // Decision / Release modals
  const [decisionTarget, setDecisionTarget] = useState<{
    alloc: AllocationRequest;
    decision: 'approved' | 'rejected';
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [releaseTarget, setReleaseTarget] = useState<AllocationRequest | null>(null);
  const [releaseReason, setReleaseReason] = useState('Engagement milestone completed; returning employee to internal bench.');

  const basePath = portal === 'admin' ? '/admin/clients' : '/hr/clients';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ov, cl, rq, al] = await Promise.all([
        apiFetch<ConsultancyOverview>('/api/consultancy/overview'),
        apiFetch<{ clients: ClientRow[] }>('/api/consultancy/clients'),
        apiFetch<{ requirements: ClientRequirement[] }>('/api/consultancy/requirements'),
        apiFetch<{ allocations: AllocationRequest[] }>('/api/consultancy/allocations'),
      ]);
      setOverview(ov);
      setClients(cl.clients);
      setRequirements(rq.requirements);
      setAllocations(al.allocations);
      setReqForm((prev) => ({
        ...prev,
        clientId: prev.clientId || cl.clients[0]?.id || '',
      }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadData();
  }, [loadData, pipelineRevision]);

  const loadMatches = useCallback(
    async (reqItem: ClientRequirement, includeAll = false) => {
      setMatchTargetReq(reqItem);
      setRequestingEmp(null);
      setMatchLoading(true);
      try {
        const res = await apiFetch<{ matches: BenchMatchResult[] }>(
          `/api/consultancy/requirements/${reqItem.id}/matches?includeAll=${includeAll ? 'true' : 'false'}`
        );
        setMatches(res.matches);
      } catch (err) {
        notify('Unable to load bench matches', 'error', (err as Error).message);
      } finally {
        setMatchLoading(false);
      }
    },
    [apiFetch, notify]
  );

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/consultancy/clients', {
        method: 'POST',
        body: JSON.stringify(clientForm),
      });
      notify('Client account created', 'success', clientForm.name);
      setShowClientForm(false);
      setClientForm({
        name: '',
        industry: '',
        region: '',
        accountManager: '',
        contactName: '',
        contactEmail: '',
        status: 'active',
      });
      loadData();
    } catch (err) {
      notify('Failed to create client', 'error', (err as Error).message);
    }
  };

  const handleCycleClientStatus = async (c: ClientRow) => {
    const next = c.status === 'active' ? 'on_hold' : 'active';
    try {
      await apiFetch(`/api/consultancy/clients/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      notify(`Client marked ${next.replace('_', ' ')}`, 'success', c.name);
      loadData();
    } catch (err) {
      notify('Unable to update client status', 'error', (err as Error).message);
    }
  };

  const handleCreateRequirement = async (e: React.FormEvent) => {
    e.preventDefault();
    const requiredSkills = reqForm.requiredSkillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const preferredSkills = reqForm.preferredSkillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const res = await apiFetch<{ requirement: ClientRequirement; suggestedMatches: BenchMatchResult[] }>(
        '/api/consultancy/requirements',
        {
          method: 'POST',
          body: JSON.stringify({
            clientId: reqForm.clientId,
            title: reqForm.title,
            department: reqForm.department,
            location: reqForm.location,
            workMode: reqForm.workMode,
            requiredSkills,
            preferredSkills,
            minExperienceYears: Number(reqForm.minExperienceYears),
            headcountNeeded: Number(reqForm.headcountNeeded),
            billingRateMonthly: Number(reqForm.billingRateMonthly),
            targetStartDate: reqForm.targetStartDate,
            priority: reqForm.priority,
            description: reqForm.description,
          }),
        }
      );
      notify(
        'Client requirement created',
        'success',
        `${res.requirement.code} · ${res.suggestedMatches.length} internal bench match(es) identified.`
      );
      setShowReqForm(false);
      setReqForm((prev) => ({ ...prev, title: '', description: '' }));
      await loadData();
      setMatchTargetReq(res.requirement);
      setMatches(res.suggestedMatches);
    } catch (err) {
      notify('Failed to create requirement', 'error', (err as Error).message);
    }
  };

  const handleSubmitAllocationRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchTargetReq || !requestingEmp) return;
    try {
      await apiFetch('/api/consultancy/allocations', {
        method: 'POST',
        body: JSON.stringify({
          requirementId: matchTargetReq.id,
          employeeId: requestingEmp.employeeId,
          allocationPercentRequested: Number(allocForm.allocationPercentRequested),
          proposedStartDate: allocForm.proposedStartDate,
          justification: allocForm.justification,
        }),
      });
      notify(
        'Allocation request submitted',
        'success',
        `${requestingEmp.name} submitted for Admin approval on ${matchTargetReq.code}.`
      );
      setRequestingEmp(null);
      setAllocForm({
        allocationPercentRequested: 100,
        proposedStartDate: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
        justification: '',
      });
      loadData();
    } catch (err) {
      notify('Unable to submit allocation request', 'error', (err as Error).message);
    }
  };

  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    try {
      await apiFetch(`/api/consultancy/allocations/${decisionTarget.alloc.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision: decisionTarget.decision,
          reason: decisionReason.trim(),
        }),
      });
      notify(
        `Allocation ${decisionTarget.decision}`,
        'success',
        `${decisionTarget.alloc.employeeName} · ${decisionTarget.alloc.requirementCode}`
      );
      setDecisionTarget(null);
      setDecisionReason('');
      loadData();
    } catch (err) {
      notify('Decision failed', 'error', (err as Error).message);
    }
  };

  const handleConfirmRelease = async () => {
    if (!releaseTarget) return;
    try {
      await apiFetch(`/api/consultancy/allocations/${releaseTarget.id}/release`, {
        method: 'POST',
        body: JSON.stringify({ reason: releaseReason.trim() || 'Rolled off to internal bench.' }),
      });
      notify('Employee rolled off to bench', 'success', `${releaseTarget.employeeName} is back in the bench inventory.`);
      setReleaseTarget(null);
      loadData();
    } catch (err) {
      notify('Release failed', 'error', (err as Error).message);
    }
  };

  const pendingAllocations = useMemo(
    () => allocations.filter((a) => a.status === 'pending_approval'),
    [allocations]
  );

  const clientCols: ColumnDef<ClientRow>[] = [
    {
      key: 'name',
      header: 'Client Account',
      sortable: true,
      sortValue: (c) => c.name,
      render: (c) => (
        <div>
          <p className="font-semibold text-[#063B47]">{c.name}</p>
          <p className="text-xs text-[#526872] font-mono">{c.code} · {c.industry}</p>
        </div>
      ),
    },
    { key: 'region', header: 'Region', render: (c) => <span className="text-sm text-[#364F59]">{c.region}</span> },
    {
      key: 'contact',
      header: 'Account Contact',
      render: (c) => (
        <div>
          <p className="text-sm text-[#063B47]">{c.contactName}</p>
          <p className="text-xs text-[#526872]">{c.contactEmail}</p>
        </div>
      ),
    },
    { key: 'am', header: 'Account Manager', render: (c) => <span className="text-sm text-[#526872]">{c.accountManager}</span> },
    {
      key: 'reqs',
      header: 'Open Reqs / Gap',
      align: 'right',
      render: (c) => (
        <span className="font-mono text-xs text-[#063B47] tabular-nums">
          {c.openRequirements} open ({c.openHeadcountGap} HC)
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (c) => (
        <StatusLabel
          status={c.status.replace('_', ' ')}
          tone={c.status === 'active' ? 'success' : c.status === 'on_hold' ? 'warning' : 'muted'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) =>
        canManageClients ? (
          <button
            type="button"
            onClick={() => handleCycleClientStatus(c)}
            className="text-xs font-medium text-[#0D6472] hover:underline whitespace-nowrap"
          >
            {c.status === 'active' ? 'Put On Hold' : 'Activate'}
          </button>
        ) : (
          <span className="text-xs text-[#526872]">View only</span>
        ),
    },
  ];

  const reqCols: ColumnDef<ClientRequirement>[] = [
    {
      key: 'title',
      header: 'Requirement',
      sortable: true,
      sortValue: (r) => r.title,
      render: (r) => (
        <div>
          <p className="font-semibold text-[#063B47]">{r.title}</p>
          <p className="text-xs text-[#526872] font-mono">{r.code} · {r.clientName}</p>
        </div>
      ),
    },
    {
      key: 'skills',
      header: 'Required Skills',
      render: (r) => (
        <div className="flex flex-wrap gap-1 max-w-[230px]">
          {r.requiredSkills.slice(0, 4).map((s) => (
            <span key={s} className="px-2 py-0.5 rounded bg-[#E7F3F8] text-[#063B47] text-[11px] font-medium">
              {s}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'progress',
      header: 'Fulfilment',
      align: 'right',
      render: (r) => {
        const pct = Math.min(100, Math.round((r.fulfilledCount / Math.max(1, r.headcountNeeded)) * 100));
        return (
          <div className="w-24 mx-auto">
            <div className="flex justify-between text-[11px] font-mono text-[#063B47] mb-1 tabular-nums">
              <span>{r.fulfilledCount}/{r.headcountNeeded}</span>
              <span>{pct}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-[#DCE7EE] overflow-hidden">
              <div className="h-full bg-[#2BB673]" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      },
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (r) => <StatusLabel status={r.priority} tone={priorityTone(r.priority)} />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusLabel status={r.status.replace('_', ' ')} tone={reqStatusTone(r.status)} />,
    },
    {
      key: 'billing',
      header: 'Monthly Rate',
      align: 'right',
      render: (r) => <span className="font-mono text-xs text-[#063B47] tabular-nums">{formatCurrencyINR(r.billingRateMonthly)}</span>,
    },
    {
      key: 'actions',
      header: 'Bench Match',
      align: 'right',
      render: (r) => (
        <button
          type="button"
          onClick={() => void loadMatches(r, includeAllocatedInMatch)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-medium transition-colors whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#F0C43C]" />
          Match Bench
        </button>
      ),
    },
  ];

  const allocCols: ColumnDef<AllocationRequest>[] = [
    {
      key: 'emp',
      header: 'Internal Employee',
      render: (a) => (
        <div>
          <p className="font-semibold text-[#063B47]">{a.employeeName}</p>
          <p className="text-xs text-[#526872] font-mono">{a.employeeCode} · {a.allocationPercentRequested}% allocation</p>
        </div>
      ),
    },
    {
      key: 'req',
      header: 'Client Requirement',
      render: (a) => (
        <div>
          <p className="text-sm font-medium text-[#063B47]">{a.requirementTitle}</p>
          <p className="text-xs text-[#526872] font-mono">{a.requirementCode} · {a.clientName}</p>
        </div>
      ),
    },
    {
      key: 'score',
      header: 'Skill Match',
      align: 'right',
      render: (a) => (
        <span className={`font-mono text-xs font-bold tabular-nums ${a.matchScore >= 80 ? 'text-[#1D8F59]' : 'text-[#0095D9]'}`}>
          {a.matchScore}%
        </span>
      ),
    },
    {
      key: 'requestedBy',
      header: 'Requested By',
      render: (a) => (
        <div>
          <p className="text-xs font-medium text-[#063B47]">{a.requestedByName}</p>
          <p className="text-[11px] text-[#526872] font-mono">Start: {a.proposedStartDate}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (a) => (
        <StatusLabel
          status={a.status.replace('_', ' ')}
          tone={
            a.status === 'approved'
              ? 'success'
              : a.status === 'pending_approval'
              ? 'warning'
              : a.status === 'rejected'
              ? 'error'
              : 'muted'
          }
        />
      ),
    },
    {
      key: 'actions',
      header: 'Governance Action',
      align: 'right',
      render: (a) => {
        if (a.status === 'pending_approval' && canApproveAllocation) {
          const isSelf = a.requestedByUserId === user?.id;
          return isSelf ? (
            <span className="text-[11px] text-[#526872]">No self-approval</span>
          ) : (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setDecisionTarget({ alloc: a, decision: 'approved' });
                  setDecisionReason('Skills and capacity verified against client SLA.');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2BB673] hover:bg-[#1D8F59] text-white text-xs font-medium"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Approve
              </button>
              <button
                type="button"
                onClick={() => {
                  setDecisionTarget({ alloc: a, decision: 'rejected' });
                  setDecisionReason('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E02D30]/10 hover:bg-[#E02D30]/20 text-[#E02D30] text-xs font-medium"
              >
                <XCircle className="w-3.5 h-3.5" /> Reject
              </button>
            </div>
          );
        }
        if (a.status === 'approved' && canManageBench) {
          return (
            <button
              type="button"
              onClick={() => setReleaseTarget(a)}
              className="text-xs font-medium text-[#0D6472] hover:underline whitespace-nowrap"
            >
              Roll Off to Bench
            </button>
          );
        }
        return <span className="text-xs text-[#526872]">{a.approvedByName ? `By ${a.approvedByName}` : '—'}</span>;
      },
    },
  ];

  if (loading) return <LoadingSkeleton />;
  if (error || !overview) return <ErrorState message={error || 'Unable to load consultancy data.'} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      {/* Subtle module switcher header matching existing NISI tone */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: 'overview', label: 'Overview', to: basePath },
            { key: 'accounts', label: 'Client Accounts', to: `${basePath}/accounts` },
            { key: 'requirements', label: 'Requirements & Matching', to: `${basePath}/requirements` },
            { key: 'allocations', label: `Allocation Requests (${pendingAllocations.length})`, to: `${basePath}/allocations` },
          ].map((tab) => {
            const active = section === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => navigate(tab.to)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#063B47] text-white shadow-sm'
                    : 'bg-white border border-[#DCE7EE] text-[#526872] hover:text-[#063B47]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-[#0D6472] bg-[#E7F3F8] border border-[#DCE7EE] px-2.5 py-1 rounded-lg">
            Internal Bench Connected
          </span>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-[#DCE7EE] text-[#526872] hover:text-[#063B47]"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* SECTION: OVERVIEW */}
      {section === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Active Clients', value: overview.kpis.activeClients, icon: Building2, color: 'text-[#0D6472]' },
              { label: 'Open Requirements', value: overview.kpis.openRequirements, icon: Layers, color: 'text-[#0095D9]' },
              { label: 'Headcount Gap', value: overview.kpis.headcountGap, icon: Users, color: 'text-[#E02D30]', sub: `${overview.kpis.totalHeadcountFulfilled}/${overview.kpis.totalHeadcountNeeded} fulfilled` },
              { label: 'Pending Approvals', value: overview.kpis.pendingAllocationRequests, icon: Clock, color: 'text-[#C28F05]', sub: `Open value: ${formatCurrencyINR(overview.kpis.monthlyOpenDemandValue)}/mo` },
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

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 glass-panel rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-semibold text-[#063B47]">Client Demand vs Fulfilment</h2>
                  <p className="text-xs text-[#526872]">Open headcount mapped against approved internal allocations</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`${basePath}/requirements`)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D6472] hover:underline"
                >
                  Open matcher <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="h-[270px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.demandByClient} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                    <XAxis dataKey="clientName" tick={{ fontSize: 11, fill: '#526872' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#526872' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="fulfilled" name="Fulfilled" fill="#2BB673" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="openGap" name="Open Gap" fill="#0095D9" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#063B47]">Governance & Quick Actions</h2>
                <p className="text-xs text-[#526872] mt-1">
                  Segregation of duties ensures HR submits internal bench matches while an authorised Admin approves deployment.
                </p>
                <div className="mt-4 space-y-2.5">
                  <div className="p-3 rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] flex items-center justify-between">
                    <span className="text-xs text-[#526872]">Available Internal Bench</span>
                    <span className="font-mono text-sm font-bold text-[#1D8F59]">{overview.kpis.availableEmployees}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] flex items-center justify-between">
                    <span className="text-xs text-[#526872]">Notice / Roll-off Soon</span>
                    <span className="font-mono text-sm font-bold text-[#0095D9]">{overview.kpis.noticeRolloffEmployees}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] flex items-center justify-between">
                    <span className="text-xs text-[#526872]">Avg Bench Utilization</span>
                    <span className="font-mono text-sm font-bold text-[#063B47]">{overview.kpis.utilizationRate}%</span>
                  </div>
                </div>
              </div>
              <div className="mt-5 grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => navigate(`${basePath}/allocations`)}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-semibold transition-colors"
                >
                  <ShieldCheck className="w-4 h-4 text-[#F0C43C]" />
                  Review {pendingAllocations.length} Pending Allocation(s)
                </button>
                <button
                  type="button"
                  onClick={() => navigate(portal === 'admin' ? '/admin/bench' : '/hr/bench')}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-white border border-[#DCE7EE] text-[#063B47] hover:bg-[#F3F8FB] text-xs font-semibold transition-colors"
                >
                  <UserCheck className="w-4 h-4 text-[#0D6472]" />
                  Open Bench Management
                </button>
              </div>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-6">
            <h2 className="text-base font-semibold text-[#063B47] mb-3">Pending Allocation Approvals</h2>
            {pendingAllocations.length === 0 ? (
              <EmptyState title="No pending requests" description="All internal bench allocation requests have been processed." />
            ) : (
              <DataTable rows={pendingAllocations} columns={allocCols} />
            )}
          </div>
        </div>
      )}

      {/* SECTION: CLIENT ACCOUNTS */}
      {section === 'accounts' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#063B47]">Enterprise Client Accounts</h2>
              <p className="text-xs text-[#526872]">Manage active consultancy accounts and track open staffing demand per client.</p>
            </div>
            {canManageClients && (
              <button
                type="button"
                onClick={() => setShowClientForm((v) => !v)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-semibold transition-colors"
              >
                <FilePlus2 className="w-4 h-4" />
                {showClientForm ? 'Close Form' : 'Add Client Account'}
              </button>
            )}
          </div>

          {showClientForm && canManageClients && (
            <form onSubmit={handleCreateClient} className="glass-panel rounded-2xl p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Client Name *</label>
                <input required value={clientForm.name} onChange={(e) => setClientForm({ ...clientForm, name: e.target.value })} placeholder="e.g. Orion Digital Bank" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Industry *</label>
                <input required value={clientForm.industry} onChange={(e) => setClientForm({ ...clientForm, industry: e.target.value })} placeholder="FinTech / Retail / Healthcare" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Region *</label>
                <input required value={clientForm.region} onChange={(e) => setClientForm({ ...clientForm, region: e.target.value })} placeholder="Bengaluru / Remote" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Account Manager *</label>
                <input required value={clientForm.accountManager} onChange={(e) => setClientForm({ ...clientForm, accountManager: e.target.value })} placeholder="Full name" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Primary Contact Name *</label>
                <input required value={clientForm.contactName} onChange={(e) => setClientForm({ ...clientForm, contactName: e.target.value })} placeholder="Client stakeholder" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Primary Contact Email *</label>
                <input required type="email" value={clientForm.contactEmail} onChange={(e) => setClientForm({ ...clientForm, contactEmail: e.target.value })} placeholder="name@client.com" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div className="md:col-span-3 flex justify-end gap-2">
                <button type="button" onClick={() => setShowClientForm(false)} className="px-4 py-2 rounded-lg text-xs font-semibold border border-[#DCE7EE] text-[#526872]">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#063B47] text-white">Create Client</button>
              </div>
            </form>
          )}

          <div className="glass-panel rounded-2xl p-6">
            <DataTable rows={clients} columns={clientCols} />
          </div>
        </div>
      )}

      {/* SECTION: REQUIREMENTS & MATCHING */}
      {section === 'requirements' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#063B47]">Client Requirements & Internal Bench Matching</h2>
              <p className="text-xs text-[#526872]">
                Matches strictly against <strong className="text-[#063B47]">internal bench employees</strong> — external recruitment candidates are excluded.
              </p>
            </div>
            {canManageRequirements && (
              <button
                type="button"
                onClick={() => setShowReqForm((v) => !v)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-semibold transition-colors"
              >
                <FilePlus2 className="w-4 h-4" />
                {showReqForm ? 'Close Form' : 'New Client Requirement'}
              </button>
            )}
          </div>

          {showReqForm && canManageRequirements && (
            <form onSubmit={handleCreateRequirement} className="glass-panel rounded-2xl p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Client Account *</label>
                <select required value={reqForm.clientId} onChange={(e) => setReqForm({ ...reqForm, clientId: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white">
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Requirement Title *</label>
                <input required value={reqForm.title} onChange={(e) => setReqForm({ ...reqForm, title: e.target.value })} placeholder="e.g. Python Microservices & Kubernetes Engineer" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Department</label>
                <input required value={reqForm.department} onChange={(e) => setReqForm({ ...reqForm, department: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Location</label>
                <input required value={reqForm.location} onChange={(e) => setReqForm({ ...reqForm, location: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Work Mode</label>
                <select value={reqForm.workMode} onChange={(e) => setReqForm({ ...reqForm, workMode: e.target.value as 'Onsite' | 'Hybrid' | 'Remote' })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white">
                  <option value="Hybrid">Hybrid</option>
                  <option value="Remote">Remote</option>
                  <option value="Onsite">Onsite</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Required Skills (comma-separated) *</label>
                <input required value={reqForm.requiredSkillsText} onChange={(e) => setReqForm({ ...reqForm, requiredSkillsText: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Preferred Skills</label>
                <input value={reqForm.preferredSkillsText} onChange={(e) => setReqForm({ ...reqForm, preferredSkillsText: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Min Experience (yrs)</label>
                <input type="number" min={0} max={30} step={0.5} value={reqForm.minExperienceYears} onChange={(e) => setReqForm({ ...reqForm, minExperienceYears: Number(e.target.value) })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white font-mono" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Headcount Needed</label>
                <input type="number" min={1} max={50} value={reqForm.headcountNeeded} onChange={(e) => setReqForm({ ...reqForm, headcountNeeded: Number(e.target.value) })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white font-mono" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Monthly Billing Rate (INR)</label>
                <input type="number" min={0} step={10000} value={reqForm.billingRateMonthly} onChange={(e) => setReqForm({ ...reqForm, billingRateMonthly: Number(e.target.value) })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white font-mono" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Target Start Date</label>
                <input type="date" value={reqForm.targetStartDate} onChange={(e) => setReqForm({ ...reqForm, targetStartDate: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white font-mono" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Priority</label>
                <select value={reqForm.priority} onChange={(e) => setReqForm({ ...reqForm, priority: e.target.value as ClientRequirement['priority'] })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white">
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Scope / Description</label>
                <textarea rows={2} value={reqForm.description} onChange={(e) => setReqForm({ ...reqForm, description: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div className="md:col-span-3 flex justify-end gap-2">
                <button type="button" onClick={() => setShowReqForm(false)} className="px-4 py-2 rounded-lg text-xs font-semibold border border-[#DCE7EE] text-[#526872]">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#063B47] text-white">Create &amp; Match Internal Bench</button>
              </div>
            </form>
          )}

          <div className="glass-panel rounded-2xl p-6">
            <DataTable rows={requirements} columns={reqCols} />
          </div>

          {/* Internal Bench Matching Panel */}
          {matchTargetReq && (
            <div className="glass-panel rounded-2xl p-6 border-l-4 border-l-[#0D6472] space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#0D6472]">
                    Internal Bench Match Suggestions · External Candidates Excluded
                  </p>
                  <h3 className="text-lg font-bold text-[#063B47] mt-0.5">
                    {matchTargetReq.code} — {matchTargetReq.title} ({matchTargetReq.clientName})
                  </h3>
                  <p className="text-xs text-[#526872] mt-1">
                    Required: {matchTargetReq.requiredSkills.join(', ')} · Min {matchTargetReq.minExperienceYears}+ yrs · {matchTargetReq.location} ({matchTargetReq.workMode})
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#526872] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeAllocatedInMatch}
                      onChange={(e) => {
                        setIncludeAllocatedInMatch(e.target.checked);
                        void loadMatches(matchTargetReq, e.target.checked);
                      }}
                    />
                    Include 100% allocated
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMatchTargetReq(null);
                      setRequestingEmp(null);
                    }}
                    className="p-1.5 rounded-lg hover:bg-[#F3F8FB] text-[#526872]"
                    aria-label="Close matching panel"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {matchLoading ? (
                <LoadingSkeleton />
              ) : matches.length === 0 ? (
                <EmptyState title="No available bench matches" description="Try enabling 'Include 100% allocated' or add internal employees in Bench Management." />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {matches.map((m) => (
                    <div key={m.employeeId} className="rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] p-4 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-[#063B47]">{m.name}</p>
                            <p className="text-xs text-[#526872]">{m.title} · <span className="font-mono">{m.employeeCode}</span></p>
                          </div>
                          <div className="text-right">
                            <p className={`font-mono text-lg font-bold tabular-nums ${m.matchScore >= 80 ? 'text-[#1D8F59]' : m.matchScore >= 60 ? 'text-[#0095D9]' : 'text-[#526872]'}`}>
                              {m.matchScore}%
                            </p>
                            <p className="text-[10px] uppercase font-bold text-[#526872]">{m.recommendation.replace('_', ' ')}</p>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5 mt-3">
                          <StatusLabel
                            status={`${m.availableCapacityPercent}% free`}
                            tone={m.availableCapacityPercent === 100 ? 'success' : m.availableCapacityPercent > 0 ? 'info' : 'muted'}
                          />
                          <StatusLabel
                            status={m.benchStatus.replace('_', ' ')}
                            tone={m.benchStatus === 'available' ? 'success' : m.benchStatus === 'notice_rolloff' ? 'info' : 'warning'}
                          />
                          {m.benchAgingDays > 0 && (
                            <span className="px-2 py-0.5 rounded bg-white border border-[#DCE7EE] text-[11px] font-mono text-[#526872]">
                              Aging: {m.benchAgingDays}d
                            </span>
                          )}
                        </div>

                        <div className="mt-3 text-xs space-y-1">
                          <p className="text-[#1D8F59]">
                            <strong>Matched:</strong> {m.matchedRequiredSkills.length > 0 ? m.matchedRequiredSkills.join(', ') : 'None'}
                          </p>
                          {m.missingRequiredSkills.length > 0 && (
                            <p className="text-[#E02D30]">
                              <strong>Gap:</strong> {m.missingRequiredSkills.join(', ')}
                            </p>
                          )}
                        </div>

                        <ul className="mt-2 space-y-0.5 text-[11px] text-[#526872]">
                          {m.reasons.map((reason, idx) => (
                            <li key={idx}>• {reason}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[#DCE7EE]">
                        <span className="text-[11px] text-[#526872]">
                          {m.location} · {m.workMode} · {m.totalExperienceYears} yrs
                        </span>
                        {canRequestAllocation && m.availableCapacityPercent > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setRequestingEmp(m);
                              setAllocForm({
                                allocationPercentRequested: Math.min(100, m.availableCapacityPercent),
                                proposedStartDate: matchTargetReq.targetStartDate,
                                justification: `Recommended ${m.matchScore}% internal bench match covering ${m.matchedRequiredSkills.join(', ')}.`,
                              });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-semibold transition-colors"
                          >
                            Request Allocation
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#526872]">
                            {m.availableCapacityPercent === 0 ? 'Fully allocated' : 'Read only'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {requestingEmp && (
                <form onSubmit={handleSubmitAllocationRequest} className="rounded-xl bg-white border-2 border-[#0D6472] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-[#063B47]">
                      Submit Allocation Request: {requestingEmp.name} → {matchTargetReq.code}
                    </h4>
                    <button type="button" onClick={() => setRequestingEmp(null)} className="text-xs text-[#526872] hover:text-[#063B47]">Cancel</button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#063B47] mb-1">Allocation % (max {requestingEmp.availableCapacityPercent}%)</label>
                      <input
                        type="number"
                        min={10}
                        max={requestingEmp.availableCapacityPercent}
                        step={10}
                        value={allocForm.allocationPercentRequested}
                        onChange={(e) => setAllocForm({ ...allocForm, allocationPercentRequested: Number(e.target.value) })}
                        className="w-full rounded-lg border border-[#DCE7EE] px-3 py-1.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#063B47] mb-1">Proposed Start Date</label>
                      <input
                        type="date"
                        required
                        value={allocForm.proposedStartDate}
                        onChange={(e) => setAllocForm({ ...allocForm, proposedStartDate: e.target.value })}
                        className="w-full rounded-lg border border-[#DCE7EE] px-3 py-1.5 text-sm font-mono"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-xs font-semibold text-[#063B47] mb-1">Justification for Admin Approval *</label>
                      <input
                        required
                        value={allocForm.justification}
                        onChange={(e) => setAllocForm({ ...allocForm, justification: e.target.value })}
                        className="w-full rounded-lg border border-[#DCE7EE] px-3 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="submit" className="px-4 py-2 rounded-lg bg-[#2BB673] hover:bg-[#1D8F59] text-white text-xs font-semibold">
                      Submit for Approval
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* SECTION: ALLOCATION REQUESTS */}
      {section === 'allocations' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-base font-semibold text-[#063B47]">Resource Allocation Governance</h2>
            <p className="text-xs text-[#526872]">
              Approving an allocation atomically updates the employee&rsquo;s bench status, allocation %, and the client requirement&rsquo;s fulfilment progress.
            </p>
          </div>
          <div className="glass-panel rounded-2xl p-6">
            <DataTable rows={allocations} columns={allocCols} />
          </div>
        </div>
      )}

      {/* Decision Modal */}
      {decisionTarget && (
        <div className="fixed inset-0 z-50 bg-[#063B47]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleDecisionSubmit} className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-[#DCE7EE] p-6 space-y-4">
            <h3 className="text-base font-bold text-[#063B47]">
              {decisionTarget.decision === 'approved' ? 'Approve Allocation Request' : 'Reject Allocation Request'}
            </h3>
            <p className="text-xs text-[#526872]">
              <strong>{decisionTarget.alloc.employeeName}</strong> ({decisionTarget.alloc.allocationPercentRequested}%) →{' '}
              <strong>{decisionTarget.alloc.requirementCode}</strong> ({decisionTarget.alloc.clientName})
            </p>
            <div>
              <label className="block text-xs font-semibold text-[#063B47] mb-1">Governance Decision Reason *</label>
              <textarea
                required
                rows={3}
                value={decisionReason}
                onChange={(e) => setDecisionReason(e.target.value)}
                placeholder="Document why this allocation is approved or rejected..."
                className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDecisionTarget(null)} className="px-4 py-2 rounded-lg text-xs font-semibold border border-[#DCE7EE] text-[#526872]">
                Cancel
              </button>
              <button
                type="submit"
                className={`px-4 py-2 rounded-lg text-xs font-semibold text-white ${
                  decisionTarget.decision === 'approved' ? 'bg-[#2BB673] hover:bg-[#1D8F59]' : 'bg-[#E02D30] hover:bg-[#B82023]'
                }`}
              >
                Confirm {decisionTarget.decision === 'approved' ? 'Approval' : 'Rejection'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Roll-Off Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(releaseTarget)}
        title="Roll employee off back to bench?"
        description={`This will release ${releaseTarget?.employeeName} from ${releaseTarget?.requirementCode} (${releaseTarget?.clientName}) and update requirement fulfilment progress.`}
        confirmLabel="Roll Off Employee"
        onConfirm={() => void handleConfirmRelease()}
        onCancel={() => setReleaseTarget(null)}
      />
    </div>
  );
};
