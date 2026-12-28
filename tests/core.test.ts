import { describe, expect, it } from 'vitest';
import {
  canApproveAdminProvisioning,
  hasPermission,
  hasPortalAccess,
  toCandidateApplicationView,
  toCandidateSelfView,
  toPublicUser,
} from '../server/security.ts';
import { computeDeterministicMatch, EXCLUDED_PROTECTED_CHARACTERISTICS } from '../server/matching.ts';
import { createSeedRepository } from '../server/repositories/store.ts';
import type { Candidate } from '../shared/types.ts';

describe('NAKSHATARA AI Security & Governance Rules', () => {
  it('enforces strict portal isolation and RBAC permissions', () => {
    const repo = createSeedRepository();
    const admin = toPublicUser(repo.users.find((u) => u.portal === 'admin')!);
    const hrDirector = toPublicUser(repo.users.find((u) => u.email === 'hr@nakshatara.ai')!);
    const recruiter = toPublicUser(repo.users.find((u) => u.email === 'recruiter@nakshatara.ai')!);
    const candidate = toPublicUser(repo.users.find((u) => u.portal === 'candidate')!);

    expect(hasPortalAccess(admin, 'admin')).toBe(true);
    expect(hasPortalAccess(admin, 'hr')).toBe(false);
    expect(hasPortalAccess(hrDirector, 'admin')).toBe(false);
    expect(hasPortalAccess(candidate, 'hr')).toBe(false);
    expect(hasPortalAccess(candidate, 'admin')).toBe(false);

    expect(hasPermission(hrDirector, 'offers:manage')).toBe(true);
    expect(hasPermission(recruiter, 'offers:manage')).toBe(false);
    expect(hasPermission(recruiter, 'jobs:publish')).toBe(false);
    expect(hasPermission(candidate, 'candidates:view')).toBe(false);
  });

  it('enforces the Admin two-approver rule for controlled provisioning', () => {
    const repo = createSeedRepository();
    const admin1 = toPublicUser(repo.users.find((u) => u.email === 'admin@nakshatara.ai')!);
    const admin2 = toPublicUser(repo.users.find((u) => u.email === 'admin2@nakshatara.ai')!);
    const hr = toPublicUser(repo.users.find((u) => u.portal === 'hr')!);

    // Requesting Admin cannot self-approve
    const selfCheck = canApproveAdminProvisioning(admin1, admin1.id);
    expect(selfCheck.allowed).toBe(false);
    expect(selfCheck.reason).toContain('cannot self-approve');

    // Second distinct Admin IS permitted
    const secondAdminCheck = canApproveAdminProvisioning(admin2, admin1.id);
    expect(secondAdminCheck.allowed).toBe(true);

    // HR can never approve Admin provisioning
    const hrCheck = canApproveAdminProvisioning(hr, admin1.id);
    expect(hrCheck.allowed).toBe(false);
  });

  it('enforces candidate data boundary — strips internal HR notes, match scores, and protected fields', () => {
    const repo = createSeedRepository();
    const cand = repo.candidates[0];
    const app = repo.applications[0];

    const safeProfile = toCandidateSelfView(cand) as Record<string, unknown>;
    expect(safeProfile.internalHrNotes).toBeUndefined();
    expect(safeProfile.duplicateOfCandidateId).toBeUndefined();
    expect(safeProfile.protectedAttributes).toBeUndefined();

    const safeApp = toCandidateApplicationView(app) as unknown as Record<string, unknown>;
    expect(safeApp.internalNotes).toBeUndefined();
    expect(safeApp.matching).toBeUndefined();
    expect(safeApp.aiRecommendation).toBeUndefined();
    expect(safeApp.aiScreeningSummary).toBeUndefined();
    expect(safeApp.publicStatusLabel).toBeTruthy();
  });

  it('computes identical deterministic match scores regardless of protected characteristics', () => {
    const repo = createSeedRepository();
    const job = repo.jobs[0];
    const baseCandidate = repo.candidates[0];
    const resume = repo.resumes.find((r) => r.id === baseCandidate.resumeIds[0]);

    const variantA: Candidate = {
      ...baseCandidate,
      protectedAttributes: {
        age: 23,
        gender: 'Female',
        religion: 'A',
        ethnicity: 'Group X',
        nationality: 'Country 1',
        maritalStatus: 'Single',
      },
    };

    const variantB: Candidate = {
      ...baseCandidate,
      protectedAttributes: {
        age: 54,
        gender: 'Male',
        religion: 'B',
        ethnicity: 'Group Y',
        nationality: 'Country 2',
        maritalStatus: 'Married',
      },
    };

    const resultA = computeDeterministicMatch('test_app', job, variantA, resume);
    const resultB = computeDeterministicMatch('test_app', job, variantB, resume);

    expect(resultA.scoringMethod).toBe('deterministic_rules_only');
    expect(resultA.matchPercentage).toBe(resultB.matchPercentage);
    expect(resultA.skillsAlignment).toBe(resultB.skillsAlignment);
    expect(resultA.experienceAlignment).toBe(resultB.experienceAlignment);
    expect(resultA.educationAlignment).toBe(resultB.educationAlignment);
    expect(resultA.eligibilityStatus).toBe(resultB.eligibilityStatus);
    expect(resultA.plainLanguageExplanation).toBe(resultB.plainLanguageExplanation);
    expect(resultA.excludedProtectedFields).toEqual([...EXCLUDED_PROTECTED_CHARACTERISTICS]);
  });
});
