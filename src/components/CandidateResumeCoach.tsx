import React, { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Clock,
  FileSearch,
  Loader2,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type { ResumeCoachResult } from '../../shared/types.ts';

interface OpenJobItem {
  id: string;
  title: string;
  department: string;
  requiredSkills: string[];
}

interface CandidateResumeCoachProps {
  openJobs: OpenJobItem[];
  savedSkills: string[];
  headline: string;
}

export const CandidateResumeCoach: React.FC<CandidateResumeCoachProps> = ({
  openJobs,
  savedSkills,
  headline,
}) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [jobId, setJobId] = useState(openJobs[0]?.id || '');
  const [resumeText, setResumeText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ResumeCoachResult | null>(null);

  const runCoach = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetJobId = jobId || openJobs[0]?.id;
    if (!targetJobId) {
      notify('No open jobs available right now', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ result: ResumeCoachResult }>('/api/candidate/resume-coach', {
        method: 'POST',
        body: JSON.stringify({ jobId: targetJobId, resumeText }),
      });
      setResult(res.result);
    } catch (err) {
      notify('Unable to analyze resume', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#0D6472] font-bold">
            <Sparkles className="w-3.5 h-3.5" /> Self-Service Career Coach
          </div>
          <h3 className="text-base font-bold text-[#063B47]">Resume Tailor & ATS Readiness Check</h3>
          <p className="text-xs text-[#526872]">
            Compare your resume against any open role to discover matched keywords, missing skills, and stronger bullet ideas.
          </p>
        </div>
      </div>

      <form onSubmit={runCoach} className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[#526872]">Target Open Role</span>
            <select
              value={jobId || openJobs[0]?.id || ''}
              onChange={(e) => setJobId(e.target.value)}
              className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 text-sm"
            >
              {openJobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title} · {j.department}
                </option>
              ))}
            </select>
          </label>
          <div className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 flex flex-col justify-center">
            <span className="text-[10px] font-bold uppercase text-[#526872]">Profile Baseline</span>
            <p className="text-xs font-semibold text-[#063B47] truncate">
              {headline || 'Candidate'} · {savedSkills.length} saved skill(s)
            </p>
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-semibold text-[#526872]">
            Paste Resume Summary / Bullets (optional — defaults to your saved resume & skills)
          </span>
          <textarea
            rows={4}
            value={resumeText}
            onChange={(e) => setResumeText(e.target.value)}
            placeholder="Paste key experience bullets, project metrics, and technical stack..."
            className="w-full rounded-xl border border-[#DCE7EE] bg-[#F3F8FB] p-3 text-xs leading-relaxed"
          />
        </label>

        <button
          type="submit"
          disabled={busy || openJobs.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-semibold disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSearch className="w-3.5 h-3.5" />}
          Analyze Resume Fit
        </button>
      </form>

      {result && (
        <div className="rounded-2xl border border-[#DCE7EE] bg-[#F8FBFD] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-[#0D6472] uppercase tracking-wider">{result.jobTitle}</p>
              <p className="text-xs text-[#526872] mt-0.5">{result.summary}</p>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-2xl font-bold font-mono text-[#063B47]">{result.atsScore}%</p>
                <p className="text-[10px] font-bold uppercase text-[#146B41]">{result.readinessLabel}</p>
              </div>
              <Target className="w-7 h-7 text-[#0D6472]" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#BCEAD2] bg-[#E8F8F0] p-3 space-y-1.5">
              <p className="text-[11px] font-bold text-[#146B41] uppercase">Matched Skills ({result.matchedSkills.length})</p>
              <div className="flex flex-wrap gap-1.5">
                {result.matchedSkills.length > 0 ? (
                  result.matchedSkills.map((s) => (
                    <span key={s} className="px-2 py-0.5 rounded-md bg-white border border-[#BCEAD2] text-[11px] font-semibold text-[#146B41]">
                      {s}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#526872]">No direct skill matches detected yet.</span>
                )}
              </div>
            </div>
            <div className="rounded-xl border border-[#F0D98A] bg-[#FFF8E1] p-3 space-y-1.5">
              <p className="text-[11px] font-bold text-[#8A6204] uppercase">Skills to Highlight ({result.missingSkills.length})</p>
              <div className="flex flex-wrap gap-1.5">
                {result.missingSkills.length > 0 ? (
                  result.missingSkills.map((s) => (
                    <span key={s} className="px-2 py-0.5 rounded-md bg-white border border-[#F0D98A] text-[11px] font-semibold text-[#8A6204]">
                      {s}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#146B41] font-semibold">All listed core skills covered.</span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#DCE7EE] bg-white p-3.5 space-y-2">
              <p className="text-xs font-bold text-[#063B47]">Checklist</p>
              {result.checklist.map((item) => (
                <div key={item.id} className="flex items-start gap-2 text-xs">
                  {item.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-[#1D8F59] shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-4 h-4 text-[#C99406] shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-semibold text-[#063B47]">{item.label}</p>
                    <p className="text-[11px] text-[#526872]">{item.tip}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-[#DCE7EE] bg-white p-3.5 space-y-2">
              <p className="text-xs font-bold text-[#063B47]">Stronger Bullet Suggestions</p>
              <ul className="space-y-1.5 text-xs text-[#0C232B] list-disc pl-4">
                {result.recommendedBullets.map((b, i) => (
                  <li key={i} className="leading-relaxed">{b}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

interface ApplicationTimelineModalProps {
  applicationId: string | null;
  onClose: () => void;
}

export const ApplicationTimelineModal: React.FC<ApplicationTimelineModalProps> = ({
  applicationId,
  onClose,
}) => {
  const { apiFetch } = useAuth();
  const [loading, setLoading] = React.useState(false);
  const [data, setData] = React.useState<{
    jobTitle: string;
    department: string;
    currentStage: string;
    appliedAt: string;
    timeline: Array<{ from: string; to: string; timestamp: string; summary: string }>;
  } | null>(null);

  React.useEffect(() => {
    if (!applicationId) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    apiFetch<NonNullable<typeof data>>(`/api/candidate/applications/${encodeURIComponent(applicationId)}/timeline`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        if (active) setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiFetch, applicationId]);

  if (!applicationId) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#063B47]/50 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E1F27] border border-[#DCE7EE] shadow-2xl overflow-hidden">
        <header className="px-5 py-4 bg-[#063B47] text-white flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-wider text-[#F0C43C]">Application Tracker</p>
            <h3 className="text-sm font-bold text-white">{data?.jobTitle || 'Stage Timeline'}</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white" aria-label="Close timeline">
            <X className="w-4 h-4" />
          </button>
        </header>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-4">
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#526872]">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading timeline...
            </div>
          ) : !data ? (
            <p className="text-xs text-[#526872] py-6 text-center">Timeline unavailable for this application.</p>
          ) : (
            <ol className="relative border-l-2 border-[#DCE7EE] ml-3 space-y-4">
              {data.timeline.map((step, idx) => (
                <li key={idx} className="pl-5 relative">
                  <span className="absolute -left-[9px] top-1 w-4 h-4 rounded-full bg-[#0D6472] border-2 border-white flex items-center justify-center">
                    <Clock className="w-2.5 h-2.5 text-white" />
                  </span>
                  <p className="text-sm font-bold text-[#063B47] capitalize">{step.summary}</p>
                  <p className="text-[11px] font-mono text-[#526872] mt-0.5">
                    {new Date(step.timestamp).toLocaleString()}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
};
