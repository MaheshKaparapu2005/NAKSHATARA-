import React, { useMemo, useState } from 'react';
import {
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { CheckCircle2, AlertTriangle, Radar as RadarIcon, Users } from 'lucide-react';
import type { Application, Candidate, Job, Resume } from '../../shared/types.ts';

interface SkillMatrixRadarProps {
  activeApp: Application;
  activeCandidate?: Candidate;
  activeJob?: Job;
  activeResume?: Resume;
  applications: Application[];
  candidates: Candidate[];
  resumes: Resume[];
  displayName?: (app: Application) => string;
  onInspectSkill?: (skill: string) => void;
}

function hasSkillMatch(candSkills: string[], resumeText: string, skill: string): 'exact' | 'evidence' | 'partial' | 'missing' {
  const s = skill.trim().toLowerCase();
  if (!s) return 'missing';
  const exactInSkills = candSkills.some((cs) => cs === s);
  const inResume = resumeText.includes(s);
  if (exactInSkills && inResume) return 'exact';
  if (exactInSkills) return 'evidence';
  const partial = candSkills.some((cs) => cs.includes(s) || s.includes(cs));
  if (partial || inResume) return 'partial';
  return 'missing';
}

function computeCompetencyScores(app: Application, cand?: Candidate, job?: Job, resume?: Resume) {
  const m = app.matching;
  const candSkills = (cand?.skills || []).map((s) => s.toLowerCase());
  const resText = (resume?.rawText || '').toLowerCase();

  const reqSkills = job?.requiredSkills || [];
  const prefSkills = job?.preferredSkills || [];

  const reqMatched = reqSkills.filter((sk) => hasSkillMatch(candSkills, resText, sk) !== 'missing').length;
  const prefMatched = prefSkills.filter((sk) => hasSkillMatch(candSkills, resText, sk) !== 'missing').length;

  const reqPct = reqSkills.length > 0 ? Math.round((reqMatched / reqSkills.length) * 100) : m?.matchPercentage ?? 70;
  const prefPct = prefSkills.length > 0 ? Math.round((prefMatched / prefSkills.length) * 100) : 70;

  const expTarget = Math.max(job?.experienceMinYears || 3, 1);
  const expPct = Math.min(100, Math.round(((cand?.totalExperienceYears || 0) / expTarget) * 85));

  const eduRule = m?.ruleResults.find((r) => r.category === 'education');
  const eduPct = eduRule && eduRule.maxScore > 0 ? Math.round((eduRule.score / eduRule.maxScore) * 100) : cand?.educationLevel ? 85 : 50;

  const certTarget = Math.max(job?.certifications?.length || 1, 1);
  const certPct = job?.certifications?.length
    ? Math.min(100, Math.round(((cand?.certifications?.length || 0) / certTarget) * 100))
    : Math.min(100, (cand?.certifications?.length || 0) > 0 ? 92 : 60);

  const evidenceLines = resume?.evidenceLines || [];
  const avgEvidenceConf =
    evidenceLines.length > 0
      ? Math.round(evidenceLines.reduce((acc, e) => acc + (e.confidence || 0.7), 0) / evidenceLines.length * (evidenceLines[0].confidence <= 1 ? 100 : 1))
      : resume?.parsingStatus === 'parsed'
        ? 78
        : 45;

  return {
    requiredSkills: reqPct,
    preferredSkills: prefPct,
    experience: expPct,
    education: eduPct,
    certifications: certPct,
    evidenceDepth: Math.min(100, avgEvidenceConf),
  };
}

export const SkillMatrixRadar: React.FC<SkillMatrixRadarProps> = ({
  activeApp,
  activeCandidate,
  activeJob,
  activeResume,
  applications,
  candidates,
  resumes,
  displayName,
  onInspectSkill,
}) => {
  const [lens, setLens] = useState<'competencies' | 'skills'>('competencies');
  const [overlayAppId, setOverlayAppId] = useState('');

  const peerApps = useMemo(
    () => applications.filter((a) => a.jobId === activeApp.jobId && a.id !== activeApp.id),
    [applications, activeApp.id, activeApp.jobId]
  );

  const overlayApp = peerApps.find((a) => a.id === overlayAppId) || null;
  const overlayCand = overlayApp ? candidates.find((c) => c.id === overlayApp.candidateId) : undefined;
  const overlayResume = overlayApp ? resumes.find((r) => r.candidateId === overlayApp.candidateId) : undefined;

  const primaryLabel = displayName ? displayName(activeApp) : activeApp.candidateName;
  const overlayLabel = overlayApp ? (displayName ? displayName(overlayApp) : overlayApp.candidateName) : '';

  const competencyData = useMemo(() => {
    const p = computeCompetencyScores(activeApp, activeCandidate, activeJob, activeResume);
    const o = overlayApp ? computeCompetencyScores(overlayApp, overlayCand, activeJob, overlayResume) : null;
    return [
      { axis: 'Required Skills', jdTarget: 90, candidate: p.requiredSkills, overlay: o?.requiredSkills },
      { axis: 'Preferred Skills', jdTarget: 70, candidate: p.preferredSkills, overlay: o?.preferredSkills },
      { axis: 'Experience', jdTarget: 85, candidate: p.experience, overlay: o?.experience },
      { axis: 'Education', jdTarget: 80, candidate: p.education, overlay: o?.education },
      { axis: 'Certifications', jdTarget: activeJob?.certifications?.length ? 80 : 60, candidate: p.certifications, overlay: o?.certifications },
      { axis: 'Resume Evidence', jdTarget: 80, candidate: p.evidenceDepth, overlay: o?.evidenceDepth },
    ];
  }, [activeApp, activeCandidate, activeJob, activeResume, overlayApp, overlayCand, overlayResume]);

  const skillData = useMemo(() => {
    const req = activeJob?.requiredSkills || [];
    const pref = activeJob?.preferredSkills || [];
    const combined = [
      ...req.map((s) => ({ name: s, target: 95, required: true })),
      ...pref.map((s) => ({ name: s, target: 70, required: false })),
    ].slice(0, 8);

    const scoreMap = { exact: 100, evidence: 84, partial: 58, missing: 18 } as const;
    const pSkills = (activeCandidate?.skills || []).map((s) => s.toLowerCase());
    const pText = (activeResume?.rawText || '').toLowerCase();
    const oSkills = (overlayCand?.skills || []).map((s) => s.toLowerCase());
    const oText = (overlayResume?.rawText || '').toLowerCase();

    return combined.map((item) => {
      const pStatus = hasSkillMatch(pSkills, pText, item.name);
      const oStatus = overlayApp ? hasSkillMatch(oSkills, oText, item.name) : null;
      return {
        axis: item.name.length > 14 ? `${item.name.slice(0, 13)}…` : item.name,
        fullName: item.name,
        required: item.required,
        jdTarget: item.target,
        candidate: scoreMap[pStatus],
        pStatus,
        overlay: oStatus ? scoreMap[oStatus] : undefined,
      };
    });
  }, [activeCandidate, activeJob, activeResume, overlayApp, overlayCand, overlayResume]);

  const chartData = lens === 'competencies' ? competencyData : skillData;

  const metAxes = chartData.filter((d) => d.candidate >= d.jdTarget);
  const gapAxes = chartData.filter((d) => d.candidate < d.jdTarget);

  return (
    <div className="pt-5 border-t border-[#E7F0F5] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#072D3C] inline-flex items-center gap-1.5">
            <RadarIcon className="w-4 h-4 text-[#0095D9]" /> Candidate vs JD Skill Matrix Radar
          </h3>
          <p className="text-xs text-[#526872] mt-0.5">
            Visual benchmark comparing deterministic candidate evidence against {activeJob?.title || 'job'} requirements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] p-0.5">
            <button
              type="button"
              onClick={() => setLens('competencies')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                lens === 'competencies' ? 'bg-[#063B47] text-white' : 'text-[#526872] hover:text-[#063B47]'
              }`}
            >
              Competencies
            </button>
            <button
              type="button"
              onClick={() => setLens('skills')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                lens === 'skills' ? 'bg-[#063B47] text-white' : 'text-[#526872] hover:text-[#063B47]'
              }`}
            >
              Per-Skill
            </button>
          </div>

          {peerApps.length > 0 && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#526872]">
              <Users className="w-3.5 h-3.5 text-[#0D6472]" />
              <select
                value={overlayAppId}
                onChange={(e) => setOverlayAppId(e.target.value)}
                className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-2.5 py-1 text-[11px] text-[#063B47]"
              >
                <option value="">Overlay peer...</option>
                {peerApps.map((p) => (
                  <option key={p.id} value={p.id}>
                    {displayName ? displayName(p) : p.candidateName} ({p.matching?.matchPercentage ?? '—'}%)
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-8 h-[310px] rounded-xl bg-[#F4F8FA]/70 border border-[#E7F0F5] p-2">
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={chartData} outerRadius="74%">
              <PolarGrid stroke="#DCE7EE" />
              <PolarAngleAxis dataKey="axis" tick={{ fill: '#072D3C', fontSize: 11, fontWeight: 600 }} />
              <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fill: '#526872', fontSize: 9 }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #DCE7EE',
                  borderRadius: 10,
                  color: '#072D3C',
                  fontSize: 12,
                }}
              />
              <Radar
                name="JD Target"
                dataKey="jdTarget"
                stroke="#063B47"
                strokeDasharray="4 4"
                strokeWidth={2}
                fill="#063B47"
                fillOpacity={0.07}
              />
              <Radar
                name={primaryLabel}
                dataKey="candidate"
                stroke="#39B54A"
                strokeWidth={2.4}
                fill="#39B54A"
                fillOpacity={0.28}
              />
              {overlayApp && (
                <Radar
                  name={overlayLabel}
                  dataKey="overlay"
                  stroke="#0095D9"
                  strokeWidth={2}
                  fill="#0095D9"
                  fillOpacity={0.18}
                />
              )}
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </RadarChart>
          </ResponsiveContainer>
        </div>

        <div className="lg:col-span-4 space-y-3">
          <div className="rounded-xl bg-[#E7F6EF]/75 border border-[#39B54A]/30 p-3.5 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#1E7E30] inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Meets / Exceeds JD ({metAxes.length})
            </p>
            {metAxes.length === 0 ? (
              <p className="text-[11px] text-[#526872]">Below benchmark across current axes.</p>
            ) : (
              <div className="space-y-1">
                {metAxes.map((d) => (
                  <div key={d.axis} className="flex items-center justify-between text-xs text-[#0C232B]">
                    <span className="truncate">{'fullName' in d ? String(d.fullName) : d.axis}</span>
                    <span className="font-mono font-bold text-[#1E7E30]">{d.candidate}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#FEF7DE]/80 border border-[#F5C018]/45 p-3.5 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#8E6B00] inline-flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> Skill Gaps vs JD ({gapAxes.length})
            </p>
            {gapAxes.length === 0 ? (
              <p className="text-[11px] text-[#526872]">Full alignment across every measured requirement.</p>
            ) : (
              <div className="space-y-1.5">
                {gapAxes.map((d) => {
                  const full = 'fullName' in d ? String(d.fullName) : d.axis;
                  return (
                    <button
                      key={d.axis}
                      type="button"
                      onClick={() => onInspectSkill?.(full)}
                      className="w-full flex items-center justify-between text-xs text-[#0C232B] hover:text-[#00699B] text-left"
                    >
                      <span className="truncate underline-offset-2 hover:underline">{full}</span>
                      <span className="font-mono font-bold text-[#8E6B00] shrink-0">
                        {d.candidate}/{d.jdTarget}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
