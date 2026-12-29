import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  SlidersHorizontal,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from './ToastProvider';
import { EmptyState, ErrorState, LoadingSkeleton } from './StateViews';
import type {
  AcquisitionAnalytics,
  CandidateSourcePlatform,
  SourceAnalyticsPeriod,
  SourceChannelBudget,
  SourceRoiRow,
} from '../../shared/types.ts';

interface SourceRoiAnalyticsDashboardProps {
  portal: 'hr' | 'admin';
  initialData?: AcquisitionAnalytics | null;
}

const CHANNEL_COLORS: Record<string, string> = {
  LinkedIn: '#0D6472',
  Indeed: '#2896E6',
  Naukri: '#F0C43C',
  'Employee Referral': '#2BB673',
  'Company Career Website': '#1B8FA1',
  'Direct HR': '#526872',
  'Campus Recruitment': '#3B82F6',
  'Recruitment Agency': '#E94B3C',
  'Walk-in': '#0F766E',
  'Other Authorised Source': '#8FA3AD',
};

const COST_TYPE_LABEL: Record<SourceChannelBudget['costType'], string> = {
  subscription: 'Subscription',
  pay_per_click: 'Pay per click',
  referral_bonus: 'Referral bonus',
  agency_fee: 'Agency fee',
  internal_ops: 'Internal ops',
};

const STATUS_META: Record<
  SourceRoiRow['performanceStatus'],
  { label: string; colorClass: string }
> = {
  above_target: { label: 'Above target', colorClass: 'text-[#1D8F59]' },
  on_track: { label: 'On track', colorClass: 'text-[#0D6472]' },
  needs_review: { label: 'Needs review', colorClass: 'text-[#C2410C]' },
  no_hires: { label: 'Pending hires', colorClass: 'text-[#526872]' },
};

const PERIOD_OPTIONS: { id: SourceAnalyticsPeriod; label: string }[] = [
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: '180d', label: '180D' },
  { id: 'all', label: 'All Time' },
];

type SortKey =
  | 'source'
  | 'applications'
  | 'appToScreenRate'
  | 'screenToInterviewRate'
  | 'conversionRate'
  | 'hiresCount'
  | 'avgTimeToHireDays'
  | 'avgMatchScore'
  | 'spend'
  | 'costPerHire'
  | 'attributedRevenue'
  | 'roiPercent';

function formatInrCompact(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 10_000_000) return `${sign}₹${(abs / 10_000_000).toFixed(2)}Cr`;
  if (abs >= 100_000) return `${sign}₹${(abs / 100_000).toFixed(2)}L`;
  if (abs >= 1_000) return `${sign}₹${(abs / 1_000).toFixed(1)}K`;
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

function formatShortSource(src: string): string {
  if (src === 'Employee Referral') return 'Referrals';
  if (src === 'Company Career Website') return 'Career Site';
  if (src === 'Campus Recruitment') return 'Campus';
  if (src === 'Recruitment Agency') return 'Agency';
  if (src === 'Other Authorised Source') return 'Other';
  return src;
}

function routeForSource(portal: 'hr' | 'admin', source: string): string {
  if (portal === 'admin') return '/admin/acquisition/analytics';
  if (source === 'LinkedIn') return '/hr/acquisition/linkedin';
  if (source === 'Indeed') return '/hr/acquisition/indeed';
  if (source === 'Naukri') return '/hr/acquisition/naukri';
  if (source === 'Direct HR') return '/hr/acquisition/direct';
  if (source === 'Employee Referral') return '/hr/acquisition/referrals';
  return '/hr/acquisition/candidates';
}

export const SourceRoiAnalyticsDashboard: React.FC<SourceRoiAnalyticsDashboardProps> = ({
  portal,
  initialData,
}) => {
  const { apiFetch, token, user } = useAuth();
  const { navigate } = useRouter();
  const { pipelineRevision } = useRealtime();
  const { notify } = useToast();

  const canEditBudgets = Boolean(user?.permissions.includes('analytics:platform'));

  const [period, setPeriod] = useState<SourceAnalyticsPeriod>('90d');
  const [channelScope, setChannelScope] = useState<'core' | 'all'>('core');
  const [selectedChannel, setSelectedChannel] = useState<string | null>(null);
  const [trendMode, setTrendMode] = useState<'volume' | 'spend' | 'roi'>('volume');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('roiPercent');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [analytics, setAnalytics] = useState<AcquisitionAnalytics | null>(initialData || null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Interactive panels
  const [showSimulator, setShowSimulator] = useState(false);
  const [showBudgetEditor, setShowBudgetEditor] = useState(false);
  const [simMultipliers, setSimMultipliers] = useState<Record<string, number>>({
    LinkedIn: 100,
    Indeed: 100,
    Naukri: 100,
    'Employee Referral': 125,
  });
  const [editingBudgetSource, setEditingBudgetSource] =
    useState<CandidateSourcePlatform>('LinkedIn');
  const [budgetDraft, setBudgetDraft] = useState({
    annualBudget: 0,
    avgPlacementRevenue: 0,
    targetCph: 0,
    costType: 'subscription' as SourceChannelBudget['costType'],
    notes: '',
  });
  const [savingBudget, setSavingBudget] = useState(false);

  const loadAnalytics = useCallback(
    async (targetPeriod: SourceAnalyticsPeriod, silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const res = await apiFetch<AcquisitionAnalytics>(
          `/api/acquisition/analytics?period=${targetPeriod}`
        );
        setAnalytics(res);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    void loadAnalytics(period, Boolean(analytics));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, pipelineRevision]);

  useEffect(() => {
    if (!analytics) return;
    const match = analytics.channelBudgets.find((b) => b.source === editingBudgetSource);
    if (match) {
      setBudgetDraft({
        annualBudget: match.annualBudget,
        avgPlacementRevenue: match.avgPlacementRevenue,
        targetCph: match.targetCph,
        costType: match.costType,
        notes: match.notes,
      });
    }
  }, [analytics, editingBudgetSource]);

  const scopedRows = useMemo(() => {
    if (!analytics) return [];
    const base =
      channelScope === 'core'
        ? analytics.sourceBreakdown.filter((r) => r.isFocusChannel)
        : analytics.sourceBreakdown;
    return base;
  }, [analytics, channelScope]);

  const coreRows = useMemo(() => {
    if (!analytics) return [];
    const order = ['LinkedIn', 'Indeed', 'Naukri', 'Employee Referral'];
    return order
      .map((name) => analytics.sourceBreakdown.find((r) => r.source === name))
      .filter((x): x is SourceRoiRow => Boolean(x));
  }, [analytics]);

  const scopedKpis = useMemo(() => {
    const rows = scopedRows;
    const apps = rows.reduce((a, r) => a + r.applications, 0);
    const hires = rows.reduce((a, r) => a + r.hiresCount, 0);
    const joined = rows.reduce((a, r) => a + r.joined, 0);
    const selected = rows.reduce((a, r) => a + r.selected, 0);
    const spend = rows.reduce((a, r) => a + r.spend, 0);
    const revenue = rows.reduce((a, r) => a + r.attributedRevenue, 0);
    const net = revenue - spend;
    const roi = spend > 0 ? Math.round((net / spend) * 100) : revenue > 0 ? 100 : 0;
    const cph = hires > 0 ? Math.round(spend / hires) : 0;
    const cpa = apps > 0 ? Math.round(spend / apps) : 0;
    const conv = apps > 0 ? Math.round((hires / apps) * 100) : 0;
    const topConv = [...rows].sort((a, b) => b.conversionRate - a.conversionRate)[0];
    const topRoi = [...rows].sort((a, b) => b.roiPercent - a.roiPercent)[0];
    return {
      apps,
      hires,
      joined,
      selected,
      spend,
      revenue,
      net,
      roi,
      cph,
      cpa,
      conv,
      topConvSource: topConv?.applications ? topConv.source : '—',
      topConvRate: topConv?.conversionRate || 0,
      topRoiSource: topRoi?.applications || topRoi?.hiresCount ? topRoi.source : '—',
      topRoiPercent: topRoi?.roiPercent || 0,
    };
  }, [scopedRows]);

  const roiChartData = useMemo(
    () =>
      scopedRows.map((r) => ({
        name: formatShortSource(r.source),
        fullSource: r.source,
        spend: r.spend,
        revenue: r.attributedRevenue,
        netValue: r.netValue,
        roiPercent: r.roiPercent,
        cph: r.costPerHire,
      })),
    [scopedRows]
  );

  const funnelChartData = useMemo(
    () =>
      scopedRows.map((r) => ({
        name: formatShortSource(r.source),
        fullSource: r.source,
        'Screened %': r.appToScreenRate,
        'Interview %': r.screenToInterviewRate,
        'Conversion %': r.conversionRate,
      })),
    [scopedRows]
  );

  const selectedDetailRow = useMemo(() => {
    if (!analytics || !selectedChannel) return null;
    return analytics.sourceBreakdown.find((r) => r.source === selectedChannel) || null;
  }, [analytics, selectedChannel]);

  const scatterData = useMemo(
    () =>
      scopedRows
        .filter((r) => r.applications > 0 || r.spend > 0)
        .map((r) => ({
          name: formatShortSource(r.source),
          fullSource: r.source,
          costPerHire: r.costPerHire || r.targetCph,
          conversionRate: r.conversionRate,
          applications: Math.max(1, r.applications),
          roiPercent: r.roiPercent,
          hasHires: r.hiresCount > 0,
          fill: CHANNEL_COLORS[r.source] || '#0D6472',
        })),
    [scopedRows]
  );

  const tableRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = scopedRows.filter((r) => {
      if (q && !r.source.toLowerCase().includes(q) && !COST_TYPE_LABEL[r.costType].toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const cmp =
        typeof av === 'string' && typeof bv === 'string'
          ? av.localeCompare(bv)
          : Number(av) - Number(bv);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [scopedRows, searchQuery, sortKey, sortDir]);

  // Budget reallocation simulator math grounded in live channel conversion rates
  const simulation = useMemo(() => {
    if (!coreRows.length) return null;
    let baseSpend = 0;
    let baseHires = 0;
    let baseRev = 0;
    let simSpend = 0;
    let simHires = 0;
    let simRev = 0;

    const perChannel = coreRows.map((r) => {
      const pct = simMultipliers[r.source] ?? 100;
      const factor = pct / 100;
      const channelRevPerHire = r.hiresCount > 0 ? r.attributedRevenue / r.hiresCount : 360000;
      // Mild diminishing returns above 120% spend so projection stays realistic
      const effFactor = factor <= 1.2 ? factor : 1.2 + (factor - 1.2) * 0.72;
      const projHires = r.hiresCount * effFactor;
      const projSpend = Math.round(r.spend * factor);
      const projRev = Math.round(projHires * channelRevPerHire);
      const projRoi = projSpend > 0 ? Math.round(((projRev - projSpend) / projSpend) * 100) : 0;

      baseSpend += r.spend;
      baseHires += r.hiresCount;
      baseRev += r.attributedRevenue;
      simSpend += projSpend;
      simHires += projHires;
      simRev += projRev;

      return {
        source: r.source,
        pct,
        currentSpend: r.spend,
        projSpend,
        projHires: Number(projHires.toFixed(1)),
        projRoi,
      };
    });

    const baseRoi = baseSpend > 0 ? Math.round(((baseRev - baseSpend) / baseSpend) * 100) : 0;
    const simRoi = simSpend > 0 ? Math.round(((simRev - simSpend) / simSpend) * 100) : 0;
    const baseCph = baseHires > 0 ? Math.round(baseSpend / baseHires) : 0;
    const simCph = simHires > 0 ? Math.round(simSpend / simHires) : 0;

    return {
      perChannel,
      baseSpend,
      simSpend,
      spendDelta: simSpend - baseSpend,
      baseHires,
      simHires: Number(simHires.toFixed(1)),
      hireDelta: Number((simHires - baseHires).toFixed(1)),
      baseRoi,
      simRoi,
      roiDelta: simRoi - baseRoi,
      baseCph,
      simCph,
    };
  }, [coreRows, simMultipliers]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'source' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="w-3.5 h-3.5 opacity-45 shrink-0" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-[#0D6472] shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[#0D6472] shrink-0" />
    );
  };

  const handleExportCsv = async () => {
    try {
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`/api/acquisition/analytics/export?period=${period}`, {
        headers,
      });
      if (!res.ok) throw new Error('Unable to export CSV report.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nakshatara-source-roi-${period}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(`Exported source ROI report (${period.toUpperCase()})`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBudget(true);
    try {
      const res = await apiFetch<{ analytics: AcquisitionAnalytics }>(
        `/api/acquisition/analytics/budgets/${encodeURIComponent(editingBudgetSource)}?period=${period}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            annualBudget: Number(budgetDraft.annualBudget),
            avgPlacementRevenue: Number(budgetDraft.avgPlacementRevenue),
            targetCph: Number(budgetDraft.targetCph),
            costType: budgetDraft.costType,
            notes: budgetDraft.notes,
          }),
        }
      );
      setAnalytics(res.analytics);
      notify(`Updated ${editingBudgetSource} ROI budget`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSavingBudget(false);
    }
  };

  if (loading && !analytics) return <LoadingSkeleton rows={6} />;
  if (error || !analytics) {
    return (
      <ErrorState
        message={error || 'Unable to load source analytics.'}
        onRetry={() => void loadAnalytics(period)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Single-Line Control Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#526872]">
            {portal === 'admin' ? 'Acquisition Governance' : 'AI Recruitment'}
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>Currency INR</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>Live attribution</span>
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#063B47] mt-1">
            Candidate Source & ROI Analytics
          </h1>
          <p className="text-sm text-[#526872] mt-1">
            Track conversion velocity, cost per hire, and net placement return across LinkedIn, Indeed, Naukri, and Employee Referrals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Timeframe segmented selector */}
          <div className="inline-flex items-center gap-0.5 p-1 bg-[#E7F0F5] rounded-lg" role="group" aria-label="Timeframe filter">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  period === opt.id
                    ? 'bg-white text-[#063B47] shadow-xs'
                    : 'text-[#526872] hover:text-[#063B47]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Scope toggle */}
          <div className="inline-flex items-center gap-0.5 p-1 bg-[#E7F0F5] rounded-lg" role="group" aria-label="Channel scope">
            <button
              type="button"
              onClick={() => setChannelScope('core')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                channelScope === 'core'
                  ? 'bg-white text-[#063B47] shadow-xs'
                  : 'text-[#526872] hover:text-[#063B47]'
              }`}
            >
              Core 4
            </button>
            <button
              type="button"
              onClick={() => setChannelScope('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                channelScope === 'all'
                  ? 'bg-white text-[#063B47] shadow-xs'
                  : 'text-[#526872] hover:text-[#063B47]'
              }`}
            >
              All Sources
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowSimulator((s) => !s)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              showSimulator
                ? 'bg-[#063B47] text-white border-[#063B47]'
                : 'bg-white text-[#063B47] border-[#DCE7EE] hover:border-[#0D6472]'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            ROI Simulator
          </button>

          {canEditBudgets && (
            <button
              type="button"
              onClick={() => setShowBudgetEditor((s) => !s)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                showBudgetEditor
                  ? 'bg-[#0D6472] text-white border-[#0D6472]'
                  : 'bg-white text-[#063B47] border-[#DCE7EE] hover:border-[#0D6472]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Edit Budgets
            </button>
          )}

          <button
            type="button"
            onClick={() => void loadAnalytics(period, true)}
            aria-label="Refresh analytics"
            className="inline-flex items-center justify-center p-2 bg-white text-[#063B47] border border-[#DCE7EE] rounded-lg hover:border-[#0D6472] transition-colors shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#063B47] text-white rounded-lg hover:bg-[#0D6472] transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Collapsible Budget Editor (Admin governed) */}
      {showBudgetEditor && canEditBudgets && (
        <form
          onSubmit={handleSaveBudget}
          className="glass-panel rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#E7F0F5] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#063B47]">
                Configure Channel Spend & Revenue Benchmarks
              </h2>
              <p className="text-xs text-[#526872] mt-0.5">
                Annualized spend prorates automatically across 30D, 90D, 180D, and All Time views. All edits are audit-logged.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowBudgetEditor(false)}
              className="p-1.5 text-[#526872] hover:text-[#063B47] rounded-md"
              aria-label="Close budget editor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#526872]">Source Channel</span>
              <select
                value={editingBudgetSource}
                onChange={(e) => setEditingBudgetSource(e.target.value as CandidateSourcePlatform)}
                className="w-full rounded-lg border border-[#DCE7EE] bg-white px-3 py-2 text-sm text-[#063B47]"
              >
                {analytics.channelBudgets.map((b) => (
                  <option key={b.source} value={b.source}>
                    {b.source}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#526872]">Annual Budget (INR)</span>
              <input
                type="number"
                min={0}
                step={5000}
                value={budgetDraft.annualBudget}
                onChange={(e) => setBudgetDraft((d) => ({ ...d, annualBudget: Number(e.target.value) }))}
                className="w-full rounded-lg border border-[#DCE7EE] bg-white px-3 py-2 text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#526872]">Avg Value / Hire (INR)</span>
              <input
                type="number"
                min={0}
                step={10000}
                value={budgetDraft.avgPlacementRevenue}
                onChange={(e) =>
                  setBudgetDraft((d) => ({ ...d, avgPlacementRevenue: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-[#DCE7EE] bg-white px-3 py-2 text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#526872]">Target CPH (INR)</span>
              <input
                type="number"
                min={0}
                step={5000}
                value={budgetDraft.targetCph}
                onChange={(e) => setBudgetDraft((d) => ({ ...d, targetCph: Number(e.target.value) }))}
                className="w-full rounded-lg border border-[#DCE7EE] bg-white px-3 py-2 text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#526872]">Cost Model</span>
              <select
                value={budgetDraft.costType}
                onChange={(e) =>
                  setBudgetDraft((d) => ({
                    ...d,
                    costType: e.target.value as SourceChannelBudget['costType'],
                  }))
                }
                className="w-full rounded-lg border border-[#DCE7EE] bg-white px-3 py-2 text-sm text-[#063B47]"
              >
                {Object.entries(COST_TYPE_LABEL).map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <input
              type="text"
              placeholder="Optional note on contract or renewal cycle"
              value={budgetDraft.notes}
              onChange={(e) => setBudgetDraft((d) => ({ ...d, notes: e.target.value }))}
              className="flex-1 rounded-lg border border-[#DCE7EE] bg-white px-3 py-2 text-xs text-[#0C232B]"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowBudgetEditor(false)}
                className="px-4 py-2 text-xs font-medium text-[#526872] hover:text-[#063B47] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingBudget}
                className="px-4 py-2 text-xs font-medium bg-[#063B47] text-white rounded-lg hover:bg-[#0D6472] disabled:opacity-60 whitespace-nowrap"
              >
                {savingBudget ? 'Saving...' : 'Save Benchmark'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Collapsible Interactive Budget Reallocation Simulator */}
      {showSimulator && simulation && (
        <section className="glass-panel rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E7F0F5] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#063B47]">
                Budget Reallocation & ROI Simulator
              </h2>
              <p className="text-xs text-[#526872] mt-0.5">
                Adjust spend multipliers across Core 4 channels to model projected hires, blended CPH, and ROI with mild diminishing returns above 120%.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setSimMultipliers({ LinkedIn: 100, Indeed: 100, Naukri: 100, 'Employee Referral': 100 })
              }
              className="text-xs font-medium text-[#0D6472] hover:underline whitespace-nowrap self-start sm:self-center"
            >
              Reset to baseline
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-4">
              {simulation.perChannel.map((ch) => (
                <div key={ch.source} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#063B47]">{ch.source}</span>
                    <span className="font-mono tabular-nums text-[#526872]">
                      {ch.pct}% spend · {formatInrCompact(ch.projSpend)} · est. {ch.projHires} hires · ROI {ch.projRoi}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={200}
                    step={5}
                    value={ch.pct}
                    aria-label={`${ch.source} budget multiplier`}
                    onChange={(e) =>
                      setSimMultipliers((prev) => ({ ...prev, [ch.source]: Number(e.target.value) }))
                    }
                    className="w-full accent-[#0D6472] cursor-pointer"
                  />
                </div>
              ))}
            </div>
            <div className="lg:col-span-5 grid grid-cols-2 gap-x-6 gap-y-4 pt-1 border-t lg:border-t-0 lg:border-l border-[#E7F0F5] lg:pl-6">
              <div>
                <p className="text-xs text-[#526872]">Projected Spend</p>
                <p className="font-mono text-xl font-bold text-[#063B47] tabular-nums mt-0.5">
                  {formatInrCompact(simulation.simSpend)}
                </p>
                <p className="text-xs font-mono tabular-nums text-[#526872]">
                  {simulation.spendDelta >= 0 ? '+' : ''}
                  {formatInrCompact(simulation.spendDelta)} vs base
                </p>
              </div>
              <div>
                <p className="text-xs text-[#526872]">Projected Hires</p>
                <p className="font-mono text-xl font-bold text-[#063B47] tabular-nums mt-0.5">
                  {simulation.simHires}
                </p>
                <p className={`text-xs font-mono tabular-nums ${simulation.hireDelta >= 0 ? 'text-[#1D8F59]' : 'text-[#C2410C]'}`}>
                  {simulation.hireDelta >= 0 ? '+' : ''}
                  {simulation.hireDelta} vs {simulation.baseHires}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#526872]">Projected Blended ROI</p>
                <p className={`font-mono text-xl font-bold tabular-nums mt-0.5 ${simulation.simRoi >= 0 ? 'text-[#1D8F59]' : 'text-[#C2410C]'}`}>
                  {simulation.simRoi}%
                </p>
                <p className="text-xs font-mono tabular-nums text-[#526872]">
                  {simulation.roiDelta >= 0 ? '+' : ''}
                  {simulation.roiDelta} pts vs {simulation.baseRoi}%
                </p>
              </div>
              <div>
                <p className="text-xs text-[#526872]">Projected Cost / Hire</p>
                <p className="font-mono text-xl font-bold text-[#063B47] tabular-nums mt-0.5">
                  {simulation.simCph > 0 ? formatInrCompact(simulation.simCph) : '—'}
                </p>
                <p className="text-xs font-mono tabular-nums text-[#526872]">
                  Base: {simulation.baseCph > 0 ? formatInrCompact(simulation.baseCph) : '—'}
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel rounded-xl p-5">
          <p className="text-xs font-medium text-[#526872]">Blended Source ROI</p>
          <p
            className={`font-mono text-2xl font-bold tabular-nums mt-1.5 ${
              scopedKpis.roi >= 0 ? 'text-[#1D8F59]' : 'text-[#C2410C]'
            }`}
          >
            {scopedKpis.roi >= 0 ? `+${scopedKpis.roi}%` : `${scopedKpis.roi}%`}
          </p>
          <p className="text-xs text-[#526872] mt-1 tabular-nums">
            Net {formatInrCompact(scopedKpis.net)} · Top: {formatShortSource(scopedKpis.topRoiSource)}
          </p>
        </div>

        <div className="glass-panel rounded-xl p-5">
          <p className="text-xs font-medium text-[#526872]">Spend vs Attributed Value</p>
          <p className="font-mono text-2xl font-bold text-[#063B47] tabular-nums mt-1.5">
            {formatInrCompact(scopedKpis.revenue)}
          </p>
          <p className="text-xs text-[#526872] mt-1 tabular-nums">
            {formatInrCompact(scopedKpis.spend)} spent ({PERIOD_OPTIONS.find((p) => p.id === period)?.label})
          </p>
        </div>

        <div className="glass-panel rounded-xl p-5">
          <p className="text-xs font-medium text-[#526872]">App-to-Hire Conversion</p>
          <p className="font-mono text-2xl font-bold text-[#063B47] tabular-nums mt-1.5">
            {scopedKpis.conv}%
          </p>
          <p className="text-xs text-[#526872] mt-1 tabular-nums">
            {scopedKpis.hires} hires from {scopedKpis.apps} apps · Best: {formatShortSource(scopedKpis.topConvSource)}
          </p>
        </div>

        <div className="glass-panel rounded-xl p-5">
          <p className="text-xs font-medium text-[#526872]">Blended Cost Per Hire</p>
          <p className="font-mono text-2xl font-bold text-[#063B47] tabular-nums mt-1.5">
            {scopedKpis.cph > 0 ? formatInrCompact(scopedKpis.cph) : '—'}
          </p>
          <p className="text-xs text-[#526872] mt-1 tabular-nums">
            CPA {scopedKpis.cpa > 0 ? formatInrCompact(scopedKpis.cpa) : '—'} · Avg {analytics.kpis.avgTimeToHireDays}d to hire
          </p>
        </div>
      </div>

      {/* Core 4 Channels Spotlight Strip */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#063B47]">
            Core Channel Performance
          </h2>
          {selectedChannel && (
            <button
              type="button"
              onClick={() => setSelectedChannel(null)}
              className="text-xs font-medium text-[#0D6472] hover:underline whitespace-nowrap"
            >
              Clear selection ({selectedChannel})
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {coreRows.map((ch) => {
            const isSelected = selectedChannel === ch.source;
            const status = STATUS_META[ch.performanceStatus];
            const barWidth = Math.min(100, Math.max(4, ch.conversionRate * 2));
            return (
              <button
                key={ch.source}
                type="button"
                onClick={() => setSelectedChannel(isSelected ? null : ch.source)}
                className={`glass-panel rounded-xl p-5 text-left transition-colors ${
                  isSelected
                    ? 'border-[#0D6472] bg-[#F6FBFD] ring-1 ring-[#0D6472]'
                    : 'hover:border-[#0D6472]/60'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-[#063B47] truncate">
                    {ch.source === 'Employee Referral' ? 'Referrals' : ch.source}
                  </span>
                  <span className={`text-xs font-medium whitespace-nowrap ${status.colorClass}`}>
                    {status.label}
                  </span>
                </div>

                <div className="mt-3 flex items-baseline justify-between gap-2">
                  <div>
                    <p className="font-mono text-xl font-bold text-[#063B47] tabular-nums">
                      {ch.roiPercent >= 0 ? `+${ch.roiPercent}%` : `${ch.roiPercent}%`}
                    </p>
                    <p className="text-[11px] text-[#526872]">ROI</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-lg font-semibold text-[#0D6472] tabular-nums">
                      {ch.conversionRate}%
                    </p>
                    <p className="text-[11px] text-[#526872]">Conversion</p>
                  </div>
                </div>

                <div className="mt-3 h-1.5 w-full rounded-full bg-[#E7F0F5] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${ch.applications > 0 ? barWidth : 0}%`,
                      backgroundColor: CHANNEL_COLORS[ch.source] || '#0D6472',
                    }}
                  />
                </div>

                <p className="mt-3 text-xs text-[#526872] font-mono tabular-nums">
                  {ch.applications} apps · {ch.hiresCount} hires · {ch.costPerHire > 0 ? `${formatInrCompact(ch.costPerHire)} CPH` : 'No hires'}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Primary Visualization Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Chart 1: Spend vs Attributed Value & ROI % */}
        <div className="lg:col-span-7 glass-panel rounded-xl p-6 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#063B47]">
                Spend vs Attributed Value & ROI %
              </h2>
              <p className="text-xs text-[#526872] mt-0.5">
                Realized joined value and weighted selected pipeline compared against prorated channel spend.
              </p>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={roiChartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#526872' }} axisLine={{ stroke: '#DCE7EE' }} tickLine={false} />
                <YAxis
                  yAxisId="left"
                  tickFormatter={(v) => formatInrCompact(Number(v))}
                  tick={{ fontSize: 11, fill: '#526872' }}
                  axisLine={false}
                  tickLine={false}
                  width={62}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 11, fill: '#1D8F59' }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 10,
                    border: '1px solid #DCE7EE',
                    boxShadow: '0 8px 24px -12px rgba(6,59,71,0.2)',
                    fontSize: 12,
                  }}
                  formatter={(value: unknown, name: unknown) => {
                    const label = String(name);
                    if (label === 'ROI %') return [`${Number(value)}%`, label];
                    return [formatInrCompact(Number(value)), label];
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="left" dataKey="spend" name="Channel Spend" fill="#B6CDD8" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Bar yAxisId="left" dataKey="revenue" name="Attributed Value" fill="#0D6472" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="roiPercent"
                  name="ROI %"
                  stroke="#1D8F59"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#1D8F59', strokeWidth: 0 }}
                  activeDot={{ r: 6 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Conversion Funnel Comparison (or selected channel drop-off) */}
        <div className="lg:col-span-5 glass-panel rounded-xl p-6 flex flex-col">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#063B47]">
                {selectedDetailRow
                  ? `${selectedDetailRow.source} Funnel Drop-off`
                  : 'Stage Conversion Comparison'}
              </h2>
              <p className="text-xs text-[#526872] mt-0.5">
                {selectedDetailRow
                  ? `${selectedDetailRow.applications} applicants progressing through screening to joining.`
                  : 'Click a Core Channel card above to inspect its individual drop-off counts.'}
              </p>
            </div>
          </div>
          {selectedDetailRow ? (
            <div className="flex-1 flex flex-col justify-between space-y-3 py-1">
              {[
                { label: 'Applications', count: selectedDetailRow.applications, pct: 100 },
                {
                  label: 'Screened',
                  count: selectedDetailRow.screened,
                  pct: selectedDetailRow.appToScreenRate,
                },
                {
                  label: 'Shortlisted',
                  count: selectedDetailRow.shortlisted,
                  pct: selectedDetailRow.applications
                    ? Math.round((selectedDetailRow.shortlisted / selectedDetailRow.applications) * 100)
                    : 0,
                },
                {
                  label: 'Interviewed',
                  count: selectedDetailRow.interviews,
                  pct: selectedDetailRow.applications
                    ? Math.round((selectedDetailRow.interviews / selectedDetailRow.applications) * 100)
                    : 0,
                },
                {
                  label: 'Selected / Hired',
                  count: selectedDetailRow.hiresCount,
                  pct: selectedDetailRow.conversionRate,
                },
                {
                  label: 'Joined',
                  count: selectedDetailRow.joined,
                  pct: selectedDetailRow.applications
                    ? Math.round((selectedDetailRow.joined / selectedDetailRow.applications) * 100)
                    : 0,
                },
              ].map((step) => (
                <div key={step.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#063B47]">{step.label}</span>
                    <span className="font-mono tabular-nums text-[#526872]">
                      {step.count} · {step.pct}%
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded bg-[#E7F0F5] overflow-hidden">
                    <div
                      className="h-full rounded"
                      style={{
                        width: `${Math.min(100, Math.max(0, step.pct))}%`,
                        backgroundColor: CHANNEL_COLORS[selectedDetailRow.source] || '#0D6472',
                      }}
                    />
                  </div>
                </div>
              ))}
              <div className="pt-2 border-t border-[#E7F0F5] flex items-center justify-between text-xs">
                <span className="text-[#526872]">Avg Match Score: <strong className="font-mono text-[#063B47]">{selectedDetailRow.avgMatchScore || '—'}%</strong></span>
                <button
                  type="button"
                  onClick={() => navigate(routeForSource(portal, selectedDetailRow.source))}
                  className="inline-flex items-center gap-1 font-medium text-[#0D6472] hover:underline whitespace-nowrap"
                >
                  Open channel
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={funnelChartData} margin={{ top: 8, right: 4, left: -12, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#526872' }} axisLine={{ stroke: '#DCE7EE' }} tickLine={false} />
                  <YAxis tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: '#526872' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 10,
                      border: '1px solid #DCE7EE',
                      fontSize: 12,
                    }}
                    formatter={(v: unknown) => [`${Number(v)}%`]}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Screened %" fill="#9CC5D3" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="Interview %" fill="#2896E6" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="Conversion %" fill="#2BB673" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Secondary Visualization Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Chart 3: 6-Month Acquisition & Efficiency Trend */}
        <div className="lg:col-span-7 glass-panel rounded-xl p-6 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#063B47]">
                6-Month Source Trend
              </h2>
              <p className="text-xs text-[#526872] mt-0.5">
                Dec (Live) reflects active repository intake; Jul–Nov shows cohort benchmark scaled to current budgets.
              </p>
            </div>
            <div className="inline-flex items-center gap-0.5 p-1 bg-[#E7F0F5] rounded-lg self-start sm:self-center">
              {(
                [
                  { id: 'volume', label: 'Volume' },
                  { id: 'spend', label: 'Spend' },
                  { id: 'roi', label: 'ROI %' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTrendMode(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    trendMode === tab.id
                      ? 'bg-white text-[#063B47] shadow-xs'
                      : 'text-[#526872] hover:text-[#063B47]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {trendMode === 'volume' ? (
                <AreaChart data={analytics.monthlyTrend} margin={{ top: 8, right: 8, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#526872' }} axisLine={{ stroke: '#DCE7EE' }} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#526872' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #DCE7EE', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="LinkedIn" stackId="1" stroke="#0D6472" fill="#0D6472" fillOpacity={0.28} />
                  <Area type="monotone" dataKey="Naukri" stackId="1" stroke="#D9A314" fill="#F0C43C" fillOpacity={0.32} />
                  <Area type="monotone" dataKey="Indeed" stackId="1" stroke="#2896E6" fill="#2896E6" fillOpacity={0.24} />
                  <Area type="monotone" dataKey="Employee Referral" name="Referrals" stackId="1" stroke="#2BB673" fill="#2BB673" fillOpacity={0.3} />
                </AreaChart>
              ) : trendMode === 'spend' ? (
                <BarChart data={analytics.monthlyTrend} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#526872' }} axisLine={{ stroke: '#DCE7EE' }} tickLine={false} />
                  <YAxis tickFormatter={(v) => formatInrCompact(Number(v))} tick={{ fontSize: 11, fill: '#526872' }} axisLine={false} tickLine={false} width={60} />
                  <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #DCE7EE', fontSize: 12 }} formatter={(v: unknown) => [formatInrCompact(Number(v)), 'Monthly Spend']} />
                  <Bar dataKey="spend" name="Monthly Spend" fill="#0D6472" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              ) : (
                <AreaChart data={analytics.monthlyTrend} margin={{ top: 8, right: 8, left: -8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#526872' }} axisLine={{ stroke: '#DCE7EE' }} tickLine={false} />
                  <YAxis tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: '#526872' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #DCE7EE', fontSize: 12 }} formatter={(v: unknown) => [`${Number(v)}%`, 'Blended ROI']} />
                  <ReferenceLine y={0} stroke="#CBD5E1" />
                  <Area type="monotone" dataKey="roiPercent" name="Blended ROI %" stroke="#1D8F59" fill="#2BB673" fillOpacity={0.18} strokeWidth={2.5} />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 4: Efficiency Matrix (Cost Per Hire vs Conversion Rate) */}
        <div className="lg:col-span-5 glass-panel rounded-xl p-6 flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#063B47]">
              Efficiency Matrix (CPH vs Conversion)
            </h2>
            <p className="text-xs text-[#526872] mt-0.5">
              Top-left quadrant indicates lower cost per hire with higher candidate-to-hire conversion. Bubble size reflects applicant volume.
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 16, left: -4, bottom: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                <XAxis
                  type="number"
                  dataKey="costPerHire"
                  name="Cost Per Hire"
                  tickFormatter={(v) => formatInrCompact(Number(v))}
                  tick={{ fontSize: 11, fill: '#526872' }}
                  axisLine={{ stroke: '#DCE7EE' }}
                />
                <YAxis
                  type="number"
                  dataKey="conversionRate"
                  name="Conversion"
                  unit="%"
                  tick={{ fontSize: 11, fill: '#526872' }}
                  axisLine={{ stroke: '#DCE7EE' }}
                />
                <ZAxis type="number" dataKey="applications" range={[120, 420]} name="Applicants" />
                <ReferenceLine x={75000} stroke="#94A3B8" strokeDasharray="4 4" label={{ value: '₹75K target', position: 'top', fill: '#526872', fontSize: 10 }} />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0].payload as (typeof scatterData)[number];
                    return (
                      <div className="bg-white border border-[#DCE7EE] rounded-lg px-3 py-2 text-xs shadow-md">
                        <p className="font-semibold text-[#063B47]">{d.fullSource}</p>
                        <p className="font-mono tabular-nums text-[#526872] mt-1">
                          {d.hasHires ? `CPH: ${formatInrCompact(d.costPerHire)}` : 'CPH: Pending hire'}
                        </p>
                        <p className="font-mono tabular-nums text-[#526872]">Conversion: {d.conversionRate}%</p>
                        <p className="font-mono tabular-nums text-[#1D8F59]">ROI: {d.roiPercent}%</p>
                      </div>
                    );
                  }}
                />
                <Scatter data={scatterData}>
                  {scatterData.map((entry) => (
                    <Cell key={entry.fullSource} fill={entry.fill} />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Actionable Insights Strip (grounded in live server computation) */}
      {analytics.insights.length > 0 && (
        <section className="glass-panel rounded-xl p-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 md:divide-x md:divide-[#E7F0F5]">
            {analytics.insights.slice(0, 3).map((ins, idx) => (
              <div key={ins.id} className={idx > 0 ? 'md:pl-5' : ''}>
                <p
                  className={`text-xs font-semibold ${
                    ins.kind === 'positive'
                      ? 'text-[#1D8F59]'
                      : ins.kind === 'warning'
                        ? 'text-[#C2410C]'
                        : 'text-[#0D6472]'
                  }`}
                >
                  {ins.kind === 'positive'
                    ? 'Top performer'
                    : ins.kind === 'warning'
                      ? 'Spend watch'
                      : 'Growth lever'}
                </p>
                <p className="text-sm font-semibold text-[#063B47] mt-1">{ins.title}</p>
                <p className="text-xs text-[#526872] mt-1 leading-relaxed">{ins.detail}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Sortable, Searchable Source ROI & Funnel Matrix */}
      <section className="glass-panel rounded-xl overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-[#DCE7EE]">
          <div>
            <h2 className="text-sm font-semibold text-[#063B47]">
              Source-Wise Conversion & ROI Matrix
            </h2>
            <p className="text-xs text-[#526872] mt-0.5">
              Click column headers to sort or click a row to view its funnel breakdown above.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#526872] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter source or cost type..."
              className="w-full rounded-lg border border-[#DCE7EE] bg-[#F8FBFD] pl-9 pr-3 py-1.5 text-xs text-[#063B47] focus:bg-white"
            />
          </div>
        </div>

        {tableRows.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title="No matching candidate sources"
              description="Try clearing the search query or switching to All Sources."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setChannelScope('all');
                  }}
                  className="px-4 py-2 text-xs font-medium bg-[#063B47] text-white rounded-lg"
                >
                  Show All Sources
                </button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#F8FBFD] border-b border-[#DCE7EE] text-[#526872]">
                  {(
                    [
                      { key: 'source', label: 'Source', align: 'left' },
                      { key: 'applications', label: 'Apps', align: 'right' },
                      { key: 'appToScreenRate', label: 'Screen %', align: 'right' },
                      { key: 'screenToInterviewRate', label: 'Interview %', align: 'right' },
                      { key: 'hiresCount', label: 'Hires', align: 'right' },
                      { key: 'conversionRate', label: 'Conv. %', align: 'right' },
                      { key: 'avgMatchScore', label: 'Match', align: 'right' },
                      { key: 'avgTimeToHireDays', label: 'Time to Hire', align: 'right' },
                      { key: 'spend', label: 'Spend', align: 'right' },
                      { key: 'costPerHire', label: 'Cost / Hire', align: 'right' },
                      { key: 'attributedRevenue', label: 'Value', align: 'right' },
                      { key: 'roiPercent', label: 'ROI %', align: 'right' },
                    ] as { key: SortKey; label: string; align: 'left' | 'right' }[]
                  ).map((col) => (
                    <th
                      key={col.key}
                      className={`py-2.5 px-3 font-semibold whitespace-nowrap ${
                        col.align === 'right' ? 'text-right' : 'text-left pl-6'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={`inline-flex items-center gap-1 hover:text-[#063B47] transition-colors whitespace-nowrap ${
                          col.align === 'right' ? 'flex-row-reverse' : ''
                        }`}
                      >
                        {renderSortIcon(col.key)}
                        <span>{col.label}</span>
                      </button>
                    </th>
                  ))}
                  <th className="py-2.5 px-4 text-right font-semibold whitespace-nowrap pr-6">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7F0F5]">
                {tableRows.map((row) => {
                  const status = STATUS_META[row.performanceStatus];
                  const isSelected = selectedChannel === row.source;
                  return (
                    <tr
                      key={row.source}
                      onClick={() => setSelectedChannel(isSelected ? null : row.source)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#EDF6FA]' : 'hover:bg-[#F8FBFD]'
                      }`}
                    >
                      <td className="py-3 pl-6 pr-3 whitespace-nowrap">
                        <div className="font-semibold text-[#063B47]">{row.source}</div>
                        <div className="text-[11px] text-[#526872]">
                          {COST_TYPE_LABEL[row.costType]}
                          {row.isFocusChannel ? ' · Core' : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0C232B]">
                        {row.applications}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#526872]">
                        {row.appToScreenRate}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#526872]">
                        {row.screenToInterviewRate}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#063B47]">
                        {row.hiresCount}
                        <span className="text-[10px] font-normal text-[#526872] ml-1">
                          ({row.joined}J/{row.selected}S)
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#0D6472]">
                        {row.conversionRate}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#526872]">
                        {row.avgMatchScore > 0 ? `${row.avgMatchScore}%` : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#526872]">
                        {row.avgTimeToHireDays > 0 ? `${row.avgTimeToHireDays}d` : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0C232B]">
                        {formatInrCompact(row.spend)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0C232B]">
                        {row.costPerHire > 0 ? formatInrCompact(row.costPerHire) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#063B47]">
                        {formatInrCompact(row.attributedRevenue)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums font-bold ${
                          row.roiPercent > 0
                            ? 'text-[#1D8F59]'
                            : row.roiPercent < 0
                              ? 'text-[#C2410C]'
                              : 'text-[#526872]'
                        }`}
                      >
                        {row.roiPercent > 0 ? `+${row.roiPercent}%` : `${row.roiPercent}%`}
                      </td>
                      <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                        <span className={`font-medium ${status.colorClass}`}>{status.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
