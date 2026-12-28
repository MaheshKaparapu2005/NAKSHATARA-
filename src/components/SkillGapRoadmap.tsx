import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Mic,
  Printer,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';

interface OpenJobSummary {
  id: string;
  title: string;
  department: string;
  location: string;
  requiredSkills: string[];
  experienceMinYears: number;
}

interface RoadmapWeek {
  week: number;
  theme: string;
  focusSkills: string[];
  tasks: string[];
  miniProject: string;
  interviewPracticePrompt: string;
}

interface SkillRoadmapResult {
  targetRole: string;
  currentAlignmentPercent: number;
  projectedReadinessPercent: number;
  summary: string;
  weeks: RoadmapWeek[];
}

interface SkillGapRoadmapProps {
  candidateSkills: string[];
  openJobs: OpenJobSummary[];
  onStartMockInterview: () => void;
}

export const SkillGapRoadmap: React.FC<SkillGapRoadmapProps> = ({
  candidateSkills,
  openJobs,
  onStartMockInterview,
}) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [selectedJobId, setSelectedJobId] = useState(openJobs[0]?.id || '');
  const [generating, setGenerating] = useState(false);
  const [roadmap, setRoadmap] = useState<SkillRoadmapResult | null>(null);

  const selectedJob = useMemo(
    () => openJobs.find((j) => j.id === selectedJobId) || openJobs[0] || null,
    [openJobs, selectedJobId]
  );

  const gapAnalysis = useMemo(() => {
    if (!selectedJob) return { matched: [] as string[], missing: [] as string[], percent: 0 };
    const lowerSet = new Set(candidateSkills.map((s) => s.toLowerCase().trim()));
    const matched = selectedJob.requiredSkills.filter((sk) => lowerSet.has(sk.toLowerCase().trim()));
    const missing = selectedJob.requiredSkills.filter((sk) => !lowerSet.has(sk.toLowerCase().trim()));
    const percent = selectedJob.requiredSkills.length
      ? Math.round((matched.length / selectedJob.requiredSkills.length) * 100)
      : 100;
    return { matched, missing, percent };
  }, [candidateSkills, selectedJob]);

  const handleGenerateRoadmap = async () => {
    if (!selectedJob) return;
    setGenerating(true);
    try {
      const res = await apiFetch<{ roadmap: SkillRoadmapResult }>('/api/candidate/roadmap', {
        method: 'POST',
        body: JSON.stringify({ jobId: selectedJob.id }),
      });
      setRoadmap(res.roadmap);
      notify('30-day roadmap generated', 'success', `Projected readiness: ${res.roadmap.projectedReadinessPercent}%`);
    } catch (err) {
      notify('Roadmap failed', 'error', (err as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  if (!selectedJob) {
    return (
      <div className="bg-white rounded-2xl border border-[#DCE7EE] p-8 text-center text-sm text-[#526872]">
        No active openings available right now to build a skill-gap roadmap.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <section className="rounded-2xl bg-[#072D3C] text-white p-6 sm:p-7 border border-[#0D6472]/50 shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs uppercase tracking-wider font-semibold text-[#F5C018] inline-flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" /> Unique Career Acceleration Engine
          </p>
          <h2 className="text-2xl font-bold tracking-tight">Skill-Gap Matrix &amp; 30-Day AI Readiness Roadmap</h2>
          <p className="text-sm text-[#D5E6ED] leading-relaxed">
            Compare your verified profile directly against any open NISI role, uncover exact missing competencies, and generate a personalized 4-week study and portfolio project plan.
          </p>
        </div>
        <div className="w-28 h-28 rounded-2xl bg-[#0B3C4E] border-2 border-[#0095D9] flex flex-col items-center justify-center shrink-0">
          <span className="font-mono text-3xl font-extrabold text-[#39B54A]">{gapAnalysis.percent}%</span>
          <span className="text-[10px] uppercase tracking-wider text-[#B8CED8] mt-1">Skill Match</span>
        </div>
      </section>

      {/* Role Picker & Deterministic Matrix */}
      <div className="bg-white rounded-2xl border border-[#DCE7EE] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#072D3C]">Target Open Role Comparison</h3>
            <p className="text-xs text-[#526872]">
              {selectedJob.department} · {selectedJob.location} · {selectedJob.experienceMinYears}+ yrs experience
            </p>
          </div>
          <select
            value={selectedJob.id}
            onChange={(e) => {
              setSelectedJobId(e.target.value);
              setRoadmap(null);
            }}
            className="rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] px-3.5 py-2 text-sm text-[#072D3C]"
          >
            {openJobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl bg-[#39B54A]/8 border border-[#39B54A]/30 p-4 space-y-2.5">
            <p className="text-xs font-bold text-[#1E7E30] uppercase tracking-wider">
              Verified Matched Skills ({gapAnalysis.matched.length})
            </p>
            <div className="space-y-1.5">
              {gapAnalysis.matched.length === 0 ? (
                <p className="text-xs text-[#526872]">Add skills to your profile to reveal instant matches.</p>
              ) : (
                gapAnalysis.matched.map((sk) => (
                  <div key={sk} className="flex items-center gap-2 text-sm text-[#072D3C]">
                    <CheckCircle2 className="w-4 h-4 text-[#39B54A] shrink-0" />
                    <span>{sk}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#FEF7DE]/70 border border-[#F5C018]/45 p-4 space-y-2.5">
            <p className="text-xs font-bold text-[#8E6B00] uppercase tracking-wider">
              Priority Skill Gaps ({gapAnalysis.missing.length})
            </p>
            <div className="space-y-1.5">
              {gapAnalysis.missing.length === 0 ? (
                <p className="text-xs text-[#1E7E30] font-medium">
                  Full skill coverage! Generate a roadmap to sharpen senior-level architecture &amp; interview depth.
                </p>
              ) : (
                gapAnalysis.missing.map((sk) => (
                  <div key={sk} className="flex items-center gap-2 text-sm text-[#072D3C]">
                    <XCircle className="w-4 h-4 text-[#D99B00] shrink-0" />
                    <span>{sk}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E7F0F5]">
          <button
            type="button"
            onClick={onStartMockInterview}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0095D9] hover:text-[#072D3C]"
          >
            <Mic className="w-3.5 h-3.5" /> Rehearse this role in the Mock Interview Room <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={generating}
            onClick={handleGenerateRoadmap}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-bold bg-[#072D3C] text-white hover:bg-[#0D6472] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#F5C018]" />
            {generating ? 'Building 30-Day Plan...' : 'Generate 30-Day AI Roadmap'}
          </button>
        </div>
      </div>

      {/* Generated 4-Week Roadmap */}
      {roadmap && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-[#DCE7EE] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-[#39B54A]" />
                <h3 className="text-base font-bold text-[#072D3C]">
                  Your 30-Day Readiness Plan — {roadmap.targetRole}
                </h3>
              </div>
              <p className="text-sm text-[#526872] leading-relaxed">{roadmap.summary}</p>
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <div className="text-right">
                <p className="text-[11px] text-[#526872] uppercase font-semibold">Projected Readiness</p>
                <p className="font-mono text-2xl font-extrabold text-[#1E7E30]">
                  {roadmap.currentAlignmentPercent}% → {roadmap.projectedReadinessPercent}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-[#DCE7EE] text-[#072D3C] hover:border-[#0095D9]"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {roadmap.weeks.map((w) => (
              <article
                key={w.week}
                className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-3 hover:border-[#0095D9] transition-colors"
              >
                <div className="flex items-start justify-between gap-2 border-b border-[#E7F0F5] pb-3">
                  <div>
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0095D9]">
                      Week {w.week}
                    </span>
                    <h4 className="text-base font-bold text-[#072D3C]">{w.theme}</h4>
                  </div>
                  <div className="text-right text-[11px] text-[#526872]">
                    {w.focusSkills.join(', ')}
                  </div>
                </div>
                <ul className="space-y-1.5 text-xs text-[#0C232B]">
                  {w.tasks.map((task, idx) => (
                    <li key={idx} className="flex gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#39B54A] shrink-0 mt-0.5" />
                      <span>{task}</span>
                    </li>
                  ))}
                </ul>
                <div className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-3 text-xs space-y-1">
                  <p className="font-bold text-[#072D3C]">Mini-Project Deliverable</p>
                  <p className="text-[#526872]">{w.miniProject}</p>
                </div>
                <div className="rounded-xl bg-[#0095D9]/10 border border-[#0095D9]/25 p-3 text-xs space-y-1">
                  <p className="font-bold text-[#00699B]">Practice Interview Prompt</p>
                  <p className="text-[#072D3C]">&ldquo;{w.interviewPracticePrompt}&rdquo;</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
