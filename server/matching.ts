import type { Candidate, Job, MatchingResult, MatchingRuleResult, Resume } from '../shared/types.ts';

/**
 * Protected characteristics explicitly EXCLUDED from matching and ranking logic.
 * Enforced inside computeDeterministicMatch() before any rule evaluates.
 */
export const EXCLUDED_PROTECTED_CHARACTERISTICS = [
  'age',
  'dateOfBirth',
  'gender',
  'religion',
  'ethnicity',
  'race',
  'nationality',
  'maritalStatus',
  'disability',
  'politicalAffiliation',
] as const;

const EDUCATION_RANK: Record<string, number> = {
  highschool: 1,
  diploma: 2,
  associate: 2,
  bachelor: 3,
  btech: 3,
  bs: 3,
  bsc: 3,
  be: 3,
  master: 4,
  mtech: 4,
  ms: 4,
  msc: 4,
  mba: 4,
  phd: 5,
  doctorate: 5,
};

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9+#. ]+/g, '');
}

function getEducationRank(level?: string): number {
  if (!level) return 0;
  const norm = level.toLowerCase().replace(/[^a-z]/g, '');
  if (norm.includes('phd') || norm.includes('doctor')) return 5;
  if (norm.includes('master') || norm.includes('mtech') || norm.includes('mba') || norm.includes('msc') || norm.includes('ms')) return 4;
  if (norm.includes('bachelor') || norm.includes('btech') || norm.includes('bsc') || norm.includes('be') || norm.includes('bs')) return 3;
  if (norm.includes('diploma') || norm.includes('associate')) return 2;
  if (norm.includes('highschool') || norm.includes('secondary')) return 1;
  return EDUCATION_RANK[norm] ?? 0;
}

/** Strip protected characteristics so scoring is mathematically invariant to them */
function sanitizeCandidateForScoring(candidate: Candidate) {
  return {
    skills: candidate.skills.map(normalizeToken),
    rawSkills: candidate.skills,
    totalExperienceYears: Number.isFinite(candidate.totalExperienceYears) ? candidate.totalExperienceYears : 0,
    educationLevel: candidate.educationLevel || '',
    certifications: candidate.certifications.map(normalizeToken),
    rawCertifications: candidate.certifications,
    experienceCount: candidate.experience.length,
    hasResume: candidate.resumeIds.length > 0,
  };
}

export function computeDeterministicMatch(
  applicationId: string,
  job: Job,
  candidate: Candidate,
  resume?: Resume
): MatchingResult {
  const safe = sanitizeCandidateForScoring(candidate);
  const resumeSkills = (resume?.extracted.skills ?? []).map(normalizeToken);
  const allSkillsSet = new Set([...safe.skills, ...resumeSkills]);
  const allSkillsList = Array.from(allSkillsSet);

  const reqSkills = job.requiredSkills.map((s) => ({ raw: s, norm: normalizeToken(s) }));
  const prefSkills = job.preferredSkills.map((s) => ({ raw: s, norm: normalizeToken(s) }));
  const reqCerts = job.certifications.map((c) => ({ raw: c, norm: normalizeToken(c) }));

  const matchedRequired = reqSkills.filter((s) => allSkillsList.some((cs) => cs === s.norm || cs.includes(s.norm) || s.norm.includes(cs)));
  const missingRequiredSkills = reqSkills.filter((s) => !matchedRequired.includes(s)).map((s) => s.raw);
  const matchedPreferred = prefSkills.filter((s) => allSkillsList.some((cs) => cs === s.norm || cs.includes(s.norm) || s.norm.includes(cs)));

  const requiredSkillsRatio = reqSkills.length > 0 ? matchedRequired.length / reqSkills.length : 1;
  const preferredSkillsRatio = prefSkills.length > 0 ? matchedPreferred.length / prefSkills.length : 1;
  const skillsAlignment = Math.round((requiredSkillsRatio * 0.8 + preferredSkillsRatio * 0.2) * 100);

  const minExp = job.experienceMinYears || 0;
  const candExp = safe.totalExperienceYears;
  const experienceAlignment = minExp <= 0 ? 100 : Math.min(100, Math.round((candExp / minExp) * 100));

  const requiredEduRank = getEducationRank(job.educationLevel);
  const candEduRank = getEducationRank(safe.educationLevel || resume?.extracted.educationLevel);
  const educationAlignment =
    requiredEduRank <= 0
      ? 100
      : candEduRank >= requiredEduRank
        ? 100
        : candEduRank === 0
          ? 0
          : Math.round((candEduRank / requiredEduRank) * 100);

  const matchedCerts = reqCerts.filter((c) =>
    safe.certifications.some((cc) => cc.includes(c.norm) || c.norm.includes(cc))
  );
  const certRatio = reqCerts.length > 0 ? matchedCerts.length / reqCerts.length : 1;

  const rules = job.matchingRules.length > 0 ? job.matchingRules : [
    { id: 'rule-req-skills', label: 'Required Technical Skills', category: 'skills' as const, weight: 45, threshold: 70, required: true, criteria: job.requiredSkills.join(', ') },
    { id: 'rule-pref-skills', label: 'Preferred Skills', category: 'skills' as const, weight: 10, threshold: 40, required: false, criteria: job.preferredSkills.join(', ') },
    { id: 'rule-exp', label: 'Relevant Experience', category: 'experience' as const, weight: 25, threshold: 80, required: true, criteria: `${job.experienceMinYears}+ years` },
    { id: 'rule-edu', label: 'Education Requirement', category: 'education' as const, weight: 15, threshold: 100, required: false, criteria: job.educationLevel },
    { id: 'rule-cert', label: 'Certifications', category: 'certification' as const, weight: 5, threshold: 50, required: false, criteria: job.certifications.join(', ') || 'Optional' },
  ];

  const ruleResults: MatchingRuleResult[] = rules.map((rule) => {
    let rawPct = 100;
    let evidenceSource = 'Candidate profile';
    let evidenceSnippet = 'Requirement verified';

    if (rule.category === 'skills') {
      const isPreferred = rule.label.toLowerCase().includes('preferred');
      rawPct = isPreferred ? Math.round(preferredSkillsRatio * 100) : Math.round(requiredSkillsRatio * 100);
      evidenceSource = resume ? `Resume: ${resume.fileName} + Profile` : 'Candidate profile skills';
      if (isPreferred) {
        evidenceSnippet =
          matchedPreferred.length > 0
            ? `Matched: ${matchedPreferred.map((m) => m.raw).join(', ')}`
            : 'No preferred skills listed';
      } else {
        evidenceSnippet =
          matchedRequired.length > 0
            ? `Matched ${matchedRequired.length}/${reqSkills.length}: ${matchedRequired.map((m) => m.raw).join(', ')}`
            : 'No required skills matched';
      }
    } else if (rule.category === 'experience') {
      rawPct = experienceAlignment;
      evidenceSource = resume ? `Resume: ${resume.fileName}` : 'Candidate work history';
      evidenceSnippet = `${candExp} years documented vs ${minExp} years minimum`;
    } else if (rule.category === 'education') {
      rawPct = educationAlignment;
      evidenceSource = resume ? `Resume: ${resume.fileName}` : 'Candidate education';
      evidenceSnippet = `${safe.educationLevel || 'Not provided'} vs ${job.educationLevel || 'Not specified'}`;
    } else if (rule.category === 'certification') {
      rawPct = Math.round(certRatio * 100);
      evidenceSource = 'Candidate certifications';
      evidenceSnippet =
        reqCerts.length === 0
          ? 'No mandatory certifications defined'
          : matchedCerts.length > 0
            ? `Verified: ${matchedCerts.map((c) => c.raw).join(', ')}`
            : `Missing: ${reqCerts.map((c) => c.raw).join(', ')}`;
    }

    const score = Math.round((rawPct / 100) * rule.weight * 10) / 10;
    return {
      ruleId: rule.id,
      label: rule.label,
      category: rule.category,
      weight: rule.weight,
      threshold: rule.threshold,
      score,
      maxScore: rule.weight,
      passed: rawPct >= rule.threshold,
      evidenceSource,
      evidenceSnippet,
    };
  });

  const totalWeight = rules.reduce((sum, r) => sum + r.weight, 0) || 100;
  const totalScore = ruleResults.reduce((sum, r) => sum + r.score, 0);
  const matchPercentage = Math.max(0, Math.min(100, Math.round((totalScore / totalWeight) * 100)));

  const missingRequirements: string[] = [];
  for (const s of missingRequiredSkills) {
    missingRequirements.push(`Required skill: ${s}`);
  }
  if (candExp < minExp) {
    missingRequirements.push(`Experience gap: ${minExp - candExp} year(s) below stated minimum (${minExp} yrs)`);
  }
  if (requiredEduRank > 0 && candEduRank > 0 && candEduRank < requiredEduRank) {
    missingRequirements.push(`Education below preferred level (${job.educationLevel})`);
  }

  const hasExtractionUncertainty =
    !resume ||
    resume.parsingStatus !== 'parsed' ||
    resume.missingFields.length > 0 ||
    candEduRank === 0;

  let confidence: MatchingResult['confidence'] = 'high';
  if (hasExtractionUncertainty) confidence = 'medium';
  if (resume?.parsingStatus === 'error' || (resume?.missingFields.length ?? 0) >= 3) confidence = 'low';

  let eligibilityStatus: MatchingResult['eligibilityStatus'] = 'eligible';
  if (hasExtractionUncertainty && missingRequirements.length <= 2) {
    // Never auto-reject on uncertain extraction; route to manual HR review
    eligibilityStatus = 'manual_review';
  } else if (missingRequirements.length > 0) {
    eligibilityStatus = missingRequiredSkills.length === 0 && candExp >= minExp - 1 ? 'manual_review' : 'gaps_detected';
  }

  const plainLanguageExplanation =
    `Deterministic rule evaluation scored ${matchPercentage}% against HR-defined criteria for ${job.title}. ` +
    `Skills alignment is ${skillsAlignment}% (${matchedRequired.length}/${reqSkills.length} required skills evidenced), ` +
    `experience alignment is ${experienceAlignment}% (${candExp} yrs vs ${minExp} yrs required), and education alignment is ${educationAlignment}%. ` +
    (missingRequirements.length > 0
      ? `Items for HR review: ${missingRequirements.join('; ')}. `
      : 'All mandatory criteria are evidenced. ') +
    (eligibilityStatus === 'manual_review'
      ? 'Routed to manual HR review due to borderline fit or incomplete extraction — never auto-rejected. '
      : '') +
    `Protected characteristics (${EXCLUDED_PROTECTED_CHARACTERISTICS.slice(0, 6).join(', ')}, etc.) are strictly excluded from scoring.`;

  return {
    applicationId,
    jobId: job.id,
    candidateId: candidate.id,
    matchPercentage,
    skillsAlignment,
    experienceAlignment,
    educationAlignment,
    eligibilityStatus,
    missingRequirements,
    confidence,
    ruleResults,
    excludedProtectedFields: [...EXCLUDED_PROTECTED_CHARACTERISTICS],
    plainLanguageExplanation,
    computedAt: new Date().toISOString(),
    scoringMethod: 'deterministic_rules_only',
  };
}
