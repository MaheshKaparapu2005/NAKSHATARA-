import { describe, expect, it } from 'vitest';
import { hashPasscode, verifyPasscode } from '../server/mediaStorage.ts';
import { buildInterviewIcs } from '../src/utils/ics.ts';
import {
  buildSafeOfferPdfFilename,
  generateOfferLetterPdf,
} from '../server/offerLetterPdf.ts';
import type { Offer } from '../shared/types.ts';

describe('Round 3 enhancements', () => {
  describe('Client link passcode hashing (scrypt)', () => {
    it('hashes passcodes with a random salt and verifies accurately', () => {
      const hashA = hashPasscode('Nakshatara2026!');
      const hashB = hashPasscode('Nakshatara2026!');
      expect(hashA).not.toBe(hashB);
      expect(hashA.includes(':')).toBe(true);
      expect(verifyPasscode('Nakshatara2026!', hashA)).toBe(true);
      expect(verifyPasscode('WrongPasscode', hashA)).toBe(false);
      expect(verifyPasscode('Nakshatara2026!', 'malformed-hash')).toBe(false);
      expect(verifyPasscode('', hashA)).toBe(false);
    });
  });

  describe('RFC 5545 ICS calendar invite generator', () => {
    it('generates valid VCALENDAR output with IST-to-UTC conversion', () => {
      const ics = buildInterviewIcs({
        id: 'iv_test_1',
        jobTitle: 'Backend Engineer',
        round: 'Technical Screen',
        mode: 'Video',
        meetingLink: 'https://meet.example.com/room',
        attendeeSummary: 'Priya Sharma, Siddharth Rao',
        scheduledDate: '2026-12-28',
        scheduledTime: '11:00 AM IST',
        durationMinutes: 60,
      });
      expect(ics).toContain('BEGIN:VCALENDAR');
      expect(ics).toContain('BEGIN:VEVENT');
      expect(ics).toContain('END:VCALENDAR');
      // 11:00 AM IST (UTC+05:30) = 05:30 UTC
      expect(ics).toContain('DTSTART:20261228T053000Z');
      expect(ics).toContain('DTEND:20261228T063000Z');
      expect(ics).toContain('SUMMARY:Interview: Backend Engineer (Technical Screen)');
      expect(ics).toContain('DESCRIPTION:Interview Round: Technical Screen\\nRole: Backend Engineer');
    });
  });

  describe('Branded Offer Letter PDF with E-Signature Certificate', () => {
    const baseOffer: Offer = {
      id: 'off_test_101',
      applicationId: 'app_1',
      jobId: 'job_1',
      jobTitle: 'Staff Platform Engineer',
      department: 'Cloud Engineering',
      candidateId: 'cand_1',
      candidateName: 'Aarav Mehta',
      annualCompensation: 3200000,
      currency: 'INR',
      bonusPercent: 15,
      equityGrant: '5,000 RSUs',
      joiningDate: '2027-02-01',
      location: 'Bengaluru (Hybrid)',
      status: 'released',
      onboardingChecklist: [
        { id: 'c1', item: 'Signed offer acceptance uploaded', completed: false },
      ],
      createdAt: '2026-12-20T10:00:00.000Z',
    };

    it('builds safe PDF filenames', () => {
      const name = buildSafeOfferPdfFilename({ id: 'off_123', candidateName: 'Aarav Mehta / Sr.' });
      expect(name).toMatch(/^nakshatara-offer-[a-z0-9-]+-off_123\.pdf$/);
    });

    it('renders a valid PDF for both unsigned and e-signed offers', async () => {
      const unsignedBuf = await generateOfferLetterPdf(baseOffer);
      expect(unsignedBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
      expect(unsignedBuf.length).toBeGreaterThan(1000);

      const signedBuf = await generateOfferLetterPdf({
        ...baseOffer,
        status: 'accepted',
        letterText: 'Dear Aarav,\n\nWe are excited to welcome you to NAKSHATARA AI.',
        signedByName: 'Aarav Mehta',
        signedAt: '2026-12-21T08:30:00.000Z',
        signatureHash: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
      });
      expect(signedBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
      expect(signedBuf.length).toBeGreaterThan(unsignedBuf.length - 400);
    });
  });
});
