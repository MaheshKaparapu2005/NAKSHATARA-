import { describe, expect, it } from 'vitest';
import { matchBenchEmployeesToRequirement } from '../server/benchMatching.ts';
import { createSeedRepository } from '../server/repositories/store.ts';
import { hasPermission, toPublicUser } from '../server/security.ts';

describe('Client Requirement Management & Bench Management Integration', () => {
  it('keeps internal bench employees strictly separate from external recruitment candidates', () => {
    const repo = createSeedRepository();
    const candidateEmails = new Set(repo.candidates.map((c) => c.email.toLowerCase()));
    const benchEmails = new Set(repo.benchEmployees.map((e) => e.email.toLowerCase()));

    for (const email of benchEmails) {
      expect(candidateEmails.has(email)).toBe(false);
    }
    expect(repo.benchEmployees.length).toBeGreaterThanOrEqual(6);
    expect(repo.clientAccounts.length).toBeGreaterThanOrEqual(3);
    expect(repo.clientRequirements.length).toBeGreaterThanOrEqual(4);
  });

  it('matches only available internal bench employees and ranks strong skill matches first', () => {
    const repo = createSeedRepository();
    const apexReq = repo.clientRequirements.find((r) => r.code === 'CR-2026-011')!;

    const matches = matchBenchEmployeesToRequirement(apexReq, repo.benchEmployees);
    // 100% allocated employee (Suresh Menon, emp_bench_07) must be excluded by default
    expect(matches.some((m) => m.employeeId === 'emp_bench_07')).toBe(false);
    // Deepak Narayanan (Python/FastAPI/PostgreSQL/Docker, available 100%) should rank top
    expect(matches[0].employeeId).toBe('emp_bench_01');
    expect(matches[0].matchScore).toBeGreaterThanOrEqual(85);
    expect(matches[0].availableCapacityPercent).toBe(100);
    expect(matches[0].recommendation).toBe('strong_fit');
  });

  it('enforces consultancy RBAC permissions cleanly across Admin, HR, and Candidate portals', () => {
    const repo = createSeedRepository();
    const admin = toPublicUser(repo.users.find((u) => u.portal === 'admin')!);
    const hrDirector = toPublicUser(repo.users.find((u) => u.email === 'hr@nakshatara.ai')!);
    const candidate = toPublicUser(repo.users.find((u) => u.portal === 'candidate')!);

    expect(hasPermission(admin, 'allocations:approve')).toBe(true);
    expect(hasPermission(admin, 'clients:view')).toBe(true);
    expect(hasPermission(admin, 'bench:view')).toBe(true);

    expect(hasPermission(hrDirector, 'clients:manage')).toBe(true);
    expect(hasPermission(hrDirector, 'requirements:manage')).toBe(true);
    expect(hasPermission(hrDirector, 'bench:manage')).toBe(true);
    expect(hasPermission(hrDirector, 'allocations:request')).toBe(true);
    expect(hasPermission(hrDirector, 'allocations:approve')).toBe(false);

    expect(hasPermission(candidate, 'clients:view')).toBe(false);
    expect(hasPermission(candidate, 'bench:view')).toBe(false);
    expect(hasPermission(candidate, 'allocations:request')).toBe(false);
    expect(hasPermission(candidate, 'allocations:approve')).toBe(false);
  });
});
