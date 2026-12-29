import { describe, expect, it } from 'vitest';
import {
  computeNextDifficulty,
  computeUpdatedTrustScore,
  deriveIntegrityVerdict,
  generateSessionCode,
  maskIdNumber,
  parseDataUrlImage,
} from '../server/proctoring.ts';

describe('AI Proctoring & ID Verification Policy Engine', () => {
  it('masks sensitive government ID numbers leaving only last 4 chars', () => {
    expect(maskIdNumber('1234 5678 9012')).toBe('XXXX-XXXX-9012');
    expect(maskIdNumber('abcde1234f')).toBe('XXXX-XXXX-234F');
    expect(maskIdNumber('42')).toBe('XXXX-42');
    expect(maskIdNumber('')).toBe('XXXX');
  });

  it('calculates trust score penalties and strike eligibility deterministically', () => {
    const tab = computeUpdatedTrustScore(100, 'tab_switch');
    expect(tab.trustScoreAfter).toBe(86);
    expect(tab.countsAsStrike).toBe(true);
    expect(tab.severity).toBe('high');

    const rightClick = computeUpdatedTrustScore(tab.trustScoreAfter, 'right_click_attempt');
    expect(rightClick.trustScoreAfter).toBe(83);
    expect(rightClick.countsAsStrike).toBe(false);

    const floor = computeUpdatedTrustScore(5, 'phone_or_object_detected');
    expect(floor.trustScoreAfter).toBe(0);
  });

  it('adapts interview difficulty up on strong answers and down on struggling ones', () => {
    expect(computeNextDifficulty('standard', 86)).toBe('senior');
    expect(computeNextDifficulty('senior', 92)).toBe('staff');
    expect(computeNextDifficulty('staff', 95)).toBe('staff');
    expect(computeNextDifficulty('standard', 40)).toBe('foundational');
    expect(computeNextDifficulty('foundational', 20)).toBe('foundational');
    expect(computeNextDifficulty('standard', 65)).toBe('standard');
  });

  it('derives fair integrity verdicts from trust score and critical event count', () => {
    expect(deriveIntegrityVerdict(94, 0)).toBe('high_trust');
    expect(deriveIntegrityVerdict(74, 0)).toBe('moderate_review');
    expect(deriveIntegrityVerdict(88, 1)).toBe('moderate_review');
    expect(deriveIntegrityVerdict(50, 0)).toBe('flagged_high_risk');
    expect(deriveIntegrityVerdict(85, 2)).toBe('flagged_high_risk');
  });

  it('validates image data URLs and rejects invalid MIME types or tiny payloads', () => {
    const validBase64 = 'A'.repeat(400);
    const parsed = parseDataUrlImage(`data:image/jpeg;base64,${validBase64}`);
    expect(parsed).not.toBeNull();
    expect(parsed?.mimeType).toBe('image/jpeg');

    expect(parseDataUrlImage(`data:image/svg+xml;base64,${validBase64}`)).toBeNull();
    expect(parseDataUrlImage(`data:text/html;base64,${validBase64}`)).toBeNull();
    expect(parseDataUrlImage('data:image/png;base64,AAAA')).toBeNull();
  });

  it('generates readable session codes with NISI prefix', () => {
    const code = generateSessionCode();
    expect(code).toMatch(/^NISI-[A-Z0-9]{4}-\d{4}$/);
  });
});
