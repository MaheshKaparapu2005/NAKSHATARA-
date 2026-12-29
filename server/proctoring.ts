import type {
  AdaptiveDifficultyLevel,
  ProctorSeverity,
  ProctorViolationType,
} from '../shared/types.ts';

export const VIOLATION_POLICY: Record<
  ProctorViolationType,
  { label: string; severity: ProctorSeverity; trustPenalty: number; countsAsStrike: boolean }
> = {
  tab_switch: {
    label: 'Tab / App Switch',
    severity: 'high',
    trustPenalty: 14,
    countsAsStrike: true,
  },
  window_blur: {
    label: 'Window Focus Lost',
    severity: 'medium',
    trustPenalty: 10,
    countsAsStrike: true,
  },
  fullscreen_exit: {
    label: 'Exited Lockdown Fullscreen',
    severity: 'high',
    trustPenalty: 15,
    countsAsStrike: true,
  },
  no_face: {
    label: 'Candidate Face Missing',
    severity: 'high',
    trustPenalty: 12,
    countsAsStrike: true,
  },
  multiple_faces: {
    label: 'Multiple Faces Detected',
    severity: 'critical',
    trustPenalty: 22,
    countsAsStrike: true,
  },
  looking_away: {
    label: 'Sustained Gaze Off-Screen',
    severity: 'medium',
    trustPenalty: 6,
    countsAsStrike: false,
  },
  phone_or_object_detected: {
    label: 'Unauthorised Phone / Material',
    severity: 'critical',
    trustPenalty: 25,
    countsAsStrike: true,
  },
  copy_paste_attempt: {
    label: 'Copy / Cut / Paste Blocked',
    severity: 'medium',
    trustPenalty: 8,
    countsAsStrike: false,
  },
  right_click_attempt: {
    label: 'Context Menu Blocked',
    severity: 'low',
    trustPenalty: 3,
    countsAsStrike: false,
  },
  shortcut_blocked: {
    label: 'Restricted Shortcut Blocked',
    severity: 'medium',
    trustPenalty: 7,
    countsAsStrike: false,
  },
  audio_anomaly: {
    label: 'Suspicious Background Voice / Noise',
    severity: 'medium',
    trustPenalty: 7,
    countsAsStrike: false,
  },
  camera_blocked: {
    label: 'Camera Obstructed / Dark',
    severity: 'high',
    trustPenalty: 15,
    countsAsStrike: true,
  },
  face_mismatch: {
    label: 'Identity Face Mismatch Alert',
    severity: 'critical',
    trustPenalty: 28,
    countsAsStrike: true,
  },
  devtools_heuristic: {
    label: 'Developer Tools / Resize Anomaly',
    severity: 'high',
    trustPenalty: 16,
    countsAsStrike: true,
  },
};

export function maskIdNumber(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!cleaned) return 'XXXX';
  if (cleaned.length <= 4) return `XXXX-${cleaned}`;
  const tail = cleaned.slice(-4);
  return `XXXX-XXXX-${tail}`;
}

export function computeNextDifficulty(
  current: AdaptiveDifficultyLevel,
  lastScore: number
): AdaptiveDifficultyLevel {
  const order: AdaptiveDifficultyLevel[] = ['foundational', 'standard', 'senior', 'staff'];
  const idx = order.indexOf(current);
  if (lastScore >= 80 && idx < order.length - 1) return order[idx + 1];
  if (lastScore < 50 && idx > 0) return order[idx - 1];
  return current;
}

export function computeUpdatedTrustScore(
  currentTrust: number,
  type: ProctorViolationType
): { trustScoreAfter: number; penalty: number; severity: ProctorSeverity; countsAsStrike: boolean; label: string } {
  const rule = VIOLATION_POLICY[type];
  const trustScoreAfter = Math.max(0, Math.min(100, currentTrust - rule.trustPenalty));
  return {
    trustScoreAfter,
    penalty: rule.trustPenalty,
    severity: rule.severity,
    countsAsStrike: rule.countsAsStrike,
    label: rule.label,
  };
}

export function deriveIntegrityVerdict(
  trustScore: number,
  criticalCount: number
): 'high_trust' | 'moderate_review' | 'flagged_high_risk' {
  if (criticalCount >= 2 || trustScore < 55) return 'flagged_high_risk';
  if (criticalCount === 1 || trustScore < 80) return 'moderate_review';
  return 'high_trust';
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_BYTES = 2_800_000;

export function parseDataUrlImage(dataUrl: string): { mimeType: string; base64: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const mimeType = match[1];
  const base64 = match[2].replace(/\s+/g, '');
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) return null;
  const estimatedBytes = Math.floor((base64.length * 3) / 4);
  if (estimatedBytes < 200 || estimatedBytes > MAX_BASE64_BYTES) return null;
  return { mimeType, base64 };
}

export function generateSessionCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  const num = Math.floor(1000 + Math.random() * 9000);
  return `NISI-${suffix}-${num}`;
}
