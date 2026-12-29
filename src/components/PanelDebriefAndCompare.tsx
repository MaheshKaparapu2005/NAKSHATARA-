import React, { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  GitCompare,
  Loader2,
  MessageSquare,
  Send,
  Star,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type {
  InterviewerNudgeRecord,
  PanelComment,
  PanelScorecardRatings,
  PanelScorecardSummary,
} from '../../shared/types.ts';

interface MentionSuggestion {
  id: string;
  name: string;
  title: string;
  handle: string;
}

export const PanelCommentThread: React.FC<{ interviewId: string; candidateName: string }> = ({
  interviewId,
  candidateName,
}) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [comments, setComments] = useState<PanelComment[]>([]);
  const [suggestions, setSuggestions] = useState<MentionSuggestion[]>([]);
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ comments: PanelComment[]; mentionSuggestions: MentionSuggestion[] }>(
        `/api/hr/interviews/${encodeURIComponent(interviewId)}/panel-comments`
      );
      setComments(res.comments || []);
      setSuggestions(res.mentionSuggestions || []);
    } catch (err) {
      notify('Could not load debrief thread', 'error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, interviewId, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const insertMention = (handle: string) => {
    setBody((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${handle} `);
  };

  const handlePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (body.trim().length < 2) return;
    setPosting(true);
    try {
      const res = await apiFetch<{ comments: PanelComment[] }>(
        `/api/hr/interviews/${encodeURIComponent(interviewId)}/panel-comments`,
        {
          method: 'POST',
          body: JSON.stringify({ body: body.trim() }),
        }
      );
      setComments(res.comments || []);
      setBody('');
      notify('Comment posted', 'success', 'Mentioned teammates have been notified.');
    } catch (err) {
      notify('Could not post comment', 'error', (err as Error).message);
    } finally {
      setPosting(false);
    }
  };

  const renderHighlighted = (text: string) => {
    const parts = text.split(/(@[a-zA-Z0-9._-]+)/g);
    return parts.map((p, i) =>
      p.startsWith('@') ? (
        <span
          key={i}
          className="px-1 py-0.5 rounded bg-[#E7F3F8] dark:bg-[#163B4B] text-[#0D6472] dark:text-[#7FD1E3] font-semibold"
        >
          {p}
        </span>
      ) : (
        <React.Fragment key={i}>{p}</React.Fragment>
      )
    );
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#0D6472] dark:text-[#66C7DC]" />
          <h3 className="text-sm font-bold text-[#063B47] dark:text-[#E6F0F4]">
            Debrief Thread &amp; @Mentions — {candidateName}
          </h3>
        </div>
        <span className="text-[11px] font-mono text-[#526872]">{comments.length} message(s)</span>
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#526872]">
          <Loader2 className="w-4 h-4 animate-spin text-[#0D6472]" /> Loading discussion...
        </div>
      ) : comments.length === 0 ? (
        <p className="py-6 text-center text-xs text-[#526872]">
          No debrief comments yet. Tag a teammate with @mention to align on split scores.
        </p>
      ) : (
        <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
          {comments.map((c) => (
            <div
              key={c.id}
              className="rounded-xl border border-[#DCE7EE] dark:border-[#244454] bg-[#F8FBFD] dark:bg-[#122630] p-3.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-[#063B47] dark:text-[#E6F0F4]">{c.authorName}</span>
                  <span className="text-[11px] text-[#526872] ml-2">{c.authorTitle}</span>
                </div>
                <span className="text-[10px] font-mono text-[#6B808A]">
                  {new Date(c.createdAt).toLocaleString()}
                </span>
              </div>
              <p className="text-xs text-[#0C232B] dark:text-[#DCE8EE] leading-relaxed">
                {renderHighlighted(c.body)}
              </p>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handlePost} className="space-y-2.5 pt-2 border-t border-[#E7F0F5] dark:border-[#1F3945]">
        {suggestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase text-[#526872]">Quick @mention:</span>
            {suggestions.slice(0, 6).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => insertMention(s.handle)}
                className="px-2 py-0.5 rounded-md border border-[#DCE7EE] dark:border-[#244454] bg-white dark:bg-[#0E1F27] text-[10px] font-semibold text-[#0D6472] dark:text-[#7FD1E3] hover:bg-[#E7F3F8] dark:hover:bg-[#1B3A48]"
              >
                @{s.handle}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <input
            type="text"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Share debrief notes or type @name to notify a teammate..."
            className="flex-1 rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-[#F3F8FB] dark:bg-[#122630] px-3 py-2 text-xs text-[#063B47] dark:text-[#E6F0F4]"
          />
          <button
            type="submit"
            disabled={posting || body.trim().length < 2}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-semibold disabled:opacity-50"
          >
            {posting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Post
          </button>
        </div>
      </form>
    </div>
  );
};

export const PendingVoteNudgeBar: React.FC<{ interviewId: string; candidateName: string }> = ({
  interviewId,
  candidateName,
}) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [pending, setPending] = useState<string[]>([]);
  const [nudges, setNudges] = useState<InterviewerNudgeRecord[]>([]);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{
        items: Array<{
          interviewId: string;
          pendingInterviewers: string[];
          nudges: InterviewerNudgeRecord[];
        }>;
      }>('/api/hr/scorecards/pending-nudges');
      const match = (res.items || []).find((i) => i.interviewId === interviewId);
      setPending(match?.pendingInterviewers || []);
      setNudges(match?.nudges || []);
    } catch {
      // Non-blocking
    }
  }, [apiFetch, interviewId]);

  useEffect(() => {
    void load();
  }, [load]);

  const sendNudge = async (name?: string) => {
    setSending(true);
    try {
      const res = await apiFetch<{ sent: InterviewerNudgeRecord[]; nudges: InterviewerNudgeRecord[] }>(
        `/api/hr/interviews/${encodeURIComponent(interviewId)}/panel-nudges`,
        {
          method: 'POST',
          body: JSON.stringify(name ? { interviewerName: name } : {}),
        }
      );
      setNudges(res.nudges || []);
      notify(
        'Scorecard reminder sent',
        'success',
        `Nudged ${res.sent.map((s) => s.interviewerName).join(', ')} for ${candidateName}`
      );
    } catch (err) {
      notify('Could not send reminder', 'error', (err as Error).message);
    } finally {
      setSending(false);
    }
  };

  if (pending.length === 0 && nudges.length === 0) return null;

  return (
    <div className="rounded-xl border border-[#F0D98A] dark:border-[#695219] bg-[#FFF8E1] dark:bg-[#2F250C] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <BellRing className="w-4 h-4 text-[#8A6204] dark:text-[#F6D365] shrink-0" />
        <span className="font-bold text-[#6E4D03] dark:text-[#F6D365]">
          {pending.length > 0 ? `Pending votes: ${pending.join(', ')}` : 'All assigned panel votes recorded'}
        </span>
        {nudges[0] && (
          <span className="text-[11px] text-[#8A6204] dark:text-[#E5C975]">
            · Last nudged {new Date(nudges[0].sentAt).toLocaleTimeString()}
          </span>
        )}
      </div>
      {pending.length > 0 && (
        <button
          type="button"
          disabled={sending}
          onClick={() => void sendNudge()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#8A6204] hover:bg-[#6E4D03] text-white text-[11px] font-bold disabled:opacity-50"
        >
          {sending ? <Loader2 className="w-3 h-3 animate-spin" /> : <BellRing className="w-3 h-3" />}
          Send Reminder Nudge
        </button>
      )}
    </div>
  );
};

interface ComparisonRow {
  interviewId: string;
  candidateName: string;
  jobTitle: string;
  round: string;
  stage: string;
  weightedAverageScore: number;
  overallAverage: number;
  consensus: PanelScorecardSummary['consensus'];
  totalVotes: number;
  dimensionAverages: PanelScorecardRatings;
  skills: string[];
  experienceYears: number;
}

const COMPARE_DIMS: Array<{ key: keyof PanelScorecardRatings; label: string }> = [
  { key: 'technical', label: 'Technical Depth' },
  { key: 'problemSolving', label: 'Problem Solving' },
  { key: 'architecture', label: 'System Design' },
  { key: 'communication', label: 'Communication' },
  { key: 'roleAlignment', label: 'Role Alignment' },
];

export const SideBySideCandidateCompare: React.FC = () => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [rows, setRows] = useState<ComparisonRow[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await apiFetch<{ rows: ComparisonRow[] }>('/api/hr/scorecards/comparison');
        if (!active) return;
        setRows(res.rows || []);
        setSelected((res.rows || []).slice(0, 3).map((r) => r.interviewId));
      } catch (err) {
        notify('Could not load comparison matrix', 'error', (err as Error).message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [apiFetch, notify]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) {
        notify('Compare up to 4 candidates side-by-side', 'info');
        return prev;
      }
      return [...prev, id];
    });
  };

  const compared = rows.filter((r) => selected.includes(r.interviewId));

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GitCompare className="w-4 h-4 text-[#0D6472] dark:text-[#66C7DC]" />
          <h3 className="text-sm font-bold text-[#063B47] dark:text-[#E6F0F4]">
            Side-by-Side Candidate Comparison (Select up to 4)
          </h3>
        </div>
        <span className="text-[11px] font-mono text-[#526872]">{compared.length}/4 selected</span>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#526872]">
          <Loader2 className="w-4 h-4 animate-spin text-[#0D6472]" /> Loading candidates...
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {rows.map((r) => {
              const active = selected.includes(r.interviewId);
              return (
                <button
                  key={r.interviewId}
                  type="button"
                  onClick={() => toggle(r.interviewId)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                    active
                      ? 'bg-[#0D6472] text-white border-[#0D6472]'
                      : 'bg-[#F3F8FB] dark:bg-[#122630] text-[#063B47] dark:text-[#C5DBE4] border-[#DCE7EE] dark:border-[#244454]'
                  }`}
                >
                  {r.candidateName} ({r.weightedAverageScore}/100)
                </button>
              );
            })}
          </div>

          {compared.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#526872]">Select at least one candidate to compare.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#DCE7EE] dark:border-[#244454]">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F3F8FB] dark:bg-[#122630] border-b border-[#DCE7EE] dark:border-[#244454]">
                    <th className="px-4 py-3 font-bold text-[#063B47] dark:text-[#E6F0F4] w-44">Dimension</th>
                    {compared.map((c) => (
                      <th key={c.interviewId} className="px-4 py-3 min-w-[160px]">
                        <p className="font-bold text-[#063B47] dark:text-[#E6F0F4]">{c.candidateName}</p>
                        <p className="text-[10px] font-normal text-[#526872] truncate">{c.jobTitle}</p>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7F0F5] dark:divide-[#1F3945] bg-white dark:bg-[#0E1F27]">
                  <tr>
                    <td className="px-4 py-2.5 font-semibold text-[#526872]">Weighted Score</td>
                    {compared.map((c) => (
                      <td key={c.interviewId} className="px-4 py-2.5 font-mono text-base font-bold text-[#0D6472] dark:text-[#66C7DC]">
                        {c.weightedAverageScore}/100
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-semibold text-[#526872]">Panel Consensus</td>
                    {compared.map((c) => (
                      <td key={c.interviewId} className="px-4 py-2.5 text-[11px] font-bold uppercase text-[#063B47] dark:text-[#DCE8EE]">
                        {c.consensus.replace(/_/g, ' ')} ({c.totalVotes})
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-semibold text-[#526872]">Avg Rating</td>
                    {compared.map((c) => (
                      <td key={c.interviewId} className="px-4 py-2.5 font-mono font-bold">
                        <span className="inline-flex items-center gap-1">
                          <Star className="w-3.5 h-3.5 text-[#F0C43C] fill-[#F0C43C]" />
                          {c.totalVotes > 0 ? `${c.overallAverage}/5` : '—'}
                        </span>
                      </td>
                    ))}
                  </tr>
                  {COMPARE_DIMS.map((d) => (
                    <tr key={d.key}>
                      <td className="px-4 py-2 text-[#526872]">{d.label}</td>
                      {compared.map((c) => (
                        <td key={c.interviewId} className="px-4 py-2 font-mono font-bold text-[#063B47] dark:text-[#E6F0F4]">
                          {c.totalVotes > 0 ? c.dimensionAverages[d.key] : '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <td className="px-4 py-2.5 font-semibold text-[#526872]">Experience</td>
                    {compared.map((c) => (
                      <td key={c.interviewId} className="px-4 py-2.5 font-mono text-[#063B47] dark:text-[#E6F0F4]">
                        {c.experienceYears} yrs
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-semibold text-[#526872]">Key Skills</td>
                    {compared.map((c) => (
                      <td key={c.interviewId} className="px-4 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {c.skills.slice(0, 5).map((sk) => (
                            <span
                              key={sk}
                              className="px-1.5 py-0.5 rounded bg-[#E7F3F8] dark:bg-[#133240] text-[10px] font-medium text-[#063B47] dark:text-[#C5DBE4]"
                            >
                              {sk}
                            </span>
                          ))}
                        </div>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
};
