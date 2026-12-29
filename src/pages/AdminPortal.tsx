import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bot,
  Briefcase,
  Building2,
  CheckCircle2,
  Cpu,
  KeyRound,
  Layers,
  LayoutDashboard,
  Plug,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Globe2,
  TrendingUp,
  Workflow,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { PortalShell, type NavItem } from '../components/PortalShell';
import { DataTable, type ColumnDef } from '../components/DataTable';
import { ErrorState, LoadingSkeleton, PermissionDeniedState, StatusLabel } from '../components/StateViews';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ClientRequirementsModule } from '../components/ClientRequirementsModule';
import { BenchManagementModule } from '../components/BenchManagementModule';
import { CandidateAcquisitionModule } from '../components/CandidateAcquisitionModule';
import { GlobalEligibilityModule } from '../components/GlobalEligibilityModule';
import { VendorManagementModule } from '../components/VendorManagementModule';
import { WorkforceIntelligenceModule } from '../components/WorkforceIntelligenceModule';
import { AgentOrchestrationCenter } from '../components/AgentOrchestrationCenter';
import { HrInterviewIntelligenceCenter } from '../components/HrInterviewIntelligenceCenter';
import { MultiInterviewerScorecardModule } from '../components/MultiInterviewerScorecardModule';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../components/ToastProvider';
import type {
  AdminProvisioningRequest,
  Agent,
  AtsConnectorConfig,
  AuditEvent,
  Department,
  LoginHistoryEntry,
  Organisation,
  PublicUser,
  Role,
  SecurityAlert,
} from '../../shared/types.ts';

const ADMIN_NAV: NavItem[] = [
  { label: 'Command Center', path: '/admin', icon: LayoutDashboard, section: 'Administration' },
  { label: 'Organisation', path: '/admin/organisation', icon: Building2, section: 'Administration' },
  { label: 'HR Accounts', path: '/admin/hr-accounts', icon: UserPlus, section: 'Administration' },
  { label: 'Users & Roles', path: '/admin/users-roles', icon: Users, section: 'Administration' },
  { label: 'Admin Provisioning', path: '/admin/admin-provisioning', icon: KeyRound, section: 'Administration' },
  { label: 'Policies', path: '/admin/policies', icon: Sliders, section: 'Administration' },
  { label: 'ATS Integrations', path: '/admin/integrations', icon: Plug, section: 'Administration' },
  { label: 'Interview Intelligence', path: '/admin/interview-intelligence', icon: Video, section: 'AI & Intelligence' },
  { label: 'Panel Scorecards', path: '/admin/scorecards', icon: UserCheck, section: 'AI & Intelligence' },
  { label: 'AI Agent Policy', path: '/admin/ai-agents', icon: Bot, section: 'AI & Intelligence' },
  { label: 'AI Orchestrator (16)', path: '/admin/orchestrator', icon: Workflow, section: 'AI & Intelligence' },
  { label: 'Workforce Intelligence', path: '/admin/workforce', icon: TrendingUp, section: 'AI & Intelligence' },
  { label: 'Platform Analytics', path: '/admin/analytics', icon: BarChart3, section: 'AI & Intelligence' },
  {
    label: 'Client Requirements',
    path: '/admin/clients',
    icon: Building2,
    section: 'Staffing & Governance',
    children: [
      { label: 'Overview', path: '/admin/clients', icon: LayoutDashboard },
      { label: 'Client Accounts', path: '/admin/clients/accounts', icon: Building2 },
      { label: 'Requirements & Match', path: '/admin/clients/requirements', icon: Layers },
      { label: 'Allocation Approvals', path: '/admin/clients/allocations', icon: UserCheck },
    ],
  },
  {
    label: 'Bench Management',
    path: '/admin/bench',
    icon: Users,
    section: 'Staffing & Governance',
    children: [
      { label: 'Overview', path: '/admin/bench', icon: LayoutDashboard },
      { label: 'Bench Employees', path: '/admin/bench/employees', icon: Users },
      { label: 'Skill Inventory', path: '/admin/bench/skills', icon: Cpu },
      { label: 'Utilization & Aging', path: '/admin/bench/utilization', icon: BarChart3 },
    ],
  },
  {
    label: 'Acquisition Governance',
    path: '/admin/acquisition',
    icon: Send,
    section: 'Staffing & Governance',
    children: [
      { label: 'Acquisition Analytics', path: '/admin/acquisition', icon: LayoutDashboard },
      { label: 'Source Performance', path: '/admin/acquisition/analytics', icon: BarChart3 },
      { label: 'Referral Analytics', path: '/admin/acquisition/referrals', icon: UserPlus },
      { label: 'Submission Oversight', path: '/admin/acquisition/submissions', icon: Send },
      { label: 'Employee Conversions', path: '/admin/acquisition/conversions', icon: UserCheck },
    ],
  },
  { label: 'Vendor Management', path: '/admin/vendors', icon: Briefcase, section: 'Staffing & Governance' },
  {
    label: 'Global Eligibility',
    path: '/admin/eligibility',
    icon: Globe2,
    section: 'Security & Compliance',
    children: [
      { label: 'Visa & Work Auth', path: '/admin/eligibility', icon: ShieldCheck },
      { label: 'DOB & Client Policies', path: '/admin/eligibility/policies', icon: Sliders },
      { label: 'AI Doc Extractor', path: '/admin/eligibility/extractor', icon: Bot },
      { label: 'Access Audit Logs', path: '/admin/eligibility/audit', icon: ShieldAlert },
    ],
  },
  { label: 'Security & Audit', path: '/admin/security', icon: ShieldAlert, section: 'Security & Compliance' },
];

export const AdminPortal: React.FC = () => {
  const { path, navigate } = useRouter();
  const { apiFetch, hasPortal, user } = useAuth();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dash, setDash] = useState<{
    organisation: Organisation;
    kpis: Record<string, number>;
    agents: Agent[];
    securityAlerts: SecurityAlert[];
    recentAuditEvents: AuditEvent[];
    performanceSeries: { month: string; applications: number; shortlisted: number; hires: number }[];
  } | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [provRequests, setProvRequests] = useState<AdminProvisioningRequest[]>([]);
  const [connectors, setConnectors] = useState<AtsConnectorConfig[]>([]);
  const [secData, setSecData] = useState<{
    alerts: SecurityAlert[];
    loginHistory: LoginHistoryEntry[];
    auditEvents: AuditEvent[];
    activeSessions: { userId: string; portal: string; ipAddress: string; expiresAt: string }[];
  } | null>(null);

  // Forms
  const [hrForm, setHrForm] = useState({ name: '', email: '', title: 'Technical Recruiter', department: 'People & Talent', roleId: 'role_recruiter', tempPassword: '' });
  const [provForm, setProvForm] = useState({ flowType: 'controlled_provisioning' as 'controlled_provisioning' | 'direct_invite', targetName: '', targetEmail: '', targetTitle: 'Platform Administrator', reason: '' });
  const [deptForm, setDeptForm] = useState({ name: '', headName: '', headCount: 15, budgetBand: '₹15L–₹30L' });
  const [confirmDeactivate, setConfirmDeactivate] = useState<PublicUser | null>(null);
  const [perfRange, setPerfRange] = useState<'3m' | '6m'>('6m');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [d, o, u, p, i, s] = await Promise.all([
        apiFetch<typeof dash>('/api/admin/dashboard'),
        apiFetch<{ organisation: Organisation; departments: Department[] }>('/api/admin/organisation'),
        apiFetch<{ users: PublicUser[]; roles: Role[] }>('/api/admin/users'),
        apiFetch<{ requests: AdminProvisioningRequest[] }>('/api/admin/provisioning'),
        apiFetch<{ connectors: AtsConnectorConfig[] }>('/api/admin/integrations'),
        apiFetch<typeof secData>('/api/admin/security'),
      ]);
      setDash(d);
      setDepartments(o.departments);
      setUsers(u.users);
      setRoles(u.roles);
      setProvRequests(p.requests);
      setConnectors(i.connectors);
      setSecData(s);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (hasPortal('admin')) loadAll();
  }, [hasPortal, loadAll]);

  if (!hasPortal('admin')) {
    return (
      <PermissionDeniedState
        message="This area is strictly restricted to authorised Admin Portal accounts."
        action={
          <button
            type="button"
            onClick={() => navigate('/login/admin')}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-[#0D6472] text-white"
          >
            Go to Admin Sign In
          </button>
        }
      />
    );
  }

  const handleCreateHr = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/hr-accounts', { method: 'POST', body: JSON.stringify(hrForm) });
      notify('HR account created', 'success', hrForm.email);
      setHrForm({ name: '', email: '', title: 'Technical Recruiter', department: 'People & Talent', roleId: 'role_recruiter', tempPassword: '' });
      loadAll();
    } catch (err) {
      notify('Unable to create HR account', 'error', (err as Error).message);
    }
  };

  const handleToggleUserStatus = async (u: PublicUser) => {
    const next = u.status === 'active' ? 'inactive' : 'active';
    try {
      await apiFetch(`/api/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
      notify(`User marked ${next}`, 'success', u.email);
      setConfirmDeactivate(null);
      loadAll();
    } catch (err) {
      notify('Update failed', 'error', (err as Error).message);
    }
  };

  const handleCreateProvisioning = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/provisioning', { method: 'POST', body: JSON.stringify(provForm) });
      notify(
        provForm.flowType === 'direct_invite' ? 'Admin invitation sent' : 'Controlled request submitted',
        'success',
        provForm.flowType === 'direct_invite' ? 'No approval required for direct Admin invite.' : 'Awaiting approval from a second distinct Admin.'
      );
      setProvForm({ flowType: 'controlled_provisioning', targetName: '', targetEmail: '', targetTitle: 'Platform Administrator', reason: '' });
      loadAll();
    } catch (err) {
      notify('Request failed', 'error', (err as Error).message);
    }
  };

  const handleProvDecision = async (id: string, decision: 'approve' | 'reject') => {
    try {
      await apiFetch(`/api/admin/provisioning/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision }) });
      notify(`Provisioning request ${decision}d`, 'success');
      loadAll();
    } catch (err) {
      notify('Governance rule blocked action', 'error', (err as Error).message);
    }
  };

  const handleUpdatePolicy = async (patch: Partial<Organisation>) => {
    try {
      await apiFetch('/api/admin/organisation', { method: 'PATCH', body: JSON.stringify(patch) });
      notify('Policy updated', 'success');
      loadAll();
    } catch (err) {
      notify('Update failed', 'error', (err as Error).message);
    }
  };

  const handleToggleAgent = async (agent: Agent, field: 'enabledByAdmin' | 'requireHumanApproval') => {
    try {
      await apiFetch(`/api/admin/agents/${agent.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: !agent[field] }),
      });
      notify('Agent policy updated', 'success', agent.name);
      loadAll();
    } catch (err) {
      notify('Update failed', 'error', (err as Error).message);
    }
  };

  const handleConnectorAction = async (id: string, action: 'test' | 'sync') => {
    try {
      const res = await apiFetch<{ result: { message: string; ok: boolean } }>(`/api/admin/integrations/${id}/${action}`, { method: 'POST' });
      notify(action === 'test' ? 'Connection check' : 'Sync executed', res.result.ok ? 'success' : 'warning', res.result.message);
      loadAll();
    } catch (err) {
      notify('Connector action failed', 'error', (err as Error).message);
    }
  };

  const flatAdminNav = ADMIN_NAV.flatMap((n) => (n.children ? [n, ...n.children] : [n]));
  const currentNav = flatAdminNav.find((n) => n.path === path) || ADMIN_NAV[0];

  const userCols: ColumnDef<PublicUser>[] = [
    { key: 'name', header: 'Name', sortable: true, sortValue: (u) => u.name, render: (u) => <div><p className="font-medium text-[#063B47]">{u.name}</p><p className="text-xs text-[#526872]">{u.email}</p></div> },
    { key: 'title', header: 'Title', render: (u) => <span className="text-[#526872]">{u.title}</span> },
    { key: 'portal', header: 'Portal', sortable: true, sortValue: (u) => u.portal, render: (u) => <StatusLabel status={u.portal} tone={u.portal === 'admin' ? 'info' : u.portal === 'hr' ? 'success' : 'muted'} /> },
    { key: 'status', header: 'Status', sortable: true, sortValue: (u) => u.status, render: (u) => <StatusLabel status={u.status} tone={u.status === 'active' ? 'success' : u.status === 'locked' ? 'error' : 'warning'} /> },
    { key: 'perms', header: 'Permissions', align: 'right', render: (u) => <span className="font-mono text-xs text-[#526872]">{u.permissions.length}</span> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (u) =>
        u.id !== user?.id ? (
          <button
            type="button"
            onClick={() => (u.status === 'active' ? setConfirmDeactivate(u) : handleToggleUserStatus(u))}
            className="text-xs font-medium text-[#0D6472] hover:underline whitespace-nowrap"
          >
            {u.status === 'active' ? 'Deactivate' : 'Activate'}
          </button>
        ) : (
          <span className="text-xs text-[#526872]">You</span>
        ),
    },
  ];

  return (
    <PortalShell
      portal="admin"
      portalTitle="Admin Portal"
      navItems={ADMIN_NAV}
      pageTitle={currentNav.label}
      pageSubtitle="Organisation-wide governance, RBAC enforcement, and platform monitoring"
      headerAction={
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[#DCE7EE] text-[#526872] hover:text-[#063B47]"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      }
    >
      {loading ? (
        <LoadingSkeleton />
      ) : error || !dash ? (
        <ErrorState message={error || 'Unable to load admin state.'} onRetry={loadAll} />
      ) : (
        <>
          {path === '/admin' && (
            <div className="space-y-6">
              {/* Primary executive KPI cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Total Employees', value: dash.kpis.totalEmployees, sub: `${departments.length} departments`, icon: Building2, iconBg: 'bg-[#E7F3F8]', iconColor: 'text-[#0D6472]', target: '/admin/organisation' },
                  { label: 'Active HR Accounts', value: dash.kpis.activeHrAccounts, sub: 'RBAC-enforced seats', icon: UserPlus, iconBg: 'bg-[#E7F6EF]', iconColor: 'text-[#1D8F59]', target: '/admin/hr-accounts' },
                  { label: 'Total Candidates', value: dash.kpis.totalCandidates, sub: `${dash.kpis.totalApplications} applications`, icon: Users, iconBg: 'bg-[#E8F4FD]', iconColor: 'text-[#1D74B8]', target: '/admin/analytics' },
                  { label: 'Active Jobs', value: dash.kpis.activeJobs, sub: 'Across open requisitions', icon: Briefcase, iconBg: 'bg-[#FEF7DE]', iconColor: 'text-[#A67806]', target: '/admin/organisation' },
                ].map((kpi) => {
                  const Icon = kpi.icon;
                  return (
                    <button
                      key={kpi.label}
                      type="button"
                      onClick={() => navigate(kpi.target)}
                      className="glass-panel rounded-2xl p-5 text-left hover:border-[#0D6472]/45 transition-all group"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${kpi.iconBg}`}>
                          <Icon className={`w-5 h-5 ${kpi.iconColor}`} />
                        </div>
                        <ArrowRight className="w-4 h-4 text-[#93AAB5] group-hover:text-[#063B47] group-hover:translate-x-0.5 transition-all" />
                      </div>
                      <p className="text-xs font-medium text-[#526872] mt-4">{kpi.label}</p>
                      <p className="font-mono text-3xl font-bold text-[#063B47] mt-1 tabular-nums">{kpi.value}</p>
                      <p className="text-[11px] text-[#526872] mt-1">{kpi.sub}</p>
                    </button>
                  );
                })}
              </div>

              {/* Governance & compliance status strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  { label: 'Total Applications', value: dash.kpis.totalApplications, icon: Activity, color: 'text-[#063B47]', target: '/admin/analytics' },
                  { label: 'Active Automations', value: dash.kpis.activeAutomations, icon: Bot, color: 'text-[#0D6472]', target: '/admin/ai-agents' },
                  { label: 'Pending Admin Approvals', value: dash.kpis.pendingAdminApprovals, icon: KeyRound, color: 'text-[#A67806]', target: '/admin/admin-provisioning' },
                  { label: 'Open Security Alerts', value: dash.kpis.openSecurityAlerts, icon: ShieldAlert, color: dash.kpis.openSecurityAlerts > 0 ? 'text-[#C5392C]' : 'text-[#1D8F59]', target: '/admin/security' },
                ].map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.label}
                      type="button"
                      onClick={() => navigate(m.target)}
                      className="glass-panel rounded-xl px-4 py-3 text-left flex items-center justify-between gap-2 hover:border-[#0D6472]/40 transition-colors"
                    >
                      <div>
                        <p className="text-[11px] text-[#526872]">{m.label}</p>
                        <p className="font-mono text-xl font-semibold text-[#063B47] tabular-nums mt-0.5">{m.value}</p>
                      </div>
                      <Icon className={`w-4 h-4 shrink-0 ${m.color}`} />
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 glass-panel rounded-2xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div>
                      <h2 className="text-base font-semibold text-[#063B47]">Recruitment Performance Trend</h2>
                      <p className="text-xs text-[#526872]">Organisation-wide applications, shortlists, and hires</p>
                    </div>
                    <div className="inline-flex rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] p-0.5">
                      {(['3m', '6m'] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setPerfRange(r)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                            perfRange === r ? 'bg-[#063B47] text-white' : 'text-[#526872] hover:text-[#063B47]'
                          }`}
                        >
                          {r.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={perfRange === '3m' ? dash.performanceSeries.slice(-3) : dash.performanceSeries}>
                        <defs>
                          <linearGradient id="adminAppsGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#063B47" stopOpacity={0.18} />
                            <stop offset="95%" stopColor="#063B47" stopOpacity={0.01} />
                          </linearGradient>
                          <linearGradient id="adminShortGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#2BB673" stopOpacity={0.22} />
                            <stop offset="95%" stopColor="#2BB673" stopOpacity={0.01} />
                          </linearGradient>
                          <linearGradient id="adminHiresGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#2896E6" stopOpacity={0.2} />
                            <stop offset="95%" stopColor="#2896E6" stopOpacity={0.01} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="#E7F0F5" vertical={false} />
                        <XAxis dataKey="month" stroke="#526872" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke="#526872" fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', border: '1px solid #DCE7EE', borderRadius: 10, color: '#063B47' }} />
                        <Area type="monotone" dataKey="applications" stroke="#063B47" strokeWidth={2.2} fill="url(#adminAppsGrad)" name="Applications" />
                        <Area type="monotone" dataKey="shortlisted" stroke="#2BB673" strokeWidth={2} fill="url(#adminShortGrad)" name="Shortlisted" />
                        <Area type="monotone" dataKey="hires" stroke="#2896E6" strokeWidth={2} fill="url(#adminHiresGrad)" name="Hires" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex flex-wrap items-center gap-5 mt-3 text-xs text-[#526872]">
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#063B47]" /> Applications</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#2BB673]" /> Shortlisted</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#2896E6]" /> Hires</span>
                  </div>
                </div>

                <div className="lg:col-span-4 glass-panel rounded-2xl p-6 flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-semibold text-[#063B47]">Security Alerts</h2>
                    <button type="button" onClick={() => navigate('/admin/security')} className="text-xs font-medium text-[#0D6472] hover:underline">View all</button>
                  </div>
                  <div className="space-y-3 flex-1">
                    {dash.securityAlerts.slice(0, 4).map((a) => (
                      <div key={a.id} className="pb-3 border-b border-[#E7F0F5] last:border-b-0">
                        <div className="flex items-center justify-between gap-2">
                          <StatusLabel status={a.severity} tone={a.severity === 'high' ? 'error' : a.severity === 'medium' ? 'warning' : 'muted'} />
                          <span className="text-[11px] text-[#526872]">{a.resolved ? 'Resolved' : 'Open'}</span>
                        </div>
                        <p className="text-xs font-medium text-[#063B47] mt-1">{a.title}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 glass-panel rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-semibold text-[#063B47]">Recent Administrative Audit Events</h2>
                    <button type="button" onClick={() => navigate('/admin/security')} className="text-xs font-medium text-[#0D6472] hover:underline">Audit log</button>
                  </div>
                  <div className="space-y-2.5 text-xs">
                    {dash.recentAuditEvents.slice(0, 6).map((ev) => (
                      <div key={ev.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-2 border-b border-[#E7F0F5] last:border-b-0">
                        <div className="min-w-0">
                          <span className="font-mono text-[#0D6472] font-medium">{ev.action}</span>
                          <span className="text-[#526872]"> · {ev.actorName} · {ev.reason}</span>
                        </div>
                        <span className="font-mono text-[#526872] whitespace-nowrap">{new Date(ev.timestamp).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5 glass-panel rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-semibold text-[#063B47]">AI Agent Governance</h2>
                    <button type="button" onClick={() => navigate('/admin/ai-agents')} className="text-xs font-medium text-[#0D6472] hover:underline">Configure</button>
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between rounded-xl bg-[#E7F6EF] border border-[#2BB673]/30 px-4 py-3 text-xs">
                      <span className="inline-flex items-center gap-2 font-semibold text-[#063B47]">
                        <ShieldCheck className="w-4 h-4 text-[#1D8F59]" /> Fairness Policy Active
                      </span>
                      <span className="font-mono text-[#1D8F59]">Locked</span>
                    </div>
                    <div className="space-y-2">
                      {dash.agents.slice(0, 4).map((ag) => (
                        <div key={ag.id} className="flex items-center justify-between py-2 border-b border-[#E7F0F5] last:border-b-0 text-xs">
                          <div className="min-w-0">
                            <p className="font-medium text-[#063B47] truncate">{ag.name}</p>
                            <p className="text-[11px] text-[#526872]">
                              {ag.requireHumanApproval ? 'Human approval required' : 'Automated'} · {ag.runsLast30Days} runs/30d
                            </p>
                          </div>
                          <StatusLabel status={ag.enabledByAdmin ? (ag.activeInHr ? ag.status : 'paused') : 'disabled'} tone={ag.enabledByAdmin && ag.activeInHr ? 'success' : 'muted'} />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {path === '/admin/organisation' && (
            <div className="space-y-6">
              <div className="glass-panel rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div><p className="text-xs text-[#526872]">Legal Name</p><p className="text-sm font-medium text-[#063B47] mt-1">{dash.organisation.legalName}</p></div>
                <div><p className="text-xs text-[#526872]">Domain</p><p className="text-sm font-mono text-[#063B47] mt-1">{dash.organisation.domain}</p></div>
                <div><p className="text-xs text-[#526872]">Headquarters</p><p className="text-sm font-medium text-[#063B47] mt-1">{dash.organisation.headquarters}</p></div>
                <div><p className="text-xs text-[#526872]">Data Retention</p><p className="text-sm font-mono text-[#063B47] mt-1">{dash.organisation.dataRetentionDays} days</p></div>
              </div>

              <DataTable
                rows={departments}
                columns={[
                  { key: 'name', header: 'Department', sortable: true, sortValue: (d) => d.name, render: (d) => <span className="font-medium text-[#063B47]">{d.name}</span> },
                  { key: 'head', header: 'Department Head', render: (d) => <span className="text-[#526872]">{d.headName}</span> },
                  { key: 'hc', header: 'Employees', align: 'right', sortable: true, sortValue: (d) => d.headCount, render: (d) => <span className="font-mono">{d.headCount}</span> },
                  { key: 'roles', header: 'Open Roles', align: 'right', render: (d) => <span className="font-mono text-[#0D6472]">{d.openRoles}</span> },
                  { key: 'budget', header: 'Budget Band', align: 'right', render: (d) => <span className="text-[#526872]">{d.budgetBand}</span> },
                ]}
              />

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch('/api/admin/departments', { method: 'POST', body: JSON.stringify(deptForm) });
                    notify('Department added', 'success');
                    setDeptForm({ name: '', headName: '', headCount: 15, budgetBand: '₹15L–₹30L' });
                    loadAll();
                  } catch (err) {
                    notify('Failed', 'error', (err as Error).message);
                  }
                }}
                className="glass-panel rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
              >
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#526872] mb-1">New Department</label>
                  <input required value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" placeholder="Quality Engineering" />
                </div>
                <div>
                  <label className="block text-xs text-[#526872] mb-1">Head Name</label>
                  <input required value={deptForm.headName} onChange={(e) => setDeptForm({ ...deptForm, headName: e.target.value })} className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" placeholder="Lead Name" />
                </div>
                <div>
                  <label className="block text-xs text-[#526872] mb-1">Headcount</label>
                  <input type="number" min={0} value={deptForm.headCount} onChange={(e) => setDeptForm({ ...deptForm, headCount: Number(e.target.value) })} className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                </div>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-sm font-semibold text-white">Add</button>
              </form>
            </div>
          )}

          {path === '/admin/hr-accounts' && (
            <div className="space-y-6">
              <form onSubmit={handleCreateHr} className="glass-panel rounded-2xl p-6 space-y-4">
                <h2 className="text-base font-semibold text-[#063B47]">Provision HR Account</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <input required placeholder="Full Name" value={hrForm.name} onChange={(e) => setHrForm({ ...hrForm, name: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <input type="email" required placeholder="work@nakshatara.ai" value={hrForm.email} onChange={(e) => setHrForm({ ...hrForm, email: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <input required placeholder="Title" value={hrForm.title} onChange={(e) => setHrForm({ ...hrForm, title: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <select value={hrForm.roleId} onChange={(e) => setHrForm({ ...hrForm, roleId: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm text-[#063B47]">
                    {roles.filter((r) => r.portal === 'hr').map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                  <input type="password" required minLength={10} placeholder="Initial Password (10+ chars, Aa1!)" value={hrForm.tempPassword} onChange={(e) => setHrForm({ ...hrForm, tempPassword: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <button type="submit" className="px-4 py-2 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-sm font-semibold text-white">
                    Create HR Account
                  </button>
                </div>
              </form>
              <DataTable
                rows={users.filter((u) => u.portal === 'hr')}
                columns={userCols}
                searchFilter={(u, q) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)}
              />
            </div>
          )}

          {path === '/admin/users-roles' && (
            <div className="space-y-6">
              <DataTable
                rows={users}
                columns={userCols}
                searchFilter={(u, q) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.portal.includes(q)}
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {roles.map((role) => (
                  <div key={role.id} className="glass-panel rounded-xl p-5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[#063B47]">{role.name}</h3>
                      <StatusLabel status={role.portal} tone="info" />
                    </div>
                    <p className="text-xs text-[#526872] mt-1.5">{role.description}</p>
                    <p className="text-[11px] font-mono text-[#526872] mt-3 leading-relaxed">
                      {role.permissions.join(' · ')}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {path === '/admin/admin-provisioning' && (
            <div className="space-y-6">
              <div className="glass-panel rounded-2xl p-6 border border-[#0D6472]/30">
                <h2 className="text-base font-semibold text-[#063B47]">Admin Provisioning Governance</h2>
                <p className="text-xs text-[#526872] mt-1 leading-relaxed">
                  <strong>Direct Admin Invite</strong>: existing Admins may invite another Admin immediately without approval.{' '}
                  <strong>Controlled Provisioning</strong>: requires a second distinct Administrator to approve before activation (self-approval is blocked server-side).
                </p>
                <form onSubmit={handleCreateProvisioning} className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">
                  <select value={provForm.flowType} onChange={(e) => setProvForm({ ...provForm, flowType: e.target.value as 'controlled_provisioning' | 'direct_invite' })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm text-[#063B47]">
                    <option value="controlled_provisioning">Controlled Provisioning (2-Approver Required)</option>
                    <option value="direct_invite">Direct Admin Invite (No Approval Needed)</option>
                  </select>
                  <input required placeholder="Target Full Name" value={provForm.targetName} onChange={(e) => setProvForm({ ...provForm, targetName: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <input type="email" required placeholder="target@nakshatara.ai" value={provForm.targetEmail} onChange={(e) => setProvForm({ ...provForm, targetEmail: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <input required placeholder="Role Title" value={provForm.targetTitle} onChange={(e) => setProvForm({ ...provForm, targetTitle: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <input required minLength={8} placeholder="Business justification / audit reason" value={provForm.reason} onChange={(e) => setProvForm({ ...provForm, reason: e.target.value })} className="sm:col-span-2 rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <button type="submit" className="sm:col-span-2 py-2.5 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-sm font-semibold text-white">
                    Submit Provisioning Request
                  </button>
                </form>
              </div>

              <div className="space-y-3">
                {provRequests.map((req) => (
                  <div key={req.id} className="glass-panel rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-sm text-[#063B47]">{req.targetName}</span>
                        <span className="text-xs text-[#526872]">{req.targetEmail}</span>
                        <StatusLabel status={req.status} tone={req.status === 'activated' ? 'success' : req.status === 'rejected' ? 'error' : 'warning'} />
                      </div>
                      <p className="text-xs text-[#526872] mt-1">
                        {req.flowType === 'direct_invite' ? 'Direct Admin Invite' : 'Controlled Provisioning'} · Requested by {req.requestedByName}
                        {req.approvedByName ? ` · Decided by ${req.approvedByName}` : ''}
                      </p>
                      <p className="text-xs text-[#0C232B] mt-1">{req.reason}</p>
                    </div>
                    {req.status === 'pending_second_approval' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleProvDecision(req.id, 'approve')}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#2BB673] text-white hover:opacity-90"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleProvDecision(req.id, 'reject')}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-medium border border-[#E94B3C]/40 text-[#C93628] hover:bg-[#E94B3C]/10"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {path === '/admin/policies' && (
            <div className="glass-panel rounded-2xl p-6 space-y-5 max-w-2xl">
              <h2 className="text-base font-semibold text-[#063B47]">Recruitment &amp; Governance Policies</h2>
              {[
                { key: 'requireAdminApprovalForJobs', label: 'Require Admin approval before HR publishes new jobs', val: dash.organisation.approvalPolicy.requireAdminApprovalForJobs },
                { key: 'requireTwoApproversForControlledAdmin', label: 'Require second Admin approver on controlled Admin provisioning', val: dash.organisation.approvalPolicy.requireTwoApproversForControlledAdmin },
                { key: 'requireHumanReviewForLowConfidence', label: 'Force manual HR review when extraction confidence is low', val: dash.organisation.approvalPolicy.requireHumanReviewForLowConfidence },
                { key: 'allowHrDirectOfferRelease', label: 'Allow HR to release offers directly without Director approval', val: dash.organisation.approvalPolicy.allowHrDirectOfferRelease },
              ].map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-4 py-3 border-b border-[#E7F0F5] last:border-b-0">
                  <span className="text-sm text-[#063B47]">{item.label}</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdatePolicy({
                        approvalPolicy: {
                          ...dash.organisation.approvalPolicy,
                          [item.key]: !item.val,
                        },
                      })
                    }
                    className={`px-3 py-1 rounded-md text-xs font-medium ${item.val ? 'bg-[#2BB673]/15 text-[#1D8F59]' : 'bg-[#E7F3F8] text-[#526872]'}`}
                  >
                    {item.val ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {path === '/admin/ai-agents' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {dash.agents.map((ag) => (
                <div key={ag.id} className="glass-panel rounded-xl p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#063B47]">{ag.name}</h3>
                      <StatusLabel status={ag.enabledByAdmin ? 'allowed' : 'disabled_by_admin'} tone={ag.enabledByAdmin ? 'success' : 'error'} />
                    </div>
                    <p className="text-xs text-[#526872] mt-1.5 leading-relaxed">{ag.policySummary}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E7F0F5]">
                    <button
                      type="button"
                      onClick={() => handleToggleAgent(ag, 'enabledByAdmin')}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[#DCE7EE] hover:border-[#0D6472] text-[#063B47]"
                    >
                      {ag.enabledByAdmin ? 'Disable Agent' : 'Enable Agent'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleAgent(ag, 'requireHumanApproval')}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[#DCE7EE] hover:border-[#C99610] text-[#526872]"
                    >
                      Human Review: {ag.requireHumanApproval ? 'Required' : 'Optional'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {path === '/admin/integrations' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {connectors.map((c) => (
                <div key={c.id} className="glass-panel rounded-2xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <StatusLabel status={c.status} tone={c.status === 'connected' ? 'success' : c.status === 'error' ? 'error' : 'muted'} />
                      <span className="text-[11px] font-mono text-[#526872]">{c.mode}</span>
                    </div>
                    <h3 className="text-base font-semibold text-[#063B47] mt-3">{c.displayName}</h3>
                    <p className="text-xs font-mono text-[#526872] mt-1 break-all">{c.endpointUrl}</p>
                    <p className="text-xs text-[#526872] mt-4 tabular-nums">
                      Synced: {c.jobsSynced} jobs · {c.candidatesSynced} candidates
                    </p>
                  </div>
                  <div className="flex gap-2 mt-5">
                    <button type="button" onClick={() => handleConnectorAction(c.id, 'test')} className="flex-1 py-2 rounded-lg text-xs font-medium border border-[#DCE7EE] hover:bg-[#F3F8FB]">
                      Test Handshake
                    </button>
                    <button type="button" onClick={() => handleConnectorAction(c.id, 'sync')} className="flex-1 py-2 rounded-lg text-xs font-semibold bg-[#063B47] text-white hover:bg-[#0D6472]">
                      Sync Jobs
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {path === '/admin/security' && secData && (
            <div className="space-y-6">
              <div className="glass-panel rounded-2xl p-6">
                <h2 className="text-base font-semibold text-[#063B47] mb-4">Security Alerts</h2>
                <div className="space-y-3">
                  {secData.alerts.map((al) => (
                    <div key={al.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 border-b border-[#E7F0F5] last:border-b-0">
                      <div>
                        <div className="flex items-center gap-2">
                          <StatusLabel status={al.severity} tone={al.severity === 'high' ? 'error' : 'warning'} />
                          <span className="text-sm font-medium text-[#063B47]">{al.title}</span>
                        </div>
                        <p className="text-xs text-[#526872] mt-1">{al.description}</p>
                      </div>
                      {!al.resolved ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/admin/security/alerts/${al.id}/resolve`, { method: 'POST' });
                            notify('Alert resolved', 'success');
                            loadAll();
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-[#2BB673]/45 text-[#1D8F59]"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Resolve
                        </button>
                      ) : (
                        <span className="text-xs text-[#1D8F59]">Resolved</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-6">
                <h2 className="text-base font-semibold text-[#063B47] mb-4">Login History ({secData.loginHistory.length})</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="text-[#526872] border-b border-[#DCE7EE]">
                        <th className="py-2 pr-4">Email</th>
                        <th className="py-2 pr-4">Portal</th>
                        <th className="py-2 pr-4">Result</th>
                        <th className="py-2 pr-4">IP</th>
                        <th className="py-2">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7F0F5]">
                      {secData.loginHistory.slice(0, 10).map((lh) => (
                        <tr key={lh.id}>
                          <td className="py-2.5 pr-4 font-mono text-[#063B47]">{lh.email}</td>
                          <td className="py-2.5 pr-4 capitalize text-[#526872]">{lh.portal}</td>
                          <td className="py-2.5 pr-4"><StatusLabel status={lh.success ? 'success' : 'failed'} tone={lh.success ? 'success' : 'error'} /></td>
                          <td className="py-2.5 pr-4 font-mono text-[#526872]">{lh.ipAddress}</td>
                          <td className="py-2.5 font-mono text-[#526872]">{new Date(lh.timestamp).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-6">
                <h2 className="text-base font-semibold text-[#063B47] mb-4">Immutable Audit Trail</h2>
                <div className="space-y-2 text-xs">
                  {secData.auditEvents.map((ev) => (
                    <div key={ev.id} className="py-2 border-b border-[#E7F0F5] flex flex-col sm:flex-row justify-between gap-1">
                      <div>
                        <span className="font-mono text-[#0D6472]">{ev.action}</span>
                        <span className="text-[#526872]"> · {ev.actorName} ({ev.actorPortal}) · {ev.reason}</span>
                      </div>
                      <span className="font-mono text-[#526872] shrink-0">{new Date(ev.timestamp).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {path === '/admin/analytics' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="glass-panel rounded-2xl p-6">
                <Activity className="w-5 h-5 text-[#0D6472]" />
                <p className="text-xs text-[#526872] mt-3">Subscription Plan</p>
                <p className="text-2xl font-bold text-[#063B47] mt-1">{dash.organisation.subscriptionTier}</p>
                <p className="text-xs text-[#526872] mt-2 tabular-nums">Seats: {dash.organisation.seatsUsed} / {dash.organisation.seatsLimit}</p>
              </div>
              <div className="glass-panel rounded-2xl p-6">
                <Bot className="w-5 h-5 text-[#0D6472]" />
                <p className="text-xs text-[#526872] mt-3">AI Quota Usage (Monthly)</p>
                <p className="font-mono text-2xl font-bold text-[#063B47] mt-1 tabular-nums">
                  {dash.organisation.aiMonthlyUsed.toLocaleString()} / {dash.organisation.aiMonthlyQuota.toLocaleString()}
                </p>
                <div className="h-2 bg-[#F3F8FB] rounded-full mt-3 overflow-hidden">
                  <div className="h-full bg-[#0D6472]" style={{ width: `${Math.min(100, (dash.organisation.aiMonthlyUsed / dash.organisation.aiMonthlyQuota) * 100)}%` }} />
                </div>
              </div>
              <div className="glass-panel rounded-2xl p-6">
                <KeyRound className="w-5 h-5 text-[#1D8F59]" />
                <p className="text-xs text-[#526872] mt-3">Active Sessions</p>
                <p className="font-mono text-2xl font-bold text-[#063B47] mt-1 tabular-nums">{secData?.activeSessions.length || 1}</p>
                <p className="text-xs text-[#526872] mt-2">Server-validated Bearer tokens</p>
              </div>
            </div>
          )}

          {path === '/admin/clients' && <ClientRequirementsModule portal="admin" section="overview" />}
          {path === '/admin/clients/accounts' && <ClientRequirementsModule portal="admin" section="accounts" />}
          {path === '/admin/clients/requirements' && <ClientRequirementsModule portal="admin" section="requirements" />}
          {path === '/admin/clients/allocations' && <ClientRequirementsModule portal="admin" section="allocations" />}

          {path === '/admin/bench' && <BenchManagementModule portal="admin" section="overview" />}
          {path === '/admin/bench/employees' && <BenchManagementModule portal="admin" section="employees" />}
          {path === '/admin/bench/skills' && <BenchManagementModule portal="admin" section="skills" />}
          {path === '/admin/bench/utilization' && <BenchManagementModule portal="admin" section="utilization" />}

          {path === '/admin/acquisition' && <CandidateAcquisitionModule portal="admin" section="overview" />}
          {path === '/admin/acquisition/analytics' && <CandidateAcquisitionModule portal="admin" section="analytics" />}
          {path === '/admin/acquisition/referrals' && <CandidateAcquisitionModule portal="admin" section="referrals" />}
          {path === '/admin/acquisition/submissions' && <CandidateAcquisitionModule portal="admin" section="submissions" />}
          {path === '/admin/acquisition/conversions' && <CandidateAcquisitionModule portal="admin" section="conversions" />}

          {path === '/admin/eligibility' && <GlobalEligibilityModule initialTab="visa" />}
          {path === '/admin/eligibility/policies' && <GlobalEligibilityModule initialTab="policies" />}
          {path === '/admin/eligibility/extractor' && <GlobalEligibilityModule initialTab="extractor" />}
          {path === '/admin/eligibility/audit' && <GlobalEligibilityModule initialTab="audit" />}
          {path === '/admin/interview-intelligence' && <HrInterviewIntelligenceCenter />}
          {path === '/admin/scorecards' && <MultiInterviewerScorecardModule />}
          {path === '/admin/vendors' && <VendorManagementModule />}
          {path === '/admin/workforce' && <WorkforceIntelligenceModule />}
          {path === '/admin/orchestrator' && <AgentOrchestrationCenter />}
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeactivate)}
        title="Deactivate user account?"
        description={`This immediately blocks portal sign-in for ${confirmDeactivate?.email}. You can reactivate later.`}
        confirmLabel="Deactivate"
        destructive
        onConfirm={() => confirmDeactivate && handleToggleUserStatus(confirmDeactivate)}
        onCancel={() => setConfirmDeactivate(null)}
      />
    </PortalShell>
  );
};
