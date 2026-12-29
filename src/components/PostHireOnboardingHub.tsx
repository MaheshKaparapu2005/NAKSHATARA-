import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Plus,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type { OnboardingProgressSummary } from '../../shared/types.ts';

interface OnboardingChecklistItem {
  id: string;
  item: string;
  completed: boolean;
  owner?: 'hr' | 'candidate' | 'it';
  dueDate?: string;
  completedAt?: string;
  completedBy?: string;
}

interface OnboardingRecord {
  offerId: string;
  applicationId: string;
  candidateId: string;
  candidateName: string;
  jobTitle: string;
  department: string;
  location: string;
  joiningDate: string;
  status: string;
  signedAt?: string;
  benchEmployeeId?: string;
  benchEmployeeCode?: string;
  transitionedToBenchAt?: string;
  checklist: OnboardingChecklistItem[];
  progress: OnboardingProgressSummary;
}

const OWNER_BADGE: Record<'hr' | 'candidate' | 'it', string> = {
  hr: 'bg-[#E7F3F8] text-[#0D6472] border-[#CFE3EA] dark:bg-[#133240] dark:text-[#7FD1E3] dark:border-[#245669]',
  candidate: 'bg-[#E8F8F0] text-[#146B41] border-[#BCEAD2] dark:bg-[#103828] dark:text-[#7DE0B0] dark:border-[#1E6145]',
  it: 'bg-[#FFF8E1] text-[#8A6204] border-[#F0D98A] dark:bg-[#3A2E0D] dark:text-[#F6D365] dark:border-[#695219]',
};

interface PostHireOnboardingHubProps {
  onTransitioned?: () => void;
}

export const PostHireOnboardingHub: React.FC<PostHireOnboardingHubProps> = ({ onTransitioned }) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [records, setRecords] = useState<OnboardingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draftTaskByOffer, setDraftTaskByOffer] = useState<Record<string, { item: string; owner: 'hr' | 'candidate' | 'it' }>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ records: OnboardingRecord[] }>('/api/hr/onboarding/checklists');
      setRecords(res.records || []);
    } catch (err) {
      notify('Could not load onboarding checklists', 'error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleTask = async (offerId: string, task: OnboardingChecklistItem) => {
    setBusyId(`${offerId}:${task.id}`);
    try {
      await apiFetch(`/api/hr/offers/${encodeURIComponent(offerId)}/onboarding`, {
        method: 'PATCH',
        body: JSON.stringify({ taskId: task.id, completed: !task.completed }),
      });
      await load();
    } catch (err) {
      notify('Update failed', 'error', (err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const addTask = async (offerId: string) => {
    const draft = draftTaskByOffer[offerId];
    if (!draft || draft.item.trim().length < 3) {
      notify('Enter a task title (min 3 characters)', 'warning');
      return;
    }
    setBusyId(`${offerId}:add`);
    try {
      await apiFetch(`/api/hr/offers/${encodeURIComponent(offerId)}/onboarding`, {
        method: 'PATCH',
        body: JSON.stringify({ newTask: { item: draft.item.trim(), owner: draft.owner } }),
      });
      setDraftTaskByOffer((prev) => ({ ...prev, [offerId]: { item: '', owner: 'hr' } }));
      notify('Onboarding task added', 'success');
      await load();
    } catch (err) {
      notify('Could not add task', 'error', (err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const moveToBench = async (rec: OnboardingRecord) => {
    setBusyId(`${rec.offerId}:bench`);
    try {
      const res = await apiFetch<{ employee: { employeeCode: string } }>(
        `/api/hr/offers/${encodeURIComponent(rec.offerId)}/transition-to-bench`,
        {
          method: 'POST',
          body: JSON.stringify({ overrideIncomplete: !rec.progress.readyForBench }),
        }
      );
      notify(
        'Transitioned to internal bench!',
        'success',
        `${rec.candidateName} is now active as ${res.employee.employeeCode}`
      );
      await load();
      onTransitioned?.();
    } catch (err) {
      notify('Bench transition failed', 'error', (err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const activeRecords = records.filter((r) => r.status === 'accepted' || r.status === 'released' || r.benchEmployeeId);

  return (
    <div className="glass-panel rounded-2xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E7F0F5] dark:border-[#1F3945]">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#E8F8F0] dark:bg-[#103828] flex items-center justify-center">
            <ClipboardCheck className="w-5 h-5 text-[#146B41] dark:text-[#7DE0B0]" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#072D3C]">Post-Hire Onboarding &amp; Bench Transition</h2>
            <p className="text-xs text-[#526872]">
              Track HR, IT, and candidate checklists after offer sign-off and move completed hires onto the active bench.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#F3F8FB] dark:bg-[#122630] border border-[#DCE7EE] dark:border-[#244454] text-xs font-mono font-bold text-[#063B47] dark:text-[#E6F0F4]">
          <Users className="w-3.5 h-3.5 text-[#0D6472] dark:text-[#66C7DC]" />
          {activeRecords.length} active
        </span>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#526872]">
          <Loader2 className="w-4 h-4 animate-spin text-[#0D6472]" /> Loading onboarding checklists...
        </div>
      ) : activeRecords.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#526872]">
          No released or accepted offers yet. Release an offer above to launch its onboarding checklist.
        </div>
      ) : (
        <div className="space-y-4">
          {activeRecords.map((rec) => {
            const draft = draftTaskByOffer[rec.offerId] || { item: '', owner: 'hr' as const };
            return (
              <div
                key={rec.offerId}
                className="rounded-2xl border border-[#DCE7EE] dark:border-[#244454] bg-white/80 dark:bg-[#0E1F27] p-4 space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-[#063B47] dark:text-[#E6F0F4]">{rec.candidateName}</h3>
                      <span className="text-[11px] font-medium text-[#526872]">{rec.jobTitle}</span>
                      {rec.benchEmployeeCode && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold bg-[#E8F8F0] text-[#146B41] border-[#BCEAD2] dark:bg-[#103828] dark:text-[#7DE0B0] dark:border-[#1E6145]">
                          <UserCheck className="w-3 h-3" /> Bench: {rec.benchEmployeeCode}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#526872] mt-0.5">
                      {rec.department} · {rec.location} · Joining {rec.joiningDate}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="text-right">
                      <p className="text-[11px] font-mono font-bold text-[#0D6472] dark:text-[#66C7DC]">
                        {rec.progress.completed}/{rec.progress.total} ({rec.progress.percent}%)
                      </p>
                      <div className="w-28 h-1.5 rounded-full bg-[#E7F0F5] dark:bg-[#1C3542] overflow-hidden mt-1">
                        <div
                          className="h-full rounded-full bg-[#2BB673] transition-all"
                          style={{ width: `${rec.progress.percent}%` }}
                        />
                      </div>
                    </div>
                    {!rec.benchEmployeeId && (
                      <button
                        type="button"
                        disabled={busyId === `${rec.offerId}:bench`}
                        onClick={() => void moveToBench(rec)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50 ${
                          rec.progress.readyForBench
                            ? 'bg-[#2BB673] hover:bg-[#239C62] text-white'
                            : 'bg-[#063B47] hover:bg-[#0D6472] text-white'
                        }`}
                      >
                        {busyId === `${rec.offerId}:bench` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        )}
                        {rec.progress.readyForBench ? 'Move to Active Bench' : 'Complete & Move to Bench'}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {rec.checklist.map((task) => {
                    const owner = task.owner || 'hr';
                    return (
                      <button
                        key={task.id}
                        type="button"
                        disabled={busyId === `${rec.offerId}:${task.id}`}
                        onClick={() => void toggleTask(rec.offerId, task)}
                        className={`flex items-start gap-2.5 text-left px-3 py-2 rounded-xl border transition-colors ${
                          task.completed
                            ? 'border-[#BCEAD2] bg-[#F2FBF6] dark:bg-[#0E291F] dark:border-[#1E6145]'
                            : 'border-[#DCE7EE] bg-[#F8FBFD] hover:border-[#0D6472] dark:bg-[#122630] dark:border-[#244454] dark:hover:border-[#52A9BD]'
                        }`}
                      >
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            task.completed ? 'text-[#1D8F59] dark:text-[#6EE0A7]' : 'text-[#9BB0BA] dark:text-[#5B7785]'
                          }`}
                        />
                        <div className="flex-1 min-w-0">
                          <p
                            className={`text-xs font-medium leading-snug ${
                              task.completed
                                ? 'line-through text-[#526872] dark:text-[#8DA7B3]'
                                : 'text-[#0C232B] dark:text-[#E6F0F4]'
                            }`}
                          >
                            {task.item}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${OWNER_BADGE[owner]}`}>
                              {owner}
                            </span>
                            {task.completedBy && (
                              <span className="text-[10px] text-[#526872]">Done by {task.completedBy}</span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {!rec.benchEmployeeId && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E7F0F5] dark:border-[#1F3945]">
                    <input
                      type="text"
                      value={draft.item}
                      onChange={(e) =>
                        setDraftTaskByOffer((prev) => ({
                          ...prev,
                          [rec.offerId]: { ...draft, item: e.target.value },
                        }))
                      }
                      placeholder="Add custom onboarding task..."
                      className="flex-1 min-w-[200px] rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-[#F3F8FB] dark:bg-[#122630] px-3 py-1.5 text-xs text-[#063B47] dark:text-[#E6F0F4]"
                    />
                    <select
                      value={draft.owner}
                      onChange={(e) =>
                        setDraftTaskByOffer((prev) => ({
                          ...prev,
                          [rec.offerId]: { ...draft, owner: e.target.value as 'hr' | 'candidate' | 'it' },
                        }))
                      }
                      className="rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-[#F3F8FB] dark:bg-[#122630] px-2.5 py-1.5 text-xs text-[#063B47] dark:text-[#E6F0F4]"
                    >
                      <option value="hr">Owner: HR</option>
                      <option value="candidate">Owner: Candidate</option>
                      <option value="it">Owner: IT</option>
                    </select>
                    <button
                      type="button"
                      disabled={busyId === `${rec.offerId}:add`}
                      onClick={() => void addTask(rec.offerId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Task
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
