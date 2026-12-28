import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type {
  Application,
  Candidate,
  CandidateApplicationView,
  CandidateSelfView,
  Permission,
  PortalType,
  PublicUser,
  Session,
  User,
} from '../shared/types.ts';

export const PASSWORD_POLICY = {
  minLength: 10,
  requireUpper: true,
  requireLower: true,
  requireDigit: true,
  requireSpecial: true,
};

export const LOCKOUT_THRESHOLD = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
export const DEFAULT_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const REMEMBER_ME_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function validatePasswordPolicy(password: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (password.length < PASSWORD_POLICY.minLength) {
    errors.push(`Minimum ${PASSWORD_POLICY.minLength} characters required`);
  }
  if (PASSWORD_POLICY.requireUpper && !/[A-Z]/.test(password)) {
    errors.push('Must include at least one uppercase letter');
  }
  if (PASSWORD_POLICY.requireLower && !/[a-z]/.test(password)) {
    errors.push('Must include at least one lowercase letter');
  }
  if (PASSWORD_POLICY.requireDigit && !/\d/.test(password)) {
    errors.push('Must include at least one number');
  }
  if (PASSWORD_POLICY.requireSpecial && !/[^A-Za-z0-9]/.test(password)) {
    errors.push('Must include at least one special character');
  }
  return { valid: errors.length === 0, errors };
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateOtp(): string {
  const num = crypto.randomInt(100000, 999999);
  return String(num);
}

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _ph, passwordSalt: _ps, ...safe } = user;
  return safe;
}

/**
 * Authorization helpers — all server-side route handlers and repository queries
 * enforce these checks independently of frontend navigation hiding.
 */
export function hasPortalAccess(user: PublicUser, portal: PortalType): boolean {
  return user.portal === portal && user.status === 'active';
}

export function hasPermission(user: PublicUser, permission: Permission): boolean {
  if (user.status !== 'active') return false;
  return user.permissions.includes(permission);
}

export function canApproveAdminProvisioning(
  approver: PublicUser,
  requestedByUserId: string
): { allowed: boolean; reason?: string } {
  if (approver.portal !== 'admin' || !approver.permissions.includes('admin:approve')) {
    return { allowed: false, reason: 'Only authorised Administrators can approve Admin provisioning.' };
  }
  if (approver.id === requestedByUserId) {
    return {
      allowed: false,
      reason: 'Two-approver policy: the requesting Administrator cannot self-approve this account.',
    };
  }
  return { allowed: true };
}

/**
 * Candidate Data Boundary projections — strictly guarantee that candidates
 * NEVER receive internal HR notes, evaluation/match scores, AI recommendations,
 * duplicate flags, or another candidate's records.
 */
export function toCandidateSelfView(candidate: Candidate): CandidateSelfView {
  const {
    internalHrNotes: _notes,
    duplicateOfCandidateId: _dup,
    protectedAttributes: _prot,
    ...safe
  } = candidate;
  return safe;
}

const PUBLIC_STAGE_LABELS: Record<Application['stage'], string> = {
  new: 'Application Received',
  parsed: 'Under Initial Review',
  eligibility_review: 'Under Initial Review',
  screened: 'Application Reviewed',
  shortlisted: 'Shortlisted',
  interview: 'Interview Stage',
  assessment: 'Assessment Assigned',
  approval: 'Final Review',
  offer: 'Offer Extended',
  onboarding: 'Onboarding',
  hired: 'Hired',
  rejected: 'Application Closed',
};

export function toCandidateApplicationView(app: Application): CandidateApplicationView {
  const timelineMap = new Map<string, string>();
  for (const t of app.stageHistory) {
    const label = PUBLIC_STAGE_LABELS[t.to];
    if (!timelineMap.has(label)) {
      timelineMap.set(label, t.timestamp);
    }
  }
  return {
    id: app.id,
    jobId: app.jobId,
    jobTitle: app.jobTitle,
    department: app.department,
    stage: app.stage,
    appliedAt: app.appliedAt,
    updatedAt: app.updatedAt,
    publicStatusLabel: PUBLIC_STAGE_LABELS[app.stage],
    stageTimeline: Array.from(timelineMap.entries()).map(([stage, date]) => ({ stage, date })),
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export interface AuthedRequest extends Request {
  session?: Session;
  user?: PublicUser;
}

export function createAuthMiddleware(
  getSession: (token: string) => Session | undefined,
  getUser: (userId: string) => User | undefined,
  onDenied?: (req: Request, reason: string, user?: PublicUser) => void
) {
  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const session = getSession(token);
    if (!session || new Date(session.expiresAt).getTime() <= Date.now()) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }
    const user = getUser(session.userId);
    if (!user || user.status !== 'active') {
      res.status(403).json({ error: 'Account is inactive, locked, or awaiting approval.' });
      return;
    }
    req.session = session;
    req.user = toPublicUser(user);
    next();
  };

  const requirePortal = (...allowedPortals: PortalType[]) => {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!allowedPortals.includes(req.user.portal)) {
        const msg = `Access denied: ${req.user.portal} portal cannot access ${allowedPortals.join('/')} resources.`;
        onDenied?.(req, msg, req.user);
        res.status(403).json({ error: msg });
        return;
      }
      next();
    };
  };

  const requirePermission = (...requiredPermissions: Permission[]) => {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const missing = requiredPermissions.filter((perm) => !hasPermission(req.user!, perm));
      if (missing.length > 0) {
        const msg = `Permission denied: missing ${missing.join(', ')}.`;
        onDenied?.(req, msg, req.user);
        res.status(403).json({ error: msg });
        return;
      }
      next();
    };
  };

  return { requireAuth, requirePortal, requirePermission };
}
