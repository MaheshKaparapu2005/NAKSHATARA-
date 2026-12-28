import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  Cpu,
  RefreshCw,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  Cell,
  Legend,
  PieChart,
  Pie,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DataTable, type ColumnDef } from './DataTable';
import { ErrorState, LoadingSkeleton, StatusLabel } from './StateViews';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from './ToastProvider';
import type { BenchEmployee, BenchStatus, ConsultancyOverview } from '../../shared/types.ts';

type BenchRow = BenchEmployee & {
  availableCapacityPercent: number;
  benchAgingDays: number;
};

interface BenchManagementModuleProps {
  portal: 'hr' | 'admin';
  section: 'overview' | 'employees' | 'skills' | 'utilization';
}

const PIE_COLORS = ['#2BB673', '#0095D9', '#F0C43C', '#063B47', '#0D6472'];

const statusTone = (status: BenchStatus) => {
  if (status === 'available') return 'success' as const;
  if (status === 'partially_allocated' || status === 'notice_rolloff') return 'info' as const;
  if (status === 'training') return 'warning' as const;
  return 'muted' as const;
};

export const BenchManagementModule: React.FC<BenchManagementModuleProps> = ({ portal, section }) => {
  const { apiFetch, user } = useAuth();
  const { navigate } = useRouter();
  const { pipelineRevision } = useRealtime();
  const { notify } = useToast();

  const canManageBench = Boolean(user?.permissions.includes('bench:manage'));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [overview, setOverview] = useState<ConsultancyOverview | null>(null);
  const [employees, setEmployees] = useState<BenchRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | BenchStatus>('all');
  const [showAddForm, setShowAddForm] = useState(false);

  const [empForm, setEmpForm] = useState({
    employeeCode: '',
    name: '',
    email: '',
    title: '',
    department: 'Platform Engineering',
    location: 'Bengaluru',
    workMode: 'Hybrid' as 'Onsite' | 'Hybrid' | 'Remote',
    totalExperienceYears: 4,
    primarySkillsText: 'Python, FastAPI',
    secondarySkillsText: 'Docker, AWS',
    certificationsText: '',
    benchStatus: 'available' as BenchStatus,
    allocationPercent: 0,
    costRateMonthly: 165000,
    lastProjectName: '',
    notes: '',
  });

  const basePath = portal === 'admin' ? '/admin/bench' : '/hr/bench';
  const clientsPath = portal === 'admin' ? '/admin/clients/requirements' : '/hr/clients/requirements';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ov, bn] = await Promise.all([
        apiFetch<ConsultancyOverview>('/api/consultancy/overview'),
        apiFetch<{ employees: BenchRow[] }>('/api/consultancy/bench'),
      ]);
      setOverview(ov);
      setEmployees(bn.employees);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadData();
  }, [loadData, pipelineRevision]);

  const filteredEmployees = useMemo(() => {
    if (statusFilter === 'all') return employees;
    return employees.filter((e) => e.benchStatus === statusFilter);
  }, [employees, statusFilter]);

  const agingRiskEmployees = useMemo(
    () =>
      employees
        .filter((e) => e.benchStatus !== 'allocated' && e.benchAgingDays >= 20)
        .sort((a, b) => b.benchAgingDays - a.benchAgingDays),
    [employees]
  );

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/consultancy/bench', {
        method: 'POST',
        body: JSON.stringify({
          employeeCode: empForm.employeeCode,
          name: empForm.name,
          email: empForm.email,
          title: empForm.title,
          department: empForm.department,
          location: empForm.location,
          workMode: empForm.workMode,
          totalExperienceYears: Number(empForm.totalExperienceYears),
          primarySkills: empForm.primarySkillsText.split(',').map((s) => s.trim()).filter(Boolean),
          secondarySkills: empForm.secondarySkillsText.split(',').map((s) => s.trim()).filter(Boolean),
          certifications: empForm.certificationsText.split(',').map((s) => s.trim()).filter(Boolean),
          benchStatus: empForm.benchStatus,
          allocationPercent: Number(empForm.allocationPercent),
          costRateMonthly: Number(empForm.costRateMonthly),
          lastProjectName: empForm.lastProjectName || undefined,
          notes: empForm.notes || undefined,
        }),
      });
      notify('Internal employee added to bench', 'success', `${empForm.name} (${empForm.employeeCode})`);
      setShowAddForm(false);
      setEmpForm((prev) => ({
        ...prev,
        employeeCode: '',
        name: '',
        email: '',
        title: '',
        lastProjectName: '',
        notes: '',
      }));
      loadData();
    } catch (err) {
      notify('Failed to add employee', 'error', (err as Error).message);
    }
  };

  const handleQuickStatusChange = async (emp: BenchRow, nextStatus: BenchStatus) => {
    try {
      await apiFetch(`/api/consultancy/bench/${emp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ benchStatus: nextStatus }),
      });
      notify('Bench status updated', 'success', `${emp.name} → ${nextStatus.replace(/_/g, ' ')}`);
      loadData();
    } catch (err) {
      notify('Update failed', 'error', (err as Error).message);
    }
  };

  const empCols: ColumnDef<BenchRow>[] = [
    {
      key: 'name',
      header: 'Internal Employee',
      sortable: true,
      sortValue: (e) => e.name,
      render: (e) => (
        <div>
          <p className="font-semibold text-[#063B47]">{e.name}</p>
          <p className="text-xs text-[#526872] font-mono">{e.employeeCode} · {e.title}</p>
        </div>
      ),
    },
    {
      key: 'skills',
      header: 'Primary Skills',
      render: (e) => (
        <div className="flex flex-wrap gap-1 max-w-[220px]">
          {e.primarySkills.slice(0, 4).map((s) => (
            <span key={s} className="px-2 py-0.5 rounded bg-[#E7F3F8] text-[#063B47] text-[11px] font-medium">
              {s}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Location',
      render: (e) => (
        <span className="text-xs text-[#364F59]">
          {e.location} · {e.workMode}
        </span>
      ),
    },
    {
      key: 'capacity',
      header: 'Allocation / Free',
      align: 'right',
      render: (e) => (
        <div className="w-24 mx-auto">
          <div className="flex justify-between text-[11px] font-mono text-[#063B47] mb-1 tabular-nums">
            <span>{e.allocationPercent}% used</span>
          </div>
          <div className="h-1.5 rounded-full bg-[#DCE7EE] overflow-hidden">
            <div className={`h-full ${e.allocationPercent >= 100 ? 'bg-[#063B47]' : e.allocationPercent > 0 ? 'bg-[#0095D9]' : 'bg-[#2BB673]'}`} style={{ width: `${e.allocationPercent}%` }} />
          </div>
        </div>
      ),
    },
    {
      key: 'aging',
      header: 'Bench Aging',
      align: 'right',
      sortable: true,
      sortValue: (e) => e.benchAgingDays,
      render: (e) =>
        e.benchStatus === 'allocated' ? (
          <span className="text-xs text-[#526872]">{e.currentClientName || 'Allocated'}</span>
        ) : (
          <span className={`font-mono text-xs font-bold tabular-nums ${e.benchAgingDays >= 45 ? 'text-[#E02D30]' : e.benchAgingDays >= 25 ? 'text-[#C28F05]' : 'text-[#1D8F59]'}`}>
            {e.benchAgingDays}d
          </span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (e) =>
        canManageBench && e.benchStatus !== 'allocated' ? (
          <select
            value={e.benchStatus}
            onChange={(ev) => void handleQuickStatusChange(e, ev.target.value as BenchStatus)}
            className="text-xs rounded-lg border border-[#DCE7EE] px-2 py-1 bg-white text-[#063B47]"
          >
            <option value="available">Available</option>
            <option value="partially_allocated">Partially Allocated</option>
            <option value="notice_rolloff">Notice / Roll-off</option>
            <option value="training">Training</option>
          </select>
        ) : (
          <StatusLabel status={e.benchStatus.replace(/_/g, ' ')} tone={statusTone(e.benchStatus)} />
        ),
    },
  ];

  if (loading) return <LoadingSkeleton />;
  if (error || !overview) return <ErrorState message={error || 'Unable to load bench data.'} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: 'overview', label: 'Overview', to: basePath },
            { key: 'employees', label: 'Bench Employees', to: `${basePath}/employees` },
            { key: 'skills', label: 'Skill Inventory Matrix', to: `${basePath}/skills` },
            { key: 'utilization', label: 'Utilization & Aging', to: `${basePath}/utilization` },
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
          <span className="text-[11px] font-medium text-[#063B47] bg-[#F0C43C]/20 border border-[#F0C43C]/50 px-2.5 py-1 rounded-lg">
            Internal Employees Only · Not External Candidates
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
              { label: 'Internal Bench Pool', value: overview.kpis.totalBenchEmployees, icon: Users, color: 'text-[#063B47]' },
              { label: 'Available Immediately', value: overview.kpis.availableEmployees, icon: UserCheck, color: 'text-[#1D8F59]' },
              { label: 'Avg Bench Aging', value: `${overview.kpis.avgBenchAgingDays}d`, icon: Clock, color: 'text-[#C28F05]' },
              { label: 'Pool Utilization', value: `${overview.kpis.utilizationRate}%`, icon: Activity, color: 'text-[#0095D9]', sub: `${overview.kpis.allocatedEmployees} fully allocated` },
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

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="glass-panel rounded-2xl p-6">
              <h2 className="text-base font-semibold text-[#063B47] mb-1">Bench Aging Distribution</h2>
              <p className="text-xs text-[#526872] mb-4">Non-allocated internal employees grouped by days on bench</p>
              <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.agingBuckets} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                    <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: '#526872' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#526872' }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Employees" fill="#0D6472" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-6">
              <h2 className="text-base font-semibold text-[#063B47] mb-1">Employee Status Breakdown</h2>
              <p className="text-xs text-[#526872] mb-4">Real-time internal availability across deployment states</p>
              <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={overview.statusBreakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={90}
                      paddingAngle={3}
                    >
                      {overview.statusBreakdown.map((_entry, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-6">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#C28F05]" />
                <h2 className="text-base font-semibold text-[#063B47]">Priority Bench Aging Watchlist (20+ Days)</h2>
              </div>
              <button
                type="button"
                onClick={() => navigate(clientsPath)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D6472] hover:underline"
              >
                Match to Client Requirements <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <DataTable rows={agingRiskEmployees} columns={empCols} />
          </div>
        </div>
      )}

      {/* SECTION: BENCH EMPLOYEES */}
      {section === 'employees' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'available', 'partially_allocated', 'notice_rolloff', 'training', 'allocated'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition-colors ${
                    statusFilter === st
                      ? 'bg-[#0D6472] text-white'
                      : 'bg-white border border-[#DCE7EE] text-[#526872] hover:text-[#063B47]'
                  }`}
                >
                  {st === 'all' ? `All (${employees.length})` : st.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
            {canManageBench && (
              <button
                type="button"
                onClick={() => setShowAddForm((v) => !v)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-semibold transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                {showAddForm ? 'Close Form' : 'Add Internal Employee'}
              </button>
            )}
          </div>

          {showAddForm && canManageBench && (
            <form onSubmit={handleAddEmployee} className="glass-panel rounded-2xl p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Employee Code *</label>
                <input required value={empForm.employeeCode} onChange={(e) => setEmpForm({ ...empForm, employeeCode: e.target.value })} placeholder="NISI-E-1250" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm font-mono bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Full Name *</label>
                <input required value={empForm.name} onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })} placeholder="Employee full name" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Work Email *</label>
                <input required type="email" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} placeholder="name@nakshatara.ai" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Title / Designation *</label>
                <input required value={empForm.title} onChange={(e) => setEmpForm({ ...empForm, title: e.target.value })} placeholder="Senior Cloud Engineer" className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Department</label>
                <input required value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Location</label>
                <input required value={empForm.location} onChange={(e) => setEmpForm({ ...empForm, location: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Primary Skills (comma-separated) *</label>
                <input required value={empForm.primarySkillsText} onChange={(e) => setEmpForm({ ...empForm, primarySkillsText: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Secondary Skills</label>
                <input value={empForm.secondarySkillsText} onChange={(e) => setEmpForm({ ...empForm, secondarySkillsText: e.target.value })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm bg-white" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#063B47] mb-1">Experience (yrs)</label>
                <input type="number" min={0} max={40} step={0.5} value={empForm.totalExperienceYears} onChange={(e) => setEmpForm({ ...empForm, totalExperienceYears: Number(e.target.value) })} className="w-full rounded-lg border border-[#DCE7EE] px-3 py-2 text-sm font-mono bg-white" />
              </div>
              <div className="md:col-span-3 flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddForm(false)} className="px-4 py-2 rounded-lg text-xs font-semibold border border-[#DCE7EE] text-[#526872]">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#063B47] text-white">Save Internal Employee</button>
              </div>
            </form>
          )}

          <div className="glass-panel rounded-2xl p-6">
            <DataTable rows={filteredEmployees} columns={empCols} />
          </div>
        </div>
      )}

      {/* SECTION: SKILL INVENTORY MATRIX */}
      {section === 'skills' && (
        <div className="space-y-6">
          <div className="glass-panel rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold text-[#063B47] flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#0D6472]" /> Skill Supply vs Client Requirement Demand
                </h2>
                <p className="text-xs text-[#526872]">
                  Compares available/partially-allocated internal employees against open required seats per skill.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate(clientsPath)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D6472] hover:underline"
              >
                Open Client Requirements <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overview.skillDemandSupply} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                  <XAxis dataKey="skill" tick={{ fontSize: 11, fill: '#526872' }} angle={-15} textAnchor="end" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#526872' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="supply" name="Available Bench Supply" fill="#2BB673" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="demand" name="Open Client Demand" fill="#0095D9" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-6 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#DCE7EE] text-left text-xs font-semibold text-[#526872]">
                  <th className="py-2 pr-4">Skill</th>
                  <th className="py-2 pr-4 text-right">Internal Supply</th>
                  <th className="py-2 pr-4 text-right">Open Client Demand</th>
                  <th className="py-2 pr-4 text-right">Net Balance</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7F0F5]">
                {overview.skillDemandSupply.map((row) => (
                  <tr key={row.skill}>
                    <td className="py-2.5 pr-4 font-semibold text-[#063B47]">{row.skill}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{row.supply}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{row.demand}</td>
                    <td className={`py-2.5 pr-4 text-right font-mono font-bold tabular-nums ${row.gap < 0 ? 'text-[#E02D30]' : row.gap > 0 ? 'text-[#1D8F59]' : 'text-[#526872]'}`}>
                      {row.gap > 0 ? `+${row.gap}` : row.gap}
                    </td>
                    <td className="py-2.5">
                      <StatusLabel
                        status={row.gap < 0 ? 'shortage' : row.gap > 0 ? 'surplus' : 'balanced'}
                        tone={row.gap < 0 ? 'error' : row.gap > 0 ? 'success' : 'info'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION: UTILIZATION & AGING */}
      {section === 'utilization' && (
        <div className="space-y-6">
          <div className="glass-panel rounded-2xl p-6">
            <h2 className="text-base font-semibold text-[#063B47] mb-1">Utilization by Department</h2>
            <p className="text-xs text-[#526872] mb-4">Average billable allocation percentage across internal employees per practice</p>
            <div className="h-[270px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overview.departmentUtilization} layout="vertical" margin={{ top: 8, right: 24, left: 40, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                  <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#526872' }} />
                  <YAxis type="category" dataKey="department" width={150} tick={{ fontSize: 11, fill: '#526872' }} />
                  <Tooltip />
                  <Bar dataKey="utilization" name="Utilization %" fill="#063B47" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-6">
            <h2 className="text-base font-semibold text-[#063B47] mb-3">Bench Aging Report (All Unallocated Employees)</h2>
            <DataTable rows={employees.filter((e) => e.benchStatus !== 'allocated')} columns={empCols} />
          </div>
        </div>
      )}
    </div>
  );
};
