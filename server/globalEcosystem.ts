import type {
  Candidate,
  ClientPolicyRecord,
  EcosystemAgentDefinition,
  EligibilityStatus,
  VendorSubmissionRecord,
  VisaCategory,
  VisaWorkAuthRecord,
  WorkAuthorizationStatus,
} from '../shared/types.ts';

export const SUPPORTED_VISA_CATEGORIES: VisaCategory[] = [
  'H-1B',
  'L-1A',
  'L-1B',
  'Green Card / Permanent Resident',
  'U.S. Citizen',
  'F-1 OPT',
  'STEM OPT',
  'H-4 EAD',
  'TN',
  'EU Blue Card',
  'UK Skilled Worker',
  'Other',
];

export const EMPLOYER_BOUND_VISAS: VisaCategory[] = [
  'H-1B',
  'L-1A',
  'L-1B',
  'UK Skilled Worker',
  'EU Blue Card',
];

export function maskSensitiveRef(raw: string): string {
  const cleaned = raw.replace(/\s+/g, '').toUpperCase();
  if (!cleaned) return 'XXXX';
  if (cleaned.length <= 4) return 'X'.repeat(cleaned.length);
  const visible = cleaned.slice(-4);
  const maskedLen = Math.min(8, cleaned.length - 4);
  return `${'X'.repeat(maskedLen)}${visible}`;
}

export function computeAgeFromDob(dobIso?: string, nowDate: Date = new Date()): number | undefined {
  if (!dobIso || !/^\d{4}-\d{2}-\d{2}$/.test(dobIso)) return undefined;
  const [y, m, d] = dobIso.split('-').map(Number);
  const birth = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(birth.getTime()) || birth > nowDate) return undefined;
  let age = nowDate.getUTCFullYear() - birth.getUTCFullYear();
  const monthDiff = nowDate.getUTCMonth() - birth.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && nowDate.getUTCDate() < birth.getUTCDate())) {
    age -= 1;
  }
  return age >= 0 && age <= 120 ? age : undefined;
}

export function daysUntilDate(isoDate?: string, nowDate: Date = new Date()): number | undefined {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return undefined;
  const target = new Date(isoDate.slice(0, 10) + 'T00:00:00.000Z');
  if (Number.isNaN(target.getTime())) return undefined;
  const diffMs = target.getTime() - Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate());
  return Math.round(diffMs / 86_400_000);
}

/**
 * Evaluates a client-specific policy for legal/compliance review escalation.
 * Never approves age-based rejection criteria automatically.
 */
export function evaluateClientPolicyCompliance(policy: {
  country: string;
  jurisdiction: string;
  reviewAgeThresholdMin?: number;
  reviewAgeThresholdMax?: number;
  workAuthorizationRequired: VisaCategory[];
  sponsorshipAvailable: boolean;
}): { complianceStatus: ClientPolicyRecord['complianceStatus']; conflictFlags: string[] } {
  const flags: string[] = [];

  if (policy.reviewAgeThresholdMax !== undefined && policy.reviewAgeThresholdMax > 0) {
    flags.push(
      `Upper age threshold (${policy.reviewAgeThresholdMax}) flagged for mandatory legal/compliance review — prohibited as automatic rejection criterion under U.S. ADEA, EU Equal Treatment Directive, and similar anti-discrimination laws.`
    );
  }
  if (policy.reviewAgeThresholdMin !== undefined && policy.reviewAgeThresholdMin > 21) {
    flags.push(
      `Minimum age threshold (${policy.reviewAgeThresholdMin}) exceeds standard statutory age of majority (18–21); verify lawful occupational exception with Compliance Officer.`
    );
  }
  if (
    policy.workAuthorizationRequired.length === 1 &&
    policy.workAuthorizationRequired[0] === 'U.S. Citizen' &&
    policy.country.toLowerCase().includes('united states')
  ) {
    flags.push(
      'Citizenship-only requirement detected in U.S. jurisdiction — verify export-control/government-contract mandate before publishing (IRCA compliance).'
    );
  }
  if (
    policy.workAuthorizationRequired.includes('H-1B') &&
    !policy.sponsorshipAvailable
  ) {
    flags.push(
      'Policy references H-1B authorization while sponsorshipAvailable is false — clarify whether H-1B transfer sponsorship is supported.'
    );
  }

  return {
    complianceStatus: flags.length > 0 ? 'escalated_legal_review' : 'active',
    conflictFlags: flags,
  };
}

/**
 * Deterministic rule-based eligibility evaluator.
 * Strictly advisory: never equates visa possession with employer-specific work authorization
 * and never performs automated legal immigration determinations.
 */
export function evaluateVisaEligibility(
  record: {
    dobConsented: boolean;
    dateOfBirth?: string;
    countryOfEmployment: string;
    visaCategory: VisaCategory;
    workAuthorizationStatus: WorkAuthorizationStatus;
    currentEmployerSponsored: boolean;
    employerTransferRequired: boolean;
    futureSponsorshipRequired: boolean;
    expirationDate?: string;
    documents?: { verificationStatus: string; expiresOn?: string }[];
  },
  nowDate: Date = new Date()
): {
  status: EligibilityStatus;
  ruleFlags: string[];
  daysUntilExpiry?: number;
  computedAge?: number;
} {
  const flags: string[] = [];
  const computedAge = record.dobConsented ? computeAgeFromDob(record.dateOfBirth, nowDate) : undefined;
  const expiryDays = daysUntilDate(record.expirationDate, nowDate);

  if (record.dobConsented && record.dateOfBirth && computedAge === undefined) {
    flags.push('Invalid or future date of birth detected — verify identity record.');
  }

  const isPermanent =
    record.visaCategory === 'U.S. Citizen' || record.visaCategory === 'Green Card / Permanent Resident';

  if (!isPermanent && !record.expirationDate) {
    flags.push('Missing visa / work authorization expiration date.');
  }

  if (expiryDays !== undefined) {
    if (expiryDays < 0) {
      flags.push(`Work authorization / visa expired ${Math.abs(expiryDays)} day(s) ago — requires authorized review.`);
    } else if (expiryDays <= 60) {
      flags.push(`Expiration alert: authorization expires in ${expiryDays} day(s) — initiate renewal or compliance review.`);
    } else if (expiryDays <= 120) {
      flags.push(`Upcoming renewal window: expires in ${expiryDays} day(s).`);
    }
  }

  // Never equate visa category possession with unrestricted work authorization
  if (EMPLOYER_BOUND_VISAS.includes(record.visaCategory) && record.workAuthorizationStatus === 'authorized_unrestricted') {
    flags.push(
      `${record.visaCategory} is typically employer-specific — confirm work authorization scope rather than marking unrestricted.`
    );
  }

  if (record.employerTransferRequired) {
    flags.push('Employer transfer / petition filing required prior to client deployment.');
  }

  if (record.workAuthorizationStatus === 'requires_sponsorship' || record.workAuthorizationStatus === 'not_authorized') {
    flags.push('Candidate requires employer sponsorship or lacks current active work authorization for this role.');
  }

  if (record.workAuthorizationStatus === 'pending_renewal') {
    flags.push('Authorization renewal pending — verify interim work eligibility with immigration counsel.');
  }

  if (record.documents && record.documents.length > 0) {
    for (const doc of record.documents) {
      const docDays = daysUntilDate(doc.expiresOn, nowDate);
      if (docDays !== undefined && docDays < 0) {
        flags.push(`Supporting document expired (${doc.expiresOn}).`);
      }
      if (doc.verificationStatus === 'rejected') {
        flags.push('A supporting immigration document was rejected and needs re-upload.');
      }
    }
  } else if (!isPermanent) {
    flags.push('No supporting immigration documentation attached yet.');
  }

  // Determine deterministic review status
  let status: EligibilityStatus = 'pending';
  if (flags.some((f) => /expired|invalid|rejected|not authorized|requires employer sponsorship|employer-specific/i.test(f))) {
    status = 'review_required';
  } else if (expiryDays !== undefined && expiryDays <= 60) {
    status = 'review_required';
  } else if (!isPermanent && (!record.documents || record.documents.length === 0)) {
    status = 'pending';
  } else if (record.employerTransferRequired || record.workAuthorizationStatus === 'pending_renewal') {
    status = 'review_required';
  } else if (
    (isPermanent || (expiryDays !== undefined && expiryDays > 60)) &&
    (record.workAuthorizationStatus === 'authorized_unrestricted' ||
      record.workAuthorizationStatus === 'authorized_time_limited' ||
      record.workAuthorizationStatus === 'authorized_employer_specific')
  ) {
    status = flags.length === 0 ? 'verified' : 'review_required';
  }

  return { status, ruleFlags: flags, daysUntilExpiry: expiryDays, computedAge };
}

export function detectVendorCandidateDuplicate(
  input: { candidateEmail: string; candidatePhone?: string; candidateName: string },
  existingCandidates: Candidate[],
  existingVendorSubmissions: VendorSubmissionRecord[]
): { duplicateId?: string; duplicateName?: string; reason?: string } {
  const email = input.candidateEmail.trim().toLowerCase();
  const phoneDigits = (input.candidatePhone || '').replace(/\D+/g, '');

  const candByEmail = existingCandidates.find((c) => c.email.toLowerCase() === email);
  if (candByEmail) {
    return { duplicateId: candByEmail.id, duplicateName: candByEmail.name, reason: `Matched existing central candidate email (${candByEmail.email})` };
  }
  if (phoneDigits.length >= 8) {
    const candByPhone = existingCandidates.find(
      (c) => (c.phone || '').replace(/\D+/g, '').endsWith(phoneDigits.slice(-8))
    );
    if (candByPhone) {
      return { duplicateId: candByPhone.id, duplicateName: candByPhone.name, reason: `Matched existing candidate phone number` };
    }
  }
  const subByEmail = existingVendorSubmissions.find((s) => s.candidateEmail.toLowerCase() === email);
  if (subByEmail) {
    return {
      duplicateId: subByEmail.id,
      duplicateName: `${subByEmail.candidateName} (via ${subByEmail.vendorName})`,
      reason: `Duplicate vendor submission already submitted by ${subByEmail.vendorName}`,
    };
  }
  return {};
}

/**
 * Computes retention risk purely from consented workload, engagement, and bench duration metrics.
 * Explicitly excludes age, DOB, nationality, or any protected personal characteristic.
 */
export function computeRetentionRisk(
  engagementScore: number,
  workloadIndex: number,
  benchDays: number
): { risk: 'low' | 'moderate' | 'elevated'; recommendedAction: string } {
  if (engagementScore < 55 || workloadIndex > 88 || benchDays > 60) {
    const reasons: string[] = [];
    if (workloadIndex > 88) reasons.push('high workload balance check');
    if (benchDays > 60) reasons.push('priority redeployment or upskilling plan');
    if (engagementScore < 55) reasons.push('1:1 manager career conversation');
    return {
      risk: 'elevated',
      recommendedAction: `Schedule supportive ${reasons.join(' & ')}.`,
    };
  }
  if (engagementScore < 72 || workloadIndex > 76 || benchDays > 30) {
    return {
      risk: 'moderate',
      recommendedAction: 'Monitor project pipeline alignment and check in on learning goals.',
    };
  }
  return {
    risk: 'low',
    recommendedAction: 'Maintain regular check-ins and growth recognition.',
  };
}

export const DEFAULT_ECOSYSTEM_AGENTS: EcosystemAgentDefinition[] = [
  {
    id: 'agent_req_intel',
    name: 'Requirement Intelligence Agent',
    category: 'Acquisition',
    responsibility: 'Parses raw foreign client JDs into structured requirements, missing-info flags, and sourcing strategies.',
    inputSchema: '{ rawJd: string, clientCountry: string }',
    outputSchema: '{ mandatorySkills[], optionalSkills[], missingInformation[], screeningCriteria[] }',
    requiresHumanApproval: true,
    status: 'active',
    totalRuns: 42,
  },
  {
    id: 'agent_referral_intel',
    name: 'Referral Intelligence Agent',
    category: 'Acquisition',
    responsibility: 'Validates referral consent, runs duplicate checks, and prioritizes employee referrals.',
    inputSchema: '{ referralId: string, requirementId: string }',
    outputSchema: '{ duplicateFound: boolean, readinessScore: number, nextStep: string }',
    requiresHumanApproval: false,
    status: 'active',
    totalRuns: 29,
  },
  {
    id: 'agent_resume_parse',
    name: 'Resume Parsing Agent',
    category: 'Acquisition',
    responsibility: 'Extracts skills, experience, education, certifications, and resume quality indicators.',
    inputSchema: '{ resumeText: string, fileType: string }',
    outputSchema: '{ skills[], experienceYears: number, evidenceNotes[] }',
    requiresHumanApproval: false,
    status: 'active',
    totalRuns: 118,
  },
  {
    id: 'agent_skill_match',
    name: 'Skill Matching Agent',
    category: 'Acquisition',
    responsibility: 'Compares parsed candidate profiles against client requirements with explainable evidence.',
    inputSchema: '{ candidateId: string, requirementId: string }',
    outputSchema: '{ matchPercent: number, matched[], missing[], rationale: string }',
    requiresHumanApproval: false,
    status: 'active',
    totalRuns: 164,
  },
  {
    id: 'agent_eligibility',
    name: 'Eligibility Intelligence Agent',
    category: 'Compliance',
    responsibility: 'Applies deterministic rules for work authorization scope, expiry alerts, and policy conflicts.',
    inputSchema: '{ visaRecordId: string, clientPolicyId?: string }',
    outputSchema: '{ status: EligibilityStatus, ruleFlags[], escalateToCompliance: boolean }',
    requiresHumanApproval: true,
    status: 'active',
    totalRuns: 37,
  },
  {
    id: 'agent_immigration_doc',
    name: 'Immigration Document Agent',
    category: 'Compliance',
    responsibility: 'Extracts key fields from visa/work-auth documents (masked) and detects date inconsistencies.',
    inputSchema: '{ documentText: string, docType: string }',
    outputSchema: '{ detectedVisaCategory, detectedExpiryDate, inconsistencies[] }',
    requiresHumanApproval: true,
    status: 'active',
    totalRuns: 21,
  },
  {
    id: 'agent_adaptive_interview',
    name: 'Adaptive Interview Agent',
    category: 'Interview',
    responsibility: 'Generates role-tailored follow-up questions with adaptive difficulty progression.',
    inputSchema: '{ jobTitle: string, difficulty: string, previousTurns[] }',
    outputSchema: '{ question: string, focusArea: string }',
    requiresHumanApproval: false,
    status: 'active',
    totalRuns: 84,
  },
  {
    id: 'agent_coding_assess',
    name: 'Coding Assessment Agent',
    category: 'Interview',
    responsibility: 'Evaluates live coding submissions for correctness, complexity, and missed edge cases.',
    inputSchema: '{ prompt: string, language: string, code: string }',
    outputSchema: '{ aiScore: number, correctnessSummary, complexityNote }',
    requiresHumanApproval: false,
    status: 'active',
    totalRuns: 46,
  },
  {
    id: 'agent_candidate_eval',
    name: 'Candidate Evaluation Agent',
    category: 'Interview',
    responsibility: 'Synthesizes technical, coding, and communication evidence (no biometrics) for HR panel review.',
    inputSchema: '{ sessionId: string }',
    outputSchema: '{ competencies[], strengths[], concerns[], advisorySignal }',
    requiresHumanApproval: true,
    status: 'active',
    totalRuns: 51,
  },
  {
    id: 'agent_client_submit',
    name: 'Client Submission Agent',
    category: 'Delivery',
    responsibility: 'Verifies candidate consent and eligibility completion before preparing client submission packages.',
    inputSchema: '{ candidateId: string, requirementId: string }',
    outputSchema: '{ readyForSubmission: boolean, blockers[], packageSummary }',
    requiresHumanApproval: true,
    status: 'active',
    totalRuns: 33,
  },
  {
    id: 'agent_scheduling',
    name: 'Scheduling Agent',
    category: 'Delivery',
    responsibility: 'Proposes conflict-free cross-timezone interview slots for candidate, panel, and foreign client.',
    inputSchema: '{ candidateTz: string, clientTz: string, windowDays: number }',
    outputSchema: '{ suggestedSlots[], conflictChecks[] }',
    requiresHumanApproval: false,
    status: 'active',
    totalRuns: 62,
  },
  {
    id: 'agent_vendor_intel',
    name: 'Vendor Intelligence Agent',
    category: 'Delivery',
    responsibility: 'Analyzes vendor response velocity, duplicate rates, quality scores, and MSA expiry risks.',
    inputSchema: '{ vendorId?: string }',
    outputSchema: '{ ranking[], riskFlags[], recommendations[] }',
    requiresHumanApproval: false,
    status: 'active',
    totalRuns: 18,
  },
  {
    id: 'agent_bench_mgmt',
    name: 'Bench Management Agent',
    category: 'Workforce',
    responsibility: 'Matches available bench consultants to open client requirements and recommends upskilling.',
    inputSchema: '{ employeeId?: string, requirementId?: string }',
    outputSchema: '{ matches[], skillGaps[], trainingRecommendations[] }',
    requiresHumanApproval: true,
    status: 'active',
    totalRuns: 44,
  },
  {
    id: 'agent_onboarding',
    name: 'Onboarding Agent',
    category: 'Workforce',
    responsibility: 'Tracks country-specific onboarding checklists, BGV milestones, and project deployment readiness.',
    inputSchema: '{ onboardingId: string, country: string }',
    outputSchema: '{ pendingChecklist[], deploymentRisk: string }',
    requiresHumanApproval: true,
    status: 'idle',
    totalRuns: 14,
  },
  {
    id: 'agent_communication',
    name: 'Communication Agent',
    category: 'Delivery',
    responsibility: 'Drafts localized candidate invitations, document expiry reminders, and client status updates.',
    inputSchema: '{ audience: string, templateType: string, language: string }',
    outputSchema: '{ subject: string, body: string }',
    requiresHumanApproval: true,
    status: 'active',
    totalRuns: 95,
  },
  {
    id: 'agent_governance',
    name: 'Governance & Audit Agent',
    category: 'Governance',
    responsibility: 'Monitors consent records, policy escalations, human approval gates, and data retention trails.',
    inputSchema: '{ scope: string }',
    outputSchema: '{ auditFindings[], policyEscalations[], complianceScore }',
    requiresHumanApproval: true,
    status: 'active',
    totalRuns: 39,
  },
];
