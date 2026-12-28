import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  GraduationCap,
  Briefcase,
  Search,
  Sparkles,
  ThumbsUp,
  UserCheck,
  X,
} from 'lucide-react';
import { StatusLabel } from './StateViews';
import type {
  Application,
  ApplicationStage,
  Candidate,
  Job,
  Resume,
} from '../../shared/types.ts';

interface EvidenceDrawerProps {
  open: boolean;
  onClose: () => void;
  application: Application;
  job?: Job;
  candidate?: Candidate;
  resume?: Resume;
  initialQuery?: string;
  onStageDecision: (appId: string, stage: ApplicationStage, reason: string) => Promise<void>;
  onParseResume: (candidateId: string, resume: Resume, useAi: boolean) => Promise<void>;
  parsingResume: boolean;
}

/** Safely highlights all occurrences of query inside plain text without raw HTML injection. */
function SafeHighlight({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) return <>{text}</>;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const lower = trimmed.toLowerCase();
  return (
    <>
      {text.split(regex).map((part, i) =>
        part.toLowerCase() === lower ? (
          <mark
            key={i}
            className="bg-[#F5C018]/50 text-[#072D3C] font-semibold px-0.5 rounded"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

/** Count case-insensitive matches safely for live match badge feedback. */
function countMatches(text: string, query: string): number {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) return 0;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = text.match(new RegExp(escaped, 'gi'));
  return matches ? matches.length : 0;
}

export const EvidenceDrawer: React.FC<EvidenceDrawerProps> = ({
  open,
  onClose,
  application,
  job,
  candidate,
  resume,
  initialQuery = '',
  onStageDecision,
  onParseResume,
  parsingResume,
}) => {
  const [selectedQuery, setSelectedQuery] = useState(initialQuery);
  const [activeCompetency, setActiveCompetency] = useState<string | null>(
    initialQuery || null
  );
  const [rightTab, setRightTab] = useState<'segments' | 'source'>('segments');
  const [useAiParse, setUseAiParse] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);

  // Sync incoming query whenever drawer opens for a new skill/rule
  useEffect(() => {
    if (open) {
      setSelectedQuery(initialQuery);
      setActiveCompetency(initialQuery || null);
      setRightTab(initialQuery ? 'segments' : 'segments');
    }
  }, [open, initialQuery, application.id]);

  // Close cleanly on Escape key
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const competencyRows = useMemo(() => {
    const reqSkills = job?.requiredSkills ?? [];
    const prefSkills = job?.preferredSkills ?? [];
    const candSkills = (candidate?.skills ?? []).map((s) => s.toLowerCase());
    const extractedSkills = (resume?.extracted.skills ?? []).map((s) => s.toLowerCase());
    const allKnown = Array.from(new Set([...candSkills, ...extractedSkills]));
    const evLines = resume?.evidenceLines ?? [];
    const rawLower = (resume?.rawText ?? '').toLowerCase();

    const mapSkill = (skill: string, required: boolean) => {
      const sLower = skill.toLowerCase();
      const matchedInProfile = allKnown.some(
        (cs) => cs === sLower || cs.includes(sLower) || sLower.includes(cs)
      );
      const matchedInText = rawLower.includes(sLower);
      const matched = matchedInProfile || matchedInText;
      const supportingSegment = evLines.find(
        (ev) =>
          ev.snippet.toLowerCase().includes(sLower) ||
          ev.field.toLowerCase().includes(sLower)
      );
      return {
        skill,
        required,
        matched,
        confidence: supportingSegment
          ? Math.round(supportingSegment.confidence * 100)
          : matchedInText
            ? 90
            : matchedInProfile
              ? 78
              : 0,
        snippet: supportingSegment?.snippet ?? (matchedInText ? 'Found directly in resume text.' : undefined),
      };
    };

    return {
      required: reqSkills.map((s) => mapSkill(s, true)),
      preferred: prefSkills.map((s) => mapSkill(s, false)),
    };
  }, [job, candidate, resume]);

  const orderedSegments = useMemo(() => {
    const lines = resume?.evidenceLines ?? [];
    const q = selectedQuery.trim().toLowerCase();
    if (!q || q.length < 2) return lines;
    // Bubble matching segments to the top for instant side-by-side comparison
    return [...lines].sort((a, b) => {
      const aHit =
        a.snippet.toLowerCase().includes(q) || a.field.toLowerCase().includes(q) ? 1 : 0;
      const bHit =
        b.snippet.toLowerCase().includes(q) || b.field.toLowerCase().includes(q) ? 1 : 0;
      return bHit - aHit;
    });
  }, [resume, selectedQuery]);

  const totalSourceMatches = useMemo(() => {
    if (!resume) return 0;
    return countMatches(resume.rawText, selectedQuery);
  }, [resume, selectedQuery]);

  if (!open) return null;

  const metCount = competencyRows.required.filter((r) => r.matched).length;
  const totalReq = competencyRows.required.length;
  const prefMet = competencyRows.preferred.filter((r) => r.matched).length;
  const matchPct = application.matching?.matchPercentage ?? 0;

  const handleSelectCompetency = (skill: string) => {
    if (activeCompetency === skill) {
      setActiveCompetency(null);
      setSelectedQuery('');
    } else {
      setActiveCompetency(skill);
      setSelectedQuery(skill);
    }
  };

  const handleQuickDecision = async (stage: ApplicationStage, reason: string) => {
    setActionBusy(true);
    try {
      await onStageDecision(application.id, stage, reason);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Evidence Drawer for ${application.candidateName}`}
      className="fixed inset-0 z-50 flex justify-end"
    >
      {/* Translucent Backdrop */}
      <button
        type="button"
        aria-label="Close evidence drawer"
        onClick={onClose}
        className="absolute inset-0 bg-[#072D3C]/50 backdrop-blur-[2px] cursor-default"
      />

      {/* Slide-Over Panel */}
      <div className="relative z-10 w-full max-w-5xl h-full bg-[#F4F8FA] shadow-2xl flex flex-col border-l border-[#DCE7EE] animate-in slide-in-from-right duration-200">
        {/* Top Petrol-Navy Header */}
        <header className="bg-[#072D3C] text-white px-6 py-4 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-white/10 border border-white/15 flex flex-col items-center justify-center shrink-0">
              <span className="font-mono text-base font-extrabold leading-none">{matchPct}%</span>
              <span className="text-[9px] uppercase tracking-wider text-[#B8CED8] mt-0.5">Match</span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold truncate">{application.candidateName}</h2>
                <span className="hidden sm:inline-block h-1.5 w-1.5 rounded-full bg-[#0095D9]" />
                <span className="hidden sm:inline text-xs text-[#B8CED8] truncate">
                  Evidence Comparison Drawer
                </span>
              </div>
              <p className="text-xs text-[#B8CED8] truncate mt-0.5">
                {application.jobTitle} · {resume ? resume.fileName : 'No resume attached'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {resume && candidate && (
              <div className="hidden md:flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[#B8CED8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useAiParse}
                    onChange={(e) => setUseAiParse(e.target.checked)}
                    className="accent-[#0095D9]"
                  />
                  Semantic AI
                </label>
                <button
                  type="button"
                  disabled={parsingResume}
                  onClick={() => onParseResume(candidate.id, resume, useAiParse)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0095D9] hover:bg-[#0082BF] text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {parsingResume ? 'Parsing...' : 'Re-parse'}
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>
        </header>

        {/* Sub-bar: Competency Summary + Highlight Filter */}
        <div className="bg-white border-b border-[#DCE7EE] px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#072D3C]">
              <CheckCircle2 className="w-4 h-4 text-[#39B54A]" />
              Required: <strong className="font-mono">{metCount}/{totalReq}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#526872]">
              Preferred: <strong className="font-mono text-[#0095D9]">{prefMet}/{competencyRows.preferred.length}</strong>
            </span>
            {totalReq - metCount > 0 && (
              <span className="inline-flex items-center gap-1.5 text-[#A67806] font-medium">
                <AlertTriangle className="w-3.5 h-3.5" />
                {totalReq - metCount} gap{totalReq - metCount === 1 ? '' : 's'}
              </span>
            )}
            {resume && (
              <StatusLabel
                status={resume.parsingStatus}
                tone={resume.parsingStatus === 'parsed' ? 'success' : 'warning'}
              />
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-[#526872] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={selectedQuery}
                onChange={(e) => {
                  setSelectedQuery(e.target.value);
                  setActiveCompetency(null);
                }}
                placeholder="Highlight competency..."
                className="w-full sm:w-56 rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] pl-8 pr-3 py-1.5 text-xs text-[#072D3C] focus:bg-white focus:border-[#0095D9] outline-none"
              />
            </div>
            {selectedQuery.trim().length >= 2 && (
              <span className="font-mono text-[11px] font-bold text-[#072D3C] bg-[#F5C018]/30 px-2 py-1 rounded-md whitespace-nowrap">
                {totalSourceMatches} hit{totalSourceMatches === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>

        {/* Main Side-by-Side Comparison Grid */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* LEFT COLUMN: Required Job Competencies */}
          <section className="lg:col-span-5 flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-[#DCE7EE] bg-white">
            <div className="px-5 py-3 border-b border-[#E7F0F5] bg-[#F8FBFD] flex items-center justify-between shrink-0">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#072D3C]">
                Required Job Competencies
              </h3>
              <span className="text-[11px] text-[#6B808A]">Click to highlight proof</span>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Experience & Education Baselines */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#526872]">
                    <Briefcase className="w-3.5 h-3.5 text-[#0095D9]" /> Experience
                  </div>
                  <p className="text-sm font-bold text-[#072D3C] mt-1 font-mono">
                    {candidate?.totalExperienceYears ?? 0} yrs
                  </p>
                  <p className="text-[11px] text-[#6B808A]">
                    Req: {job ? `${job.experienceMinYears}–${job.experienceMaxYears} yrs` : '—'}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#526872]">
                    <GraduationCap className="w-3.5 h-3.5 text-[#39B54A]" /> Education
                  </div>
                  <p className="text-xs font-bold text-[#072D3C] mt-1 line-clamp-1">
                    {candidate?.educationLevel || 'Not stated'}
                  </p>
                  <p className="text-[11px] text-[#6B808A] line-clamp-1">
                    Req: {job?.educationLevel || '—'}
                  </p>
                </div>
              </div>

              {/* Mandatory Skills Checklist */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#526872]">
                  Mandatory Skills ({metCount}/{totalReq})
                </p>
                {competencyRows.required.length === 0 ? (
                  <p className="text-xs text-[#6B808A]">No mandatory skills defined on this role.</p>
                ) : (
                  competencyRows.required.map((row) => {
                    const isSelected = activeCompetency === row.skill;
                    return (
                      <button
                        key={row.skill}
                        type="button"
                        onClick={() => handleSelectCompetency(row.skill)}
                        className={`w-full text-left rounded-xl border p-3 transition-all ${
                          isSelected
                            ? 'border-[#0095D9] bg-[#E8F4FD]/60 ring-1 ring-[#0095D9]/30'
                            : row.matched
                              ? 'border-[#DCE7EE] bg-white hover:border-[#39B54A]'
                              : 'border-[#F5C018]/50 bg-[#FEF7DE]/45 hover:border-[#C99610]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#072D3C]">
                            {row.matched ? (
                              <CheckCircle2 className="w-4 h-4 text-[#39B54A] shrink-0" />
                            ) : (
                              <AlertTriangle className="w-4 h-4 text-[#C99610] shrink-0" />
                            )}
                            {row.skill}
                          </span>
                          <span
                            className={`font-mono text-[11px] font-bold ${
                              row.matched ? 'text-[#21963A]' : 'text-[#A67806]'
                            }`}
                          >
                            {row.matched ? `${row.confidence}% match` : 'Not found'}
                          </span>
                        </div>
                        {row.snippet && (
                          <p className="text-[11px] text-[#526872] font-mono mt-1.5 pl-6 line-clamp-2">
                            &ldquo;{row.snippet}&rdquo;
                          </p>
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {/* Preferred Skills */}
              {competencyRows.preferred.length > 0 && (
                <div className="space-y-2 pt-2">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#526872]">
                    Preferred Skills ({prefMet}/{competencyRows.preferred.length})
                  </p>
                  {competencyRows.preferred.map((row) => {
                    const isSelected = activeCompetency === row.skill;
                    return (
                      <button
                        key={`pref-${row.skill}`}
                        type="button"
                        onClick={() => handleSelectCompetency(row.skill)}
                        className={`w-full text-left rounded-xl border p-2.5 transition-all flex items-center justify-between gap-2 text-xs ${
                          isSelected
                            ? 'border-[#0095D9] bg-[#E8F4FD]/60'
                            : 'border-[#E7F0F5] bg-[#F8FBFD] hover:border-[#0095D9]/50'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 font-medium text-[#072D3C]">
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 ${
                              row.matched ? 'text-[#0095D9]' : 'text-[#B5C6CF]'
                            }`}
                          />
                          {row.skill}
                        </span>
                        <span className="text-[11px] text-[#6B808A]">
                          {row.matched ? 'Present' : 'Optional'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Rule Threshold Summary */}
              {application.matching && (
                <div className="space-y-2 pt-3 border-t border-[#E7F0F5]">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#526872]">
                    Scoring Rule Alignment
                  </p>
                  {application.matching.ruleResults.map((rule) => (
                    <div key={rule.ruleId} className="text-xs flex items-center justify-between gap-2 py-1">
                      <span className="text-[#0C232B] truncate">{rule.label}</span>
                      <span
                        className={`font-mono font-bold shrink-0 ${
                          rule.passed ? 'text-[#21963A]' : 'text-[#A67806]'
                        }`}
                      >
                        {rule.score}/{rule.maxScore}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* RIGHT COLUMN: Extracted Resume Segments & Source Document */}
          <section className="lg:col-span-7 flex flex-col min-h-0 bg-[#F4F8FA]">
            <div className="px-5 py-2.5 border-b border-[#DCE7EE] bg-white flex items-center justify-between gap-3 shrink-0">
              <div className="inline-flex rounded-lg bg-[#F4F8FA] border border-[#DCE7EE] p-0.5">
                <button
                  type="button"
                  onClick={() => setRightTab('segments')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    rightTab === 'segments'
                      ? 'bg-[#072D3C] text-white'
                      : 'text-[#526872] hover:text-[#072D3C]'
                  }`}
                >
                  Extracted Segments ({resume?.evidenceLines.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('source')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    rightTab === 'source'
                      ? 'bg-[#072D3C] text-white'
                      : 'text-[#526872] hover:text-[#072D3C]'
                  }`}
                >
                  Full Resume Text
                </button>
              </div>
              {selectedQuery.trim().length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedQuery('');
                    setActiveCompetency(null);
                  }}
                  className="text-[11px] font-semibold text-[#0095D9] hover:underline"
                >
                  Clear highlight
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {!resume ? (
                <div className="rounded-2xl bg-white border border-[#DCE7EE] p-10 text-center text-xs text-[#526872]">
                  <FileText className="w-8 h-8 mx-auto text-[#9BB0BB] mb-2" />
                  No resume file is linked to this application yet.
                </div>
              ) : rightTab === 'segments' ? (
                <div className="space-y-3">
                  {orderedSegments.length === 0 ? (
                    <div className="rounded-xl bg-white border border-[#DCE7EE] p-6 text-center text-xs text-[#526872]">
                      No extracted evidence segments yet. Click <strong>Re-parse</strong> to extract structured proof.
                    </div>
                  ) : (
                    orderedSegments.map((seg, idx) => {
                      const confPct = Math.round(seg.confidence * 100);
                      const matchesActive =
                        selectedQuery.trim().length >= 2 &&
                        (seg.snippet.toLowerCase().includes(selectedQuery.trim().toLowerCase()) ||
                          seg.field.toLowerCase().includes(selectedQuery.trim().toLowerCase()));
                      return (
                        <article
                          key={`${seg.field}-${idx}`}
                          className={`rounded-xl bg-white border p-4 transition-all ${
                            matchesActive
                              ? 'border-[#0095D9] shadow-sm ring-1 ring-[#0095D9]/25'
                              : 'border-[#DCE7EE]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-bold uppercase tracking-wide text-[#072D3C]">
                                {seg.field}
                              </span>
                              {matchesActive && (
                                <span className="text-[10px] font-bold uppercase tracking-wide text-[#0095D9]">
                                  Matches competency
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="w-16 h-1.5 rounded-full bg-[#E7F0F5] overflow-hidden">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${confPct}%`,
                                    backgroundColor:
                                      confPct >= 85 ? '#39B54A' : confPct >= 65 ? '#F5C018' : '#E02D30',
                                  }}
                                />
                              </div>
                              <span className="font-mono text-[11px] font-bold text-[#072D3C]">
                                {confPct}%
                              </span>
                            </div>
                          </div>
                          <p className="text-xs font-mono text-[#0C232B] leading-relaxed whitespace-pre-wrap">
                            <SafeHighlight text={seg.snippet} query={selectedQuery} />
                          </p>
                        </article>
                      );
                    })
                  )}

                  {(resume.missingFields.length > 0 || resume.parsingWarnings.length > 0) && (
                    <div className="rounded-xl bg-[#FEF7DE] border border-[#F5C018]/50 p-4 text-xs space-y-1">
                      <p className="font-bold text-[#072D3C] flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-[#A67806]" /> Parser Warnings
                      </p>
                      {resume.missingFields.length > 0 && (
                        <p className="text-[#5C4408]">
                          Missing fields: {resume.missingFields.join(', ')}
                        </p>
                      )}
                      {resume.parsingWarnings.map((w, i) => (
                        <p key={i} className="text-[#5C4408]">{w}</p>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl bg-white border border-[#DCE7EE] p-5">
                  <pre className="text-xs text-[#0C232B] whitespace-pre-wrap font-mono leading-relaxed">
                    <SafeHighlight text={resume.rawText} query={selectedQuery} />
                  </pre>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Footer Verdict Bar */}
        <footer className="bg-white border-t border-[#DCE7EE] px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-[#526872]">
            All evidence decisions are recorded in the candidate audit log.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() =>
                handleQuickDecision('eligibility_review', 'Flagged from Evidence Drawer for manual verification')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#F5C018]/20 text-[#072D3C] border border-[#F5C018]/60 hover:bg-[#F5C018]/35 disabled:opacity-50"
            >
              <UserCheck className="w-3.5 h-3.5 text-[#A67806]" /> Manual Review
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() =>
                handleQuickDecision('shortlisted', 'Shortlisted after side-by-side Evidence Drawer review')
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#39B54A] hover:bg-[#2F9E3F] text-white disabled:opacity-50"
            >
              <ThumbsUp className="w-3.5 h-3.5" /> Shortlist
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-semibold border border-[#DCE7EE] text-[#526872] hover:text-[#072D3C]"
            >
              Close
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
