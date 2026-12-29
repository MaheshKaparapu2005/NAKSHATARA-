import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Send,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type { StageSlaAlert } from '../../shared/types.ts';

interface StageSlaBannerProps {
  compact?: boolean;
  onNudgeSent?: () => void;
}

export const StageSlaBanner: React.FC<StageSlaBannerProps> = ({
  compact = false,
  onNudgeSent,
}) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [alerts, setAlerts] = useState<StageSlaAlert[]>([]);
  const [overdueCount, setOverdueCount] = useState(0);
  const [warningCount, setWarningCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'overdue' | 'warning'>('all');
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        alerts: StageSlaAlert[];
        overdueCount: number;
        warningCount: number;
      }>('/api/hr/sla-alerts');
      setAlerts(res.alerts || []);
      setOverdueCount(res.overdueCount || 0);
      setWarningCount(res.warningCount || 0);
    } catch {
      // keep silent in non-critical dashboard widget
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const sendNudge = async (alert: StageSlaAlert) => {
    setSendingId(alert.applicationId);
    try {
      await apiFetch(`/api/hr/sla-alerts/${encodeURIComponent(alert.applicationId)}/nudge`, {
        method: 'POST',
        body: JSON.stringify({
          message: alert.suggestedNudge,
          channel: 'candidate',
        }),
      });
      setSentIds((prev) => new Set(prev).add(alert.applicationId));
      notify(`Follow-up nudge sent for ${alert.candidateName}`, 'success');
      onNudgeSent?.();
    } catch (err) {
      notify('Could not send nudge', 'error', (err as Error).message);
    } finally {
      setSendingId(null);
    }
  };

  if (loading) {
    return (
      <div className="glass-panel rounded-2xl p-4 flex items-center gap-2 text-xs text-[#526872]">
        <Loader2 className="w-4 h-4 animate-spin text-[#0D6472]" /> Checking stage SLA health...
      </div>
    );
  }

  if (alerts.length === 0) {
    return (
      <div className="rounded-2xl border border-[#BCEAD2] bg-[#E8F8F0] px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs font-semibold text-[#146B41]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>All active applications are moving within configured stage SLAs.</span>
        </div>
        <button
          type="button"
          onClick={() => void loadAlerts()}
          className="p-1.5 rounded-lg hover:bg-black/5 text-[#146B41]"
          aria-label="Refresh SLA status"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  const visible = alerts
    .filter((a) => (filter === 'all' ? true : a.severity === filter))
    .slice(0, compact ? 4 : 12);

  return (
    <section className="glass-panel rounded-2xl overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#DCE7EE] flex flex-wrap items-center justify-between gap-3 bg-[#F8FBFD]">
        <div className="flex items-center gap-2.5">
          <BellRing className="w-4 h-4 text-[#E94B3C]" />
          <h3 className="text-sm font-bold text-[#063B47]">Stage SLA Alerts & Follow-Up Nudges</h3>
          {overdueCount > 0 && (
            <span className="px-2 py-0.5 rounded-md border border-[#F6C8C3] bg-[#FDECEA] text-[#B42318] text-[10px] font-bold font-mono">
              {overdueCount} OVERDUE
            </span>
          )}
          {warningCount > 0 && (
            <span className="px-2 py-0.5 rounded-md border border-[#F0D98A] bg-[#FFF8E1] text-[#8A6204] text-[10px] font-bold font-mono">
              {warningCount} DUE SOON
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {(['all', 'overdue', 'warning'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize border transition-colors ${
                filter === f
                  ? 'bg-[#063B47] text-white border-[#063B47]'
                  : 'bg-white text-[#526872] border-[#DCE7EE]'
              }`}
            >
              {f}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void loadAlerts()}
            aria-label="Refresh SLA alerts"
            className="p-1.5 rounded-lg border border-[#DCE7EE] bg-white text-[#063B47] hover:bg-[#E7F3F8]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="divide-y divide-[#E7F0F5]">
        {visible.map((a) => {
          const isSent = sentIds.has(a.applicationId);
          return (
            <div
              key={a.applicationId}
              className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F3F8FB] transition-colors"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${
                      a.severity === 'overdue'
                        ? 'bg-[#FDECEA] text-[#B42318] border-[#F6C8C3]'
                        : 'bg-[#FFF8E1] text-[#8A6204] border-[#F0D98A]'
                    }`}
                  >
                    {a.severity === 'overdue' ? (
                      <AlertTriangle className="w-3 h-3" />
                    ) : (
                      <Clock className="w-3 h-3" />
                    )}
                    {a.daysInStage}d / {a.thresholdDays}d SLA
                  </span>
                  <p className="text-sm font-bold text-[#063B47] truncate">{a.candidateName}</p>
                  <span className="text-xs text-[#526872] truncate">· {a.jobTitle}</span>
                </div>
                <p className="text-xs text-[#526872]">
                  Stage: <span className="font-semibold text-[#0D6472] uppercase">{a.stage.replace(/_/g, ' ')}</span> · {a.department}
                </p>
              </div>
              <button
                type="button"
                disabled={sendingId === a.applicationId || isSent}
                onClick={() => void sendNudge(a)}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors ${
                  isSent
                    ? 'bg-[#E8F8F0] text-[#146B41] border border-[#BCEAD2]'
                    : 'bg-[#0D6472] hover:bg-[#063B47] text-white'
                } disabled:opacity-70`}
              >
                {sendingId === a.applicationId ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isSent ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                {isSent ? 'Nudge Sent' : 'Send Nudge'}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};
