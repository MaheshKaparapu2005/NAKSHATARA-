import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ECOSYSTEM_AGENTS,
  computeAgeFromDob,
  computeRetentionRisk,
  detectVendorCandidateDuplicate,
  evaluateClientPolicyCompliance,
  evaluateVisaEligibility,
  maskSensitiveRef,
} from '../server/globalEcosystem.ts';

describe('Global Ecosystem deterministic engines', () => {
  it('masks sensitive immigration receipt and document references', () => {
    expect(maskSensitiveRef('EAC-26-000-09214')).toBe('XXXXXXXX9214');
    expect(maskSensitiveRef('AB12')).toBe('XXXX');
    expect(maskSensitiveRef('')).toBe('XXXX');
  });

  it('calculates age accurately only for valid past DOBs', () => {
    const refDate = new Date('2026-12-28T00:00:00.000Z');
    expect(computeAgeFromDob('1994-05-14', refDate)).toBe(32);
    expect(computeAgeFromDob('2030-01-01', refDate)).toBeUndefined();
    expect(computeAgeFromDob('invalid', refDate)).toBeUndefined();
  });

  it('escalates client policies with age limits instead of allowing auto-rejection', () => {
    const res = evaluateClientPolicyCompliance({
      country: 'Germany',
      jurisdiction: 'EU / Bavaria',
      reviewAgeThresholdMax: 45,
      workAuthorizationRequired: ['EU Blue Card'],
      sponsorshipAvailable: true,
    });
    expect(res.complianceStatus).toBe('escalated_legal_review');
    expect(res.conflictFlags[0]).toMatch(/age threshold/i);
  });

  it('flags employer-bound visas marked unrestricted and expiring authorizations', () => {
    const refDate = new Date('2026-12-28T00:00:00.000Z');
    const flagged = evaluateVisaEligibility(
      {
        dobConsented: false,
        countryOfEmployment: 'United States',
        visaCategory: 'H-1B',
        workAuthorizationStatus: 'authorized_unrestricted',
        currentEmployerSponsored: true,
        employerTransferRequired: true,
        futureSponsorshipRequired: true,
        expirationDate: '2027-01-20',
      },
      refDate
    );
    expect(flagged.status).toBe('review_required');
    expect(flagged.ruleFlags.some((f) => /employer-specific/i.test(f))).toBe(true);
    expect(flagged.ruleFlags.some((f) => /Expiration alert/i.test(f))).toBe(true);

    const verified = evaluateVisaEligibility(
      {
        dobConsented: true,
        dateOfBirth: '1992-03-10',
        countryOfEmployment: 'United States',
        visaCategory: 'U.S. Citizen',
        workAuthorizationStatus: 'authorized_unrestricted',
        currentEmployerSponsored: false,
        employerTransferRequired: false,
        futureSponsorshipRequired: false,
      },
      refDate
    );
    expect(verified.status).toBe('verified');
    expect(verified.computedAge).toBe(34);
  });

  it('detects duplicate vendor submissions by email and phone', () => {
    const dup = detectVendorCandidateDuplicate(
      { candidateName: 'Priya M.', candidateEmail: 'PRIYA.MENON@demo.example' },
      [{ id: 'cand_1', name: 'Priya Menon', email: 'priya.menon@demo.example', phone: '+91-99999-12345' } as never],
      []
    );
    expect(dup.duplicateId).toBe('cand_1');
  });

  it('computes retention risk purely from engagement, workload, and bench days', () => {
    expect(computeRetentionRisk(48, 30, 70).risk).toBe('elevated');
    expect(computeRetentionRisk(68, 70, 35).risk).toBe('moderate');
    expect(computeRetentionRisk(86, 60, 10).risk).toBe('low');
  });

  it('registers all 16 specialized ecosystem AI agents with unique IDs', () => {
    expect(DEFAULT_ECOSYSTEM_AGENTS.length).toBe(16);
    const ids = new Set(DEFAULT_ECOSYSTEM_AGENTS.map((a) => a.id));
    expect(ids.size).toBe(16);
  });
});
