import { describe, expect, it } from 'vitest';
import {
  detectDuplicateCandidates,
  escapeCsvCell,
  getPeriodBudgetFactor,
  matchExternalCandidatesToRequirement,
  normalizeCandidateSource,
  parseCsvLine,
  toEmployeeReferralSafeView,
} from '../server/candidateFulfilment.ts';
import { matchBenchEmployeesToRequirement } from '../server/benchMatching.ts';
import { createSeedRepository } from '../server/repositories/store.ts';
import { hasPermission, toPublicUser } from '../server/security.ts';

describe('Multi-Source Candidate Integration, Referrals & Fulfilment', () => {
  it('detects duplicate candidates across email and normalized phone numbers', () => {
    const repo = createSeedRepository();
    const rohan = repo.candidates.find((c) => c.id === 'cand_rohan_ext_06')!;

    const emailDup = detectDuplicateCandidates({ email: rohan.email.toUpperCase() }, repo.candidates);
    expect(emailDup.length).toBeGreaterThanOrEqual(1);
    expect(emailDup[0].candidateId).toBe(rohan.id);
    expect(emailDup[0].matchedBy).toContain('email');

    const phoneDup = detectDuplicateCandidates({ phone: '9845011223' }, repo.candidates);
    expect(phoneDup.some((d) => d.candidateId === rohan.id && d.matchedBy.includes('phone'))).toBe(true);
  });

  it('keeps internal bench matches and external candidate matches strictly separated', () => {
    const repo = createSeedRepository();
    const apexReq = repo.clientRequirements.find((r) => r.code === 'CR-2026-011')!;

    const internalMatches = matchBenchEmployeesToRequirement(apexReq, repo.benchEmployees);
    const externalMatches = matchExternalCandidatesToRequirement(apexReq, repo.candidates);

    const internalIds = new Set(internalMatches.map((m) => m.employeeId));
    const externalIds = new Set(externalMatches.map((m) => m.candidateId));
    for (const id of internalIds) {
      expect(externalIds.has(id)).toBe(false);
    }
    // Rohan Verma (Indeed, Python/FastAPI/PostgreSQL/Docker) should rank top external match
    expect(externalMatches[0].candidateId).toBe('cand_rohan_ext_06');
    expect(externalMatches[0].mandatoryEligible).toBe(true);
  });

  it('strips confidential HR remarks, feedback, and salary from employee referral view', () => {
    const repo = createSeedRepository();
    const ref = repo.referrals[0];
    const safe = toEmployeeReferralSafeView(ref) as unknown as Record<string, unknown>;

    expect(safe.internalHrNotes).toBeUndefined();
    expect(safe.confidentialFeedback).toBeUndefined();
    expect(safe.proposedSalary).toBeUndefined();
    expect(safe.referralCode).toBe(ref.referralCode);
    expect(repo.referralRewardPolicy.enabled).toBe(false);
  });

  it('parses quoted CSV rows accurately for bulk candidate import', () => {
    const cols = parseCsvLine('"Verma, Rohan",rohan@test.com,"+91-98450-11223",Bengaluru,Python|FastAPI');
    expect(cols).toEqual(['Verma, Rohan', 'rohan@test.com', '+91-98450-11223', 'Bengaluru', 'Python|FastAPI']);
  });

  it('enforces RBAC for referral, submission approvals, and employee conversion', () => {
    const repo = createSeedRepository();
    const admin = toPublicUser(repo.users.find((u) => u.portal === 'admin')!);
    const hrDirector = toPublicUser(repo.users.find((u) => u.email === 'hr@nakshatara.ai')!);
    const candidate = toPublicUser(repo.users.find((u) => u.portal === 'candidate')!);

    expect(hasPermission(admin, 'submissions:approve')).toBe(true);
    expect(hasPermission(hrDirector, 'submissions:approve')).toBe(false);
    expect(hasPermission(hrDirector, 'submissions:manage')).toBe(true);
    expect(hasPermission(hrDirector, 'conversion:manage')).toBe(true);

    expect(hasPermission(candidate, 'referrals:submit')).toBe(false);
    expect(hasPermission(candidate, 'submissions:view')).toBe(false);
    expect(hasPermission(candidate, 'conversion:manage')).toBe(false);
  });

  it('normalizes legacy and new candidate sources and seeds ROI budgets for core channels', () => {
    expect(normalizeCandidateSource('LinkedIn Authorised')).toBe('LinkedIn');
    expect(normalizeCandidateSource('Referral')).toBe('Employee Referral');
    expect(normalizeCandidateSource('Career Portal')).toBe('Company Career Website');
    expect(normalizeCandidateSource('Agency Partner')).toBe('Recruitment Agency');
    expect(normalizeCandidateSource('Campus Drive')).toBe('Campus Recruitment');
    expect(normalizeCandidateSource('Indeed')).toBe('Indeed');
    expect(normalizeCandidateSource('Naukri')).toBe('Naukri');

    expect(getPeriodBudgetFactor('30d')).toBeCloseTo(1 / 12, 5);
    expect(getPeriodBudgetFactor('90d')).toBe(0.25);
    expect(getPeriodBudgetFactor('180d')).toBe(0.5);
    expect(getPeriodBudgetFactor('all')).toBe(1);

    expect(escapeCsvCell('LinkedIn, "Core"')).toBe('"LinkedIn, ""Core"""');

    const repo = createSeedRepository();
    const core = ['LinkedIn', 'Indeed', 'Naukri', 'Employee Referral'];
    for (const ch of core) {
      const budget = repo.sourceChannelBudgets.find((b) => b.source === ch);
      expect(budget).toBeDefined();
      expect(budget!.annualBudget).toBeGreaterThan(0);
    }
  });
});
