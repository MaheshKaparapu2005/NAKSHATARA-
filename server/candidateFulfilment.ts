import type {
  Candidate,
  ClientRequirement,
  EmployeeReferral,
  EmployeeReferralSafeView,
  ExternalCandidateMatchResult,
} from '../shared/types.ts';

function normalizeSkill(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ');
}

function skillsOverlap(candSkill: string, reqSkill: string): boolean {
  const a = normalizeSkill(candSkill);
  const b = normalizeSkill(reqSkill);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

export function normalizePhone(phone: string): string {
  return phone.replace(/\D+/g, '').slice(-10);
}

export interface DuplicateCheckMatch {
  candidateId: string;
  name: string;
  email: string;
  phone: string;
  source: Candidate['source'];
  matchedBy: ('email' | 'phone' | 'resume_name')[];
}

/**
 * Checks whether an incoming candidate likely already exists in the central database.
 * Prevents blindly creating duplicate identities across LinkedIn/Indeed/Naukri/Referrals.
 */
export function detectDuplicateCandidates(
  incoming: { email?: string; phone?: string; resumeFileName?: string },
  existingCandidates: Candidate[],
  resumeNameMap?: Map<string, string[]>
): DuplicateCheckMatch[] {
  const targetEmail = (incoming.email || '').trim().toLowerCase();
  const targetPhone = normalizePhone(incoming.phone || '');
  const targetResume = (incoming.resumeFileName || '').trim().toLowerCase();

  const matches: DuplicateCheckMatch[] = [];
  for (const c of existingCandidates) {
    const matchedBy: DuplicateCheckMatch['matchedBy'] = [];
    if (targetEmail && c.email.trim().toLowerCase() === targetEmail) {
      matchedBy.push('email');
    }
    if (targetPhone && targetPhone.length >= 7 && normalizePhone(c.phone || '') === targetPhone) {
      matchedBy.push('phone');
    }
    if (targetResume && resumeNameMap) {
      const files = resumeNameMap.get(c.id) || [];
      if (files.some((f) => f.trim().toLowerCase() === targetResume)) {
        matchedBy.push('resume_name');
      }
    }
    if (matchedBy.length > 0) {
      matches.push({
        candidateId: c.id,
        name: c.name,
        email: c.email,
        phone: c.phone,
        source: c.source,
        matchedBy,
      });
    }
  }
  return matches;
}

/**
 * Deterministically matches EXTERNAL candidates against a Client Requirement.
 * Strictly separate from internal bench employee matching (`matchBenchEmployeesToRequirement`).
 * Does not auto-reject candidates — flags mandatory gaps for human HR review.
 */
export function matchExternalCandidatesToRequirement(
  requirement: ClientRequirement,
  candidates: Candidate[]
): ExternalCandidateMatchResult[] {
  const reqSkills = requirement.requiredSkills.filter(Boolean);
  const prefSkills = requirement.preferredSkills.filter(Boolean);

  const results: ExternalCandidateMatchResult[] = candidates.map((cand) => {
    const matchedRequiredSkills: string[] = [];
    const missingRequiredSkills: string[] = [];
    for (const s of reqSkills) {
      if (cand.skills.some((cs) => skillsOverlap(cs, s))) matchedRequiredSkills.push(s);
      else missingRequiredSkills.push(s);
    }
    const matchedPreferredSkills = prefSkills.filter((s) =>
      cand.skills.some((cs) => skillsOverlap(cs, s))
    );

    const requiredSkillScore =
      reqSkills.length > 0 ? Math.round((matchedRequiredSkills.length / reqSkills.length) * 100) : 100;
    const preferredSkillScore =
      prefSkills.length > 0 ? Math.round((matchedPreferredSkills.length / prefSkills.length) * 100) : 100;

    let experienceScore = 100;
    if (cand.totalExperienceYears < requirement.minExperienceYears) {
      const gap = requirement.minExperienceYears - cand.totalExperienceYears;
      experienceScore = Math.max(20, Math.round(100 - gap * 25));
    }

    let availabilityScore = 70;
    if (typeof cand.noticePeriodDays === 'number') {
      if (cand.noticePeriodDays <= 15) availabilityScore = 100;
      else if (cand.noticePeriodDays <= 30) availabilityScore = 85;
      else if (cand.noticePeriodDays <= 60) availabilityScore = 60;
      else availabilityScore = 35;
    }

    let locationScore = 65;
    if (requirement.workMode === 'Remote') locationScore = 100;
    else if (cand.location.trim().toLowerCase().includes(requirement.location.trim().toLowerCase())) {
      locationScore = 100;
    } else if (requirement.workMode === 'Hybrid') locationScore = 70;
    else locationScore = 45;

    const matchScore = Math.min(
      100,
      Math.max(
        0,
        Math.round(
          requiredSkillScore * 0.5 +
            preferredSkillScore * 0.1 +
            experienceScore * 0.15 +
            availabilityScore * 0.15 +
            locationScore * 0.1
        )
      )
    );

    const mandatoryEligible =
      missingRequiredSkills.length === 0 && cand.totalExperienceYears >= requirement.minExperienceYears;

    let recommendation: ExternalCandidateMatchResult['recommendation'] = 'manual_review';
    if (matchScore >= 82 && mandatoryEligible) recommendation = 'strong_fit';
    else if (matchScore >= 65) recommendation = 'good_fit';
    else if (matchScore >= 45) recommendation = 'partial_fit';

    const reasons: string[] = [
      `Matches ${matchedRequiredSkills.length}/${reqSkills.length} mandatory skills (${requiredSkillScore}%).`,
      cand.totalExperienceYears >= requirement.minExperienceYears
        ? `${cand.totalExperienceYears} yrs exp meets ${requirement.minExperienceYears}+ yrs minimum.`
        : `${cand.totalExperienceYears} yrs exp is ${(requirement.minExperienceYears - cand.totalExperienceYears).toFixed(1)} yrs below target (flagged for HR review).`,
    ];
    if (typeof cand.noticePeriodDays === 'number') {
      reasons.push(`Notice period: ${cand.noticePeriodDays} days.`);
    }
    if (!cand.consent.dataProcessing) {
      reasons.push('Consent pending — obtain candidate consent before client submission.');
    }

    return {
      candidateId: cand.id,
      name: cand.name,
      email: cand.email,
      source: cand.source,
      headline: cand.headline,
      location: cand.location,
      totalExperienceYears: cand.totalExperienceYears,
      noticePeriodDays: cand.noticePeriodDays,
      expectedSalary: cand.expectedSalary,
      consentGranted: Boolean(cand.consent.dataProcessing),
      convertedEmployeeId: cand.convertedEmployeeId,
      matchScore,
      mandatoryEligible,
      matchedRequiredSkills,
      missingRequiredSkills,
      matchedPreferredSkills,
      breakdown: {
        requiredSkills: requiredSkillScore,
        preferredSkills: preferredSkillScore,
        experience: experienceScore,
        availability: availabilityScore,
        location: locationScore,
      },
      recommendation,
      reasons,
    };
  });

  return results.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    if (Number(b.mandatoryEligible) !== Number(a.mandatoryEligible)) {
      return Number(b.mandatoryEligible) - Number(a.mandatoryEligible);
    }
    return (a.noticePeriodDays ?? 60) - (b.noticePeriodDays ?? 60);
  });
}

/**
 * Strips confidential HR remarks, salary expectations, and private interview feedback
 * before returning referral status updates to referring employees.
 */
export function toEmployeeReferralSafeView(referral: EmployeeReferral): EmployeeReferralSafeView {
  const {
    internalHrNotes: _n,
    confidentialFeedback: _f,
    proposedSalary: _s,
    ...safe
  } = referral;
  return safe;
}

/**
 * Safely parses CSV rows (handles quoted commas) for Bulk Candidate Import.
 */
export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

export const FOCUS_SOURCE_PLATFORMS: Candidate['source'][] = [
  'LinkedIn',
  'Indeed',
  'Naukri',
  'Employee Referral',
];

/**
 * Normalizes historical and new source labels into the 10 canonical platforms
 * so legacy candidate records aggregate accurately alongside multi-source intake.
 */
export function normalizeCandidateSource(
  raw: string | undefined
):
  | 'LinkedIn'
  | 'Indeed'
  | 'Naukri'
  | 'Company Career Website'
  | 'Employee Referral'
  | 'Direct HR'
  | 'Campus Recruitment'
  | 'Recruitment Agency'
  | 'Walk-in'
  | 'Other Authorised Source' {
  const s = (raw || '').trim().toLowerCase();
  if (s.includes('linkedin')) return 'LinkedIn';
  if (s.includes('indeed')) return 'Indeed';
  if (s.includes('naukri')) return 'Naukri';
  if (s.includes('referral')) return 'Employee Referral';
  if (s.includes('career')) return 'Company Career Website';
  if (s.includes('direct')) return 'Direct HR';
  if (s.includes('campus')) return 'Campus Recruitment';
  if (s.includes('agency')) return 'Recruitment Agency';
  if (s.includes('walk')) return 'Walk-in';
  return 'Other Authorised Source';
}

export function getPeriodDays(period: '30d' | '90d' | '180d' | 'all'): number | null {
  if (period === '30d') return 30;
  if (period === '90d') return 90;
  if (period === '180d') return 180;
  return null;
}

/** Annual budget proration factor for the selected analytics timeframe */
export function getPeriodBudgetFactor(period: '30d' | '90d' | '180d' | 'all'): number {
  if (period === '30d') return 1 / 12;
  if (period === '90d') return 0.25;
  if (period === '180d') return 0.5;
  return 1;
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

