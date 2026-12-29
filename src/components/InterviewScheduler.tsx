import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  MapPin,
  Phone,
  RefreshCw,
  Star,
  Users,
  Video,
  XCircle,
} from 'lucide-react';
import { StatusLabel } from './StateViews';
import { PanelScorecardDrawer } from './PanelScorecardDrawer';
import { useToast } from './ToastProvider';
import { downloadInterviewIcs } from '../utils/ics';
import type { Application, Interview } from '../../shared/types.ts';

interface InterviewSchedulerProps {
  applications: Application[];
  interviews: Interview[];
  defaultApplicationId: string;
  onSchedule: (payload: {
    applicationId: string;
    round: Interview['round'];
    scheduledDate: string;
    scheduledTime: string;
    durationMinutes: number;
    mode: Interview['mode'];
    interviewers: string[];
  }) => Promise<void>;
  onUpdateInterview: (
    interviewId: string,
    updates: {
      status?: Interview['status'];
      scheduledDate?: string;
      scheduledTime?: string;
      mode?: Interview['mode'];
      feedback?: string;
    }
  ) => Promise<void>;
  onSubmitScorecard: (
    interviewId: string,
    payload: {
      ratings: {
        technical: number;
        problemSolving: number;
        architecture: number;
        communication: number;
        roleAlignment: number;
      };
      recommendation: 'strong_hire' | 'hire' | 'hold' | 'no_hire';
      strengths: string;
      concerns: string;
      advanceStage: 'none' | 'assessment' | 'offer';
    }
  ) => Promise<void>;
}

const TIME_SLOTS = [
  '09:30 AM IST',
  '10:00 AM IST',
  '11:00 AM IST',
  '12:30 PM IST',
  '02:00 PM IST',
  '03:30 PM IST',
  '04:30 PM IST',
  '05:30 PM IST',
];

const PANEL_SUGGESTIONS = [
  'Siddharth Rao',
  'Ananya Menon',
  'Vikram Desai',
  'Priya Nair',
];

type StatusFilter = 'all' | 'scheduled' | 'completed' | 'reschedule_requested' | 'cancelled';

export const InterviewScheduler: React.FC<InterviewSchedulerProps> = ({
  applications,
  interviews,
  defaultApplicationId,
  onSchedule,
  onUpdateInterview,
  onSubmitScorecard,
}) => {
  const { notify } = useToast();
  const [applicationId, setApplicationId] = useState(
    defaultApplicationId || applications[0]?.id || ''
  );
  const [round, setRound] = useState<Interview['round']>('Technical Screen');
  const [scheduledDate, setScheduledDate] = useState('2026-12-28');
  const [scheduledTime, setScheduledTime] = useState('11:00 AM IST');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [mode, setMode] = useState<Interview['mode']>('Video');
  const [interviewersText, setInterviewersText] = useState('Siddharth Rao');
  const [submitting, setSubmitting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedDateFilter, setSelectedDateFilter] = useState<string>('all');

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<Interview | null>(null);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [newMode, setNewMode] = useState<Interview['mode']>('Video');

  // Structured Scorecard modal state
  const [scorecardTarget, setScorecardTarget] = useState<Interview | null>(null);
  const [panelTarget, setPanelTarget] = useState<Interview | null>(null);
  const [ratings, setRatings] = useState({
    technical: 4,
    problemSolving: 4,
    architecture: 4,
    communication: 4,
    roleAlignment: 4,
  });
  const [recommendation, setRecommendation] = useState<'strong_hire' | 'hire' | 'hold' | 'no_hire'>('hire');
  const [strengths, setStrengths] = useState('');
  const [concerns, setConcerns] = useState('');
  const [advanceStage, setAdvanceStage] = useState<'none' | 'assessment' | 'offer'>('none');
  const [savingScorecard, setSavingScorecard] = useState(false);

  // Detect candidate or panelist scheduling conflict live
  const conflictWarning = useMemo(() => {
    const panelList = interviewersText
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const activeApp = applications.find((a) => a.id === applicationId);
    return interviews.find(
      (iv) =>
        iv.status !== 'cancelled' &&
        iv.scheduledDate === scheduledDate &&
        iv.scheduledTime.toLowerCase() === scheduledTime.toLowerCase() &&
        (iv.candidateId === activeApp?.candidateId ||
          iv.interviewers.some((p) => panelList.includes(p.toLowerCase())))
    );
  }, [interviews, scheduledDate, scheduledTime, interviewersText, applicationId, applications]);

  const summary = useMemo(() => {
    const scheduled = interviews.filter(
      (i) => i.status === 'scheduled' || i.status === 'confirmed'
    ).length;
    const completed = interviews.filter((i) => i.status === 'completed').length;
    const reschedule = interviews.filter((i) => i.status === 'reschedule_requested').length;
    const cancelled = interviews.filter((i) => i.status === 'cancelled').length;
    return { scheduled, completed, reschedule, cancelled };
  }, [interviews]);

  const dateBuckets = useMemo(() => {
    const map = new Map<string, number>();
    for (const iv of interviews) {
      map.set(iv.scheduledDate, (map.get(iv.scheduledDate) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 7);
  }, [interviews]);

  const filteredInterviews = useMemo(() => {
    return interviews
      .filter((iv) => (statusFilter === 'all' ? true : iv.status === statusFilter))
      .filter((iv) =>
        selectedDateFilter === 'all' ? true : iv.scheduledDate === selectedDateFilter
      );
  }, [interviews, statusFilter, selectedDateFilter]);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    const interviewers = interviewersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!applicationId || interviewers.length === 0) return;
    setSubmitting(true);
    try {
      await onSchedule({
        applicationId,
        round,
        scheduledDate,
        scheduledTime,
        durationMinutes,
        mode,
        interviewers,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const addPanelist = (name: string) => {
    const existing = interviewersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (existing.includes(name)) return;
    setInterviewersText([...existing, name].join(', '));
  };

  const copyMeetingLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      notify('Meeting link copied', 'success');
    } catch {
      notify('Unable to copy link', 'warning');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Scheduled Rounds', value: summary.scheduled, icon: Calendar, bg: 'bg-[#E7F3F8]', color: 'text-[#072D3C]' },
          { label: 'Completed Rounds', value: summary.completed, icon: CheckCircle2, bg: 'bg-[#E7F6EF]', color: 'text-[#21963A]' },
          { label: 'Reschedule Queue', value: summary.reschedule, icon: RefreshCw, bg: 'bg-[#FEF7DE]', color: 'text-[#A67806]' },
          { label: 'Cancelled', value: summary.cancelled, icon: XCircle, bg: 'bg-[#FDECEC]', color: 'text-[#C62427]' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="glass-panel rounded-2xl p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-[#526872]">{card.label}</p>
                <p className="font-mono text-2xl font-bold text-[#072D3C] tabular-nums mt-0.5">{card.value}</p>
              </div>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${card.bg}`}>
                <Icon className={`w-5 h-5 ${card.color}`} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Split Workspace: Booking Form + Schedule Board */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Schedule Interview Card (matching Panel 8 of NISI reference) */}
        <form
          onSubmit={handleBook}
          className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4"
        >
          <div className="pb-3 border-b border-[#E7F0F5]">
            <h2 className="text-base font-bold text-[#072D3C]">Schedule Interview</h2>
            <p className="text-xs text-[#526872] mt-0.5">
              Automated invite email &amp; calendar conflict check included
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#072D3C] mb-1">Candidate &amp; Role</label>
            <select
              value={applicationId}
              onChange={(e) => setApplicationId(e.target.value)}
              className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2.5 text-sm text-[#072D3C]"
            >
              {applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.candidateName} — {a.jobTitle} ({a.matching?.matchPercentage ?? '—'}%)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#072D3C] mb-1">Round</label>
              <select
                value={round}
                onChange={(e) => setRound(e.target.value as Interview['round'])}
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2.5 text-xs text-[#072D3C]"
              >
                <option>Technical Screen</option>
                <option>System Design</option>
                <option>Hiring Manager</option>
                <option>Executive Final</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#072D3C] mb-1">Duration</label>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2.5 text-xs text-[#072D3C]"
              >
                <option value={30}>30 minutes</option>
                <option value={45}>45 minutes</option>
                <option value={60}>60 minutes</option>
                <option value={90}>90 minutes</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#072D3C] mb-1">Interview Mode</label>
            <div className="grid grid-cols-3 gap-2">
              {(['Video', 'On-site', 'Phone'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    mode === m
                      ? 'bg-[#072D3C] border-[#072D3C] text-white'
                      : 'bg-[#F4F8FA] border-[#DCE7EE] text-[#526872] hover:text-[#072D3C]'
                  }`}
                >
                  {m === 'Video' && <Video className="w-3.5 h-3.5" />}
                  {m === 'On-site' && <MapPin className="w-3.5 h-3.5" />}
                  {m === 'Phone' && <Phone className="w-3.5 h-3.5" />}
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#072D3C] mb-1">Select Date</label>
            <input
              type="date"
              required
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3.5 py-2.5 text-sm text-[#072D3C]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#072D3C] mb-1.5">Select Time Slot</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1.5">
              {TIME_SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setScheduledTime(slot)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
                    scheduledTime === slot
                      ? 'bg-[#0095D9] border-[#0095D9] text-white'
                      : 'bg-[#F4F8FA] border-[#DCE7EE] text-[#072D3C] hover:border-[#0095D9]'
                  }`}
                >
                  {slot}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#072D3C] mb-1">Interview Panelists</label>
            <input
              required
              value={interviewersText}
              onChange={(e) => setInterviewersText(e.target.value)}
              placeholder="Comma-separated interviewer names"
              className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3.5 py-2 text-xs text-[#072D3C]"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {PANEL_SUGGESTIONS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => addPanelist(p)}
                  className="text-[11px] px-2 py-0.5 rounded-md border border-[#DCE7EE] bg-white text-[#526872] hover:text-[#072D3C] hover:border-[#0095D9]"
                >
                  + {p}
                </button>
              ))}
            </div>
          </div>

          {conflictWarning && (
            <div className="rounded-xl bg-[#FEF7DE] border border-[#F5C018]/60 p-3 text-xs text-[#5C4408] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#A67806] shrink-0 mt-0.5" />
              <span>
                <strong>Schedule conflict detected:</strong> {conflictWarning.candidateName} ({conflictWarning.round}) is already booked at {conflictWarning.scheduledTime} on {conflictWarning.scheduledDate}.
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl text-sm font-bold bg-[#072D3C] hover:bg-[#0D4A5E] text-white shadow-sm disabled:opacity-55 transition-colors"
          >
            {submitting ? 'Booking...' : 'Book Interview & Notify Candidate'}
          </button>
        </form>

        {/* Right: Upcoming Calendar Strip + Manageable Rounds List */}
        <div className="lg:col-span-7 space-y-4">
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[#526872]">
                Filter by Date
              </span>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'scheduled', label: 'Scheduled' },
                    { id: 'completed', label: 'Completed' },
                    { id: 'reschedule_requested', label: 'Reschedule' },
                    { id: 'cancelled', label: 'Cancelled' },
                  ] as { id: StatusFilter; label: string }[]
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStatusFilter(s.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                      statusFilter === s.id
                        ? 'bg-[#072D3C] text-white'
                        : 'bg-[#F4F8FA] text-[#526872] hover:text-[#072D3C]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {dateBuckets.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDateFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    selectedDateFilter === 'all'
                      ? 'bg-[#0095D9] border-[#0095D9] text-white'
                      : 'bg-white border-[#DCE7EE] text-[#072D3C]'
                  }`}
                >
                  All Dates ({interviews.length})
                </button>
                {dateBuckets.map(([date, count]) => (
                  <button
                    key={date}
                    type="button"
                    onClick={() => setSelectedDateFilter(date)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-mono font-semibold border transition-colors ${
                      selectedDateFilter === date
                        ? 'bg-[#0095D9] border-[#0095D9] text-white'
                        : 'bg-white border-[#DCE7EE] text-[#072D3C] hover:border-[#0095D9]'
                    }`}
                  >
                    {date} ({count})
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            {filteredInterviews.length === 0 ? (
              <div className="glass-panel rounded-2xl p-10 text-center text-xs text-[#526872]">
                No interviews match the selected date or status filter.
              </div>
            ) : (
              filteredInterviews.map((iv) => (
                <article
                  key={iv.id}
                  className="glass-panel rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-[#072D3C]">{iv.candidateName}</h3>
                        <StatusLabel
                          status={iv.status}
                          tone={
                            iv.status === 'completed'
                              ? 'success'
                              : iv.status === 'cancelled'
                                ? 'error'
                                : iv.status === 'reschedule_requested'
                                  ? 'warning'
                                  : 'info'
                          }
                        />
                        {typeof iv.rating === 'number' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-[#A67806] bg-[#FEF7DE] border border-[#F5C018]/50 px-2 py-0.5 rounded-md">
                            <Star className="w-3 h-3 fill-[#F5C018] text-[#F5C018]" /> {iv.rating}/5
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#526872] mt-0.5">
                        {iv.jobTitle} · {iv.round} · {iv.mode}
                      </p>
                    </div>
                    <div className="text-xs font-mono text-[#072D3C] sm:text-right shrink-0">
                      <p className="font-bold">{iv.scheduledDate}</p>
                      <p className="text-[#0095D9] flex items-center sm:justify-end gap-1 mt-0.5">
                        <Clock className="w-3 h-3" /> {iv.scheduledTime} · {iv.durationMinutes}m
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E7F0F5] text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[#526872]">
                      <Users className="w-3.5 h-3.5 text-[#072D3C]" />
                      {iv.interviewers.join(', ')}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {iv.mode === 'Video' && iv.meetingLink && (
                        <button
                          type="button"
                          onClick={() => copyMeetingLink(iv.meetingLink)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DCE7EE] bg-white text-[11px] font-medium text-[#072D3C] hover:border-[#0095D9]"
                        >
                          <Copy className="w-3 h-3" /> Copy link
                        </button>
                      )}
                      {iv.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => {
                            downloadInterviewIcs({
                              id: iv.id,
                              jobTitle: iv.jobTitle,
                              round: iv.round,
                              scheduledDate: iv.scheduledDate,
                              scheduledTime: iv.scheduledTime,
                              durationMinutes: iv.durationMinutes,
                              mode: iv.mode,
                              meetingLink: iv.meetingLink,
                              attendeeSummary: `${iv.candidateName}, ${iv.interviewers.join(', ')}`,
                            });
                            notify('Calendar invite downloaded (.ics)', 'success');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DCE7EE] bg-white text-[11px] font-medium text-[#0D6472] hover:border-[#0D6472]"
                        >
                          <Download className="w-3 h-3" /> .ICS
                        </button>
                      )}
                      {iv.status !== 'cancelled' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setPanelTarget(iv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#CFE3EA] bg-[#E7F3F8] hover:bg-[#D4EAF3] text-[#063B47] text-[11px] font-semibold"
                          >
                            <Users className="w-3 h-3 text-[#0D6472]" /> Panel Votes{iv.panelScorecards?.length ? ` (${iv.panelScorecards.length})` : ''}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setScorecardTarget(iv);
                              setStrengths('');
                              setConcerns('');
                              setRecommendation('hire');
                              setAdvanceStage('none');
                              setRatings({ technical: 4, problemSolving: 4, architecture: 4, communication: 4, roleAlignment: 4 });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#072D3C] hover:bg-[#0D4A5E] text-white text-[11px] font-semibold"
                          >
                            <ClipboardCheck className="w-3 h-3 text-[#F5C018]" /> {typeof iv.rating === 'number' ? 'Update Scorecard' : 'Scorecard'}
                          </button>
                        </>
                      )}
                      {iv.status !== 'completed' && iv.status !== 'cancelled' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateInterview(iv.id, { status: 'completed' })
                            }
                            className="px-2.5 py-1 rounded-lg bg-[#39B54A] hover:bg-[#2F9E3F] text-white text-[11px] font-semibold"
                          >
                            Mark Completed
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRescheduleTarget(iv);
                              setNewDate(iv.scheduledDate);
                              setNewTime(iv.scheduledTime);
                              setNewMode(iv.mode);
                            }}
                            className="px-2.5 py-1 rounded-lg border border-[#DCE7EE] bg-[#F4F8FA] text-[#072D3C] text-[11px] font-semibold hover:border-[#0095D9]"
                          >
                            Reschedule
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateInterview(iv.id, { status: 'cancelled' })
                            }
                            className="px-2.5 py-1 rounded-lg border border-[#E02D30]/40 text-[#C62427] text-[11px] font-semibold hover:bg-[#E02D30]/10"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#072D3C]/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#DCE7EE] space-y-4">
            <div>
              <h3 className="text-base font-bold text-[#072D3C]">Reschedule Interview</h3>
              <p className="text-xs text-[#526872] mt-0.5">
                {rescheduleTarget.candidateName} · {rescheduleTarget.round}
              </p>
            </div>
            <div className="space-y-3">
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2 text-sm text-[#072D3C]"
              />
              <select
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2 text-sm text-[#072D3C]"
              >
                {TIME_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
              <select
                value={newMode}
                onChange={(e) => setNewMode(e.target.value as Interview['mode'])}
                className="w-full rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2 text-sm text-[#072D3C]"
              >
                <option value="Video">Video</option>
                <option value="On-site">On-site</option>
                <option value="Phone">Phone</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-[#DCE7EE] text-[#526872]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onUpdateInterview(rescheduleTarget.id, {
                    scheduledDate: newDate,
                    scheduledTime: newTime,
                    mode: newMode,
                    status: 'scheduled',
                  });
                  setRescheduleTarget(null);
                }}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-[#072D3C] text-white"
              >
                Save New Slot
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Structured Interview Scorecard Modal */}
      {scorecardTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#072D3C]/55 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl border border-[#DCE7EE] overflow-hidden">
            <header className="bg-[#072D3C] text-white px-6 py-4 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base font-bold">Structured Interview Scorecard</h3>
                <p className="text-xs text-[#B8CED8]">{scorecardTarget.candidateName} · {scorecardTarget.round}</p>
              </div>
              <span className="font-mono text-lg font-extrabold text-[#F5C018]">
                {((ratings.technical + ratings.problemSolving + ratings.architecture + ratings.communication + ratings.roleAlignment) / 5).toFixed(1)}/5
              </span>
            </header>
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {(
                [
                  { key: 'technical', label: 'Technical Depth' },
                  { key: 'problemSolving', label: 'Problem Solving' },
                  { key: 'architecture', label: 'System Design & Architecture' },
                  { key: 'communication', label: 'Communication & Collaboration' },
                  { key: 'roleAlignment', label: 'Role Alignment' },
                ] as { key: keyof typeof ratings; label: string }[]
              ).map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[#072D3C]">{item.label}</span>
                  <div className="inline-flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRatings((prev) => ({ ...prev, [item.key]: star }))}
                        aria-label={`Rate ${item.label} ${star} out of 5`}
                        className="p-0.5"
                      >
                        <Star
                          className={`w-5 h-5 transition-colors ${
                            ratings[item.key] >= star ? 'fill-[#F5C018] text-[#F5C018]' : 'text-[#CBD7DF]'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#E7F0F5]">
                <div>
                  <label className="block text-xs font-semibold text-[#072D3C] mb-1">Recommendation</label>
                  <select
                    value={recommendation}
                    onChange={(e) => setRecommendation(e.target.value as typeof recommendation)}
                    className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-2.5 py-2 text-xs text-[#072D3C]"
                  >
                    <option value="strong_hire">Strong Hire</option>
                    <option value="hire">Hire</option>
                    <option value="hold">Hold / Debrief</option>
                    <option value="no_hire">No Hire</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#072D3C] mb-1">Auto-Advance Stage</label>
                  <select
                    value={advanceStage}
                    onChange={(e) => setAdvanceStage(e.target.value as typeof advanceStage)}
                    className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-2.5 py-2 text-xs text-[#072D3C]"
                  >
                    <option value="none">Keep Current Stage</option>
                    <option value="assessment">Move to Assessment</option>
                    <option value="offer">Move to Offer</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#072D3C] mb-1">Key Strengths (required)</label>
                <textarea
                  rows={2}
                  value={strengths}
                  onChange={(e) => setStrengths(e.target.value)}
                  placeholder="Document concrete evidence from interview answers..."
                  className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2 text-xs text-[#0C232B]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072D3C] mb-1">Risks / Follow-up Areas</label>
                <textarea
                  rows={2}
                  value={concerns}
                  onChange={(e) => setConcerns(e.target.value)}
                  placeholder="Optional areas for the next round or debrief..."
                  className="w-full rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3 py-2 text-xs text-[#0C232B]"
                />
              </div>
            </div>
            <footer className="px-6 py-3.5 border-t border-[#DCE7EE] bg-white flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setScorecardTarget(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-[#DCE7EE] text-[#526872]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingScorecard || strengths.trim().length < 4}
                onClick={async () => {
                  setSavingScorecard(true);
                  try {
                    await onSubmitScorecard(scorecardTarget.id, {
                      ratings,
                      recommendation,
                      strengths: strengths.trim(),
                      concerns: concerns.trim(),
                      advanceStage,
                    });
                    setScorecardTarget(null);
                  } finally {
                    setSavingScorecard(false);
                  }
                }}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-[#39B54A] hover:bg-[#2F9E3F] text-white disabled:opacity-45"
              >
                {savingScorecard ? 'Saving...' : 'Submit Scorecard'}
              </button>
            </footer>
          </div>
        </div>
      )}
      <PanelScorecardDrawer
        interview={panelTarget}
        onClose={() => setPanelTarget(null)}
        onUpdated={() => {
          // trigger parent refresh softly if callback exists
          if (panelTarget) {
            void onUpdateInterview(panelTarget.id, {});
          }
        }}
      />
    </div>
  );
};
