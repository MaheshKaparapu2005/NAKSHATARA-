import dotenv from 'dotenv';
dotenv.config();

import crypto from 'node:crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { createSeedRepository, ALL_ADMIN_PERMISSIONS, FULL_HR_PERMISSIONS } from './server/repositories/store.ts';
import { createEcosystemRouter } from './server/ecosystemRoutes.ts';
import { createRecordingRouter } from './server/recordingRoutes.ts';
import { buildSafeOfferPdfFilename, generateOfferLetterPdf } from './server/offerLetterPdf.ts';
import { generateSignedScorecardAuditPdf } from './server/scorecardAuditPdf.ts';
import {
  aggregatePanelVotes,
  buildExecutiveDigestCsv,
  buildExecutiveDigestPdfBuffer,
  computeWeightedScorecardScore,
  DEFAULT_SCORECARD_WEIGHTS,
  DEFAULT_STAGE_SLA_DAYS,
  evaluateStageSlaAlerts,
  mergeCandidateRecord,
  parseCandidatesCsv,
  scoreResumeAgainstJob,
} from './server/round4.ts';
import {
  buildCandidateComparisonRows,
  computeOnboardingProgress,
  createSeedQuestionBank,
  detectPendingInterviewers,
  extractMentions,
  filterQuestionBank,
  suggestCompBandFromScore,
} from './server/round5.ts';
import type {
  InterviewerNudgeRecord,
  OfferScorecardLink,
  PanelComment,
  QuestionBankItem,
} from './shared/types.ts';
import {
  canApproveAdminProvisioning,
  createAuthMiddleware,
  DEFAULT_SESSION_TTL_MS,
  generateOtp,
  generateToken,
  hasPermission,
  hashPassword,
  LOCKOUT_DURATION_MS,
  LOCKOUT_THRESHOLD,
  REMEMBER_ME_TTL_MS,
  toCandidateApplicationView,
  toCandidateSelfView,
  toPublicUser,
  validatePasswordPolicy,
  verifyPassword,
} from './server/security.ts';
import { computeDeterministicMatch, EXCLUDED_PROTECTED_CHARACTERISTICS } from './server/matching.ts';
import { calculateBenchAgingDays, matchBenchEmployeesToRequirement } from './server/benchMatching.ts';
import {
  detectDuplicateCandidates,
  escapeCsvCell,
  FOCUS_SOURCE_PLATFORMS,
  getPeriodBudgetFactor,
  getPeriodDays,
  matchExternalCandidatesToRequirement,
  normalizeCandidateSource,
  parseCsvLine,
  toEmployeeReferralSafeView,
} from './server/candidateFulfilment.ts';
import { createATSConnector } from './server/ats/connector.ts';
import {
  analyzeInterviewTurnEmotion,
  analyzeLiveCopilotSegment,
  analyzeProctorFrameWithGemini,
  draftOutreachTemplateWithGemini,
  evaluateProctoredCodeWithGemini,
  evaluateVideoPracticeAnswer,
  generateAdaptiveProctoredQuestion,
  generateCandidateSkillRoadmap,
  generateCodingChallengeForRole,
  generateComparisonBrief,
  generateJobDescriptionDraft,
  generateMockInterviewQuestion,
  generateOfferLetterDraft,
  generateProctoredSessionReport,
  generateRecruiterFeedbackReport,
  parseResumeWithGemini,
  runCandidateCareerAssistant,
  scanJobDescriptionForBias,
  scoreProctoredAnswer,
  summarizeDeterministicMatch,
  synthesizeInterviewerSpeech,
  transcribeInterviewAudio,
  verifyIdProofAndFaceWithGemini,
} from './server/gemini.ts';
import {
  computeNextDifficulty,
  computeUpdatedTrustScore,
  generateSessionCode,
  maskIdNumber,
  parseDataUrlImage,
  VIOLATION_POLICY,
} from './server/proctoring.ts';
import { realtimeHub } from './server/realtime.ts';
import type {
  AcquisitionAnalytics,
  AllocationRequest,
  Application,
  ApplicationStage,
  BenchEmployee,
  Candidate,
  CandidateEmployeeConversion,
  CandidateOfferOnboarding,
  CandidateSourcePlatform,
  ChatThread,
  ClientAccount,
  ClientInterview,
  ClientRequirement,
  ClientSubmission,
  ClientSubmissionStatus,
  ConsultancyOverview,
  DirectMessage,
  EmployeeReferral,
  Job,
  MockInterviewSession,
  OnboardingStage,
  OutreachCampaign,
  OutreachRecipient,
  OutreachTemplate,
  PortalType,
  ProctoredInterviewSession,
  ProctorViolationEvent,
  PublicUser,
  ReferralStatus,
  Resume,
  SourceAnalyticsInsight,
  SourceAnalyticsPeriod,
  SourceChannelBudget,
  SourceMonthlyTrendPoint,
  SourceRoiRow,
  User,
} from './shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const repo = createSeedRepository();
const app = express();
app.use(express.json({ limit: '18mb' }));
app.disable('x-powered-by');

function addAudit(
  actor: { id: string; name: string; portal: PortalType | 'system' },
  action: string,
  entityType: string,
  entityId: string,
  reason: string,
  metadata?: Record<string, string | number | boolean>
) {
  repo.auditEvents.unshift({
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    actorUserId: actor.id,
    actorName: actor.name,
    actorPortal: actor.portal,
    action,
    entityType,
    entityId,
    reason,
    metadata,
    timestamp: new Date().toISOString(),
  });
}

function addNotification(
  userId: string,
  portal: PortalType,
  category: 'interview' | 'application' | 'approval' | 'security' | 'agent' | 'offer' | 'system',
  title: string,
  message: string
) {
  const item = {
    id: `nt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId,
    portal,
    category,
    title,
    message,
    read: false,
    createdAt: new Date().toISOString(),
  };
  repo.notifications.unshift(item);
  realtimeHub.sendToUser(userId, 'notification:created', { notification: item });
}

function csvSafeCell(val: unknown): string {
  const str = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

const { requireAuth, requirePortal, requirePermission } = createAuthMiddleware(
  (token) => repo.sessions.get(token),
  (userId) => repo.users.find((u) => u.id === userId),
  (req, reason, user) => {
    repo.securityAlerts.unshift({
      id: `sec_${Date.now()}`,
      severity: 'medium',
      category: 'rbac_denied',
      title: 'Server-side RBAC Denied Request',
      description: `${req.method} ${req.path} — ${reason}`,
      actorEmail: user?.email,
      resolved: false,
      createdAt: new Date().toISOString(),
    });
    if (user) {
      addAudit(
        { id: user.id, name: user.name, portal: user.portal },
        'rbac.access_denied',
        'Endpoint',
        `${req.method} ${req.path}`,
        reason
      );
    }
  }
);

// ---------------------------------------------------------------------------
// PUBLIC ROUTES (no auth required)
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'nakshatara-ai' });
});

app.get('/api/public/overview', (_req, res) => {
  const activeJobs = repo.jobs
    .filter((j) => j.status === 'active')
    .map((j) => ({
      id: j.id,
      code: j.code,
      title: j.title,
      department: j.department,
      location: j.location,
      workMode: j.workMode,
      employmentType: j.employmentType,
      experienceMinYears: j.experienceMinYears,
      experienceMaxYears: j.experienceMaxYears,
      requiredSkills: j.requiredSkills,
      openings: j.openings,
      deadline: j.deadline,
    }));

  res.json({
    organisationName: repo.organisation.name,
    legalName: repo.organisation.legalName,
    activeJobs,
    agentsCount: repo.agents.length,
    excludedProtectedFields: EXCLUDED_PROTECTED_CHARACTERISTICS,
  });
});

app.post('/api/public/contact', (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    email: z.string().email(),
    company: z.string().min(2).max(120),
    message: z.string().min(10).max(2000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid contact inquiry.' });
    return;
  }
  const entry = {
    id: `inq_${Date.now()}`,
    ...parsed.data,
    createdAt: new Date().toISOString(),
  };
  repo.contactInquiries.unshift(entry);
  res.status(201).json({ ok: true, id: entry.id, message: 'Inquiry recorded. Our enterprise team will respond shortly.' });
});

// ---------------------------------------------------------------------------
// AUTHENTICATION & SESSION ROUTES
// ---------------------------------------------------------------------------
app.post('/api/auth/login', (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
    portal: z.enum(['admin', 'hr', 'candidate']),
    rememberMe: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid email, password, and portal.' });
    return;
  }

  const emailLower = parsed.data.email.trim().toLowerCase();
  const user = repo.users.find((u) => u.email.toLowerCase() === emailLower && u.portal === parsed.data.portal);
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1');

  if (!user) {
    repo.loginHistory.unshift({
      id: `lh_${Date.now()}`,
      email: emailLower,
      portal: parsed.data.portal,
      success: false,
      reason: 'Account not found in selected portal',
      ipAddress: ip,
      timestamp: new Date().toISOString(),
    });
    res.status(401).json({ error: 'Invalid credentials for the selected portal.' });
    return;
  }

  if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
    const mins = Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 60_000);
    res.status(423).json({ error: `Account temporarily locked after repeated failures. Try again in ${mins} minute(s).` });
    return;
  }

  if (user.status === 'pending_approval') {
    res.status(403).json({ error: 'This Admin account is awaiting second-approver sign-off before activation.' });
    return;
  }
  if (user.status !== 'active') {
    res.status(403).json({ error: `Account is currently ${user.status.replace('_', ' ')}.` });
    return;
  }

  const valid = verifyPassword(parsed.data.password, user.passwordHash, user.passwordSalt);
  if (!valid) {
    user.failedLoginAttempts += 1;
    repo.loginHistory.unshift({
      id: `lh_${Date.now()}`,
      userId: user.id,
      email: user.email,
      portal: user.portal,
      success: false,
      reason: `Invalid password (${user.failedLoginAttempts}/${LOCKOUT_THRESHOLD})`,
      ipAddress: ip,
      timestamp: new Date().toISOString(),
    });

    if (user.failedLoginAttempts >= LOCKOUT_THRESHOLD) {
      user.lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString();
      repo.securityAlerts.unshift({
        id: `sec_${Date.now()}`,
        severity: 'high',
        category: 'lockout',
        title: `Account Locked: ${user.email}`,
        description: `${LOCKOUT_THRESHOLD} consecutive failed login attempts triggered automatic 15-minute lockout.`,
        actorEmail: user.email,
        resolved: false,
        createdAt: new Date().toISOString(),
      });
      res.status(423).json({ error: 'Account locked for 15 minutes after 5 failed attempts.' });
      return;
    }

    res.status(401).json({
      error: `Invalid credentials. ${LOCKOUT_THRESHOLD - user.failedLoginAttempts} attempt(s) remaining before lockout.`,
    });
    return;
  }

  user.failedLoginAttempts = 0;
  user.lockedUntil = undefined;

  if (user.twoFactorEnabled) {
    const code = generateOtp();
    const hashed = hashPassword(code);
    const challengeId = generateToken(16);
    repo.otpStore.set(challengeId, {
      userId: user.id,
      codeHash: hashed.hash,
      codeSalt: hashed.salt,
      expiresAt: Date.now() + 5 * 60_000,
      portal: user.portal,
    });
    res.json({
      requiresTwoFactor: true,
      challengeId,
      message: 'Verification code issued. Enter the 6-digit OTP to complete sign-in.',
      previewOtp: process.env.NODE_ENV === 'production' ? undefined : code,
    });
    return;
  }

  user.lastLoginAt = new Date().toISOString();
  const ttl = parsed.data.rememberMe ? REMEMBER_ME_TTL_MS : DEFAULT_SESSION_TTL_MS;
  const token = generateToken(32);
  const session = {
    token,
    userId: user.id,
    portal: user.portal,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + ttl).toISOString(),
    rememberMe: parsed.data.rememberMe,
    ipAddress: ip,
    userAgent: String(req.headers['user-agent'] || 'browser'),
  };
  repo.sessions.set(token, session);
  repo.loginHistory.unshift({
    id: `lh_${Date.now()}`,
    userId: user.id,
    email: user.email,
    portal: user.portal,
    success: true,
    ipAddress: ip,
    timestamp: new Date().toISOString(),
  });

  res.json({
    token,
    expiresAt: session.expiresAt,
    user: toPublicUser(user),
  });
});

app.post('/api/auth/verify-otp', (req, res) => {
  const schema = z.object({
    challengeId: z.string().min(10),
    code: z.string().length(6),
    rememberMe: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter the 6-digit verification code.' });
    return;
  }
  const challenge = repo.otpStore.get(parsed.data.challengeId);
  if (!challenge || challenge.expiresAt < Date.now()) {
    res.status(401).json({ error: 'Verification challenge expired. Please sign in again.' });
    return;
  }
  if (!verifyPassword(parsed.data.code, challenge.codeHash, challenge.codeSalt)) {
    res.status(401).json({ error: 'Invalid 6-digit verification code.' });
    return;
  }
  repo.otpStore.delete(parsed.data.challengeId);
  const user = repo.users.find((u) => u.id === challenge.userId);
  if (!user || user.status !== 'active') {
    res.status(403).json({ error: 'Account unavailable.' });
    return;
  }
  user.lastLoginAt = new Date().toISOString();
  const token = generateToken(32);
  const ttl = parsed.data.rememberMe ? REMEMBER_ME_TTL_MS : DEFAULT_SESSION_TTL_MS;
  const session = {
    token,
    userId: user.id,
    portal: user.portal,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + ttl).toISOString(),
    rememberMe: parsed.data.rememberMe,
    ipAddress: String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1'),
    userAgent: String(req.headers['user-agent'] || 'browser'),
  };
  repo.sessions.set(token, session);
  res.json({ token, expiresAt: session.expiresAt, user: toPublicUser(user) });
});

// Public self-registration is strictly restricted to Candidate portal ONLY
app.post('/api/auth/register-candidate', (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    email: z.string().email(),
    password: z.string(),
    phone: z.string().max(30).optional().default(''),
    location: z.string().max(80).optional().default('India'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration details.' });
    return;
  }
  const policy = validatePasswordPolicy(parsed.data.password);
  if (!policy.valid) {
    res.status(400).json({ error: `Password policy: ${policy.errors.join(', ')}.` });
    return;
  }
  const emailLower = parsed.data.email.trim().toLowerCase();
  if (repo.users.some((u) => u.email.toLowerCase() === emailLower && u.portal === 'candidate')) {
    res.status(409).json({ error: 'A candidate account with this email already exists.' });
    return;
  }

  const cred = hashPassword(parsed.data.password);
  const userId = `usr_cand_${Date.now()}`;
  const newUser: User = {
    id: userId,
    organisationId: repo.organisation.id,
    email: emailLower,
    name: parsed.data.name.trim(),
    title: 'Candidate',
    department: 'External Candidate',
    portal: 'candidate',
    roleId: 'role_candidate',
    permissions: ['candidate:self'],
    status: 'active',
    emailVerified: false,
    twoFactorEnabled: false,
    passwordHash: cred.hash,
    passwordSalt: cred.salt,
    failedLoginAttempts: 0,
    lastLoginAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
  repo.users.push(newUser);

  const newCandidate: Candidate = {
    id: `cand_${Date.now()}`,
    userId,
    name: newUser.name,
    email: emailLower,
    phone: parsed.data.phone,
    location: parsed.data.location,
    headline: 'Candidate Profile',
    source: 'Career Portal',
    totalExperienceYears: 0,
    educationLevel: '',
    skills: [],
    education: [],
    experience: [],
    projects: [],
    certifications: [],
    resumeIds: [],
    savedJobIds: [],
    consent: {
      dataProcessing: true,
      aiAssistedReview: true,
      talentPoolRetention: true,
      updatedAt: new Date().toISOString(),
    },
    internalHrNotes: [],
    createdAt: new Date().toISOString(),
  };
  repo.candidates.push(newCandidate);

  const token = generateToken(32);
  const session = {
    token,
    userId,
    portal: 'candidate' as PortalType,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + DEFAULT_SESSION_TTL_MS).toISOString(),
    rememberMe: false,
    ipAddress: String(req.socket.remoteAddress || '127.0.0.1'),
    userAgent: String(req.headers['user-agent'] || 'browser'),
  };
  repo.sessions.set(token, session);
  addNotification(userId, 'candidate', 'system', 'Welcome to NAKSHATARA AI', 'Complete your profile and upload a resume to discover matched roles.');

  res.status(201).json({ token, expiresAt: session.expiresAt, user: toPublicUser(newUser) });
});

app.post('/api/auth/forgot-password', (req, res) => {
  const schema = z.object({ email: z.string().email(), portal: z.enum(['admin', 'hr', 'candidate']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email address.' });
    return;
  }
  const user = repo.users.find((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase() && u.portal === parsed.data.portal);
  let devResetToken: string | undefined;
  if (user) {
    const rt = generateToken(20);
    repo.resetTokens.set(rt, { userId: user.id, expiresAt: Date.now() + 30 * 60_000 });
    repo.emailLogs.unshift({
      id: `em_${Date.now()}`,
      to: user.email,
      subject: 'Password Reset Instructions — NAKSHATARA AI',
      template: 'password_reset',
      status: 'sent',
      timestamp: new Date().toISOString(),
    });
    if (process.env.NODE_ENV !== 'production') {
      devResetToken = rt;
    }
  }
  res.json({
    ok: true,
    message: 'If an account exists for that email in this portal, reset instructions have been issued.',
    previewResetToken: devResetToken,
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const schema = z.object({ token: z.string().min(10), newPassword: z.string() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid password reset request.' });
    return;
  }
  const policy = validatePasswordPolicy(parsed.data.newPassword);
  if (!policy.valid) {
    res.status(400).json({ error: `Password policy: ${policy.errors.join(', ')}.` });
    return;
  }
  const entry = repo.resetTokens.get(parsed.data.token);
  if (!entry || entry.expiresAt < Date.now()) {
    res.status(400).json({ error: 'Reset token is invalid or expired.' });
    return;
  }
  const user = repo.users.find((u) => u.id === entry.userId);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  const cred = hashPassword(parsed.data.newPassword);
  user.passwordHash = cred.hash;
  user.passwordSalt = cred.salt;
  user.failedLoginAttempts = 0;
  user.lockedUntil = undefined;
  repo.resetTokens.delete(parsed.data.token);
  // Invalidate prior active sessions
  for (const [tk, s] of repo.sessions.entries()) {
    if (s.userId === user.id) repo.sessions.delete(tk);
  }
  res.json({ ok: true, message: 'Password updated successfully. Sign in with your new password.' });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser; session: { expiresAt: string; rememberMe: boolean } };
  res.json({
    user: authed.user,
    sessionExpiresAt: authed.session.expiresAt,
  });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  const token = req.headers.authorization?.slice('Bearer '.length).trim();
  if (token) repo.sessions.delete(token);
  res.json({ ok: true });
});

app.post('/api/auth/toggle-2fa', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const user = repo.users.find((u) => u.id === authed.user.id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  user.twoFactorEnabled = !user.twoFactorEnabled;
  res.json({ ok: true, twoFactorEnabled: user.twoFactorEnabled });
});

// ---------------------------------------------------------------------------
// ADMIN PORTAL API (/api/admin/*) — strictly restricted to Admin portal
// ---------------------------------------------------------------------------
app.get('/api/admin/dashboard', requireAuth, requirePortal('admin'), (_req, res) => {
  const activeHrAccounts = repo.users.filter((u) => u.portal === 'hr' && u.status === 'active').length;
  const totalEmployees = repo.departments.reduce((s, d) => s + d.headCount, 0);
  const activeJobs = repo.jobs.filter((j) => j.status === 'active').length;
  const hiredCount = repo.applications.filter((a) => a.stage === 'hired').length;
  const activeAutomations = repo.workflows.filter((w) => w.enabled).length;

  res.json({
    organisation: repo.organisation,
    kpis: {
      totalEmployees,
      activeHrAccounts,
      totalCandidates: repo.candidates.length,
      activeJobs,
      totalApplications: repo.applications.length,
      hires: hiredCount,
      activeAutomations,
      pendingAdminApprovals: repo.adminProvisioningRequests.filter((r) => r.status === 'pending_second_approval').length,
      openSecurityAlerts: repo.securityAlerts.filter((a) => !a.resolved).length,
    },
    agents: repo.agents,
    securityAlerts: repo.securityAlerts.slice(0, 8),
    recentAuditEvents: repo.auditEvents.slice(0, 10),
    performanceSeries: [
      { month: 'Jul', applications: 148, shortlisted: 42, hires: 9 },
      { month: 'Aug', applications: 174, shortlisted: 51, hires: 11 },
      { month: 'Sep', applications: 196, shortlisted: 64, hires: 14 },
      { month: 'Oct', applications: 215, shortlisted: 72, hires: 13 },
      { month: 'Nov', applications: 238, shortlisted: 81, hires: 16 },
      { month: 'Dec', applications: 262, shortlisted: 89, hires: 18 },
    ],
  });
});

app.get('/api/admin/organisation', requireAuth, requirePortal('admin'), (_req, res) => {
  res.json({ organisation: repo.organisation, departments: repo.departments });
});

app.patch('/api/admin/organisation', requireAuth, requirePortal('admin'), requirePermission('org:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    name: z.string().min(2).max(120).optional(),
    headquarters: z.string().min(2).max(120).optional(),
    dataRetentionDays: z.number().int().min(30).max(3650).optional(),
    approvalPolicy: z
      .object({
        requireAdminApprovalForJobs: z.boolean(),
        requireTwoApproversForControlledAdmin: z.boolean(),
        requireHumanReviewForLowConfidence: z.boolean(),
        lowConfidenceThreshold: z.number().min(30).max(95),
        allowHrDirectOfferRelease: z.boolean(),
      })
      .optional(),
    notificationSettings: z
      .object({
        emailEnabled: z.boolean(),
        securityAlertsEnabled: z.boolean(),
        candidateStageUpdatesEnabled: z.boolean(),
        dailyDigestEnabled: z.boolean(),
      })
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid organisation update.' });
    return;
  }
  Object.assign(repo.organisation, parsed.data, { updatedAt: new Date().toISOString() });
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'org.settings.updated', 'Organisation', repo.organisation.id, 'Administrator updated governance configuration');
  res.json({ organisation: repo.organisation });
});

app.post('/api/admin/departments', requireAuth, requirePortal('admin'), requirePermission('departments:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    name: z.string().min(2).max(80),
    headName: z.string().min(2).max(80),
    headCount: z.number().int().min(0),
    budgetBand: z.string().min(2).max(40),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid department payload.' });
    return;
  }
  const dept = { id: `dept_${Date.now()}`, ...parsed.data, openRoles: 0 };
  repo.departments.push(dept);
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'department.created', 'Department', dept.id, `Added department ${dept.name}`);
  res.status(201).json({ department: dept });
});

app.get('/api/admin/users', requireAuth, requirePortal('admin'), (_req, res) => {
  res.json({
    users: repo.users.map(toPublicUser),
    roles: repo.roles,
  });
});

app.post('/api/admin/hr-accounts', requireAuth, requirePortal('admin'), requirePermission('hr:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    name: z.string().min(2).max(120),
    email: z.string().email(),
    title: z.string().min(2).max(120),
    department: z.string().min(2).max(80).default('People & Talent'),
    roleId: z.string(),
    tempPassword: z.string().min(10),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid HR account payload.' });
    return;
  }
  const policy = validatePasswordPolicy(parsed.data.tempPassword);
  if (!policy.valid) {
    res.status(400).json({ error: `Password policy: ${policy.errors.join(', ')}.` });
    return;
  }
  const emailLower = parsed.data.email.trim().toLowerCase();
  if (repo.users.some((u) => u.email.toLowerCase() === emailLower && u.portal === 'hr')) {
    res.status(409).json({ error: 'An HR account with this email already exists.' });
    return;
  }
  const role = repo.roles.find((r) => r.id === parsed.data.roleId && r.portal === 'hr');
  if (!role) {
    res.status(400).json({ error: 'Select a valid HR role.' });
    return;
  }
  const cred = hashPassword(parsed.data.tempPassword);
  const user: User = {
    id: `usr_hr_${Date.now()}`,
    organisationId: repo.organisation.id,
    email: emailLower,
    name: parsed.data.name,
    title: parsed.data.title,
    department: parsed.data.department,
    portal: 'hr',
    roleId: role.id,
    permissions: [...role.permissions],
    status: 'active',
    emailVerified: true,
    twoFactorEnabled: false,
    passwordHash: cred.hash,
    passwordSalt: cred.salt,
    failedLoginAttempts: 0,
    createdAt: new Date().toISOString(),
  };
  repo.users.push(user);
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'hr.account.created', 'User', user.id, `Created HR account (${role.name}) for ${user.email}`);
  res.status(201).json({ user: toPublicUser(user) });
});

app.patch('/api/admin/users/:id', requireAuth, requirePortal('admin'), requirePermission('users:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const user = repo.users.find((u) => u.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['active', 'inactive', 'locked']).optional(),
    permissions: z.array(z.string()).optional(),
    title: z.string().min(2).max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid user update.' });
    return;
  }
  if (parsed.data.status) {
    user.status = parsed.data.status;
    if (parsed.data.status === 'active') {
      user.failedLoginAttempts = 0;
      user.lockedUntil = undefined;
    }
  }
  if (parsed.data.permissions && user.portal === 'hr') {
    user.permissions = parsed.data.permissions.filter((p) => FULL_HR_PERMISSIONS.includes(p as never)) as User['permissions'];
  }
  if (parsed.data.title) user.title = parsed.data.title;

  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'user.updated', 'User', user.id, `Updated status/permissions for ${user.email}`);
  res.json({ user: toPublicUser(user) });
});

// Controlled Admin Provisioning (Two-Approver Rule) + Direct Admin Invite (No Approval Needed)
app.get('/api/admin/provisioning', requireAuth, requirePortal('admin'), (_req, res) => {
  res.json({ requests: repo.adminProvisioningRequests });
});

app.post('/api/admin/provisioning', requireAuth, requirePortal('admin'), requirePermission('admin:provision'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    flowType: z.enum(['controlled_provisioning', 'direct_invite']),
    targetName: z.string().min(2).max(120),
    targetEmail: z.string().email(),
    targetTitle: z.string().min(2).max(120),
    reason: z.string().min(8).max(400),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid provisioning request.' });
    return;
  }
  const emailLower = parsed.data.targetEmail.trim().toLowerCase();
  if (repo.users.some((u) => u.email.toLowerCase() === emailLower && u.portal === 'admin')) {
    res.status(409).json({ error: 'An Admin account already exists for this email.' });
    return;
  }

  const isDirectInvite = parsed.data.flowType === 'direct_invite';
  const request = {
    id: `aprov_${Date.now()}`,
    flowType: parsed.data.flowType,
    targetEmail: emailLower,
    targetName: parsed.data.targetName,
    targetTitle: parsed.data.targetTitle,
    reason: parsed.data.reason,
    requestedByUserId: authed.user.id,
    requestedByName: authed.user.name,
    status: isDirectInvite ? ('activated' as const) : ('pending_second_approval' as const),
    activationToken: isDirectInvite ? generateToken(16) : undefined,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  repo.adminProvisioningRequests.unshift(request);

  if (isDirectInvite) {
    const tempCred = hashPassword(generateToken(16));
    repo.users.push({
      id: `usr_admin_${Date.now()}`,
      organisationId: repo.organisation.id,
      email: emailLower,
      name: parsed.data.targetName,
      title: parsed.data.targetTitle,
      department: 'Executive & Governance',
      portal: 'admin',
      roleId: 'role_super_admin',
      permissions: [...ALL_ADMIN_PERMISSIONS],
      status: 'pending_activation',
      emailVerified: false,
      twoFactorEnabled: false,
      passwordHash: tempCred.hash,
      passwordSalt: tempCred.salt,
      failedLoginAttempts: 0,
      createdAt: new Date().toISOString(),
    });
    addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'admin.direct_invite.sent', 'AdminProvisioningRequest', request.id, `Direct Admin invite sent to ${emailLower} (no approval required)`);
  } else {
    addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'admin.controlled_provision.requested', 'AdminProvisioningRequest', request.id, `Controlled Admin provisioning for ${emailLower} — second approver required`);
    repo.securityAlerts.unshift({
      id: `sec_${Date.now()}`,
      severity: 'high',
      category: 'admin_provisioning',
      title: `Second Admin Approval Required: ${parsed.data.targetName}`,
      description: `${authed.user.name} initiated controlled provisioning for ${emailLower}.`,
      actorEmail: authed.user.email,
      resolved: false,
      createdAt: new Date().toISOString(),
    });
  }

  res.status(201).json({ request });
});

app.post('/api/admin/provisioning/:id/decision', requireAuth, requirePortal('admin'), requirePermission('admin:approve'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const request = repo.adminProvisioningRequests.find((r) => r.id === req.params.id);
  if (!request) {
    res.status(404).json({ error: 'Provisioning request not found.' });
    return;
  }
  if (request.status !== 'pending_second_approval') {
    res.status(400).json({ error: 'Request is no longer awaiting approval.' });
    return;
  }
  const decision = z.enum(['approve', 'reject']).safeParse(req.body?.decision);
  if (!decision.success) {
    res.status(400).json({ error: 'Decision must be approve or reject.' });
    return;
  }

  // Enforce two-approver rule strictly on server
  const check = canApproveAdminProvisioning(authed.user, request.requestedByUserId);
  if (!check.allowed) {
    res.status(403).json({ error: check.reason });
    return;
  }

  request.approvedByUserId = authed.user.id;
  request.approvedByName = authed.user.name;
  request.updatedAt = new Date().toISOString();

  if (decision.data === 'reject') {
    request.status = 'rejected';
    addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'admin.controlled_provision.rejected', 'AdminProvisioningRequest', request.id, `Rejected by second approver ${authed.user.name}`);
  } else {
    request.status = 'activated';
    request.activationToken = generateToken(16);
    const cred = hashPassword(generateToken(16));
    repo.users.push({
      id: `usr_admin_${Date.now()}`,
      organisationId: repo.organisation.id,
      email: request.targetEmail,
      name: request.targetName,
      title: request.targetTitle,
      department: 'Executive & Governance',
      portal: 'admin',
      roleId: 'role_super_admin',
      permissions: [...ALL_ADMIN_PERMISSIONS],
      status: 'active',
      emailVerified: true,
      twoFactorEnabled: false,
      passwordHash: cred.hash,
      passwordSalt: cred.salt,
      failedLoginAttempts: 0,
      createdAt: new Date().toISOString(),
    });
    addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'admin.controlled_provision.approved', 'AdminProvisioningRequest', request.id, `Second approver ${authed.user.name} activated ${request.targetEmail}`);
  }
  res.json({ request });
});

app.get('/api/admin/agents', requireAuth, requirePortal('admin'), (_req, res) => {
  res.json({ agents: repo.agents, logs: repo.agentLogs });
});

app.patch('/api/admin/agents/:id', requireAuth, requirePortal('admin'), requirePermission('agents:configure'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const agent = repo.agents.find((a) => a.id === req.params.id);
  if (!agent) {
    res.status(404).json({ error: 'Agent not found.' });
    return;
  }
  if (typeof req.body?.enabledByAdmin === 'boolean') {
    agent.enabledByAdmin = req.body.enabledByAdmin;
    if (!agent.enabledByAdmin) agent.status = 'paused';
    else agent.status = 'ready';
  }
  if (typeof req.body?.requireHumanApproval === 'boolean') {
    agent.requireHumanApproval = req.body.requireHumanApproval;
  }
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'agent.policy.updated', 'Agent', agent.id, `Admin updated policy for ${agent.name}`);
  res.json({ agent });
});

app.get('/api/admin/integrations', requireAuth, requirePortal('admin'), (_req, res) => {
  res.json({ connectors: repo.atsConnectors });
});

app.post('/api/admin/integrations/:id/test', requireAuth, requirePortal('admin'), requirePermission('integrations:manage'), async (req, res) => {
  const cfg = repo.atsConnectors.find((c) => c.id === req.params.id);
  if (!cfg) {
    res.status(404).json({ error: 'Connector not found.' });
    return;
  }
  const connector = createATSConnector(cfg);
  const result = await connector.testConnection();
  cfg.status = result.ok ? 'connected' : 'error';
  res.json({ result, connector: cfg });
});

app.post('/api/admin/integrations/:id/sync', requireAuth, requirePortal('admin'), requirePermission('integrations:manage'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cfg = repo.atsConnectors.find((c) => c.id === req.params.id);
  if (!cfg) {
    res.status(404).json({ error: 'Connector not found.' });
    return;
  }
  const connector = createATSConnector(cfg);
  const result = await connector.syncJobs(repo.jobs);
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'ats.sync.executed', 'AtsConnector', cfg.id, result.message);
  res.json({ result, connector: cfg });
});

app.get('/api/admin/security', requireAuth, requirePortal('admin'), (_req, res) => {
  res.json({
    alerts: repo.securityAlerts,
    loginHistory: repo.loginHistory,
    auditEvents: repo.auditEvents,
    activeSessions: Array.from(repo.sessions.values()).map((s) => ({
      userId: s.userId,
      portal: s.portal,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      rememberMe: s.rememberMe,
    })),
  });
});

app.post('/api/admin/security/alerts/:id/resolve', requireAuth, requirePortal('admin'), requirePermission('security:view'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const alert = repo.securityAlerts.find((a) => a.id === req.params.id);
  if (!alert) {
    res.status(404).json({ error: 'Alert not found.' });
    return;
  }
  alert.resolved = true;
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'admin' }, 'security.alert.resolved', 'SecurityAlert', alert.id, `Marked resolved by ${authed.user.name}`);
  res.json({ alert });
});

// ---------------------------------------------------------------------------
// HR PORTAL API (/api/hr/*) — strictly restricted to HR portal
// ---------------------------------------------------------------------------
app.get('/api/hr/dashboard', requireAuth, requirePortal('hr'), (_req, res) => {
  const activeJobs = repo.jobs.filter((j) => j.status === 'active').length;
  const shortlisted = repo.applications.filter((a) => ['shortlisted', 'interview', 'assessment', 'offer', 'hired'].includes(a.stage)).length;
  const pendingReviews = repo.applications.filter((a) => ['new', 'parsed', 'eligibility_review', 'screened'].includes(a.stage)).length;
  const hires = repo.applications.filter((a) => a.stage === 'hired').length;
  const offersReleased = repo.offers.filter((o) => ['released', 'accepted'].includes(o.status)).length;
  const pendingApprovals = repo.approvals.filter((a) => a.status === 'pending').length;

  const sourceMap = new Map<string, number>();
  for (const c of repo.candidates) {
    sourceMap.set(c.source, (sourceMap.get(c.source) || 0) + 1);
  }

  res.json({
    kpis: {
      activeOpenings: activeJobs,
      totalApplicants: repo.candidates.length,
      newApplications: repo.applications.filter((a) => a.stage === 'new').length + 1,
      aiScreened: repo.applications.filter((a) => Boolean(a.matching)).length,
      shortlisted,
      pendingReviews,
      upcomingInterviews: repo.interviews.filter((i) => ['scheduled', 'confirmed'].includes(i.status)).length,
      pendingApprovals,
      offersReleased,
      hires,
    },
    funnel: [
      { stage: 'Applied', count: repo.applications.length },
      { stage: 'Screened', count: repo.applications.filter((a) => a.stage !== 'new').length },
      { stage: 'Shortlisted', count: shortlisted },
      { stage: 'Interview', count: repo.applications.filter((a) => ['interview', 'assessment', 'offer', 'hired'].includes(a.stage)).length },
      { stage: 'Offer', count: repo.offers.length },
    ],
    sourceBreakdown: Array.from(sourceMap.entries()).map(([name, value]) => ({ name, value })),
    hiringTrend: [
      { month: 'Jul', applicants: 42, screened: 38, hired: 4 },
      { month: 'Aug', applicants: 56, screened: 49, hired: 5 },
      { month: 'Sep', applicants: 63, screened: 58, hired: 7 },
      { month: 'Oct', applicants: 71, screened: 66, hired: 6 },
      { month: 'Nov', applicants: 84, screened: 77, hired: 9 },
      { month: 'Dec', applicants: 92, screened: 85, hired: 8 },
    ],
    recommendations: repo.applications
      .filter((a) => a.matching && a.matching.matchPercentage >= 70)
      .sort((a, b) => (b.matching?.matchPercentage || 0) - (a.matching?.matchPercentage || 0))
      .slice(0, 4),
    upcomingInterviews: repo.interviews.slice(0, 4),
    agents: repo.agents.slice(0, 6),
    recentActivity: repo.auditEvents.slice(0, 8),
    activeAutomations: repo.workflows.filter((w) => w.enabled).length,
    totalAutomations: repo.workflows.length,
  });
});

app.get('/api/hr/jobs', requireAuth, requirePortal('hr'), (_req, res) => {
  res.json({ jobs: repo.jobs, requireAdminApproval: repo.organisation.approvalPolicy.requireAdminApprovalForJobs });
});

app.post('/api/hr/jobs/generate-jd', requireAuth, requirePortal('hr'), requirePermission('jobs:create'), async (req, res) => {
  const schema = z.object({
    title: z.string().min(2),
    department: z.string().min(2),
    location: z.string().min(2),
    employmentType: z.string().default('Full-time'),
    experienceMinYears: z.number().min(0).default(2),
    experienceMaxYears: z.number().min(0).default(5),
    educationLevel: z.string().default('Bachelor in CS'),
    skills: z.array(z.string()).default([]),
    responsibilities: z.array(z.string()).default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide role title, department, and location first.' });
    return;
  }
  try {
    const draft = await generateJobDescriptionDraft(parsed.data);
    repo.agentLogs.unshift({
      id: `alog_${Date.now()}`,
      agentKey: 'job_description',
      agentName: 'Job Description Agent',
      action: `Generated JD draft for ${parsed.data.title}`,
      targetType: 'job',
      targetId: 'draft',
      actor: (req as unknown as { user: PublicUser }).user.name,
      reason: 'Assisted draft creation — pending HR review',
      confidence: 94,
      status: 'success',
      reversible: true,
      timestamp: new Date().toISOString(),
    });
    res.json({ draft });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Unable to generate job description.' });
  }
});

app.post('/api/hr/jobs', requireAuth, requirePortal('hr'), requirePermission('jobs:create'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    title: z.string().min(2).max(140),
    department: z.string().min(2),
    location: z.string().min(2),
    workMode: z.enum(['On-site', 'Hybrid', 'Remote']).default('Hybrid'),
    employmentType: z.enum(['Full-time', 'Contract', 'Internship']).default('Full-time'),
    salaryMin: z.number().min(0),
    salaryMax: z.number().min(0),
    experienceMinYears: z.number().min(0),
    experienceMaxYears: z.number().min(0),
    educationLevel: z.string().min(2),
    requiredSkills: z.array(z.string()).min(1),
    preferredSkills: z.array(z.string()).default([]),
    certifications: z.array(z.string()).default([]),
    responsibilities: z.array(z.string()).default([]),
    description: z.string().min(20),
    evaluationCriteria: z.array(z.string()).default([]),
    screeningQuestions: z.array(z.string()).default([]),
    interviewQuestions: z.array(z.string()).default([]),
    missingInfoFlags: z.array(z.string()).default([]),
    openings: z.number().int().min(1).default(1),
    deadline: z.string().min(6),
    publishNow: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid job fields.' });
    return;
  }
  const requiresApproval = repo.organisation.approvalPolicy.requireAdminApprovalForJobs;
  const canPublishDirectly = authed.user.permissions.includes('jobs:publish') && !requiresApproval;
  const status: Job['status'] = !parsed.data.publishNow
    ? 'draft'
    : canPublishDirectly
      ? 'active'
      : 'pending_approval';

  const newJob: Job = {
    id: `job_${Date.now()}`,
    organisationId: repo.organisation.id,
    code: `NK-${parsed.data.department.slice(0, 3).toUpperCase()}-${Math.floor(300 + Math.random() * 600)}`,
    ...parsed.data,
    currency: 'INR',
    status,
    matchingRules: [
      { id: 'r1', label: 'Required Technical Skills', category: 'skills', weight: 45, threshold: 70, required: true, criteria: parsed.data.requiredSkills.join(', ') },
      { id: 'r2', label: 'Preferred Skills', category: 'skills', weight: 15, threshold: 40, required: false, criteria: parsed.data.preferredSkills.join(', ') },
      { id: 'r3', label: 'Relevant Experience', category: 'experience', weight: 25, threshold: 80, required: true, criteria: `${parsed.data.experienceMinYears}+ years` },
      { id: 'r4', label: 'Education Alignment', category: 'education', weight: 15, threshold: 100, required: false, criteria: parsed.data.educationLevel },
    ],
    createdByUserId: authed.user.id,
    createdByName: authed.user.name,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  repo.jobs.unshift(newJob);

  if (status === 'pending_approval') {
    repo.approvals.unshift({
      id: `appr_${Date.now()}`,
      type: 'job_publish',
      title: `Publish Requisition: ${newJob.title} (${newJob.code})`,
      entityId: newJob.id,
      requestedByName: authed.user.name,
      requestedByRole: authed.user.title,
      status: 'pending',
      summary: `${newJob.openings} opening(s) in ${newJob.department}.`,
      createdAt: new Date().toISOString(),
    });
  }
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'job.created', 'Job', newJob.id, `Created job ${newJob.title} (${status})`);
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'job', id: newJob.id });
  realtimeHub.recordActivity({
    type: 'job_created',
    actorName: authed.user.name,
    actorPortal: 'hr',
    summary: `Created requisition ${newJob.title} (${status.replace('_', ' ')})`,
    entityId: newJob.id,
  });
  res.status(201).json({ job: newJob });
});

app.patch('/api/hr/jobs/:id/status', requireAuth, requirePortal('hr'), requirePermission('jobs:publish'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const job = repo.jobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  const parsed = z.enum(['draft', 'active', 'paused', 'closed']).safeParse(req.body?.status);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  job.status = parsed.data;
  job.updatedAt = new Date().toISOString();
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'job.status.changed', 'Job', job.id, `Status changed to ${job.status}`);
  res.json({ job });
});

app.get('/api/hr/candidates', requireAuth, requirePortal('hr'), (_req, res) => {
  res.json({ candidates: repo.candidates, resumes: repo.resumes });
});

app.post('/api/hr/candidates/source', requireAuth, requirePortal('hr'), requirePermission('candidates:source'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    name: z.string().min(2).max(120),
    email: z.string().email(),
    phone: z.string().max(30).optional().default(''),
    location: z.string().max(80).default('India'),
    headline: z.string().max(120).default('Sourced Candidate'),
    source: z.enum(['Career Portal', 'Referral', 'LinkedIn Authorised', 'Campus Drive', 'Agency Partner']),
    totalExperienceYears: z.number().min(0).default(0),
    educationLevel: z.string().default(''),
    skills: z.array(z.string()).default([]),
    jobId: z.string().optional(),
    consentConfirmed: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid candidate input.' });
    return;
  }
  if (!parsed.data.consentConfirmed) {
    res.status(400).json({ error: 'Only authorised sources with candidate data permission may be imported.' });
    return;
  }

  const emailLower = parsed.data.email.trim().toLowerCase();
  const duplicate = repo.candidates.find((c) => c.email.toLowerCase() === emailLower);
  if (duplicate) {
    res.status(409).json({
      error: `Duplicate detected: ${duplicate.name} (${duplicate.email}) already exists in the talent pool.`,
      duplicateId: duplicate.id,
    });
    return;
  }

  const cand: Candidate = {
    id: `cand_${Date.now()}`,
    name: parsed.data.name,
    email: emailLower,
    phone: parsed.data.phone,
    location: parsed.data.location,
    headline: parsed.data.headline,
    source: parsed.data.source,
    totalExperienceYears: parsed.data.totalExperienceYears,
    educationLevel: parsed.data.educationLevel,
    skills: parsed.data.skills,
    education: parsed.data.educationLevel ? [{ institution: 'Verified Source', degree: parsed.data.educationLevel, year: '—' }] : [],
    experience: [],
    projects: [],
    certifications: [],
    resumeIds: [],
    savedJobIds: [],
    consent: { dataProcessing: true, aiAssistedReview: true, talentPoolRetention: true, updatedAt: new Date().toISOString() },
    internalHrNotes: [],
    createdAt: new Date().toISOString(),
  };
  repo.candidates.unshift(cand);

  if (parsed.data.jobId) {
    const job = repo.jobs.find((j) => j.id === parsed.data.jobId);
    if (job) {
      const appId = `app_${Date.now()}`;
      const match = computeDeterministicMatch(appId, job, cand);
      repo.applications.unshift({
        id: appId,
        jobId: job.id,
        jobTitle: job.title,
        department: job.department,
        candidateId: cand.id,
        candidateName: cand.name,
        candidateEmail: cand.email,
        source: cand.source,
        stage: match.eligibilityStatus === 'manual_review' ? 'eligibility_review' : 'screened',
        matching: match,
        aiScreeningSummary: match.plainLanguageExplanation,
        aiRecommendation: match.matchPercentage >= 75 ? 'strong_fit' : match.eligibilityStatus === 'manual_review' ? 'review' : 'gaps_present',
        internalNotes: [],
        stageHistory: [{ from: 'none', to: 'new', actorName: authed.user.name, actorRole: authed.user.title, reason: `Imported from ${cand.source}`, timestamp: new Date().toISOString() }],
        appliedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'candidate.sourced', 'Candidate', cand.id, `Authorised import from ${cand.source}`);
  res.status(201).json({ candidate: cand });
});

app.post('/api/hr/resumes/parse', requireAuth, requirePortal('hr'), requirePermission('resumes:parse'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    candidateId: z.string(),
    fileName: z.string().min(3).max(160),
    fileType: z.enum(['pdf', 'docx', 'txt']),
    rawText: z.string().min(10).max(20000),
    useAi: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide resume file name and text content.' });
    return;
  }
  const candidate = repo.candidates.find((c) => c.id === parsed.data.candidateId);
  if (!candidate) {
    res.status(404).json({ error: 'Candidate not found.' });
    return;
  }

  let extractedFields;
  if (parsed.data.useAi) {
    try {
      extractedFields = await parseResumeWithGemini(parsed.data.fileName, parsed.data.rawText);
    } catch (err) {
      const e = err as Error & { statusCode?: number };
      res.status(e.statusCode || 502).json({ error: e.message || 'AI resume parsing failed.' });
      return;
    }
  } else {
    // Deterministic local fallback parser for basic text extraction
    const text = parsed.data.rawText;
    const knownSkills = ['Python', 'FastAPI', 'PostgreSQL', 'SQL', 'React', 'TypeScript', 'Tailwind CSS', 'Docker', 'Kubernetes', 'AWS', 'Machine Learning', 'NLP', 'Data Visualization', 'Statistics', 'PyTorch', 'Redis', 'REST APIs', 'Git', 'Accessibility'];
    const foundSkills = knownSkills.filter((k) => text.toLowerCase().includes(k.toLowerCase()));
    const emailMatch = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    const expMatch = text.match(/(\d+(?:\.\d+)?)\s*\+?\s*years?/i);
    const missing: string[] = [];
    if (!emailMatch) missing.push('email');
    if (!text.toLowerCase().includes('b.tech') && !text.toLowerCase().includes('bachelor') && !text.toLowerCase().includes('master') && !text.toLowerCase().includes('m.tech')) {
      missing.push('educationLevel');
    }
    extractedFields = {
      name: candidate.name,
      email: emailMatch?.[0] || candidate.email,
      totalExperienceYears: expMatch ? Number(expMatch[1]) : candidate.totalExperienceYears,
      educationLevel: missing.includes('educationLevel') ? '' : candidate.educationLevel || 'Bachelor Degree',
      skills: foundSkills,
      certifications: [],
      missingFields: missing,
      parsingWarnings: missing.length > 0 ? ['Some fields were not clearly detected — routed to manual review.'] : [],
      evidenceLines: foundSkills.map((s) => ({ field: 'Skill', snippet: `Detected "${s}" in source resume text`, confidence: 0.92 })),
    };
  }

  const resume: Resume = {
    id: `res_${Date.now()}`,
    candidateId: candidate.id,
    fileName: parsed.data.fileName,
    fileType: parsed.data.fileType,
    fileSizeBytes: Buffer.byteLength(parsed.data.rawText, 'utf8'),
    uploadedAt: new Date().toISOString(),
    parsingStatus: (extractedFields.missingFields?.length || 0) > 0 ? 'needs_review' : 'parsed',
    rawText: parsed.data.rawText,
    extracted: {
      name: extractedFields.name,
      email: extractedFields.email,
      phone: extractedFields.phone,
      location: extractedFields.location,
      totalExperienceYears: extractedFields.totalExperienceYears,
      educationLevel: extractedFields.educationLevel,
      skills: extractedFields.skills || [],
      experience: candidate.experience,
      education: candidate.education,
      certifications: extractedFields.certifications || [],
      projects: candidate.projects,
    },
    missingFields: extractedFields.missingFields || [],
    parsingWarnings: extractedFields.parsingWarnings || [],
    evidenceLines: extractedFields.evidenceLines || [],
  };

  repo.resumes.unshift(resume);
  candidate.resumeIds.unshift(resume.id);
  if (resume.extracted.skills.length > 0) {
    candidate.skills = Array.from(new Set([...candidate.skills, ...resume.extracted.skills]));
  }
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'resume.parsed', 'Resume', resume.id, `Parsed ${resume.fileName} (${resume.parsingStatus})`);
  res.status(201).json({ resume });
});

app.get('/api/hr/applications', requireAuth, requirePortal('hr'), (_req, res) => {
  res.json({ applications: repo.applications, jobs: repo.jobs, candidates: repo.candidates });
});

app.post('/api/hr/applications/:id/recompute-match', requireAuth, requirePortal('hr'), requirePermission('matching:run'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const application = repo.applications.find((a) => a.id === req.params.id);
  if (!application) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  const job = repo.jobs.find((j) => j.id === application.jobId);
  const candidate = repo.candidates.find((c) => c.id === application.candidateId);
  if (!job || !candidate) {
    res.status(404).json({ error: 'Related job or candidate missing.' });
    return;
  }
  const resume = repo.resumes.find((r) => r.id === application.resumeId);
  application.matching = computeDeterministicMatch(application.id, job, candidate, resume);
  application.aiScreeningSummary = application.matching.plainLanguageExplanation;
  application.updatedAt = new Date().toISOString();
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'matching.recomputed', 'Application', application.id, 'Deterministic rules evaluated; protected fields excluded');
  res.json({ application });
});

app.post('/api/hr/matching/:applicationId/explain', requireAuth, requirePortal('hr'), requirePermission('matching:run'), async (req, res) => {
  const application = repo.applications.find((a) => a.id === req.params.applicationId);
  if (!application || !application.matching) {
    res.status(404).json({ error: 'Matching result not found for this application.' });
    return;
  }
  const job = repo.jobs.find((j) => j.id === application.jobId);
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  try {
    const summary = await summarizeDeterministicMatch(job, application.matching);
    application.matching.llmSummary = summary;
    res.json({ summary, matchPercentage: application.matching.matchPercentage });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Unable to generate plain-language summary.' });
  }
});

app.post('/api/hr/applications/batch-stage', requireAuth, requirePortal('hr'), requirePermission('candidates:shortlist'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    applicationIds: z.array(z.string().min(1)).min(1).max(100),
    stage: z.enum(['eligibility_review', 'screened', 'shortlisted', 'interview', 'rejected']),
    reason: z.string().min(4).max(400),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select at least one application, a valid stage, and provide a reason (min 4 characters).' });
    return;
  }

  const uniqueIds = Array.from(new Set(parsed.data.applicationIds));
  const updated: string[] = [];
  const skipped: string[] = [];
  const now = new Date().toISOString();

  for (const appId of uniqueIds) {
    const application = repo.applications.find((a) => a.id === appId);
    if (!application) {
      skipped.push(appId);
      continue;
    }
    const prev = application.stage;
    application.stage = parsed.data.stage as ApplicationStage;
    application.decisionReason = parsed.data.reason;
    application.updatedAt = now;
    application.stageHistory.push({
      from: prev,
      to: application.stage,
      actorName: authed.user.name,
      actorRole: authed.user.title,
      reason: `[Batch action] ${parsed.data.reason}`,
      timestamp: now,
    });
    const cand = repo.candidates.find((c) => c.id === application.candidateId);
    if (cand?.userId) {
      addNotification(
        cand.userId,
        'candidate',
        'application',
        `Application updated: ${application.jobTitle}`,
        'Your application has progressed to a new stage.'
      );
    }
    repo.emailLogs.unshift({
      id: `em_${Date.now()}_${updated.length}`,
      to: application.candidateEmail,
      subject: `Application Update — ${application.jobTitle}`,
      template: 'stage_update_public',
      status: 'sent',
      timestamp: now,
    });
    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: 'hr' },
      'application.stage.batch_changed',
      'Application',
      application.id,
      `${prev} -> ${application.stage} (batch of ${uniqueIds.length}): ${parsed.data.reason}`
    );
    updated.push(application.id);
  }

  if (updated.length > 0) {
    realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'applications_batch', count: updated.length });
    realtimeHub.recordActivity({
      type: 'stage_changed',
      actorName: authed.user.name,
      actorPortal: 'hr',
      summary: `Batch-moved ${updated.length} candidate(s) to ${parsed.data.stage.replace('_', ' ')}`,
    });
  }
  res.json({ updatedCount: updated.length, updatedIds: updated, skippedIds: skipped });
});

app.patch('/api/hr/applications/:id/stage', requireAuth, requirePortal('hr'), requirePermission('candidates:shortlist'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    stage: z.enum(['new', 'parsed', 'eligibility_review', 'screened', 'shortlisted', 'interview', 'assessment', 'approval', 'offer', 'onboarding', 'hired', 'rejected']),
    reason: z.string().min(4).max(400),
    note: z.string().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid stage and documented transition reason.' });
    return;
  }
  const application = repo.applications.find((a) => a.id === req.params.id);
  if (!application) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  const prev = application.stage;
  application.stage = parsed.data.stage as ApplicationStage;
  application.decisionReason = parsed.data.reason;
  application.updatedAt = new Date().toISOString();
  application.stageHistory.push({
    from: prev,
    to: application.stage,
    actorName: authed.user.name,
    actorRole: authed.user.title,
    reason: parsed.data.reason,
    timestamp: new Date().toISOString(),
  });
  if (parsed.data.note?.trim()) {
    application.internalNotes.unshift({
      id: `n_${Date.now()}`,
      authorName: authed.user.name,
      text: parsed.data.note.trim(),
      createdAt: new Date().toISOString(),
    });
  }

  const cand = repo.candidates.find((c) => c.id === application.candidateId);
  if (cand?.userId) {
    addNotification(cand.userId, 'candidate', 'application', `Application updated: ${application.jobTitle}`, `Your application has progressed to a new stage.`);
  }
  repo.emailLogs.unshift({
    id: `em_${Date.now()}`,
    to: application.candidateEmail,
    subject: `Application Update — ${application.jobTitle}`,
    template: 'stage_update_public',
    status: 'sent',
    timestamp: new Date().toISOString(),
  });

  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'application.stage.changed', 'Application', application.id, `${prev} -> ${application.stage}: ${parsed.data.reason}`);
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'application', id: application.id, stage: application.stage });
  if (cand?.userId) {
    realtimeHub.sendToUser(cand.userId, 'pipeline:updated', { entity: 'application', id: application.id, stage: application.stage });
  }
  realtimeHub.recordActivity({
    type: 'stage_changed',
    actorName: authed.user.name,
    actorPortal: 'hr',
    summary: `Moved ${application.candidateName} (${application.jobTitle}) to ${application.stage.replace('_', ' ')}`,
    entityId: application.id,
  });
  res.json({ application });
});

app.get('/api/hr/interviews', requireAuth, requirePortal('hr'), (_req, res) => {
  res.json({ interviews: repo.interviews, applications: repo.applications });
});

app.post('/api/hr/interviews', requireAuth, requirePortal('hr'), requirePermission('interviews:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    applicationId: z.string(),
    round: z.enum(['Technical Screen', 'System Design', 'Hiring Manager', 'Executive Final']),
    scheduledDate: z.string().min(6),
    scheduledTime: z.string().min(3),
    durationMinutes: z.number().int().min(15).max(180).default(60),
    mode: z.enum(['Video', 'On-site', 'Phone']).default('Video'),
    interviewers: z.array(z.string()).min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid interview details.' });
    return;
  }
  const application = repo.applications.find((a) => a.id === parsed.data.applicationId);
  if (!application) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  const interview = {
    id: `int_${Date.now()}`,
    applicationId: application.id,
    jobId: application.jobId,
    jobTitle: application.jobTitle,
    candidateId: application.candidateId,
    candidateName: application.candidateName,
    round: parsed.data.round,
    scheduledDate: parsed.data.scheduledDate,
    scheduledTime: parsed.data.scheduledTime,
    durationMinutes: parsed.data.durationMinutes,
    mode: parsed.data.mode,
    meetingLink: `https://meet.nakshatara.ai/${application.id}-${Date.now().toString().slice(-4)}`,
    interviewers: parsed.data.interviewers,
    status: 'scheduled' as const,
    createdAt: new Date().toISOString(),
  };
  repo.interviews.unshift(interview);
  if (application.stage !== 'interview') {
    application.stageHistory.push({
      from: application.stage,
      to: 'interview',
      actorName: authed.user.name,
      actorRole: authed.user.title,
      reason: `Scheduled ${interview.round} on ${interview.scheduledDate}`,
      timestamp: new Date().toISOString(),
    });
    application.stage = 'interview';
  }
  const cand = repo.candidates.find((c) => c.id === application.candidateId);
  if (cand?.userId) {
    addNotification(cand.userId, 'candidate', 'interview', `Interview Scheduled — ${application.jobTitle}`, `${interview.round} on ${interview.scheduledDate} at ${interview.scheduledTime}.`);
  }
  repo.emailLogs.unshift({
    id: `em_${Date.now()}`,
    to: application.candidateEmail,
    subject: `Interview Invitation — ${application.jobTitle}`,
    template: 'interview_invite',
    status: 'sent',
    timestamp: new Date().toISOString(),
  });
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'interview.scheduled', 'Interview', interview.id, `Scheduled ${interview.round} for ${interview.candidateName}`);
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'interview', id: interview.id });
  if (cand?.userId) {
    realtimeHub.sendToUser(cand.userId, 'pipeline:updated', { entity: 'interview', id: interview.id });
  }
  realtimeHub.recordActivity({
    type: 'interview_scheduled',
    actorName: authed.user.name,
    actorPortal: 'hr',
    summary: `Scheduled ${interview.round} for ${interview.candidateName} (${interview.scheduledDate})`,
    entityId: interview.id,
  });
  res.status(201).json({ interview });
});

app.patch('/api/hr/interviews/:id', requireAuth, requirePortal('hr'), requirePermission('interviews:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    status: z.enum(['scheduled', 'confirmed', 'completed', 'cancelled', 'reschedule_requested']).optional(),
    scheduledDate: z.string().min(6).optional(),
    scheduledTime: z.string().min(3).optional(),
    durationMinutes: z.number().int().min(15).max(180).optional(),
    mode: z.enum(['Video', 'On-site', 'Phone']).optional(),
    interviewers: z.array(z.string()).min(1).optional(),
    feedback: z.string().max(800).optional(),
    rating: z.number().min(1).max(5).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid interview update.' });
    return;
  }
  const interview = repo.interviews.find((iv) => iv.id === req.params.id);
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  if (parsed.data.status) interview.status = parsed.data.status;
  if (parsed.data.scheduledDate) interview.scheduledDate = parsed.data.scheduledDate;
  if (parsed.data.scheduledTime) interview.scheduledTime = parsed.data.scheduledTime;
  if (parsed.data.durationMinutes) interview.durationMinutes = parsed.data.durationMinutes;
  if (parsed.data.mode) interview.mode = parsed.data.mode;
  if (parsed.data.interviewers) interview.interviewers = parsed.data.interviewers;
  if (parsed.data.feedback !== undefined) interview.feedback = parsed.data.feedback;
  if (parsed.data.rating !== undefined) interview.rating = parsed.data.rating;

  const cand = repo.candidates.find((c) => c.id === interview.candidateId);
  if (cand?.userId && (parsed.data.scheduledDate || parsed.data.scheduledTime || parsed.data.status === 'cancelled')) {
    addNotification(
      cand.userId,
      'candidate',
      'interview',
      `Interview Updated — ${interview.jobTitle}`,
      parsed.data.status === 'cancelled'
        ? `${interview.round} has been cancelled.`
        : `${interview.round} is now set for ${interview.scheduledDate} at ${interview.scheduledTime}.`
    );
  }
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'hr' },
    'interview.updated',
    'Interview',
    interview.id,
    `Updated ${interview.round} for ${interview.candidateName} (${interview.status})`
  );
  res.json({ interview });
});

app.post('/api/hr/interviews/:id/scorecard', requireAuth, requirePortal('hr'), requirePermission('interviews:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    ratings: z.object({
      technical: z.number().min(1).max(5),
      problemSolving: z.number().min(1).max(5),
      architecture: z.number().min(1).max(5),
      communication: z.number().min(1).max(5),
      roleAlignment: z.number().min(1).max(5),
    }),
    recommendation: z.enum(['strong_hire', 'hire', 'hold', 'no_hire']),
    strengths: z.string().min(4).max(800),
    concerns: z.string().max(800).optional().default(''),
    advanceStage: z.enum(['none', 'assessment', 'offer']).optional().default('none'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Complete all scorecard ratings and strengths.' });
    return;
  }
  const interview = repo.interviews.find((iv) => iv.id === req.params.id);
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  const vals = Object.values(parsed.data.ratings);
  const avgRating = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1));
  interview.rating = avgRating;
  interview.status = 'completed';
  interview.feedback = JSON.stringify({
    ...parsed.data.ratings,
    recommendation: parsed.data.recommendation,
    strengths: parsed.data.strengths,
    concerns: parsed.data.concerns,
    evaluatorName: authed.user.name,
    submittedAt: new Date().toISOString(),
  });

  const application = repo.applications.find((a) => a.id === interview.applicationId);
  if (application && parsed.data.advanceStage !== 'none') {
    const prev = application.stage;
    application.stage = parsed.data.advanceStage;
    application.updatedAt = new Date().toISOString();
    application.stageHistory.push({
      from: prev,
      to: application.stage,
      actorName: authed.user.name,
      actorRole: authed.user.title,
      reason: `Interview scorecard submitted (${avgRating}/5 · ${parsed.data.recommendation.replace('_', ' ')})`,
      timestamp: new Date().toISOString(),
    });
  }
  if (application) {
    application.internalNotes.unshift({
      id: `n_sc_${Date.now()}`,
      authorName: authed.user.name,
      text: `[Scorecard ${avgRating}/5 · ${parsed.data.recommendation.replace('_', ' ').toUpperCase()}] Strengths: ${parsed.data.strengths}${parsed.data.concerns ? ` | Concerns: ${parsed.data.concerns}` : ''}`,
      createdAt: new Date().toISOString(),
    });
  }
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'hr' },
    'interview.scorecard.submitted',
    'Interview',
    interview.id,
    `Scorecard ${avgRating}/5 (${parsed.data.recommendation}) for ${interview.candidateName}`
  );
  res.json({ interview, rating: avgRating });
});

// Multi-interviewer Panel Scorecards, Custom Weights & Hiring Committee Consensus
const panelWeightsByInterviewId = new Map<string, { technical: number; problemSolving: number; architecture: number; communication: number; roleAlignment: number }>();

const scorecardWeightsSchema = z.object({
  technical: z.number().min(0).max(100),
  problemSolving: z.number().min(0).max(100),
  architecture: z.number().min(0).max(100),
  communication: z.number().min(0).max(100),
  roleAlignment: z.number().min(0).max(100),
}).refine(
  (w) => w.technical + w.problemSolving + w.architecture + w.communication + w.roleAlignment === 100,
  { message: 'Scorecard dimension weights must sum to exactly 100%.' }
);

app.get('/api/hr/scorecards/board', requireAuth, requirePortal('hr', 'admin'), (_req, res) => {
  const items = repo.interviews.map((iv) => {
    const weights = panelWeightsByInterviewId.get(iv.id) || DEFAULT_SCORECARD_WEIGHTS;
    const summary = aggregatePanelVotes(iv.id, iv.panelScorecards || [], weights);
    return {
      interview: iv,
      summary,
      weights,
    };
  });
  res.json({
    items,
    defaultWeights: DEFAULT_SCORECARD_WEIGHTS,
    stats: {
      totalInterviews: items.length,
      withVotes: items.filter((i) => i.summary.totalVotes > 0).length,
      consensusHire: items.filter((i) => i.summary.consensus === 'consensus_hire').length,
      splitPanels: items.filter((i) => i.summary.consensus === 'split').length,
      pendingVotes: items.filter((i) => i.summary.consensus === 'pending').length,
    },
  });
});

app.put('/api/hr/interviews/:id/panel-weights', requireAuth, requirePortal('hr', 'admin'), requirePermission('interviews:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const parsed = scorecardWeightsSchema.safeParse(req.body?.weights ?? req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Weights must sum to 100%.' });
    return;
  }
  const interview = repo.interviews.find((iv) => iv.id === req.params.id);
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  panelWeightsByInterviewId.set(interview.id, parsed.data);
  const summary = aggregatePanelVotes(interview.id, interview.panelScorecards || [], parsed.data);
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'interview.panel_weights.updated',
    'Interview',
    interview.id,
    `Updated rubric weights for ${interview.candidateName} (${summary.weightedAverageScore ?? 0}/100 weighted)`
  );
  res.json({ weights: parsed.data, summary });
});

app.get('/api/hr/interviews/:id/panel-scorecards', requireAuth, requirePortal('hr', 'admin'), (req, res) => {
  const interview = repo.interviews.find((iv) => iv.id === req.params.id);
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  const weights = panelWeightsByInterviewId.get(interview.id) || DEFAULT_SCORECARD_WEIGHTS;
  const summary = aggregatePanelVotes(interview.id, interview.panelScorecards || [], weights);
  res.json({ summary, interview, weights });
});

app.post('/api/hr/interviews/:id/panel-scorecards', requireAuth, requirePortal('hr', 'admin'), requirePermission('interviews:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    interviewerName: z.string().min(2).max(120).optional(),
    interviewerTitle: z.string().min(2).max(120).optional(),
    ratings: z.object({
      technical: z.number().min(1).max(5),
      problemSolving: z.number().min(1).max(5),
      architecture: z.number().min(1).max(5),
      communication: z.number().min(1).max(5),
      roleAlignment: z.number().min(1).max(5),
    }),
    weights: scorecardWeightsSchema.optional(),
    recommendation: z.enum(['strong_hire', 'hire', 'hold', 'no_hire']),
    strengths: z.string().min(4).max(1200),
    concerns: z.string().max(1200).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Complete all panel scorecard ratings and feedback.' });
    return;
  }
  const interview = repo.interviews.find((iv) => iv.id === req.params.id);
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }

  if (parsed.data.weights) {
    panelWeightsByInterviewId.set(interview.id, parsed.data.weights);
  }
  const activeWeights = panelWeightsByInterviewId.get(interview.id) || DEFAULT_SCORECARD_WEIGHTS;

  const vals = Object.values(parsed.data.ratings);
  const averageRating = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1));
  const weightedScore = computeWeightedScorecardScore(parsed.data.ratings, activeWeights);
  const reviewerName = parsed.data.interviewerName?.trim() || authed.user.name;
  const reviewerTitle = parsed.data.interviewerTitle?.trim() || authed.user.title || 'Interviewer';
  const entryKey = parsed.data.interviewerName ? `${authed.user.id}:${reviewerName.toLowerCase()}` : authed.user.id;

  if (!interview.panelScorecards) interview.panelScorecards = [];
  const existingIdx = interview.panelScorecards.findIndex((e) => e.interviewerId === entryKey);
  const entry = {
    id: existingIdx >= 0 ? interview.panelScorecards[existingIdx].id : `ps_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    interviewerId: entryKey,
    interviewerName: reviewerName,
    interviewerTitle: reviewerTitle,
    ratings: parsed.data.ratings,
    averageRating,
    weightedScore,
    recommendation: parsed.data.recommendation,
    strengths: parsed.data.strengths.trim(),
    concerns: (parsed.data.concerns || '').trim(),
    submittedAt: new Date().toISOString(),
  };

  if (existingIdx >= 0) interview.panelScorecards[existingIdx] = entry;
  else interview.panelScorecards.unshift(entry);

  const summary = aggregatePanelVotes(interview.id, interview.panelScorecards, activeWeights);
  interview.rating = summary.overallAverage;
  interview.status = 'completed';

  const appRecord = repo.applications.find((a) => a.id === interview.applicationId);
  if (appRecord) {
    appRecord.internalNotes.unshift({
      id: `n_panel_${Date.now()}`,
      authorName: reviewerName,
      text: `[Panel Vote: ${parsed.data.recommendation.replace('_', ' ').toUpperCase()} · ${weightedScore}/100 weighted · ${averageRating}/5] ${parsed.data.strengths.trim()}`,
      createdAt: new Date().toISOString(),
    });
    appRecord.updatedAt = new Date().toISOString();
  }

  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'interview.panel_scorecard.submitted',
    'Interview',
    interview.id,
    `${reviewerName} voted ${parsed.data.recommendation} (${weightedScore}/100 weighted) for ${interview.candidateName}; consensus: ${summary.consensus}`
  );
  res.status(existingIdx >= 0 ? 200 : 201).json({ entry, summary, interview, weights: activeWeights });
});

app.get('/api/hr/interviews/:id/panel-scorecards/audit.pdf', requireAuth, requirePortal('hr', 'admin'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const allowed =
    hasPermission(authed.user, 'reports:export') ||
    hasPermission(authed.user, 'interviews:manage') ||
    hasPermission(authed.user, 'audit:view');
  if (!allowed) {
    res.status(403).json({ error: 'Permission denied: requires reports:export, interviews:manage, or audit:view.' });
    return;
  }

  const interview = repo.interviews.find((iv) => iv.id === req.params.id);
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }

  try {
    const weights = panelWeightsByInterviewId.get(interview.id) || DEFAULT_SCORECARD_WEIGHTS;
    const summary = aggregatePanelVotes(interview.id, interview.panelScorecards || [], weights);
    const relatedAuditEvents = repo.auditEvents.filter((ev) => ev.entityId === interview.id);
    const result = await generateSignedScorecardAuditPdf({
      organisationName: repo.organisation.name,
      interview,
      summary,
      weights,
      auditEvents: relatedAuditEvents,
      signer: {
        id: authed.user.id,
        name: authed.user.name,
        portal: authed.user.portal,
        title: authed.user.title,
      },
    });

    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'interview.panel_scorecards.audit_pdf_exported',
      'Interview',
      interview.id,
      `Exported signed audit PDF (${result.certificateId}, SHA-256 ${result.contentSha256.slice(0, 12)}…) for ${interview.candidateName}`
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('X-Audit-Certificate-Id', result.certificateId);
    res.setHeader('X-Audit-Algorithm', result.algorithm);
    res.setHeader('X-Audit-Content-Sha256', result.contentSha256);
    res.setHeader('X-Audit-Signature', result.signature);
    res.setHeader('X-Audit-Signed-At', result.signedAt);
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Disposition, X-Audit-Certificate-Id, X-Audit-Algorithm, X-Audit-Content-Sha256, X-Audit-Signature, X-Audit-Signed-At'
    );
    res.send(result.buffer);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'Failed to generate signed scorecard audit PDF.' });
  }
});

// ── Round 5: Panel Comments (@mentions), Nudges, Comparison, Question Bank, Onboarding & Bench Transition ──
const panelCommentsByInterviewId = new Map<string, PanelComment[]>();
const panelNudgesByInterviewId = new Map<string, InterviewerNudgeRecord[]>();
const questionBankItems: QuestionBankItem[] = createSeedQuestionBank();

function getOfferScorecardLinks(): OfferScorecardLink[] {
  const links: OfferScorecardLink[] = [];
  const byApp = new Map<string, OfferScorecardLink>();
  for (const iv of repo.interviews) {
    const entries = iv.panelScorecards || [];
    if (entries.length === 0) continue;
    const weights = panelWeightsByInterviewId.get(iv.id) || DEFAULT_SCORECARD_WEIGHTS;
    const summary = aggregatePanelVotes(iv.id, entries, weights);
    const link: OfferScorecardLink = {
      applicationId: iv.applicationId,
      candidateId: iv.candidateId,
      interviewId: iv.id,
      weightedScore: summary.weightedAverageScore ?? 0,
      overallAverage: summary.overallAverage,
      totalVotes: summary.totalVotes,
      consensus: summary.consensus,
    };
    const existing = byApp.get(iv.applicationId);
    if (!existing || link.totalVotes > existing.totalVotes || link.weightedScore >= existing.weightedScore) {
      byApp.set(iv.applicationId, link);
    }
  }
  for (const v of byApp.values()) links.push(v);
  return links;
}

app.get('/api/hr/interviews/:id/panel-comments', requireAuth, requirePortal('hr', 'admin'), (req, res) => {
  const interview = repo.interviews.find((iv) => iv.id === req.params.id);
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  const comments = panelCommentsByInterviewId.get(interview.id) || [];
  const mentionSuggestions = repo.users
    .filter((u) => (u.portal === 'hr' || u.portal === 'admin') && u.status === 'active')
    .map((u) => ({ id: u.id, name: u.name, title: u.title, handle: u.name.split(' ')[0] }));
  res.json({ comments, mentionSuggestions });
});

app.post('/api/hr/interviews/:id/panel-comments', requireAuth, requirePortal('hr', 'admin'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({ body: z.string().trim().min(2).max(1600) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a comment between 2 and 1,600 characters.' });
    return;
  }
  const interview = repo.interviews.find((iv) => iv.id === req.params.id);
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  const mentions = extractMentions(parsed.data.body);
  const comment: PanelComment = {
    id: `pcm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    interviewId: interview.id,
    authorId: authed.user.id,
    authorName: authed.user.name,
    authorTitle: authed.user.title || 'Hiring Team',
    body: parsed.data.body,
    mentions,
    createdAt: new Date().toISOString(),
  };
  const existing = panelCommentsByInterviewId.get(interview.id) || [];
  existing.push(comment);
  panelCommentsByInterviewId.set(interview.id, existing);

  // Notify @mentioned HR/Admin teammates
  if (mentions.length > 0) {
    const lowerMentions = new Set(mentions.map((m) => m.toLowerCase()));
    for (const u of repo.users) {
      if (u.id === authed.user.id || u.portal === 'candidate') continue;
      const first = u.name.split(' ')[0].toLowerCase();
      if (lowerMentions.has(u.name.toLowerCase()) || lowerMentions.has(first)) {
        addNotification(
          u.id,
          u.portal,
          'interview',
          `Mentioned on ${interview.candidateName}'s debrief`,
          `${authed.user.name}: "${parsed.data.body.slice(0, 140)}"`
        );
      }
    }
  }
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'interview.panel_comment.created',
    'Interview',
    interview.id,
    `${authed.user.name} posted a panel debrief comment${mentions.length ? ` (mentions: ${mentions.join(', ')})` : ''}`
  );
  res.status(201).json({ comment, comments: existing });
});

app.get('/api/hr/scorecards/pending-nudges', requireAuth, requirePortal('hr', 'admin'), (_req, res) => {
  const defaultPanel = repo.users
    .filter((u) => (u.portal === 'hr' || u.portal === 'admin') && u.status === 'active')
    .slice(0, 3)
    .map((u) => u.name);
  const items = repo.interviews.map((iv) => ({
    interviewId: iv.id,
    candidateName: iv.candidateName,
    jobTitle: iv.jobTitle,
    pendingInterviewers: detectPendingInterviewers(iv, defaultPanel),
    nudges: panelNudgesByInterviewId.get(iv.id) || [],
  }));
  res.json({ items });
});

app.post('/api/hr/interviews/:id/panel-nudges', requireAuth, requirePortal('hr', 'admin'), requirePermission('interviews:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    interviewerName: z.string().trim().min(2).max(120).optional(),
    message: z.string().trim().min(4).max(600).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid nudge request.' });
    return;
  }
  const interview = repo.interviews.find((iv) => iv.id === req.params.id);
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  const defaultPanel = repo.users
    .filter((u) => (u.portal === 'hr' || u.portal === 'admin') && u.status === 'active')
    .slice(0, 3)
    .map((u) => u.name);
  const targets = parsed.data.interviewerName
    ? [parsed.data.interviewerName]
    : detectPendingInterviewers(interview, defaultPanel);
  if (targets.length === 0) {
    res.status(400).json({ error: 'No pending interviewers to nudge for this panel.' });
    return;
  }
  const list = panelNudgesByInterviewId.get(interview.id) || [];
  const created: InterviewerNudgeRecord[] = [];
  for (const name of targets) {
    const msg =
      parsed.data.message ||
      `Friendly reminder: please submit your independent scorecard and hiring vote for ${interview.candidateName} (${interview.jobTitle}).`;
    const record: InterviewerNudgeRecord = {
      id: `ndg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      interviewId: interview.id,
      interviewerName: name,
      sentByName: authed.user.name,
      message: msg,
      sentAt: new Date().toISOString(),
    };
    list.unshift(record);
    created.push(record);
    const matchedUser = repo.users.find(
      (u) => u.portal !== 'candidate' && u.name.toLowerCase().includes(name.split(' ')[0].toLowerCase())
    );
    if (matchedUser) {
      addNotification(matchedUser.id, matchedUser.portal, 'interview', `Scorecard Reminder: ${interview.candidateName}`, msg);
    }
  }
  panelNudgesByInterviewId.set(interview.id, list.slice(0, 30));
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'interview.panel_nudge.sent',
    'Interview',
    interview.id,
    `Sent pending scorecard reminder to ${targets.join(', ')} for ${interview.candidateName}`
  );
  res.status(201).json({ sent: created, nudges: list.slice(0, 30) });
});

app.get('/api/hr/scorecards/comparison', requireAuth, requirePortal('hr', 'admin'), (req, res) => {
  const rawIds = typeof req.query.ids === 'string' ? req.query.ids.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
  const rows = buildCandidateComparisonRows(
    repo.interviews,
    repo.applications,
    repo.candidates,
    panelWeightsByInterviewId,
    rawIds
  );
  res.json({ rows });
});

app.get('/api/hr/question-bank', requireAuth, requirePortal('hr', 'admin'), (req, res) => {
  const queryText = typeof req.query.q === 'string' ? req.query.q : undefined;
  const roleTag = typeof req.query.roleTag === 'string' ? req.query.roleTag : undefined;
  const category = (typeof req.query.category === 'string' ? req.query.category : 'all') as QuestionBankItem['category'] | 'all';
  const difficulty = (typeof req.query.difficulty === 'string' ? req.query.difficulty : 'all') as QuestionBankItem['difficulty'] | 'all';
  const filtered = filterQuestionBank(questionBankItems, { query: queryText, roleTag, category, difficulty });
  const allRoleTags = Array.from(new Set(questionBankItems.flatMap((q) => q.roleTags))).sort();
  res.json({ items: filtered, totalCount: questionBankItems.length, roleTags: allRoleTags });
});

app.post('/api/hr/question-bank', requireAuth, requirePortal('hr', 'admin'), requirePermission('interviews:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    prompt: z.string().trim().min(8).max(800),
    category: z.enum(['technical', 'system_design', 'problem_solving', 'behavioral', 'role_fit']),
    difficulty: z.enum(['easy', 'medium', 'hard']),
    roleTags: z.array(z.string().trim().min(1).max(40)).min(1).max(8),
    expectedSignals: z.string().trim().min(4).max(800),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Complete all question fields.' });
    return;
  }
  const now = new Date().toISOString();
  const item: QuestionBankItem = {
    id: `qb_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    prompt: parsed.data.prompt,
    category: parsed.data.category,
    difficulty: parsed.data.difficulty,
    roleTags: Array.from(new Set(parsed.data.roleTags)),
    expectedSignals: parsed.data.expectedSignals,
    createdByName: authed.user.name,
    createdAt: now,
    updatedAt: now,
  };
  questionBankItems.unshift(item);
  addAudit({ id: authed.user.id, name: authed.user.name, portal: authed.user.portal }, 'question_bank.created', 'QuestionBank', item.id, `Added question tagged ${item.roleTags.join(', ')}`);
  res.status(201).json({ item });
});

app.delete('/api/hr/question-bank/:id', requireAuth, requirePortal('hr', 'admin'), requirePermission('interviews:manage'), (req, res) => {
  const idx = questionBankItems.findIndex((q) => q.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Question not found.' });
    return;
  }
  const [removed] = questionBankItems.splice(idx, 1);
  res.json({ deleted: true, id: removed.id });
});

app.get('/api/hr/offers/scorecard-links', requireAuth, requirePortal('hr', 'admin'), (_req, res) => {
  const links = getOfferScorecardLinks();
  const suggestions: Record<string, { suggestedAmount: number; tier: string; percentile: number }> = {};
  for (const l of links) {
    const app = repo.applications.find((a) => a.id === l.applicationId);
    const job = app ? repo.jobs.find((j) => j.id === app.jobId) : undefined;
    suggestions[l.applicationId] = suggestCompBandFromScore(l.weightedScore, job?.salaryMin || 1500000, job?.salaryMax || 3200000);
  }
  res.json({ links, suggestions });
});

app.get('/api/hr/onboarding/checklists', requireAuth, requirePortal('hr', 'admin'), (_req, res) => {
  const records = repo.offers.map((o) => ({
    offerId: o.id,
    applicationId: o.applicationId,
    candidateId: o.candidateId,
    candidateName: o.candidateName,
    jobTitle: o.jobTitle,
    department: o.department,
    location: o.location,
    joiningDate: o.joiningDate,
    status: o.status,
    signedAt: o.signedAt,
    benchEmployeeId: o.benchEmployeeId,
    benchEmployeeCode: o.benchEmployeeCode,
    transitionedToBenchAt: o.transitionedToBenchAt,
    checklist: o.onboardingChecklist,
    progress: computeOnboardingProgress(o.onboardingChecklist),
  }));
  res.json({ records });
});

app.patch('/api/hr/offers/:id/onboarding', requireAuth, requirePortal('hr', 'admin'), requirePermission('offers:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const offer = repo.offers.find((o) => o.id === req.params.id);
  if (!offer) {
    res.status(404).json({ error: 'Offer not found.' });
    return;
  }
  const schema = z.object({
    taskId: z.string().optional(),
    completed: z.boolean().optional(),
    newTask: z
      .object({
        item: z.string().trim().min(3).max(160),
        owner: z.enum(['hr', 'candidate', 'it']).default('hr'),
        dueDate: z.string().optional(),
      })
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid onboarding checklist update.' });
    return;
  }
  const now = new Date().toISOString();
  if (parsed.data.taskId && typeof parsed.data.completed === 'boolean') {
    const task = offer.onboardingChecklist.find((t) => t.id === parsed.data.taskId);
    if (!task) {
      res.status(404).json({ error: 'Checklist task not found.' });
      return;
    }
    task.completed = parsed.data.completed;
    task.completedAt = parsed.data.completed ? now : undefined;
    task.completedBy = parsed.data.completed ? authed.user.name : undefined;
  }
  if (parsed.data.newTask) {
    offer.onboardingChecklist.push({
      id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      item: parsed.data.newTask.item,
      owner: parsed.data.newTask.owner,
      dueDate: parsed.data.newTask.dueDate,
      completed: false,
    });
  }
  const progress = computeOnboardingProgress(offer.onboardingChecklist);
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'offer.onboarding.updated',
    'Offer',
    offer.id,
    `Updated onboarding checklist for ${offer.candidateName} (${progress.completed}/${progress.total})`
  );
  res.json({ offer, progress });
});

app.post('/api/hr/offers/:id/transition-to-bench', requireAuth, requirePortal('hr', 'admin'), requirePermission('offers:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const offer = repo.offers.find((o) => o.id === req.params.id);
  if (!offer) {
    res.status(404).json({ error: 'Offer not found.' });
    return;
  }
  if (offer.benchEmployeeId) {
    res.status(409).json({ error: `Already transitioned to bench (${offer.benchEmployeeCode || offer.benchEmployeeId}).` });
    return;
  }
  const override = Boolean(req.body?.overrideIncomplete);
  const progress = computeOnboardingProgress(offer.onboardingChecklist);
  if (!progress.readyForBench && !override) {
    res.status(400).json({ error: `Complete all onboarding checklist tasks (${progress.completed}/${progress.total}) before transitioning to bench.` });
    return;
  }
  const candidate = repo.candidates.find((c) => c.id === offer.candidateId);
  const nowIso = new Date().toISOString();
  const nextEmpNum = 1300 + repo.benchEmployees.length;
  const newEmpId = `emp_onb_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
  const newEmpCode = `NISI-E-${nextEmpNum}`;

  const newEmployee: BenchEmployee = {
    id: newEmpId,
    organisationId: repo.organisation.id,
    employeeCode: newEmpCode,
    name: offer.candidateName,
    email: candidate?.email?.replace(/@ext-mail\.in$/i, '@nakshatara.ai') || `${offer.candidateName.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@nakshatara.ai`,
    title: offer.jobTitle,
    department: offer.department,
    location: offer.location || candidate?.location || 'Bengaluru',
    workMode: 'Hybrid',
    totalExperienceYears: candidate?.totalExperienceYears || 3,
    primarySkills: (candidate?.skills || ['Fullstack']).slice(0, 6),
    secondarySkills: (candidate?.skills || []).slice(6),
    certifications: candidate?.certifications || [],
    benchStatus: 'available',
    allocationPercent: 0,
    benchSince: offer.joiningDate || nowIso.slice(0, 10),
    costRateMonthly: Math.round(offer.annualCompensation / 12),
    currency: offer.currency || 'INR',
    lastProjectName: `Post-Hire Onboarding (${offer.id})`,
    notes: `Transitioned from signed offer ${offer.id} by ${authed.user.name}.`,
    updatedAt: nowIso,
  };
  repo.benchEmployees.unshift(newEmployee);
  offer.benchEmployeeId = newEmpId;
  offer.benchEmployeeCode = newEmpCode;
  offer.transitionedToBenchAt = nowIso;

  const appRec = repo.applications.find((a) => a.id === offer.applicationId);
  if (appRec) {
    appRec.stage = 'hired';
    appRec.updatedAt = nowIso;
  }

  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'offer.transitioned_to_bench',
    'BenchEmployee',
    newEmpId,
    `Transitioned ${offer.candidateName} from post-hire onboarding to active bench (${newEmpCode})`
  );
  res.status(201).json({ offer, employee: newEmployee, progress });
});

app.patch('/api/candidate/offers/:id/onboarding', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const offer = repo.offers.find((o) => o.id === req.params.id && o.candidateId === cand.id);
  if (!offer) {
    res.status(404).json({ error: 'Offer not found.' });
    return;
  }
  const schema = z.object({ taskId: z.string().min(1), completed: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task update.' });
    return;
  }
  const task = offer.onboardingChecklist.find((t) => t.id === parsed.data.taskId);
  if (!task) {
    res.status(404).json({ error: 'Onboarding task not found.' });
    return;
  }
  if (task.owner && task.owner !== 'candidate') {
    res.status(403).json({ error: 'This onboarding task is owned by HR or IT.' });
    return;
  }
  task.completed = parsed.data.completed;
  task.completedAt = parsed.data.completed ? new Date().toISOString() : undefined;
  task.completedBy = parsed.data.completed ? cand.name : undefined;
  res.json({ offer, progress: computeOnboardingProgress(offer.onboardingChecklist) });
});

// Stage SLA Alerts & Follow-Up Nudges
app.get('/api/hr/sla-alerts', requireAuth, requirePortal('hr', 'admin'), (req, res) => {
  const overrideDays = req.query.defaultDays ? Number(req.query.defaultDays) : undefined;
  const custom =
    overrideDays && Number.isFinite(overrideDays) && overrideDays >= 1 && overrideDays <= 60
      ? Object.fromEntries(Object.keys(DEFAULT_STAGE_SLA_DAYS).map((k) => [k, overrideDays]))
      : undefined;
  const alerts = evaluateStageSlaAlerts(repo.applications, repo.candidates, custom);
  res.json({
    alerts,
    overdueCount: alerts.filter((a) => a.severity === 'overdue').length,
    warningCount: alerts.filter((a) => a.severity === 'warning').length,
    thresholds: { ...DEFAULT_STAGE_SLA_DAYS, ...(custom || {}) },
  });
});

app.post('/api/hr/sla-alerts/:applicationId/nudge', requireAuth, requirePortal('hr', 'admin'), requirePermission('communications:send'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    message: z.string().min(8).max(800),
    channel: z.enum(['candidate', 'internal']).optional().default('candidate'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid follow-up message.' });
    return;
  }
  const appRecord = repo.applications.find((a) => a.id === req.params.applicationId);
  if (!appRecord) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  const cand = repo.candidates.find((c) => c.id === appRecord.candidateId);
  const nowIso = new Date().toISOString();

  appRecord.internalNotes.unshift({
    id: `n_sla_${Date.now()}`,
    authorName: authed.user.name,
    text: `[SLA Nudge · ${parsed.data.channel.toUpperCase()}] ${parsed.data.message.trim()}`,
    createdAt: nowIso,
  });
  if (parsed.data.channel === 'candidate' && cand?.userId) {
    addNotification(
      cand.userId,
      'candidate',
      'application',
      `Status update: ${appRecord.jobTitle}`,
      parsed.data.message.trim()
    );
  }
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'application.sla_nudge.sent',
    'Application',
    appRecord.id,
    `Sent ${parsed.data.channel} SLA follow-up nudge for ${appRecord.candidateName}`
  );
  res.json({ ok: true, applicationId: appRecord.id, sentAt: nowIso });
});

// Bulk CSV Candidate Import with Duplicate Detection & Merge
app.post('/api/hr/candidates/import-csv', requireAuth, requirePortal('hr', 'admin'), requirePermission('candidates:source'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    csvText: z.string().min(10).max(524288),
    mode: z.enum(['preview', 'commit']).default('preview'),
    duplicateStrategy: z.enum(['skip', 'merge']).default('merge'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide valid CSV text (under 512 KB).' });
    return;
  }
  const rows = parseCandidatesCsv(parsed.data.csvText, repo.candidates, 250);
  if (rows.length === 0) {
    res.status(400).json({ error: 'CSV must include a header row (e.g., name,email,skills) and at least one data row.' });
    return;
  }

  let createdCount = 0;
  let mergedCount = 0;
  let skippedCount = 0;

  if (parsed.data.mode === 'commit') {
    for (const row of rows) {
      if (row.status === 'invalid') {
        skippedCount += 1;
        continue;
      }
      if (row.status === 'duplicate') {
        if (parsed.data.duplicateStrategy === 'merge' && row.existingCandidateId) {
          const existing = repo.candidates.find((c) => c.id === row.existingCandidateId);
          if (existing) {
            mergeCandidateRecord(existing, row, authed.user.name);
            mergedCount += 1;
            continue;
          }
        }
        skippedCount += 1;
        continue;
      }
      const newCand: Candidate = {
        id: `cand_csv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: row.name,
        email: row.email,
        phone: row.phone,
        location: row.location,
        headline: row.headline,
        source: normalizeCandidateSource(row.source),
        totalExperienceYears: row.totalExperienceYears,
        educationLevel: row.educationLevel,
        skills: row.skills,
        education: [],
        experience: [],
        projects: [],
        certifications: [],
        resumeIds: [],
        savedJobIds: [],
        consent: {
          dataProcessing: true,
          aiAssistedReview: true,
          talentPoolRetention: true,
          updatedAt: new Date().toISOString(),
        },
        internalHrNotes: [
          `[${authed.user.name}] Imported via Bulk CSV (source: ${row.source}) on ${new Date().toISOString().slice(0, 10)}.`,
        ],
        createdAt: new Date().toISOString(),
      };
      repo.candidates.unshift(newCand);
      createdCount += 1;
    }

    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'candidate.bulk_csv.imported',
      'Candidate',
      'batch',
      `Bulk CSV import: ${createdCount} created, ${mergedCount} merged, ${skippedCount} skipped`
    );
  }

  res.status(parsed.data.mode === 'commit' ? 201 : 200).json({
    mode: parsed.data.mode,
    duplicateStrategy: parsed.data.duplicateStrategy,
    totalRows: rows.length,
    newCount: rows.filter((r) => r.status === 'new').length,
    duplicateCount: rows.filter((r) => r.status === 'duplicate').length,
    invalidCount: rows.filter((r) => r.status === 'invalid').length,
    createdCount,
    mergedCount,
    skippedCount,
    rows,
  });
});

// Executive Weekly Funnel Digest PDF & CSV
app.get('/api/hr/reports/executive-digest.pdf', requireAuth, requirePortal('hr', 'admin'), requirePermission('reports:export'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  try {
    const slaAlerts = evaluateStageSlaAlerts(repo.applications, repo.candidates);
    const pdf = await buildExecutiveDigestPdfBuffer({
      organisationName: repo.organisation.name,
      generatedBy: authed.user.name,
      jobs: repo.jobs,
      candidates: repo.candidates,
      applications: repo.applications,
      interviews: repo.interviews,
      offers: repo.offers,
      slaAlerts,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="nakshatara-executive-weekly-digest.pdf"');
    res.send(pdf);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'Failed to generate executive digest PDF.' });
  }
});

app.get('/api/hr/reports/executive-digest.csv', requireAuth, requirePortal('hr', 'admin'), requirePermission('reports:export'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const slaAlerts = evaluateStageSlaAlerts(repo.applications, repo.candidates);
  const csv = buildExecutiveDigestCsv({
    organisationName: repo.organisation.name,
    generatedBy: authed.user.name,
    jobs: repo.jobs,
    candidates: repo.candidates,
    applications: repo.applications,
    interviews: repo.interviews,
    offers: repo.offers,
    slaAlerts,
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nakshatara-executive-weekly-digest.csv"');
  res.send(csv);
});

app.get('/api/hr/assessments', requireAuth, requirePortal('hr'), (_req, res) => {
  res.json({ assessments: repo.assessments, applications: repo.applications });
});

app.post('/api/hr/assessments', requireAuth, requirePortal('hr'), requirePermission('assessments:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    applicationId: z.string(),
    title: z.string().min(3),
    type: z.enum(['Coding Challenge', 'Case Study', 'SQL & Data Task', 'System Architecture']),
    dueDate: z.string().min(6),
    durationMinutes: z.number().int().min(15).max(240).default(60),
    instructions: z.string().min(10),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid assessment fields.' });
    return;
  }
  const application = repo.applications.find((a) => a.id === parsed.data.applicationId);
  if (!application) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  const asm = {
    id: `asm_${Date.now()}`,
    applicationId: application.id,
    jobId: application.jobId,
    jobTitle: application.jobTitle,
    candidateId: application.candidateId,
    candidateName: application.candidateName,
    title: parsed.data.title,
    type: parsed.data.type,
    dueDate: parsed.data.dueDate,
    durationMinutes: parsed.data.durationMinutes,
    status: 'assigned' as const,
    scoreReleasedToCandidate: false,
    instructions: parsed.data.instructions,
  };
  repo.assessments.unshift(asm);
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'assessment.assigned', 'Assessment', asm.id, `Assigned ${asm.title} to ${asm.candidateName}`);
  res.status(201).json({ assessment: asm });
});

app.get('/api/hr/offers', requireAuth, requirePortal('hr'), (_req, res) => {
  res.json({ offers: repo.offers, approvals: repo.approvals, applications: repo.applications });
});

app.post('/api/hr/offers', requireAuth, requirePortal('hr'), requirePermission('offers:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    applicationId: z.string().min(1),
    annualCompensation: z.number().min(300000).max(50000000),
    bonusPercent: z.number().min(0).max(50).default(10),
    equityGrant: z.string().max(120).optional(),
    joiningDate: z.string().min(6),
    location: z.string().min(2).max(80),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid offer parameters.' });
    return;
  }
  const application = repo.applications.find((a) => a.id === parsed.data.applicationId);
  if (!application) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  const offer = {
    id: `off_${Date.now()}`,
    applicationId: application.id,
    jobId: application.jobId,
    jobTitle: application.jobTitle,
    department: application.department,
    candidateId: application.candidateId,
    candidateName: application.candidateName,
    annualCompensation: parsed.data.annualCompensation,
    currency: 'INR',
    bonusPercent: parsed.data.bonusPercent,
    equityGrant: parsed.data.equityGrant?.trim() || undefined,
    joiningDate: parsed.data.joiningDate,
    location: parsed.data.location,
    status: 'pending_approval' as const,
    onboardingChecklist: [
      { id: `chk_${Date.now()}_1`, item: 'Signed offer acceptance uploaded', owner: 'candidate' as const, completed: false },
      { id: `chk_${Date.now()}_2`, item: 'Submit government ID & bank details for payroll', owner: 'candidate' as const, completed: false },
      { id: `chk_${Date.now()}_3`, item: 'Background verification initiated', owner: 'hr' as const, completed: false },
      { id: `chk_${Date.now()}_4`, item: 'Laptop & workspace credentials provisioned', owner: 'it' as const, completed: false },
      { id: `chk_${Date.now()}_5`, item: 'Day-1 orientation & bench buddy invite scheduled', owner: 'hr' as const, completed: false },
    ],
    createdAt: new Date().toISOString(),
  };
  repo.offers.unshift(offer);
  repo.approvals.unshift({
    id: `apr_${Date.now()}`,
    type: 'offer_release',
    entityId: offer.id,
    title: `Offer Approval: ${offer.candidateName} — ${offer.jobTitle}`,
    requestedByName: authed.user.name,
    requestedByRole: authed.user.title,
    status: 'pending',
    summary: `₹${offer.annualCompensation.toLocaleString('en-IN')} + ${offer.bonusPercent}% bonus (${offer.location}), joining ${offer.joiningDate}.`,
    createdAt: new Date().toISOString(),
  });
  const prev = application.stage;
  if (prev !== 'offer' && prev !== 'hired') {
    application.stage = 'approval';
    application.updatedAt = new Date().toISOString();
    application.stageHistory.push({
      from: prev,
      to: 'approval',
      actorName: authed.user.name,
      actorRole: authed.user.title,
      reason: `Offer draft created (₹${offer.annualCompensation.toLocaleString('en-IN')}) pending approval`,
      timestamp: new Date().toISOString(),
    });
  }
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'hr' },
    'offer.created',
    'Offer',
    offer.id,
    `Created offer draft for ${offer.candidateName} (₹${offer.annualCompensation.toLocaleString('en-IN')})`
  );
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'offer', id: offer.id });
  realtimeHub.recordActivity({
    type: 'offer_created',
    actorName: authed.user.name,
    actorPortal: 'hr',
    summary: `Drafted offer for ${offer.candidateName} (${offer.jobTitle})`,
    entityId: offer.id,
  });
  res.status(201).json({ offer });
});

app.post('/api/hr/offers/draft-letter', requireAuth, requirePortal('hr'), requirePermission('offers:manage'), async (req, res) => {
  const schema = z.object({
    candidateName: z.string().min(2),
    jobTitle: z.string().min(2),
    department: z.string().min(2),
    location: z.string().min(2),
    annualCompensation: z.number().min(100000),
    bonusPercent: z.number().min(0).max(50),
    equityGrant: z.string().optional(),
    joiningDate: z.string().min(6),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid offer fields before generating a draft.' });
    return;
  }
  try {
    const letter = await generateOfferLetterDraft(parsed.data);
    res.json({ letter, source: 'gemini' });
  } catch {
    const bonusAmt = Math.round((parsed.data.annualCompensation * parsed.data.bonusPercent) / 100);
    const fallback = [
      `NAKSHATRA IT SOLUTIONS INDIA PVT. LTD. (NISI)`,
      `Date: ${new Date().toLocaleDateString('en-IN')}`,
      ``,
      `Dear ${parsed.data.candidateName},`,
      ``,
      `We are delighted to extend this formal offer of employment for the position of ${parsed.data.jobTitle} within our ${parsed.data.department} team, based in ${parsed.data.location}.`,
      ``,
      `COMPENSATION SUMMARY`,
      `• Annual Fixed Compensation: ₹${parsed.data.annualCompensation.toLocaleString('en-IN')} INR`,
      `• Annual Performance Bonus Target: ${parsed.data.bonusPercent}% (₹${bonusAmt.toLocaleString('en-IN')} INR)`,
      parsed.data.equityGrant ? `• Equity / Stock Option Grant: ${parsed.data.equityGrant}` : null,
      `• Proposed Joining Date: ${parsed.data.joiningDate}`,
      ``,
      `ROLE & EXPECTATIONS`,
      `In this role you will collaborate across engineering, product, and leadership to deliver high-reliability enterprise outcomes while upholding NISI's standards of security, fairness, and craftsmanship.`,
      ``,
      `NEXT STEPS`,
      `Please confirm acceptance of this offer within seven (7) business days. Upon acceptance, our People Operations team will initiate onboarding, background verification, and equipment provisioning.`,
      ``,
      `Warm regards,`,
      `People & Talent Acquisition`,
      `Nakshatra IT Solutions India Pvt. Ltd.`,
    ]
      .filter((line) => line !== null)
      .join('\n');
    res.json({ letter: fallback, source: 'template' });
  }
});

app.post('/api/hr/offers/:id/release', requireAuth, requirePortal('hr'), requirePermission('offers:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const offer = repo.offers.find((o) => o.id === req.params.id);
  if (!offer) {
    res.status(404).json({ error: 'Offer not found.' });
    return;
  }
  const letterText = typeof req.body?.letterText === 'string' ? req.body.letterText.trim().slice(0, 15000) : '';
  if (letterText) {
    offer.letterText = letterText;
  }
  offer.status = 'released';
  offer.approvedByName = authed.user.name;
  const linkedApproval = repo.approvals.find((a) => a.entityId === offer.id && a.status === 'pending');
  if (linkedApproval) {
    linkedApproval.status = 'approved';
    linkedApproval.decidedAt = new Date().toISOString();
  }
  const cand = repo.candidates.find((c) => c.id === offer.candidateId);
  const candUser = cand
    ? repo.users.find((u) => u.portal === 'candidate' && u.email.toLowerCase() === cand.email.toLowerCase())
    : undefined;
  if (candUser) {
    addNotification(
      candUser.id,
      'candidate',
      'offer',
      `Formal Offer Released: ${offer.jobTitle}`,
      `Congratulations! Your employment offer for ${offer.jobTitle} (${offer.location}) is ready to review, download as PDF, and e-sign.`
    );
  }
  realtimeHub.broadcastToPortal('candidate', 'pipeline:updated', { entity: 'offer', id: offer.id });
  realtimeHub.recordActivity({
    type: 'offer_created',
    actorName: authed.user.name,
    actorPortal: 'hr',
    summary: `Released offer letter for ${offer.candidateName} (${offer.jobTitle})`,
    entityId: offer.id,
  });
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'offer.released', 'Offer', offer.id, `Released offer for ${offer.candidateName}`);
  res.json({ offer });
});

app.get('/api/hr/offers/:id/pdf', requireAuth, requirePortal('hr', 'admin'), requirePermission('offers:manage'), async (req, res) => {
  const offer = repo.offers.find((o) => o.id === req.params.id);
  if (!offer) {
    res.status(404).json({ error: 'Offer not found.' });
    return;
  }
  try {
    const pdfBuffer = await generateOfferLetterPdf(offer);
    const filename = buildSafeOfferPdfFilename(offer);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: `Failed to generate offer letter PDF: ${(err as Error).message}` });
  }
});

app.get('/api/candidate/offers/:id/pdf', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const offer = repo.offers.find(
    (o) => o.id === req.params.id && o.candidateId === cand.id && ['released', 'accepted', 'declined'].includes(o.status)
  );
  if (!offer) {
    res.status(404).json({ error: 'Offer not found or not yet released.' });
    return;
  }
  try {
    const pdfBuffer = await generateOfferLetterPdf(offer);
    const filename = buildSafeOfferPdfFilename(offer);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: `Failed to generate offer letter PDF: ${(err as Error).message}` });
  }
});

app.post('/api/candidate/offers/:id/sign', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const offer = repo.offers.find((o) => o.id === req.params.id && o.candidateId === cand.id);
  if (!offer) {
    res.status(404).json({ error: 'Offer not found.' });
    return;
  }
  if (offer.status !== 'released') {
    res.status(400).json({ error: `Only released offers can be signed (current status: ${offer.status}).` });
    return;
  }
  const schema = z.object({
    signedByName: z.string().min(2).max(120),
    accepted: z.literal(true),
    signatureDataUrl: z
      .string()
      .max(360_000)
      .refine((v) => v.startsWith('data:image/png;base64,'), 'Signature image must be a PNG data URL.')
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter your full legal name and confirm acceptance to e-sign.' });
    return;
  }
  const signedAt = new Date().toISOString();
  const signedByName = parsed.data.signedByName.trim();
  const hashPayload = [
    offer.id,
    offer.candidateId,
    signedByName,
    offer.annualCompensation,
    offer.bonusPercent,
    offer.joiningDate,
    signedAt,
    parsed.data.signatureDataUrl ? crypto.createHash('sha256').update(parsed.data.signatureDataUrl).digest('hex') : 'typed-signature',
  ].join('|');
  const signatureHash = crypto.createHash('sha256').update(hashPayload).digest('hex');

  offer.status = 'accepted';
  offer.signedByName = signedByName;
  offer.signedAt = signedAt;
  offer.signatureDataUrl = parsed.data.signatureDataUrl;
  offer.signatureHash = signatureHash;
  if (offer.onboardingChecklist.length > 0) {
    offer.onboardingChecklist[0].completed = true;
  }

  const application = repo.applications.find((a) => a.id === offer.applicationId);
  if (application && application.stage !== 'hired') {
    const prev = application.stage;
    application.stage = 'hired';
    application.updatedAt = signedAt;
    application.stageHistory.push({
      from: prev,
      to: 'hired',
      actorName: signedByName,
      actorRole: 'Candidate',
      reason: `Offer e-signed by ${signedByName} (SHA-256 ${signatureHash.slice(0, 12)})`,
      timestamp: signedAt,
    });
  }

  repo.users
    .filter((u) => (u.portal === 'hr' || u.portal === 'admin') && u.status === 'active')
    .forEach((u) => {
      addNotification(
        u.id,
        u.portal,
        'offer',
        `Offer Accepted & E-Signed: ${offer.candidateName}`,
        `${signedByName} electronically signed the offer for ${offer.jobTitle} (hash ${signatureHash.slice(0, 12)}). Onboarding initiated.`
      );
    });
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'offer', id: offer.id });
  realtimeHub.broadcastToPortal('admin', 'pipeline:updated', { entity: 'offer', id: offer.id });
  realtimeHub.recordActivity({
    type: 'offer_created',
    actorName: signedByName,
    actorPortal: 'candidate',
    summary: `E-signed and accepted offer for ${offer.jobTitle}`,
    entityId: offer.id,
  });
  addAudit(
    { id: authed.user.id, name: signedByName, portal: 'candidate' },
    'offer.signed',
    'Offer',
    offer.id,
    `Candidate e-signed offer (${signatureHash.slice(0, 16)})`
  );
  res.json({ offer });
});

app.post('/api/candidate/offers/:id/decline', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const offer = repo.offers.find((o) => o.id === req.params.id && o.candidateId === cand.id);
  if (!offer) {
    res.status(404).json({ error: 'Offer not found.' });
    return;
  }
  if (offer.status !== 'released') {
    res.status(400).json({ error: 'Only released offers can be declined.' });
    return;
  }
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 800) : '';
  const declinedAt = new Date().toISOString();
  offer.status = 'declined';
  offer.declinedAt = declinedAt;
  offer.declinedReason = reason || undefined;

  repo.users
    .filter((u) => (u.portal === 'hr' || u.portal === 'admin') && u.status === 'active')
    .forEach((u) => {
      addNotification(
        u.id,
        u.portal,
        'offer',
        `Offer Declined: ${offer.candidateName}`,
        `${offer.candidateName} declined the offer for ${offer.jobTitle}.${reason ? ` Reason: ${reason}` : ''}`
      );
    });
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'offer', id: offer.id });
  realtimeHub.broadcastToPortal('admin', 'pipeline:updated', { entity: 'offer', id: offer.id });
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'candidate' },
    'offer.declined',
    'Offer',
    offer.id,
    `Candidate declined offer${reason ? `: ${reason}` : ''}`
  );
  res.json({ offer });
});

app.patch('/api/hr/approvals/:id', requireAuth, requirePortal('hr'), requirePermission('offers:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const appr = repo.approvals.find((a) => a.id === req.params.id);
  if (!appr) {
    res.status(404).json({ error: 'Approval item not found.' });
    return;
  }
  const decision = z.enum(['approved', 'rejected']).safeParse(req.body?.status);
  if (!decision.success) {
    res.status(400).json({ error: 'Invalid decision.' });
    return;
  }
  appr.status = decision.data;
  appr.decidedAt = new Date().toISOString();
  appr.decisionNote = String(req.body?.note || '');
  if (appr.type === 'job_publish' && decision.data === 'approved') {
    const job = repo.jobs.find((j) => j.id === appr.entityId);
    if (job) job.status = 'active';
  }
  if (appr.type === 'offer_release' && decision.data === 'approved') {
    const offer = repo.offers.find((o) => o.id === appr.entityId);
    if (offer) {
      offer.status = 'released';
      offer.approvedByName = authed.user.name;
    }
  }
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, `approval.${decision.data}`, 'Approval', appr.id, appr.title);
  res.json({ approval: appr });
});

app.get('/api/hr/agents', requireAuth, requirePortal('hr'), (_req, res) => {
  res.json({ agents: repo.agents, logs: repo.agentLogs });
});

app.patch('/api/hr/agents/:id', requireAuth, requirePortal('hr'), requirePermission('agents:operate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const agent = repo.agents.find((a) => a.id === req.params.id);
  if (!agent) {
    res.status(404).json({ error: 'Agent not found.' });
    return;
  }
  if (!agent.enabledByAdmin) {
    res.status(403).json({ error: 'This agent has been disabled by Administrator policy.' });
    return;
  }
  if (typeof req.body?.activeInHr === 'boolean') {
    agent.activeInHr = req.body.activeInHr;
    agent.status = agent.activeInHr ? 'ready' : 'paused';
  }
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'agent.hr_toggle', 'Agent', agent.id, `HR set ${agent.name} active=${agent.activeInHr}`);
  res.json({ agent });
});

app.post('/api/hr/agent-logs/:id/revert', requireAuth, requirePortal('hr'), requirePermission('agents:operate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const log = repo.agentLogs.find((l) => l.id === req.params.id);
  if (!log) {
    res.status(404).json({ error: 'Log entry not found.' });
    return;
  }
  if (!log.reversible) {
    res.status(400).json({ error: 'This action is immutable and cannot be reverted.' });
    return;
  }
  log.status = 'reverted';
  log.revertedAt = new Date().toISOString();
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'agent.action.reverted', 'AgentExecutionLog', log.id, `Reverted by ${authed.user.name}`);
  res.json({ log });
});

const workflowNodeSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['trigger', 'condition', 'stage_action', 'email_dispatch', 'delay']),
  title: z.string().min(1).max(120),
  subtitle: z.string().max(180).default(''),
  x: z.number(),
  y: z.number(),
  config: z
    .object({
      stageTarget: z.string().optional(),
      scoreThreshold: z.number().min(0).max(100).optional(),
      emailSubject: z.string().max(240).optional(),
      emailTemplate: z.string().max(80).optional(),
      emailBody: z.string().max(2000).optional(),
      recipient: z.enum(['candidate', 'hiring_manager', 'hr_lead']).optional(),
      requireApproval: z.boolean().optional(),
      delayHours: z.number().min(0).max(720).optional(),
    })
    .default({}),
});

const workflowEdgeSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().max(60).optional(),
});

app.get('/api/hr/workflows', requireAuth, requirePortal('hr'), (_req, res) => {
  res.json({ workflows: repo.workflows });
});

app.post('/api/hr/workflows', requireAuth, requirePortal('hr'), requirePermission('workflows:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    name: z.string().min(3),
    description: z.string().min(3).default('Visual multi-stage automation pipeline'),
    trigger: z.string().min(2),
    condition: z.string().min(2),
    action: z.string().min(2),
    nodes: z.array(workflowNodeSchema).optional(),
    edges: z.array(workflowEdgeSchema).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Complete all workflow rule fields.' });
    return;
  }
  const wf = {
    id: `wf_${Date.now()}`,
    ...parsed.data,
    enabled: true,
    runsCount: 0,
    updatedAt: new Date().toISOString(),
  };
  repo.workflows.unshift(wf);
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'workflow.created', 'Workflow', wf.id, `Created workflow ${wf.name}`);
  res.status(201).json({ workflow: wf });
});

app.patch('/api/hr/workflows/:id', requireAuth, requirePortal('hr'), requirePermission('workflows:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const wf = repo.workflows.find((w) => w.id === req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }
  if (typeof req.body?.enabled === 'boolean') wf.enabled = req.body.enabled;
  if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 3) wf.name = req.body.name.trim();
  if (typeof req.body?.description === 'string') wf.description = req.body.description.trim();
  if (typeof req.body?.trigger === 'string') wf.trigger = req.body.trigger.trim();
  if (typeof req.body?.condition === 'string') wf.condition = req.body.condition.trim();
  if (typeof req.body?.action === 'string') wf.action = req.body.action.trim();
  if (Array.isArray(req.body?.nodes)) {
    const parsedNodes = z.array(workflowNodeSchema).safeParse(req.body.nodes);
    if (parsedNodes.success) wf.nodes = parsedNodes.data;
  }
  if (Array.isArray(req.body?.edges)) {
    const parsedEdges = z.array(workflowEdgeSchema).safeParse(req.body.edges);
    if (parsedEdges.success) wf.edges = parsedEdges.data;
  }
  wf.updatedAt = new Date().toISOString();
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'workflow.updated', 'Workflow', wf.id, `Updated workflow ${wf.name}`);
  res.json({ workflow: wf });
});

app.delete('/api/hr/workflows/:id', requireAuth, requirePortal('hr'), requirePermission('workflows:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const idx = repo.workflows.findIndex((w) => w.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }
  const [removed] = repo.workflows.splice(idx, 1);
  addAudit({ id: authed.user.id, name: authed.user.name, portal: 'hr' }, 'workflow.deleted', 'Workflow', removed.id, `Deleted workflow ${removed.name}`);
  res.json({ ok: true, id: removed.id });
});

app.post('/api/hr/workflows/:id/simulate', requireAuth, requirePortal('hr'), requirePermission('workflows:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const wf = repo.workflows.find((w) => w.id === req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }
  const appId = String(req.body?.applicationId || '');
  const dispatchEmails = Boolean(req.body?.dispatchEmails);
  const application =
    repo.applications.find((a) => a.id === appId) || repo.applications[0];
  if (!application) {
    res.status(404).json({ error: 'No applications available to simulate this workflow.' });
    return;
  }
  const candidate = repo.candidates.find((c) => c.id === application.candidateId);
  const matchScore = application.matching?.matchPercentage ?? 0;
  const candidateEmail = candidate?.email || application.candidateEmail || 'candidate@nakshatara.ai';

  const interpolate = (tpl: string) =>
    tpl
      .replace(/\{\{candidateName\}\}/g, application.candidateName)
      .replace(/\{\{jobTitle\}\}/g, application.jobTitle)
      .replace(/\{\{matchScore\}\}/g, `${matchScore}%`)
      .replace(/\{\{stage\}\}/g, application.stage.replace(/_/g, ' '));

  const nodesToRun = wf.nodes && wf.nodes.length > 0
    ? [...wf.nodes].sort((a, b) => a.x - b.x)
    : [
        { id: 'sim_t', type: 'trigger' as const, title: wf.trigger, subtitle: 'Trigger', x: 0, y: 0, config: {} },
        { id: 'sim_c', type: 'condition' as const, title: wf.condition, subtitle: 'Condition', x: 200, y: 0, config: { scoreThreshold: 70 } },
        { id: 'sim_a', type: 'email_dispatch' as const, title: wf.action, subtitle: 'Action', x: 400, y: 0, config: { emailSubject: `Update regarding ${application.jobTitle}`, recipient: 'candidate' as const } },
      ];

  const steps: {
    nodeId: string;
    title: string;
    type: string;
    status: 'passed' | 'dispatched' | 'gated' | 'skipped';
    detail: string;
    emailPreview?: { to: string; subject: string; body: string };
  }[] = [];

  let emailsDispatched = 0;
  let gateHalted = false;

  for (const node of nodesToRun) {
    if (gateHalted) {
      steps.push({ nodeId: node.id, title: node.title, type: node.type, status: 'skipped', detail: 'Skipped because upstream condition/gate did not pass.' });
      continue;
    }
    if (node.type === 'trigger') {
      steps.push({
        nodeId: node.id,
        title: node.title,
        type: node.type,
        status: 'passed',
        detail: `Matched ${application.candidateName} (${application.jobTitle}, match ${matchScore}%).`,
      });
    } else if (node.type === 'condition') {
      const threshold = node.config.scoreThreshold;
      if (typeof threshold === 'number' && matchScore < threshold) {
        gateHalted = true;
        steps.push({
          nodeId: node.id,
          title: node.title,
          type: node.type,
          status: 'gated',
          detail: `Match score ${matchScore}% is below ${threshold}% gate threshold — routed for manual review.`,
        });
      } else {
        steps.push({
          nodeId: node.id,
          title: node.title,
          type: node.type,
          status: 'passed',
          detail:
            typeof threshold === 'number'
              ? `Passed ${threshold}% threshold (${matchScore}%).`
              : `Condition evaluated true for stage "${application.stage}".`,
        });
      }
    } else if (node.type === 'stage_action') {
      steps.push({
        nodeId: node.id,
        title: node.title,
        type: node.type,
        status: node.config.requireApproval ? 'gated' : 'passed',
        detail: node.config.requireApproval
          ? `Queued "${node.config.stageTarget || 'next stage'}" awaiting human HR sign-off.`
          : `Ready to move candidate to "${node.config.stageTarget || 'shortlisted'}".`,
      });
    } else if (node.type === 'delay') {
      steps.push({
        nodeId: node.id,
        title: node.title,
        type: node.type,
        status: 'passed',
        detail: `Scheduled wait window: ${node.config.delayHours ?? 24} hour(s).`,
      });
    } else if (node.type === 'email_dispatch') {
      const recipientType = node.config.recipient || 'candidate';
      const to =
        recipientType === 'candidate'
          ? candidateEmail
          : recipientType === 'hiring_manager'
            ? 'hiring.manager@nakshatara.ai'
            : 'hr@nakshatara.ai';
      const subject = interpolate(
        node.config.emailSubject || `Update on your ${application.jobTitle} application`
      );
      const body = interpolate(
        node.config.emailBody ||
          `Hello {{candidateName}}, your application for {{jobTitle}} has progressed cleanly under our automated pipeline (current stage: {{stage}}).`
      );
      if (dispatchEmails && !node.config.requireApproval) {
        repo.emailLogs.unshift({
          id: `em_${Date.now()}_${emailsDispatched}`,
          to,
          subject,
          template: node.config.emailTemplate || 'workflow_automation',
          status: 'sent',
          timestamp: new Date().toISOString(),
        });
        emailsDispatched += 1;
        steps.push({
          nodeId: node.id,
          title: node.title,
          type: node.type,
          status: 'dispatched',
          detail: `Dispatched live email to ${to} and logged in HR Communications.`,
          emailPreview: { to, subject, body },
        });
      } else {
        steps.push({
          nodeId: node.id,
          title: node.title,
          type: node.type,
          status: node.config.requireApproval ? 'gated' : 'passed',
          detail: node.config.requireApproval
            ? `Email drafted for ${to} — paused for mandatory human approval.`
            : `Dry-run email preview prepared for ${to}.`,
          emailPreview: { to, subject, body },
        });
      }
    }
  }

  wf.runsCount += 1;
  wf.lastTriggeredAt = new Date().toISOString();
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'hr' },
    'workflow.simulated',
    'Workflow',
    wf.id,
    `Ran workflow "${wf.name}" for ${application.candidateName} (${dispatchEmails ? `${emailsDispatched} email(s) sent` : 'dry run'})`
  );

  res.json({
    workflow: wf,
    candidateName: application.candidateName,
    jobTitle: application.jobTitle,
    emailsDispatched,
    steps,
  });
});

app.get('/api/hr/communications', requireAuth, requirePortal('hr'), (_req, res) => {
  res.json({ emailLogs: repo.emailLogs, candidates: repo.candidates });
});

app.post('/api/hr/communications/send', requireAuth, requirePortal('hr'), requirePermission('communications:send'), (req, res) => {
  const schema = z.object({ to: z.string().email(), subject: z.string().min(3), template: z.string().default('custom_message') });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid recipient email and subject.' });
    return;
  }
  const entry = { id: `em_${Date.now()}`, ...parsed.data, status: 'sent' as const, timestamp: new Date().toISOString() };
  repo.emailLogs.unshift(entry);
  res.status(201).json({ emailLog: entry });
});

app.get('/api/hr/team', requireAuth, requirePortal('hr'), (_req, res) => {
  const team = repo.users.filter((u) => u.portal === 'hr').map(toPublicUser);
  res.json({ team, approvalPolicy: repo.organisation.approvalPolicy });
});

app.get('/api/hr/reports/export', requireAuth, requirePortal('hr'), requirePermission('reports:export'), (_req, res) => {
  const header = ['Application ID', 'Candidate', 'Job Title', 'Department', 'Source', 'Stage', 'Match %', 'Eligibility', 'Updated At'].join(',');
  const rows = repo.applications.map((a) =>
    [
      csvSafeCell(a.id),
      csvSafeCell(a.candidateName),
      csvSafeCell(a.jobTitle),
      csvSafeCell(a.department),
      csvSafeCell(a.source),
      csvSafeCell(a.stage),
      csvSafeCell(a.matching?.matchPercentage ?? 'N/A'),
      csvSafeCell(a.matching?.eligibilityStatus ?? 'N/A'),
      csvSafeCell(a.updatedAt),
    ].join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nakshatara-pipeline-report.csv"');
  res.send([header, ...rows].join('\n'));
});

// ---------------------------------------------------------------------------
// CANDIDATE PORTAL API (/api/candidate/*) — STRICT self-only data boundary
// ---------------------------------------------------------------------------
function getCandidateForUser(user: PublicUser): Candidate {
  let cand = repo.candidates.find((c) => c.userId === user.id || c.email.toLowerCase() === user.email.toLowerCase());
  if (!cand) {
    cand = {
      id: `cand_${Date.now()}`,
      userId: user.id,
      name: user.name,
      email: user.email,
      phone: '',
      location: 'India',
      headline: 'Candidate Profile',
      source: 'Career Portal',
      totalExperienceYears: 0,
      educationLevel: '',
      skills: [],
      education: [],
      experience: [],
      projects: [],
      certifications: [],
      resumeIds: [],
      savedJobIds: [],
      consent: { dataProcessing: true, aiAssistedReview: true, talentPoolRetention: true, updatedAt: new Date().toISOString() },
      internalHrNotes: [],
      createdAt: new Date().toISOString(),
    };
    repo.candidates.push(cand);
  }
  return cand;
}

app.get('/api/candidate/dashboard', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const myApps = repo.applications
    .filter((a) => a.candidateId === cand.id)
    .map(toCandidateApplicationView);

  const myInterviews = repo.interviews
    .filter((i) => i.candidateId === cand.id)
    .map(({ feedback: _f, rating: _r, ...safe }) => safe);

  const myAssessments = repo.assessments
    .filter((a) => a.candidateId === cand.id)
    .map(({ score, scoreReleasedToCandidate, ...safe }) => ({
      ...safe,
      scoreReleasedToCandidate,
      score: scoreReleasedToCandidate ? score : undefined,
    }));

  const myNotifications = repo.notifications.filter((n) => n.userId === authed.user.id || (n.portal === 'candidate' && n.userId === 'usr_cand_1' && authed.user.id === 'usr_cand_1'));
  const openJobs = repo.jobs
    .filter((j) => j.status === 'active')
    .map((j) => ({
      id: j.id,
      code: j.code,
      title: j.title,
      department: j.department,
      location: j.location,
      workMode: j.workMode,
      employmentType: j.employmentType,
      experienceMinYears: j.experienceMinYears,
      experienceMaxYears: j.experienceMaxYears,
      requiredSkills: j.requiredSkills,
      description: j.description,
      openings: j.openings,
      deadline: j.deadline,
    }));

  // Profile completeness calculation
  const checks = [
    Boolean(cand.name),
    Boolean(cand.phone),
    Boolean(cand.headline),
    cand.skills.length > 0,
    cand.education.length > 0,
    cand.experience.length > 0,
    cand.resumeIds.length > 0,
  ];
  const profileCompleteness = Math.round((checks.filter(Boolean).length / checks.length) * 100);

  res.json({
    profile: toCandidateSelfView(cand),
    profileCompleteness,
    applications: myApps,
    interviews: myInterviews,
    assessments: myAssessments,
    offers: repo.offers.filter((o) => o.candidateId === cand.id && ['released', 'accepted', 'declined'].includes(o.status)),
    notifications: myNotifications,
    recommendedJobs: openJobs.slice(0, 4),
    openJobs,
    resumes: repo.resumes
      .filter((r) => r.candidateId === cand.id)
      .map((r) => ({ id: r.id, fileName: r.fileName, fileType: r.fileType, uploadedAt: r.uploadedAt, parsingStatus: r.parsingStatus, fileSizeBytes: r.fileSizeBytes })),
  });
});

app.patch('/api/candidate/profile', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const schema = z.object({
    name: z.string().min(2).max(120).optional(),
    phone: z.string().max(30).optional(),
    location: z.string().max(80).optional(),
    headline: z.string().max(160).optional(),
    totalExperienceYears: z.number().min(0).max(50).optional(),
    educationLevel: z.string().max(120).optional(),
    skills: z.array(z.string()).optional(),
    certifications: z.array(z.string()).optional(),
    education: z.array(z.object({ institution: z.string(), degree: z.string(), year: z.string() })).optional(),
    experience: z.array(z.object({ company: z.string(), role: z.string(), duration: z.string(), summary: z.string() })).optional(),
    projects: z.array(z.object({ name: z.string(), description: z.string(), tech: z.array(z.string()) })).optional(),
    savedJobIds: z.array(z.string()).optional(),
    consent: z
      .object({
        dataProcessing: z.boolean(),
        aiAssistedReview: z.boolean(),
        talentPoolRetention: z.boolean(),
      })
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
    return;
  }
  const { consent, ...rest } = parsed.data;
  Object.assign(cand, rest);
  if (consent) {
    cand.consent = { ...consent, updatedAt: new Date().toISOString() };
  }
  res.json({ profile: toCandidateSelfView(cand) });
});

app.post('/api/candidate/resumes', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const schema = z.object({
    fileName: z.string().min(3).max(160),
    fileType: z.enum(['pdf', 'docx', 'txt']),
    rawText: z.string().min(10).max(20000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid resume filename and content.' });
    return;
  }
  const resume: Resume = {
    id: `res_${Date.now()}`,
    candidateId: cand.id,
    fileName: parsed.data.fileName,
    fileType: parsed.data.fileType,
    fileSizeBytes: Buffer.byteLength(parsed.data.rawText, 'utf8'),
    uploadedAt: new Date().toISOString(),
    parsingStatus: 'parsed',
    rawText: parsed.data.rawText,
    extracted: {
      name: cand.name,
      email: cand.email,
      skills: cand.skills,
      experience: cand.experience,
      education: cand.education,
      certifications: cand.certifications,
      projects: cand.projects,
    },
    missingFields: [],
    parsingWarnings: [],
    evidenceLines: [],
  };
  repo.resumes.unshift(resume);
  cand.resumeIds.unshift(resume.id);
  res.status(201).json({
    resume: { id: resume.id, fileName: resume.fileName, fileType: resume.fileType, uploadedAt: resume.uploadedAt, parsingStatus: resume.parsingStatus, fileSizeBytes: resume.fileSizeBytes },
  });
});

app.post('/api/candidate/apply', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const schema = z.object({ jobId: z.string(), resumeId: z.string().optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select a valid job.' });
    return;
  }
  const job = repo.jobs.find((j) => j.id === parsed.data.jobId && j.status === 'active');
  if (!job) {
    res.status(404).json({ error: 'Active job not found.' });
    return;
  }
  if (repo.applications.some((a) => a.jobId === job.id && a.candidateId === cand.id)) {
    res.status(409).json({ error: 'You have already applied to this position.' });
    return;
  }
  const resumeId = parsed.data.resumeId || cand.resumeIds[0];
  const resume = repo.resumes.find((r) => r.id === resumeId && r.candidateId === cand.id);
  const appId = `app_${Date.now()}`;
  const matching = computeDeterministicMatch(appId, job, cand, resume);
  const application: Application = {
    id: appId,
    jobId: job.id,
    jobTitle: job.title,
    department: job.department,
    candidateId: cand.id,
    candidateName: cand.name,
    candidateEmail: cand.email,
    source: 'Career Portal',
    stage: 'new',
    resumeId: resume?.id,
    matching,
    aiScreeningSummary: matching.plainLanguageExplanation,
    aiRecommendation: matching.matchPercentage >= 75 ? 'strong_fit' : 'review',
    internalNotes: [],
    stageHistory: [{ from: 'none', to: 'new', actorName: cand.name, actorRole: 'Candidate', reason: 'Self-service application submitted', timestamp: new Date().toISOString() }],
    appliedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  repo.applications.unshift(application);
  addNotification(authed.user.id, 'candidate', 'application', `Application submitted: ${job.title}`, 'We received your application and will notify you as it progresses.');
  // Strictly return candidate-safe view (no matching score or HR notes)
  res.status(201).json({ application: toCandidateApplicationView(application) });
});

// Candidate-safe Application Stage Timeline (strips internal notes & match scores)
app.get('/api/candidate/applications/:id/timeline', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const appRecord = repo.applications.find((a) => a.id === req.params.id && a.candidateId === cand.id);
  if (!appRecord) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  const timeline = appRecord.stageHistory.map((h) => ({
    from: h.from,
    to: h.to,
    timestamp: h.timestamp,
    summary: h.to === 'rejected'
      ? 'Application closed'
      : `Moved to ${h.to.replace(/_/g, ' ')}`,
  }));
  res.json({
    applicationId: appRecord.id,
    jobTitle: appRecord.jobTitle,
    department: appRecord.department,
    currentStage: appRecord.stage,
    appliedAt: appRecord.appliedAt,
    updatedAt: appRecord.updatedAt,
    timeline,
  });
});

// Candidate Self-Service Resume Tailor & ATS Coach
app.post('/api/candidate/resume-coach', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    jobId: z.string().min(2).max(120),
    resumeText: z.string().max(40000).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select a valid job and keep resume text under 40,000 characters.' });
    return;
  }
  const cand = getCandidateForUser(authed.user);
  const job = repo.jobs.find((j) => j.id === parsed.data.jobId && j.status === 'active');
  if (!job) {
    res.status(404).json({ error: 'Open job not found.' });
    return;
  }
  const latestResume = repo.resumes.find((r) => r.candidateId === cand.id);
  const resumeText = parsed.data.resumeText.trim() || latestResume?.rawText || `${cand.headline} ${cand.skills.join(', ')}`;
  const result = scoreResumeAgainstJob({
    resumeText,
    candidateSkills: cand.skills,
    experienceYears: cand.totalExperienceYears,
    job,
  });
  res.json({ result });
});

app.post('/api/candidate/assessments/:id/submit', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const asm = repo.assessments.find((a) => a.id === req.params.id && a.candidateId === cand.id);
  if (!asm) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  asm.status = 'submitted';
  asm.submissionNote = String(req.body?.submissionNote || 'Submitted via Candidate Portal').slice(0, 1000);
  res.json({ ok: true, status: asm.status });
});

app.post('/api/candidate/assistant', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const question = String(req.body?.question || '').trim();
  if (question.length < 2) {
    res.status(400).json({ error: 'Please enter a question for the Recruitment Assistant.' });
    return;
  }

  const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
  const history = rawHistory
    .filter(
      (h: unknown): h is { role: 'user' | 'assistant'; text: string } =>
        Boolean(
          h &&
            typeof h === 'object' &&
            ((h as { role?: unknown }).role === 'user' || (h as { role?: unknown }).role === 'assistant') &&
            typeof (h as { text?: unknown }).text === 'string'
        )
    )
    .slice(-8)
    .map((h: { role: 'user' | 'assistant'; text: string }) => ({
      role: h.role,
      text: h.text.slice(0, 600),
    }));

  const safeApps = repo.applications
    .filter((a) => a.candidateId === cand.id)
    .map((a) => {
      const pub = toCandidateApplicationView(a);
      return {
        jobTitle: pub.jobTitle,
        department: pub.department,
        publicStatus: pub.publicStatusLabel,
        updatedAt: pub.updatedAt,
      };
    });

  const myInterviews = repo.interviews
    .filter((iv) => iv.candidateId === cand.id)
    .map((iv) => ({
      jobTitle: iv.jobTitle,
      round: iv.round,
      scheduledDate: iv.scheduledDate,
      scheduledTime: iv.scheduledTime,
      durationMinutes: iv.durationMinutes,
      mode: iv.mode,
      meetingLink: iv.meetingLink,
      status: iv.status,
    }));

  const myAssessments = repo.assessments
    .filter((a) => a.candidateId === cand.id)
    .map((a) => ({
      title: a.title,
      jobTitle: a.jobTitle,
      dueDate: a.dueDate,
      status: a.status,
    }));

  const releasedOffers = repo.offers
    .filter((o) => o.candidateId === cand.id && (o.status === 'released' || o.status === 'accepted'))
    .map((o) => ({
      jobTitle: o.jobTitle,
      status: o.status,
      joiningDate: o.joiningDate,
      location: o.location,
    }));

  try {
    const openJobs = repo.jobs.filter((j) => j.status === 'active');
    const result = await runCandidateCareerAssistant(question, cand, openJobs, {
      applications: safeApps,
      interviews: myInterviews,
      assessments: myAssessments,
      offers: releasedOffers,
      history,
    });
    res.json({
      ...result,
      snapshot: {
        activeApplications: safeApps.length,
        upcomingInterviews: myInterviews.filter((i) => i.status === 'scheduled' || i.status === 'confirmed').length,
        pendingAssessments: myAssessments.filter((a) => a.status !== 'submitted' && a.status !== 'evaluated').length,
        releasedOffers: releasedOffers.length,
      },
    });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Recruitment Assistant unavailable right now.' });
  }
});

// ---------------------------------------------------------------------------
// AI AGENT-DRIVEN MOCK INTERVIEW ROOM (Candidate self-only + HR shared view)
// ---------------------------------------------------------------------------
app.get('/api/hr/mock-interview-reports', requireAuth, requirePortal('hr'), (_req, res) => {
  const reports = repo.mockInterviews
    .filter((s) => s.sharedWithHr && s.status === 'completed' && s.report)
    .sort((a, b) => (b.completedAt || b.startedAt).localeCompare(a.completedAt || a.startedAt));
  res.json({ reports });
});

app.get('/api/candidate/mock-interviews', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const sessions = repo.mockInterviews
    .filter((s) => s.candidateId === cand.id)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  res.json({ sessions });
});

const startMockSchema = z.object({
  jobId: z.string().optional(),
  jobTitle: z.string().min(2).max(120).optional(),
  track: z.string().min(2).max(80).default('Technical & Behavioral'),
  difficulty: z.enum(['foundational', 'standard', 'senior']).default('standard'),
  totalQuestions: z.number().int().min(2).max(6).default(4),
  sharedWithHr: z.boolean().default(false),
});

app.post('/api/candidate/mock-interviews', requireAuth, requirePortal('candidate'), async (req, res) => {
  const parsed = startMockSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid mock interview setup options.' });
    return;
  }
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const job = parsed.data.jobId
    ? repo.jobs.find((j) => j.id === parsed.data.jobId && j.status === 'active')
    : undefined;
  const jobTitle = job?.title || parsed.data.jobTitle || 'Software Platform Engineer';
  const jobSkills = job?.requiredSkills || cand.skills.slice(0, 6);

  try {
    const first = await generateMockInterviewQuestion({
      candidate: cand,
      jobTitle,
      jobSkills,
      track: parsed.data.track,
      difficulty: parsed.data.difficulty,
      questionNumber: 1,
      totalQuestions: parsed.data.totalQuestions,
      history: [],
    });

    const session: MockInterviewSession = {
      id: `mock_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      candidateId: cand.id,
      candidateName: cand.name,
      jobId: job?.id,
      jobTitle,
      track: parsed.data.track,
      difficulty: parsed.data.difficulty,
      totalQuestions: parsed.data.totalQuestions,
      currentQuestionIndex: 1,
      status: 'in_progress',
      sharedWithHr: parsed.data.sharedWithHr,
      startedAt: new Date().toISOString(),
      turns: [
        {
          id: `mt_${Date.now()}`,
          speaker: 'agent',
          questionIndex: 1,
          focusArea: first.focusArea,
          text: first.question,
          timestamp: new Date().toISOString(),
        },
      ],
    };
    repo.mockInterviews.unshift(session);
    addAudit({ id: authed.user.id, name: authed.user.name, portal: 'candidate' }, 'mock_interview.started', 'MockInterviewSession', session.id, `Started ${session.difficulty} mock interview for ${jobTitle}`);
    res.status(201).json({ session });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Unable to start AI mock interview.' });
  }
});

app.post('/api/candidate/mock-interviews/:id/transcribe', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = repo.mockInterviews.find((s) => s.id === req.params.id && s.candidateId === cand.id);
  if (!session) {
    res.status(404).json({ error: 'Mock interview session not found.' });
    return;
  }
  const audioBase64 = String(req.body?.audioBase64 || '').trim();
  const mimeType = String(req.body?.mimeType || 'audio/webm').trim();
  if (!audioBase64 || audioBase64.length < 32) {
    res.status(400).json({ error: 'Audio clip is empty or invalid.' });
    return;
  }
  try {
    const transcript = await transcribeInterviewAudio(audioBase64, mimeType);
    res.json({ transcript });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Audio transcription failed.' });
  }
});

app.post('/api/candidate/mock-interviews/:id/speak', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = repo.mockInterviews.find((s) => s.id === req.params.id && s.candidateId === cand.id);
  if (!session) {
    res.status(404).json({ error: 'Mock interview session not found.' });
    return;
  }
  const text = String(req.body?.text || '').trim();
  if (!text) {
    res.status(400).json({ error: 'Missing text to synthesize.' });
    return;
  }
  try {
    const audio = await synthesizeInterviewerSpeech(text);
    res.json(audio);
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Voice playback unavailable.' });
  }
});

const answerMockSchema = z.object({
  transcript: z.string().min(4).max(6000),
  durationSeconds: z.number().min(1).max(600).optional(),
  audioSource: z.enum(['web_speech', 'gemini_audio', 'typed']).default('web_speech'),
});

app.post('/api/candidate/mock-interviews/:id/answer', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = repo.mockInterviews.find((s) => s.id === req.params.id && s.candidateId === cand.id);
  if (!session) {
    res.status(404).json({ error: 'Mock interview session not found.' });
    return;
  }
  if (session.status !== 'in_progress') {
    res.status(409).json({ error: 'This mock interview session is already completed.' });
    return;
  }
  const parsed = answerMockSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a spoken or written answer of at least 4 characters.' });
    return;
  }
  const lastQuestion = [...session.turns].reverse().find((t) => t.speaker === 'agent');
  try {
    const emotion = await analyzeInterviewTurnEmotion({
      question: lastQuestion?.text || 'General interview question',
      answer: parsed.data.transcript,
      durationSeconds: parsed.data.durationSeconds,
      jobTitle: session.jobTitle,
    });

    const candidateTurn = {
      id: `mt_${Date.now()}_c`,
      speaker: 'candidate' as const,
      questionIndex: session.currentQuestionIndex,
      text: parsed.data.transcript.trim(),
      durationSeconds: parsed.data.durationSeconds,
      audioSource: parsed.data.audioSource,
      emotion,
      timestamp: new Date().toISOString(),
    };
    session.turns.push(candidateTurn);

    let nextTurn = null;
    if (session.currentQuestionIndex < session.totalQuestions) {
      const nextIndex = session.currentQuestionIndex + 1;
      const job = session.jobId ? repo.jobs.find((j) => j.id === session.jobId) : undefined;
      const followUp = await generateMockInterviewQuestion({
        candidate: cand,
        jobTitle: session.jobTitle,
        jobSkills: job?.requiredSkills || cand.skills.slice(0, 6),
        track: session.track,
        difficulty: session.difficulty,
        questionNumber: nextIndex,
        totalQuestions: session.totalQuestions,
        history: session.turns.map((t) => ({ speaker: t.speaker, text: t.text })),
      });
      session.currentQuestionIndex = nextIndex;
      nextTurn = {
        id: `mt_${Date.now() + 1}_a`,
        speaker: 'agent' as const,
        questionIndex: nextIndex,
        focusArea: followUp.focusArea,
        text: followUp.question,
        timestamp: new Date().toISOString(),
      };
      session.turns.push(nextTurn);
    }

    const readyToComplete =
      session.turns.filter((t) => t.speaker === 'candidate').length >= session.totalQuestions;

    res.json({ session, emotion, nextTurn, readyToComplete });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Unable to analyze response right now.' });
  }
});

app.post('/api/candidate/mock-interviews/:id/complete', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = repo.mockInterviews.find((s) => s.id === req.params.id && s.candidateId === cand.id);
  if (!session) {
    res.status(404).json({ error: 'Mock interview session not found.' });
    return;
  }
  const candidateTurns = session.turns.filter((t) => t.speaker === 'candidate');
  if (candidateTurns.length === 0) {
    res.status(400).json({ error: 'Submit at least one answer before generating the feedback report.' });
    return;
  }
  try {
    const report = await generateRecruiterFeedbackReport(session);
    session.report = report;
    session.status = 'completed';
    session.completedAt = new Date().toISOString();
    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: 'candidate' },
      'mock_interview.completed',
      'MockInterviewSession',
      session.id,
      `Generated recruiter feedback report (readiness ${report.overallReadinessScore}/100, shared=${session.sharedWithHr})`
    );
    addNotification(
      authed.user.id,
      'candidate',
      'interview',
      `Mock interview report ready: ${session.jobTitle}`,
      `Readiness score: ${report.overallReadinessScore}/100. Review strengths, emotion insights, and growth areas.`
    );
    res.json({ session, report });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Failed to generate feedback report.' });
  }
});

app.patch('/api/candidate/mock-interviews/:id/share', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = repo.mockInterviews.find((s) => s.id === req.params.id && s.candidateId === cand.id);
  if (!session) {
    res.status(404).json({ error: 'Mock interview session not found.' });
    return;
  }
  session.sharedWithHr = Boolean(req.body?.sharedWithHr);
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'candidate' },
    'mock_interview.share_updated',
    'MockInterviewSession',
    session.id,
    `Candidate ${session.sharedWithHr ? 'shared' : 'unshared'} mock feedback report with HR`
  );
  res.json({ session });
});

// ---------------------------------------------------------------------------
// FAIRNESS & BIAS AUDIT LAB (HR + Admin Visibility) & COMPARISON BRIEF
// ---------------------------------------------------------------------------
app.get('/api/hr/fairness/audit', requireAuth, requirePortal('hr'), (_req, res) => {
  const progressedStages = new Set(['shortlisted', 'interview', 'assessment', 'approval', 'offer', 'hired']);

  // Compute source channel selection parity (Four-Fifths Rule benchmark)
  const sourceMap = new Map<string, { total: number; progressed: number; avgScoreSum: number }>();
  for (const app of repo.applications) {
    const cand = repo.candidates.find((c) => c.id === app.candidateId);
    const src = cand?.source || 'Direct Portal';
    const curr = sourceMap.get(src) || { total: 0, progressed: 0, avgScoreSum: 0 };
    curr.total += 1;
    if (progressedStages.has(app.stage)) curr.progressed += 1;
    curr.avgScoreSum += app.matching?.matchPercentage || 0;
    sourceMap.set(src, curr);
  }
  const sourceRows = Array.from(sourceMap.entries()).map(([source, v]) => ({
    source,
    total: v.total,
    progressed: v.progressed,
    selectionRate: v.total ? Math.round((v.progressed / v.total) * 100) : 0,
    avgMatchScore: v.total ? Math.round(v.avgScoreSum / v.total) : 0,
  }));
  const maxRate = Math.max(1, ...sourceRows.map((r) => r.selectionRate));
  const sourceParity = sourceRows.map((r) => {
    const impactRatio = Number((r.selectionRate / maxRate).toFixed(2));
    return {
      ...r,
      impactRatio,
      status: r.total < 2 ? 'insufficient_sample' : impactRatio >= 0.8 ? 'pass' : 'watch',
    };
  });

  // Department progression parity
  const deptMap = new Map<string, { total: number; progressed: number; avgScoreSum: number }>();
  for (const app of repo.applications) {
    const curr = deptMap.get(app.department) || { total: 0, progressed: 0, avgScoreSum: 0 };
    curr.total += 1;
    if (progressedStages.has(app.stage)) curr.progressed += 1;
    curr.avgScoreSum += app.matching?.matchPercentage || 0;
    deptMap.set(app.department, curr);
  }
  const departmentParity = Array.from(deptMap.entries()).map(([department, v]) => ({
    department,
    total: v.total,
    progressed: v.progressed,
    selectionRate: v.total ? Math.round((v.progressed / v.total) * 100) : 0,
    avgMatchScore: v.total ? Math.round(v.avgScoreSum / v.total) : 0,
  }));

  // Human override drift check (shortlisted/interview with score < 60 OR rejected with score >= 80)
  const overrideFlags = repo.applications
    .filter((a) => {
      const score = a.matching?.matchPercentage || 0;
      return (progressedStages.has(a.stage) && score < 60) || (a.stage === 'rejected' && score >= 80);
    })
    .map((a) => ({
      applicationId: a.id,
      candidateName: a.candidateName,
      jobTitle: a.jobTitle,
      stage: a.stage,
      matchPercentage: a.matching?.matchPercentage || 0,
      note:
        a.stage === 'rejected'
          ? 'High deterministic score rejected — verify documented human rationale.'
          : 'Below-threshold score progressed — confirm manual exception note.',
    }));

  const healthyCount = sourceParity.filter((s) => s.status === 'pass' || s.status === 'insufficient_sample').length;
  const fairnessIndex = Math.max(
    72,
    Math.min(
      100,
      Math.round((healthyCount / Math.max(1, sourceParity.length)) * 90 + (overrideFlags.length === 0 ? 10 : 4))
    )
  );

  res.json({
    fairnessIndex,
    totalApplicationsAudited: repo.applications.length,
    excludedProtectedCharacteristics: EXCLUDED_PROTECTED_CHARACTERISTICS,
    deterministicScoringEnforced: true,
    blindScreeningAvailable: true,
    sourceParity,
    departmentParity,
    overrideFlags,
    auditedAt: new Date().toISOString(),
  });
});

app.post('/api/hr/fairness/scan-jd', requireAuth, requirePortal('hr'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim();
  const skills = Array.isArray(req.body?.skills) ? req.body.skills.map(String) : [];
  if (description.length < 20) {
    res.status(400).json({ error: 'Please provide at least 20 characters of job description text to scan.' });
    return;
  }
  try {
    const result = await scanJobDescriptionForBias({ title: title || 'Open Role', description, skills });
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'hr' },
    'fairness.jd_scanned',
    'Job',
    String(req.body?.jobId || 'custom'),
    `Inclusion score ${result.inclusionScore}/100 with ${result.flags.length} flag(s)`
  );
  res.json(result);
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'JD bias scan failed.' });
  }
});

app.post('/api/hr/candidates/compare-brief', requireAuth, requirePortal('hr'), async (req, res) => {
  const ids: string[] = Array.isArray(req.body?.applicationIds)
    ? req.body.applicationIds.map((v: unknown) => String(v)).slice(0, 3)
    : [];
  const blind = Boolean(req.body?.blind);
  if (ids.length < 2) {
    res.status(400).json({ error: 'Select at least 2 candidates to generate a panel comparison brief.' });
    return;
  }
  const digest = ids
    .map((id: string, idx: number) => {
      const app = repo.applications.find((a) => a.id === id);
      if (!app || !app.matching) return null;
      return {
        label: blind ? `Candidate #B-${String(idx + 1).padStart(2, '0')}` : app.candidateName,
        jobTitle: app.jobTitle,
        matchPercentage: app.matching.matchPercentage,
        skillsAlignment: app.matching.skillsAlignment,
        experienceAlignment: app.matching.experienceAlignment,
        educationAlignment: app.matching.educationAlignment,
        missingRequirements: app.matching.missingRequirements,
        stage: app.stage,
      };
    })
    .filter(Boolean) as {
      label: string;
      jobTitle: string;
      matchPercentage: number;
      skillsAlignment: number;
      experienceAlignment: number;
      educationAlignment: number;
      missingRequirements: string[];
      stage: string;
    }[];

  if (digest.length < 2) {
    res.status(404).json({ error: 'Matching screened applications not found.' });
    return;
  }
  try {
    const brief = await generateComparisonBrief(digest);
    res.json({ brief });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Unable to generate comparison brief.' });
  }
});

// ---------------------------------------------------------------------------
// CANDIDATE SKILL-GAP MATRIX & 30-DAY AI READINESS ROADMAP
// ---------------------------------------------------------------------------
app.post('/api/candidate/roadmap', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const jobId = String(req.body?.jobId || '');
  const job = repo.jobs.find((j) => j.id === jobId && j.status === 'active') || repo.jobs.find((j) => j.status === 'active');
  if (!job) {
    res.status(404).json({ error: 'No active job found to generate a roadmap against.' });
    return;
  }
  const candSkillsLower = new Set(cand.skills.map((s) => s.toLowerCase().trim()));
  const matchedSkills = job.requiredSkills.filter((sk) => candSkillsLower.has(sk.toLowerCase().trim()));
  const missingSkills = job.requiredSkills.filter((sk) => !candSkillsLower.has(sk.toLowerCase().trim()));
  const currentAlignmentPercent = job.requiredSkills.length
    ? Math.round((matchedSkills.length / job.requiredSkills.length) * 100)
    : 100;

  try {
    const roadmap = await generateCandidateSkillRoadmap({
      candidate: cand,
      job,
      matchedSkills,
      missingSkills,
      currentAlignmentPercent,
    });
    res.json({ roadmap, matchedSkills, missingSkills });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Unable to generate skill roadmap.' });
  }
});

// ---------------------------------------------------------------------------
// LIVE AI INTERVIEW COPILOT (HR Portal Only)
// ---------------------------------------------------------------------------
app.post('/api/hr/copilot/analyze', requireAuth, requirePortal('hr'), async (req, res) => {
  const applicationId = String(req.body?.applicationId || '');
  const recentTranscript = String(req.body?.transcript || '').trim();
  const alreadyAsked: string[] = Array.isArray(req.body?.alreadyAsked)
    ? req.body.alreadyAsked.map((v: unknown) => String(v))
    : [];

  if (recentTranscript.length < 10) {
    res.status(400).json({ error: 'Capture at least a short spoken sentence before analyzing.' });
    return;
  }

  const appRecord = repo.applications.find((a) => a.id === applicationId) || repo.applications[0];
  const job = appRecord ? repo.jobs.find((j) => j.id === appRecord.jobId) : undefined;
  const jobTitle = String(req.body?.jobTitle || appRecord?.jobTitle || 'Senior Platform Engineer');
  const jobSkills = job?.requiredSkills || [];
  const candidateName = appRecord?.candidateName || 'Candidate';

  try {
    const analysis = await analyzeLiveCopilotSegment({
      jobTitle,
      jobSkills,
      candidateName,
      recentTranscript,
      alreadyAsked,
    });
    res.json({ analysis });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Live copilot analysis failed.' });
  }
});

app.post('/api/hr/copilot/transcribe', requireAuth, requirePortal('hr'), async (req, res) => {
  const audioBase64 = String(req.body?.audioBase64 || '').trim();
  const mimeType = String(req.body?.mimeType || 'audio/webm').trim();
  if (!audioBase64 || audioBase64.length < 32) {
    res.status(400).json({ error: 'Audio clip is empty or invalid.' });
    return;
  }
  try {
    const transcript = await transcribeInterviewAudio(audioBase64, mimeType);
    res.json({ transcript });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Copilot transcription failed.' });
  }
});

app.post('/api/hr/copilot/save-note', requireAuth, requirePortal('hr'), requirePermission('interviews:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const applicationId = String(req.body?.applicationId || '');
  const summary = String(req.body?.summary || '').trim();
  if (!summary) {
    res.status(400).json({ error: 'Cannot save an empty Copilot summary.' });
    return;
  }
  const appRecord = repo.applications.find((a) => a.id === applicationId);
  if (!appRecord) {
    res.status(404).json({ error: 'Application record not found.' });
    return;
  }
  appRecord.internalNotes.unshift({
    id: `note_cop_${Date.now()}`,
    authorName: `${authed.user.name} (AI Copilot)`,
    text: summary.slice(0, 2500),
    createdAt: new Date().toISOString(),
  });
  appRecord.updatedAt = new Date().toISOString();
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'hr' },
    'copilot.notes_saved',
    'Application',
    appRecord.id,
    `Saved live AI Interview Copilot transcript & sentiment notes for ${appRecord.candidateName}`
  );
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'application', id: appRecord.id });
  realtimeHub.recordActivity({
    type: 'copilot_saved',
    actorName: authed.user.name,
    actorPortal: 'hr',
    summary: `Saved AI Interview Copilot notes for ${appRecord.candidateName}`,
    entityId: appRecord.id,
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// REAL-TIME SSE STREAM, PRESENCE, LIVE NOTIFICATIONS & DIRECT MESSAGING
// ---------------------------------------------------------------------------
const directMessages: DirectMessage[] = [
  {
    id: 'msg_seed_hr_1',
    threadId: 'thr_hr_war_room',
    senderId: 'usr_hr_1',
    senderName: 'Ananya Deshmukh',
    senderPortal: 'hr',
    senderTitle: 'Lead Talent Partner',
    body: 'Panel sync: please review Pranav Kulkarni’s latest technical evidence drawer before the 11 AM architecture round.',
    createdAt: new Date(Date.now() - 1000 * 60 * 24).toISOString(),
  },
  {
    id: 'msg_seed_dm_1',
    threadId: 'thr_cand_cand_pranav_01',
    senderId: 'usr_hr_1',
    senderName: 'Ananya Deshmukh',
    senderPortal: 'hr',
    senderTitle: 'Lead Talent Partner',
    body: 'Hi Pranav! Feel free to message us right here if you have any questions about your upcoming interview slot.',
    createdAt: new Date(Date.now() - 1000 * 60 * 48).toISOString(),
  },
];

const threadReadBy = new Map<string, Set<string>>();

function resolveSessionUser(tokenStr: string): PublicUser | null {
  const session = repo.sessions.get(tokenStr);
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() < Date.now()) {
    repo.sessions.delete(tokenStr);
    return null;
  }
  const user = repo.users.find((u) => u.id === session.userId);
  if (!user || user.status !== 'active') return null;
  return toPublicUser(user);
}

function getAuthorizedThreads(user: PublicUser): ChatThread[] {
  const result: ChatThread[] = [];
  if (user.portal === 'hr') {
    const teamMsgs = directMessages.filter((m) => m.threadId === 'thr_hr_war_room');
    const lastTeam = teamMsgs[teamMsgs.length - 1];
    result.push({
      id: 'thr_hr_war_room',
      kind: 'hr_team',
      title: '#hiring-war-room',
      subtitle: 'Internal HR & hiring panel sync (candidates cannot view)',
      unreadCount: teamMsgs.filter((m) => m.senderId !== user.id && !threadReadBy.get(m.id)?.has(user.id)).length,
      lastMessageAt: lastTeam?.createdAt,
      lastMessagePreview: lastTeam?.body,
    });
    for (const cand of repo.candidates) {
      const tid = `thr_cand_${cand.id}`;
      const msgs = directMessages.filter((m) => m.threadId === tid);
      const last = msgs[msgs.length - 1];
      const latestApp = repo.applications.find((a) => a.candidateId === cand.id);
      result.push({
        id: tid,
        kind: 'candidate_direct',
        title: cand.name,
        subtitle: latestApp ? `${latestApp.jobTitle} · ${latestApp.stage.replace('_', ' ')}` : cand.headline,
        candidateId: cand.id,
        candidateUserId: cand.userId,
        jobTitle: latestApp?.jobTitle,
        unreadCount: msgs.filter((m) => m.senderId !== user.id && !threadReadBy.get(m.id)?.has(user.id)).length,
        lastMessageAt: last?.createdAt,
        lastMessagePreview: last?.body,
      });
    }
  } else if (user.portal === 'candidate') {
    const cand = repo.candidates.find((c) => c.userId === user.id || c.email.toLowerCase() === user.email.toLowerCase());
    if (cand) {
      const tid = `thr_cand_${cand.id}`;
      const msgs = directMessages.filter((m) => m.threadId === tid);
      const last = msgs[msgs.length - 1];
      result.push({
        id: tid,
        kind: 'candidate_direct',
        title: 'Nakshatara Recruiting Team',
        subtitle: 'Direct real-time chat with HR talent partners',
        candidateId: cand.id,
        candidateUserId: cand.userId,
        unreadCount: msgs.filter((m) => m.senderId !== user.id && !threadReadBy.get(m.id)?.has(user.id)).length,
        lastMessageAt: last?.createdAt,
        lastMessagePreview: last?.body,
      });
    }
  }
  return result.sort((a, b) => {
    if (a.kind === 'hr_team' && b.kind !== 'hr_team') return -1;
    if (b.kind === 'hr_team' && a.kind !== 'hr_team') return 1;
    return (b.lastMessageAt || '').localeCompare(a.lastMessageAt || '');
  });
}

function canAccessThread(user: PublicUser, threadId: string): boolean {
  if (threadId === 'thr_hr_war_room') return user.portal === 'hr';
  if (threadId.startsWith('thr_cand_')) {
    const candId = threadId.replace('thr_cand_', '');
    if (user.portal === 'hr') return repo.candidates.some((c) => c.id === candId);
    if (user.portal === 'candidate') {
      const cand = repo.candidates.find((c) => c.id === candId);
      return Boolean(cand && (cand.userId === user.id || cand.email.toLowerCase() === user.email.toLowerCase()));
    }
  }
  return false;
}

app.get('/api/realtime/stream', (req, res) => {
  const authHeader = req.headers.authorization;
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const token = bearer || queryToken;
  const user = token ? resolveSessionUser(token) : null;
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired real-time session token.' });
    return;
  }
  const initialPath = typeof req.query.path === 'string' ? req.query.path : '/';
  const connectionId = realtimeHub.addClient(user, res, initialPath);

  req.on('close', () => {
    realtimeHub.removeClient(connectionId);
  });
});

app.post('/api/realtime/presence', requireAuth, (req, res) => {
  const connectionId = String(req.body?.connectionId || '');
  const currentPath = String(req.body?.path || '/');
  if (connectionId) {
    realtimeHub.updatePresencePath(connectionId, currentPath);
  }
  res.json({ ok: true });
});

app.get('/api/realtime/activity', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  res.json({
    activities: realtimeHub.getRecentActivities(authed.user.portal),
    presence: realtimeHub.getPresenceForPortal(authed.user.portal),
  });
});

app.get('/api/notifications', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const mine = repo.notifications
    .filter((n) => n.userId === authed.user.id || (n.portal === authed.user.portal && authed.user.portal === 'hr' && n.category === 'agent'))
    .slice(0, 30);
  res.json({
    notifications: mine,
    unreadCount: mine.filter((n) => !n.read).length,
  });
});

app.post('/api/notifications/read', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const id = typeof req.body?.id === 'string' ? req.body.id : '';
  for (const n of repo.notifications) {
    if (n.userId === authed.user.id && (!id || n.id === id)) {
      n.read = true;
    }
  }
  res.json({ ok: true });
});

app.get('/api/messages/threads', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  res.json({ threads: getAuthorizedThreads(authed.user) });
});

app.get('/api/messages/:threadId', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const threadId = req.params.threadId;
  if (!canAccessThread(authed.user, threadId)) {
    res.status(403).json({ error: 'You are not authorised to view this conversation thread.' });
    return;
  }
  const msgs = directMessages.filter((m) => m.threadId === threadId);
  for (const m of msgs) {
    let seen = threadReadBy.get(m.id);
    if (!seen) {
      seen = new Set();
      threadReadBy.set(m.id, seen);
    }
    seen.add(authed.user.id);
  }
  res.json({ messages: msgs });
});

app.post('/api/messages', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    threadId: z.string().min(3).max(120),
    body: z.string().trim().min(1).max(2000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message text cannot be empty.' });
    return;
  }
  if (!canAccessThread(authed.user, parsed.data.threadId)) {
    res.status(403).json({ error: 'Not authorised to post to this thread.' });
    return;
  }
  const msg: DirectMessage = {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    threadId: parsed.data.threadId,
    senderId: authed.user.id,
    senderName: authed.user.name,
    senderPortal: authed.user.portal,
    senderTitle: authed.user.title,
    body: parsed.data.body,
    createdAt: new Date().toISOString(),
  };
  directMessages.push(msg);
  threadReadBy.set(msg.id, new Set([authed.user.id]));

  if (msg.threadId === 'thr_hr_war_room') {
    realtimeHub.broadcastToPortal('hr', 'message:created', { message: msg });
    realtimeHub.recordActivity({
      type: 'message_sent',
      actorName: authed.user.name,
      actorPortal: 'hr',
      summary: `Posted in #hiring-war-room`,
      entityId: msg.threadId,
    });
  } else {
    const candId = msg.threadId.replace('thr_cand_', '');
    const cand = repo.candidates.find((c) => c.id === candId);
    realtimeHub.broadcastToPortal('hr', 'message:created', { message: msg });
    if (cand?.userId) {
      realtimeHub.sendToUser(cand.userId, 'message:created', { message: msg });
    }
    if (authed.user.portal === 'hr' && cand?.userId) {
      addNotification(
        cand.userId,
        'candidate',
        'application',
        `New message from ${authed.user.name}`,
        msg.body.slice(0, 110)
      );
    } else if (authed.user.portal === 'candidate') {
      const hrUsers = repo.users.filter((u) => u.portal === 'hr' && u.status === 'active');
      for (const hr of hrUsers) {
        addNotification(
          hr.id,
          'hr',
          'application',
          `New message from ${authed.user.name}`,
          msg.body.slice(0, 110)
        );
      }
      realtimeHub.recordActivity({
        type: 'message_sent',
        actorName: authed.user.name,
        actorPortal: 'candidate',
        summary: `Candidate sent a direct message to Recruiting`,
        entityId: msg.threadId,
      });
    }
  }

  res.status(201).json({ message: msg });
});

app.post('/api/messages/typing', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const threadId = String(req.body?.threadId || '');
  const isTyping = Boolean(req.body?.isTyping);
  if (!canAccessThread(authed.user, threadId)) {
    res.status(403).json({ error: 'Unauthorised' });
    return;
  }
  const payload = { threadId, userId: authed.user.id, name: authed.user.name, isTyping };
  if (threadId === 'thr_hr_war_room') {
    realtimeHub.broadcastToPortal('hr', 'typing:update', payload);
  } else {
    const candId = threadId.replace('thr_cand_', '');
    const cand = repo.candidates.find((c) => c.id === candId);
    realtimeHub.broadcastToPortal('hr', 'typing:update', payload);
    if (cand?.userId) {
      realtimeHub.sendToUser(cand.userId, 'typing:update', payload);
    }
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// AUTOMATED BULK EMAIL OUTREACH CAMPAIGNS, TRACKING PIXEL & FOLLOW-UP ENGINE
// ---------------------------------------------------------------------------
const TRANSPARENT_PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const outreachTemplates: OutreachTemplate[] = [
  {
    id: 'tpl_initial_eng',
    name: 'Engineering Talent Outreach',
    category: 'initial_outreach',
    subject: 'Exciting {{jobTitle}} opportunity at {{companyName}}',
    body: 'Hi {{candidateName}},\n\nOur recruiting team reviewed your profile and saw strong alignment ({{matchScore}}% skill match) for our {{jobTitle}} role in {{location}}.\n\nWould you be open to a quick 20-minute introductory chat this week?\n\nWarm regards,\nTalent Acquisition · {{companyName}}',
    updatedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
  },
  {
    id: 'tpl_interview_nudge',
    name: 'Interview Slot Reminder',
    category: 'interview_nudge',
    subject: 'Next steps for your {{jobTitle}} application',
    body: 'Hi {{candidateName}},\n\nJust a quick reminder that we are excited to move forward with your {{jobTitle}} application (currently at {{stage}}). Please reply with two preferred interview slots so we can lock in your panel.\n\nBest,\n{{companyName}} Recruiting',
    updatedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
  },
  {
    id: 'tpl_followup_gentle',
    name: '48h Follow-Up Nudge',
    category: 'follow_up',
    subject: 'Following up: {{jobTitle}} at {{companyName}}',
    body: 'Hi {{candidateName}},\n\nWanted to briefly bump my earlier note regarding the {{jobTitle}} opening. If timing isn’t ideal right now, let us know and we’d be happy to stay connected for future openings.\n\nBest regards,\n{{companyName}} Talent Team',
    updatedAt: new Date(Date.now() - 86400000).toISOString(),
  },
];

function renderMergeTags(
  template: string,
  vars: {
    candidateName: string;
    jobTitle: string;
    location: string;
    matchScore: string;
    stage: string;
  }
): string {
  return template
    .replace(/\{\{\s*candidateName\s*\}\}/g, vars.candidateName)
    .replace(/\{\{\s*jobTitle\s*\}\}/g, vars.jobTitle)
    .replace(/\{\{\s*location\s*\}\}/g, vars.location)
    .replace(/\{\{\s*matchScore\s*\}\}/g, vars.matchScore)
    .replace(/\{\{\s*stage\s*\}\}/g, vars.stage.replace('_', ' '))
    .replace(/\{\{\s*companyName\s*\}\}/g, 'Nakshatara IT Solutions');
}

const outreachCampaigns: OutreachCampaign[] = (() => {
  const seedApps = repo.applications.slice(0, 3);
  const now = Date.now();
  const recipients: OutreachRecipient[] = seedApps.map((app, i) => {
    const vars = {
      candidateName: app.candidateName,
      jobTitle: app.jobTitle,
      location: 'Bengaluru / Hybrid',
      matchScore: String(app.matching?.matchPercentage ?? 82),
      stage: app.stage,
    };
    const status = i === 0 ? 'replied' : i === 1 ? 'opened' : 'sent';
    return {
      candidateId: app.candidateId,
      candidateName: app.candidateName,
      email: app.candidateEmail,
      jobTitle: app.jobTitle,
      stage: app.stage,
      status,
      trackingToken: `trk_seed_${i}_${app.candidateId}`,
      renderedSubject: renderMergeTags(outreachTemplates[0].subject, vars),
      renderedBody: renderMergeTags(outreachTemplates[0].body, vars),
      sentAt: new Date(now - 1000 * 60 * 60 * 52).toISOString(),
      openedAt: i <= 1 ? new Date(now - 1000 * 60 * 60 * 30).toISOString() : undefined,
      repliedAt: i === 0 ? new Date(now - 1000 * 60 * 60 * 12).toISOString() : undefined,
      followUpCount: 0,
    };
  });
  return [
    {
      id: 'cmp_seed_q4_eng',
      name: 'Q4 Senior Engineering Pipeline Outreach',
      templateId: 'tpl_initial_eng',
      subject: outreachTemplates[0].subject,
      body: outreachTemplates[0].body,
      targetStage: 'all',
      status: 'active',
      recipients,
      followUpRule: {
        enabled: true,
        trigger: 'no_reply_after_hours',
        delayHours: 48,
        subject: outreachTemplates[2].subject,
        body: outreachTemplates[2].body,
      },
      createdByName: 'Ananya Deshmukh',
      createdAt: new Date(now - 1000 * 60 * 60 * 52).toISOString(),
    },
  ];
})();

function computeCampaignMetrics(campaigns: OutreachCampaign[]) {
  let totalSent = 0;
  let totalOpened = 0;
  let totalReplied = 0;
  let totalFollowUps = 0;
  for (const c of campaigns) {
    for (const r of c.recipients) {
      totalSent += 1;
      if (r.status === 'opened' || r.status === 'replied' || r.openedAt) totalOpened += 1;
      if (r.status === 'replied' || r.repliedAt) totalReplied += 1;
      totalFollowUps += r.followUpCount || 0;
    }
  }
  return {
    totalSent,
    totalOpened,
    totalReplied,
    totalFollowUps,
    openRate: totalSent > 0 ? Math.round((totalOpened / totalSent) * 100) : 0,
    replyRate: totalSent > 0 ? Math.round((totalReplied / totalSent) * 100) : 0,
  };
}

function findRecipientByToken(token: string) {
  for (const campaign of outreachCampaigns) {
    const recipient = campaign.recipients.find((r) => r.trackingToken === token);
    if (recipient) return { campaign, recipient };
  }
  return null;
}

// Real 1x1 transparent PNG open-tracking pixel (public endpoint invoked by email clients)
app.get('/api/outreach/open/:token.png', (req, res) => {
  const hit = findRecipientByToken(req.params.token);
  if (hit && !hit.recipient.openedAt) {
    hit.recipient.openedAt = new Date().toISOString();
    if (hit.recipient.status === 'sent' || hit.recipient.status === 'queued') {
      hit.recipient.status = 'opened';
    }
    realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'campaign', id: hit.campaign.id });
    realtimeHub.recordActivity({
      type: 'message_sent',
      actorName: hit.recipient.candidateName,
      actorPortal: 'candidate',
      summary: `Opened outreach email in "${hit.campaign.name}"`,
      entityId: hit.campaign.id,
    });
  }
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.send(TRANSPARENT_PNG_1X1);
});

// Reply webhook endpoint using unique per-recipient tracking token
app.post('/api/outreach/reply/:token', (req, res) => {
  const hit = findRecipientByToken(req.params.token);
  if (!hit) {
    res.status(404).json({ error: 'Invalid tracking token.' });
    return;
  }
  const now = new Date().toISOString();
  if (!hit.recipient.openedAt) hit.recipient.openedAt = now;
  hit.recipient.repliedAt = now;
  hit.recipient.status = 'replied';

  const hrUsers = repo.users.filter((u) => u.portal === 'hr' && u.status === 'active');
  for (const hr of hrUsers) {
    addNotification(
      hr.id,
      'hr',
      'application',
      `Outreach reply from ${hit.recipient.candidateName}`,
      `Replied to "${hit.campaign.name}" (${hit.recipient.jobTitle})`
    );
  }
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'campaign', id: hit.campaign.id });
  realtimeHub.recordActivity({
    type: 'message_sent',
    actorName: hit.recipient.candidateName,
    actorPortal: 'candidate',
    summary: `Replied to campaign "${hit.campaign.name}"`,
    entityId: hit.campaign.id,
  });
  res.json({ ok: true, status: hit.recipient.status });
});

app.get('/api/hr/campaigns', requireAuth, requirePortal('hr'), (_req, res) => {
  res.json({
    campaigns: outreachCampaigns,
    templates: outreachTemplates,
    metrics: computeCampaignMetrics(outreachCampaigns),
  });
});

app.post('/api/hr/campaigns/templates', requireAuth, requirePortal('hr'), requirePermission('communications:send'), (req, res) => {
  const schema = z.object({
    id: z.string().optional(),
    name: z.string().trim().min(2).max(120),
    category: z.enum(['initial_outreach', 'interview_nudge', 'talent_pool', 'follow_up', 'offer_check_in']),
    subject: z.string().trim().min(2).max(200),
    body: z.string().trim().min(10).max(4000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid template name, category, subject, and body.' });
    return;
  }
  const existingIdx = parsed.data.id ? outreachTemplates.findIndex((t) => t.id === parsed.data.id) : -1;
  const tpl: OutreachTemplate = {
    id: existingIdx >= 0 ? outreachTemplates[existingIdx].id : `tpl_${Date.now()}`,
    name: parsed.data.name,
    category: parsed.data.category,
    subject: parsed.data.subject,
    body: parsed.data.body,
    updatedAt: new Date().toISOString(),
  };
  if (existingIdx >= 0) outreachTemplates[existingIdx] = tpl;
  else outreachTemplates.unshift(tpl);
  res.status(existingIdx >= 0 ? 200 : 201).json({ template: tpl });
});

app.delete('/api/hr/campaigns/templates/:id', requireAuth, requirePortal('hr'), requirePermission('communications:send'), (req, res) => {
  const idx = outreachTemplates.findIndex((t) => t.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Template not found.' });
    return;
  }
  outreachTemplates.splice(idx, 1);
  res.json({ ok: true });
});

app.post('/api/hr/campaigns/draft-template', requireAuth, requirePortal('hr'), async (req, res) => {
  const schema = z.object({
    goal: z.string().trim().min(4).max(300),
    tone: z.enum(['executive', 'warm', 'concise', 'technical']).default('warm'),
    roleTitle: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a campaign goal for the AI writer.' });
    return;
  }
  try {
    const draft = await draftOutreachTemplateWithGemini(parsed.data);
    res.json({ draft });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Unable to generate outreach copy.' });
  }
});

app.post('/api/hr/campaigns', requireAuth, requirePortal('hr'), requirePermission('communications:send'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    name: z.string().trim().min(2).max(160),
    templateId: z.string().optional(),
    subject: z.string().trim().min(2).max(200),
    body: z.string().trim().min(10).max(4000),
    targetStage: z.string().default('all'),
    candidateIds: z.array(z.string()).min(1),
    followUpRule: z.object({
      enabled: z.boolean(),
      trigger: z.enum(['no_open_after_hours', 'no_reply_after_hours']),
      delayHours: z.number().int().min(1).max(720),
      subject: z.string().trim().max(200),
      body: z.string().trim().max(4000),
    }),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select at least one recipient and complete subject/body fields.' });
    return;
  }

  const now = new Date().toISOString();
  const recipients: OutreachRecipient[] = [];
  for (const candId of Array.from(new Set(parsed.data.candidateIds))) {
    const cand = repo.candidates.find((c) => c.id === candId);
    if (!cand) continue;
    const latestApp = repo.applications.find((a) => a.candidateId === cand.id);
    const vars = {
      candidateName: cand.name,
      jobTitle: latestApp?.jobTitle || 'Engineering Role',
      location: cand.location || 'India / Hybrid',
      matchScore: String(latestApp?.matching?.matchPercentage ?? 80),
      stage: latestApp?.stage || 'sourced',
    };
    const renderedSubject = renderMergeTags(parsed.data.subject, vars);
    const renderedBody = renderMergeTags(parsed.data.body, vars);
    const trackingToken = `trk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    recipients.push({
      candidateId: cand.id,
      candidateName: cand.name,
      email: cand.email,
      jobTitle: vars.jobTitle,
      stage: vars.stage,
      status: 'sent',
      trackingToken,
      renderedSubject,
      renderedBody,
      sentAt: now,
      followUpCount: 0,
    });

    repo.emailLogs.unshift({
      id: `em_${Date.now()}_${recipients.length}`,
      to: cand.email,
      subject: renderedSubject,
      template: parsed.data.name,
      status: 'sent',
      timestamp: now,
    });
  }

  if (recipients.length === 0) {
    res.status(400).json({ error: 'No matching recipients found.' });
    return;
  }

  const campaign: OutreachCampaign = {
    id: `cmp_${Date.now()}`,
    name: parsed.data.name,
    templateId: parsed.data.templateId,
    subject: parsed.data.subject,
    body: parsed.data.body,
    targetStage: parsed.data.targetStage,
    status: 'active',
    recipients,
    followUpRule: parsed.data.followUpRule,
    createdByName: authed.user.name,
    createdAt: now,
  };
  outreachCampaigns.unshift(campaign);

  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'hr' },
    'campaign.launched',
    'OutreachCampaign',
    campaign.id,
    `Dispatched "${campaign.name}" to ${recipients.length} candidate(s)`
  );
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'campaign', id: campaign.id });
  realtimeHub.recordActivity({
    type: 'workflow_run',
    actorName: authed.user.name,
    actorPortal: 'hr',
    summary: `Launched bulk outreach "${campaign.name}" to ${recipients.length} candidate(s)`,
    entityId: campaign.id,
  });

  res.status(201).json({ campaign });
});

app.patch('/api/hr/campaigns/:id/status', requireAuth, requirePortal('hr'), requirePermission('communications:send'), (req, res) => {
  const campaign = outreachCampaigns.find((c) => c.id === req.params.id);
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }
  const next = String(req.body?.status || '');
  if (next === 'active' || next === 'paused' || next === 'completed') {
    campaign.status = next;
  }
  res.json({ campaign });
});

app.post('/api/hr/campaigns/:id/run-followups', requireAuth, requirePortal('hr'), requirePermission('communications:send'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const campaign = outreachCampaigns.find((c) => c.id === req.params.id);
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }
  if (!campaign.followUpRule.enabled) {
    res.status(400).json({ error: 'Follow-up trigger rule is disabled for this campaign.' });
    return;
  }
  const now = new Date().toISOString();
  let triggeredCount = 0;

  for (const r of campaign.recipients) {
    const needsFollowUp =
      campaign.followUpRule.trigger === 'no_open_after_hours'
        ? !r.openedAt && r.status !== 'replied'
        : r.status !== 'replied';
    if (!needsFollowUp) continue;

    const cand = repo.candidates.find((c) => c.id === r.candidateId);
    const appRec = repo.applications.find((a) => a.candidateId === r.candidateId);
    const vars = {
      candidateName: r.candidateName,
      jobTitle: r.jobTitle,
      location: cand?.location || 'India / Hybrid',
      matchScore: String(appRec?.matching?.matchPercentage ?? 80),
      stage: r.stage,
    };
    const sub = renderMergeTags(campaign.followUpRule.subject || `Follow-up: ${campaign.subject}`, vars);
    r.followUpSentAt = now;
    r.followUpCount = (r.followUpCount || 0) + 1;
    triggeredCount += 1;

    repo.emailLogs.unshift({
      id: `em_fu_${Date.now()}_${triggeredCount}`,
      to: r.email,
      subject: sub,
      template: `${campaign.name} (Follow-Up #${r.followUpCount})`,
      status: 'sent',
      timestamp: now,
    });
  }

  campaign.lastFollowUpRunAt = now;
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'hr' },
    'campaign.followups_triggered',
    'OutreachCampaign',
    campaign.id,
    `Triggered ${triggeredCount} automated follow-up email(s)`
  );
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'campaign', id: campaign.id });
  realtimeHub.recordActivity({
    type: 'workflow_run',
    actorName: authed.user.name,
    actorPortal: 'hr',
    summary: `Triggered ${triggeredCount} follow-up email(s) on "${campaign.name}"`,
    entityId: campaign.id,
  });

  res.json({ triggeredCount, campaign });
});

app.post('/api/hr/campaigns/:id/record-event', requireAuth, requirePortal('hr'), (req, res) => {
  const campaign = outreachCampaigns.find((c) => c.id === req.params.id);
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }
  const token = String(req.body?.trackingToken || '');
  const eventType = String(req.body?.eventType || '');
  const recipient = campaign.recipients.find((r) => r.trackingToken === token);
  if (!recipient) {
    res.status(404).json({ error: 'Recipient not found.' });
    return;
  }
  const now = new Date().toISOString();
  if (eventType === 'opened') {
    recipient.openedAt = recipient.openedAt || now;
    if (recipient.status === 'sent' || recipient.status === 'queued') recipient.status = 'opened';
  } else if (eventType === 'replied') {
    recipient.openedAt = recipient.openedAt || now;
    recipient.repliedAt = now;
    recipient.status = 'replied';
  }
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entity: 'campaign', id: campaign.id });
  res.json({ recipient });
});

// ---------------------------------------------------------------------------
// CANDIDATE SIMULATED VIDEO PRACTICE ROOM (TRANSCRIPTION + AI COACHING)
// ---------------------------------------------------------------------------
interface StoredVideoTake {
  id: string;
  userId: string;
  question: string;
  category: string;
  roleTitle: string;
  transcript: string;
  durationSeconds: number;
  cameraEnabled: boolean;
  feedback: Awaited<ReturnType<typeof evaluateVideoPracticeAnswer>>;
  createdAt: string;
}

const videoPracticeTakes: StoredVideoTake[] = [];

app.get('/api/candidate/video-practice/history', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const mine = videoPracticeTakes.filter((t) => t.userId === authed.user.id).slice(0, 20);
  res.json({ takes: mine });
});

app.post('/api/candidate/video-practice/evaluate', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    question: z.string().trim().min(5).max(500),
    category: z.string().trim().min(2).max(60).default('Behavioral'),
    roleTitle: z.string().trim().min(2).max(160).default('Software Engineer'),
    transcript: z.string().max(8000).optional(),
    durationSeconds: z.number().min(1).max(600).default(45),
    cameraEnabled: z.boolean().default(true),
    audioBase64: z.string().max(4500000).optional(),
    mimeType: z.string().max(80).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid video practice submission.' });
    return;
  }

  let finalTranscript = (parsed.data.transcript || '').trim();
  if (finalTranscript.length < 10 && parsed.data.audioBase64) {
    try {
      finalTranscript = (
        await transcribeInterviewAudio(
          parsed.data.audioBase64,
          parsed.data.mimeType || 'audio/webm'
        )
      ).trim();
    } catch {
      // Surface clean validation error below if transcription wasn't possible
    }
  }

  if (finalTranscript.length < 10) {
    res.status(400).json({ error: 'Please record a spoken answer or type at least a short response before analyzing.' });
    return;
  }

  try {
    const feedback = await evaluateVideoPracticeAnswer({
      question: parsed.data.question,
      roleTitle: parsed.data.roleTitle,
      category: parsed.data.category,
      transcript: finalTranscript,
      durationSeconds: Math.round(parsed.data.durationSeconds),
      cameraEnabled: parsed.data.cameraEnabled,
    });

    const take: StoredVideoTake = {
      id: `vp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: authed.user.id,
      question: parsed.data.question,
      category: parsed.data.category,
      roleTitle: parsed.data.roleTitle,
      transcript: finalTranscript,
      durationSeconds: Math.round(parsed.data.durationSeconds),
      cameraEnabled: parsed.data.cameraEnabled,
      feedback,
      createdAt: new Date().toISOString(),
    };
    videoPracticeTakes.unshift(take);

    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: 'candidate' },
      'video_practice.evaluated',
      'VideoPracticeTake',
      take.id,
      `Evaluated video practice answer (${feedback.overallScore}/100) for ${take.roleTitle}`
    );

    res.status(201).json({ take });
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    res.status(e.statusCode || 502).json({ error: e.message || 'Unable to generate AI coaching feedback.' });
  }
});

// ---------------------------------------------------------------------------
// CONSULTANCY MODULES: CLIENT REQUIREMENT MANAGEMENT & BENCH MANAGEMENT
// Strictly scoped to HR and Admin portals (Candidates are blocked).
// Internal bench employees are strictly separated from external candidates.
// ---------------------------------------------------------------------------

const requireConsultancyPortal: express.RequestHandler = (req, res, next) => {
  const authed = req as typeof req & { user?: PublicUser };
  if (!authed.user || (authed.user.portal !== 'hr' && authed.user.portal !== 'admin')) {
    res.status(403).json({ error: 'Consultancy modules are restricted to authorised HR and Admin accounts.' });
    return;
  }
  next();
};

function notifyConsultancyPortals(actorName: string, summary: string, entityId: string) {
  realtimeHub.broadcastToPortal('hr', 'pipeline:updated', { entityId, summary });
  realtimeHub.broadcastToPortal('admin', 'pipeline:updated', { entityId, summary });
  realtimeHub.recordActivity({
    type: 'workflow_run',
    actorName,
    actorPortal: 'hr',
    summary,
    entityId,
  });
}

function buildConsultancyOverview(): ConsultancyOverview {
  const nowRef = new Date();
  const activeClients = repo.clientAccounts.filter((c) => c.status === 'active').length;
  const activeReqs = repo.clientRequirements.filter((r) => r.status === 'open' || r.status === 'partially_fulfilled');
  const totalHeadcountNeeded = activeReqs.reduce((acc, r) => acc + r.headcountNeeded, 0);
  const totalHeadcountFulfilled = activeReqs.reduce((acc, r) => acc + r.fulfilledCount, 0);
  const headcountGap = Math.max(0, totalHeadcountNeeded - totalHeadcountFulfilled);
  const monthlyOpenDemandValue = activeReqs.reduce(
    (acc, r) => acc + Math.max(0, r.headcountNeeded - r.fulfilledCount) * r.billingRateMonthly,
    0
  );
  const pendingAllocationRequests = repo.allocationRequests.filter((a) => a.status === 'pending_approval').length;

  const totalBenchEmployees = repo.benchEmployees.length;
  const availableEmployees = repo.benchEmployees.filter((e) => e.benchStatus === 'available').length;
  const partiallyAllocatedEmployees = repo.benchEmployees.filter((e) => e.benchStatus === 'partially_allocated').length;
  const allocatedEmployees = repo.benchEmployees.filter((e) => e.benchStatus === 'allocated').length;
  const noticeRolloffEmployees = repo.benchEmployees.filter((e) => e.benchStatus === 'notice_rolloff').length;

  const unallocatedList = repo.benchEmployees.filter((e) => e.benchStatus !== 'allocated');
  const agingDaysList = unallocatedList.map((e) => calculateBenchAgingDays(e.benchSince, nowRef));
  const avgBenchAgingDays =
    agingDaysList.length > 0 ? Math.round(agingDaysList.reduce((a, b) => a + b, 0) / agingDaysList.length) : 0;

  const avgAllocation =
    totalBenchEmployees > 0
      ? Math.round(repo.benchEmployees.reduce((a, e) => a + e.allocationPercent, 0) / totalBenchEmployees)
      : 0;

  const buckets = [
    { bucket: '0–15 days', count: 0 },
    { bucket: '16–30 days', count: 0 },
    { bucket: '31–60 days', count: 0 },
    { bucket: '60+ days', count: 0 },
  ];
  for (const days of agingDaysList) {
    if (days <= 15) buckets[0].count += 1;
    else if (days <= 30) buckets[1].count += 1;
    else if (days <= 60) buckets[2].count += 1;
    else buckets[3].count += 1;
  }

  const statusCounts = new Map<string, number>();
  for (const e of repo.benchEmployees) {
    const label = e.benchStatus.replace(/_/g, ' ');
    statusCounts.set(label, (statusCounts.get(label) || 0) + 1);
  }
  const statusBreakdown = Array.from(statusCounts.entries()).map(([name, value]) => ({ name, value }));

  const demandByClientMap = new Map<string, { needed: number; fulfilled: number }>();
  for (const r of repo.clientRequirements) {
    if (r.status === 'closed') continue;
    const prev = demandByClientMap.get(r.clientName) || { needed: 0, fulfilled: 0 };
    prev.needed += r.headcountNeeded;
    prev.fulfilled += r.fulfilledCount;
    demandByClientMap.set(r.clientName, prev);
  }
  const demandByClient = Array.from(demandByClientMap.entries()).map(([clientName, v]) => ({
    clientName,
    needed: v.needed,
    fulfilled: v.fulfilled,
    openGap: Math.max(0, v.needed - v.fulfilled),
  }));

  const skillDemand = new Map<string, number>();
  for (const r of activeReqs) {
    const openSeats = Math.max(1, r.headcountNeeded - r.fulfilledCount);
    for (const s of r.requiredSkills) {
      skillDemand.set(s, (skillDemand.get(s) || 0) + openSeats);
    }
  }
  const skillSupply = new Map<string, number>();
  for (const e of repo.benchEmployees) {
    if (e.allocationPercent >= 100) continue;
    const unique = new Set([...e.primarySkills, ...e.secondarySkills]);
    for (const s of unique) {
      skillSupply.set(s, (skillSupply.get(s) || 0) + 1);
    }
  }
  const allSkills = new Set([...skillDemand.keys(), ...skillSupply.keys()]);
  const skillDemandSupply = Array.from(allSkills)
    .map((skill) => {
      const demand = skillDemand.get(skill) || 0;
      const supply = skillSupply.get(skill) || 0;
      return { skill, supply, demand, gap: supply - demand };
    })
    .sort((a, b) => b.demand - a.demand || b.supply - a.supply)
    .slice(0, 12);

  const deptMap = new Map<string, { total: number; allocSum: number; available: number }>();
  for (const e of repo.benchEmployees) {
    const prev = deptMap.get(e.department) || { total: 0, allocSum: 0, available: 0 };
    prev.total += 1;
    prev.allocSum += e.allocationPercent;
    if (e.allocationPercent < 100) prev.available += 1;
    deptMap.set(e.department, prev);
  }
  const departmentUtilization = Array.from(deptMap.entries()).map(([department, v]) => ({
    department,
    utilization: v.total > 0 ? Math.round(v.allocSum / v.total) : 0,
    total: v.total,
    available: v.available,
  }));

  return {
    kpis: {
      activeClients,
      openRequirements: activeReqs.length,
      totalHeadcountNeeded,
      totalHeadcountFulfilled,
      headcountGap,
      pendingAllocationRequests,
      totalBenchEmployees,
      availableEmployees,
      partiallyAllocatedEmployees,
      allocatedEmployees,
      noticeRolloffEmployees,
      avgBenchAgingDays,
      utilizationRate: avgAllocation,
      monthlyOpenDemandValue,
    },
    agingBuckets: buckets,
    statusBreakdown,
    demandByClient,
    skillDemandSupply,
    departmentUtilization,
  };
}

app.get(
  '/api/consultancy/overview',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('clients:view'),
  (_req, res) => {
    res.json(buildConsultancyOverview());
  }
);

app.get(
  '/api/consultancy/clients',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('clients:view'),
  (_req, res) => {
    const clients = repo.clientAccounts.map((c) => {
      const reqs = repo.clientRequirements.filter((r) => r.clientId === c.id);
      const openReqs = reqs.filter((r) => r.status === 'open' || r.status === 'partially_fulfilled');
      return {
        ...c,
        totalRequirements: reqs.length,
        openRequirements: openReqs.length,
        openHeadcountGap: openReqs.reduce((acc, r) => acc + Math.max(0, r.headcountNeeded - r.fulfilledCount), 0),
      };
    });
    res.json({ clients });
  }
);

app.post(
  '/api/consultancy/clients',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('clients:manage'),
  (req, res) => {
    const authed = req as typeof req & { user: PublicUser };
    const schema = z.object({
      name: z.string().trim().min(2).max(140),
      industry: z.string().trim().min(2).max(100),
      region: z.string().trim().min(2).max(100),
      accountManager: z.string().trim().min(2).max(100),
      contactName: z.string().trim().min(2).max(100),
      contactEmail: z.string().trim().email(),
      status: z.enum(['active', 'on_hold', 'inactive']).default('active'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid client account fields.', details: parsed.error.flatten() });
      return;
    }

    const nowIso = new Date().toISOString();
    const nextCodeNum = 101 + repo.clientAccounts.length;
    const client: ClientAccount = {
      id: `cli_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      organisationId: repo.organisation.id,
      code: `CL-${nextCodeNum}`,
      ...parsed.data,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    repo.clientAccounts.unshift(client);
    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'client.created',
      'ClientAccount',
      client.id,
      `Created client account ${client.name} (${client.code})`
    );
    notifyConsultancyPortals(authed.user.name, `Added client account ${client.name}`, client.id);
    res.status(201).json({ client });
  }
);

app.patch(
  '/api/consultancy/clients/:id',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('clients:manage'),
  (req, res) => {
    const authed = req as typeof req & { user: PublicUser };
    const client = repo.clientAccounts.find((c) => c.id === req.params.id);
    if (!client) {
      res.status(404).json({ error: 'Client account not found.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2).max(140).optional(),
      industry: z.string().trim().min(2).max(100).optional(),
      region: z.string().trim().min(2).max(100).optional(),
      accountManager: z.string().trim().min(2).max(100).optional(),
      contactName: z.string().trim().min(2).max(100).optional(),
      contactEmail: z.string().trim().email().optional(),
      status: z.enum(['active', 'on_hold', 'inactive']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid client update payload.' });
      return;
    }
    Object.assign(client, parsed.data, { updatedAt: new Date().toISOString() });
    if (parsed.data.name) {
      for (const r of repo.clientRequirements) {
        if (r.clientId === client.id) r.clientName = client.name;
      }
    }
    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'client.updated',
      'ClientAccount',
      client.id,
      `Updated client ${client.name} (status: ${client.status})`
    );
    notifyConsultancyPortals(authed.user.name, `Updated client account ${client.name}`, client.id);
    res.json({ client });
  }
);

app.get(
  '/api/consultancy/requirements',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('requirements:view'),
  (_req, res) => {
    res.json({ requirements: repo.clientRequirements });
  }
);

app.post(
  '/api/consultancy/requirements',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('requirements:manage'),
  (req, res) => {
    const authed = req as typeof req & { user: PublicUser };
    const schema = z.object({
      clientId: z.string().trim().min(1),
      title: z.string().trim().min(3).max(160),
      department: z.string().trim().min(2).max(100),
      location: z.string().trim().min(2).max(100),
      workMode: z.enum(['Onsite', 'Hybrid', 'Remote']),
      requiredSkills: z.array(z.string().trim().min(1)).min(1).max(20),
      preferredSkills: z.array(z.string().trim().min(1)).max(20).default([]),
      minExperienceYears: z.number().min(0).max(30),
      headcountNeeded: z.number().int().min(1).max(50),
      billingRateMonthly: z.number().min(0).max(50_000_000),
      currency: z.string().trim().min(3).max(6).default('INR'),
      targetStartDate: z.string().trim().min(8).max(20),
      priority: z.enum(['critical', 'high', 'medium', 'low']).default('high'),
      description: z.string().trim().max(2000).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid requirement details.', details: parsed.error.flatten() });
      return;
    }
    const client = repo.clientAccounts.find((c) => c.id === parsed.data.clientId);
    if (!client) {
      res.status(404).json({ error: 'Selected client account not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const seq = 11 + repo.clientRequirements.length;
    const requirement: ClientRequirement = {
      id: `req_cl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      organisationId: repo.organisation.id,
      code: `CR-2026-${String(seq).padStart(3, '0')}`,
      ...parsed.data,
      clientName: client.name,
      fulfilledCount: 0,
      allocatedEmployeeIds: [],
      status: 'open',
      createdByUserId: authed.user.id,
      createdByName: authed.user.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    repo.clientRequirements.unshift(requirement);
    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'requirement.created',
      'ClientRequirement',
      requirement.id,
      `Created requirement ${requirement.code} for ${client.name} (${requirement.headcountNeeded} headcount)`
    );
    notifyConsultancyPortals(authed.user.name, `Created requirement ${requirement.code}: ${requirement.title}`, requirement.id);

    const suggestedMatches = matchBenchEmployeesToRequirement(requirement, repo.benchEmployees).slice(0, 5);
    res.status(201).json({ requirement, suggestedMatches });
  }
);

app.patch(
  '/api/consultancy/requirements/:id',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('requirements:manage'),
  (req, res) => {
    const authed = req as typeof req & { user: PublicUser };
    const requirement = repo.clientRequirements.find((r) => r.id === req.params.id);
    if (!requirement) {
      res.status(404).json({ error: 'Client requirement not found.' });
      return;
    }
    const schema = z.object({
      priority: z.enum(['critical', 'high', 'medium', 'low']).optional(),
      status: z.enum(['open', 'partially_fulfilled', 'fulfilled', 'on_hold', 'closed']).optional(),
      headcountNeeded: z.number().int().min(1).max(50).optional(),
      targetStartDate: z.string().trim().min(8).max(20).optional(),
      description: z.string().trim().max(2000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid requirement update payload.' });
      return;
    }
    Object.assign(requirement, parsed.data, { updatedAt: new Date().toISOString() });
    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'requirement.updated',
      'ClientRequirement',
      requirement.id,
      `Updated requirement ${requirement.code} (${requirement.status})`
    );
    notifyConsultancyPortals(authed.user.name, `Updated requirement ${requirement.code}`, requirement.id);
    res.json({ requirement });
  }
);

app.get(
  '/api/consultancy/requirements/:id/matches',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('requirements:view'),
  (req, res) => {
    const requirement = repo.clientRequirements.find((r) => r.id === req.params.id);
    if (!requirement) {
      res.status(404).json({ error: 'Client requirement not found.' });
      return;
    }
    const includeAll = req.query.includeAll === 'true';
    // Strictly match INTERNAL bench employees — NEVER external recruitment candidates
    const matches = matchBenchEmployeesToRequirement(requirement, repo.benchEmployees, {
      includeFullyAllocated: includeAll,
    });
    res.json({
      requirement,
      source: 'internal_bench_employees_only',
      matches,
    });
  }
);

app.get(
  '/api/consultancy/bench',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('bench:view'),
  (_req, res) => {
    const nowRef = new Date();
    const employees = repo.benchEmployees.map((emp) => ({
      ...emp,
      availableCapacityPercent: Math.max(0, 100 - emp.allocationPercent),
      benchAgingDays: emp.benchStatus === 'allocated' ? 0 : calculateBenchAgingDays(emp.benchSince, nowRef),
    }));
    res.json({
      source: 'internal_bench_employees_only',
      employees,
    });
  }
);

app.post(
  '/api/consultancy/bench',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('bench:manage'),
  (req, res) => {
    const authed = req as typeof req & { user: PublicUser };
    const schema = z.object({
      employeeCode: z.string().trim().min(3).max(40),
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      title: z.string().trim().min(2).max(120),
      department: z.string().trim().min(2).max(100),
      location: z.string().trim().min(2).max(100),
      workMode: z.enum(['Onsite', 'Hybrid', 'Remote']),
      totalExperienceYears: z.number().min(0).max(40),
      primarySkills: z.array(z.string().trim().min(1)).min(1).max(20),
      secondarySkills: z.array(z.string().trim().min(1)).max(20).default([]),
      certifications: z.array(z.string().trim().min(1)).max(20).default([]),
      benchStatus: z.enum(['available', 'partially_allocated', 'notice_rolloff', 'allocated', 'training']).default('available'),
      allocationPercent: z.number().int().min(0).max(100).default(0),
      benchSince: z.string().trim().min(8).max(20).optional(),
      costRateMonthly: z.number().min(0).max(50_000_000).default(150000),
      currency: z.string().trim().min(3).max(6).default('INR'),
      lastProjectName: z.string().trim().max(140).optional(),
      notes: z.string().trim().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid internal employee details.', details: parsed.error.flatten() });
      return;
    }
    if (repo.benchEmployees.some((e) => e.email.toLowerCase() === parsed.data.email.toLowerCase())) {
      res.status(409).json({ error: 'An internal employee with this email already exists in the bench inventory.' });
      return;
    }
    if (repo.benchEmployees.some((e) => e.employeeCode.toLowerCase() === parsed.data.employeeCode.toLowerCase())) {
      res.status(409).json({ error: 'Employee code already exists.' });
      return;
    }

    const employee: BenchEmployee = {
      id: `emp_bench_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      organisationId: repo.organisation.id,
      ...parsed.data,
      benchSince: parsed.data.benchSince || new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString(),
    };
    repo.benchEmployees.unshift(employee);
    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'bench.employee_added',
      'BenchEmployee',
      employee.id,
      `Added internal employee ${employee.name} (${employee.employeeCode}) to bench inventory`
    );
    notifyConsultancyPortals(authed.user.name, `Added internal employee ${employee.name} to bench`, employee.id);
    res.status(201).json({ employee });
  }
);

app.patch(
  '/api/consultancy/bench/:id',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('bench:manage'),
  (req, res) => {
    const authed = req as typeof req & { user: PublicUser };
    const employee = repo.benchEmployees.find((e) => e.id === req.params.id);
    if (!employee) {
      res.status(404).json({ error: 'Internal bench employee not found.' });
      return;
    }
    const schema = z.object({
      title: z.string().trim().min(2).max(120).optional(),
      department: z.string().trim().min(2).max(100).optional(),
      location: z.string().trim().min(2).max(100).optional(),
      workMode: z.enum(['Onsite', 'Hybrid', 'Remote']).optional(),
      totalExperienceYears: z.number().min(0).max(40).optional(),
      primarySkills: z.array(z.string().trim().min(1)).min(1).max(20).optional(),
      secondarySkills: z.array(z.string().trim().min(1)).max(20).optional(),
      certifications: z.array(z.string().trim().min(1)).max(20).optional(),
      benchStatus: z.enum(['available', 'partially_allocated', 'notice_rolloff', 'allocated', 'training']).optional(),
      allocationPercent: z.number().int().min(0).max(100).optional(),
      notes: z.string().trim().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid bench employee update payload.' });
      return;
    }
    Object.assign(employee, parsed.data, { updatedAt: new Date().toISOString() });
    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'bench.employee_updated',
      'BenchEmployee',
      employee.id,
      `Updated ${employee.name} (${employee.benchStatus}, ${employee.allocationPercent}% allocated)`
    );
    notifyConsultancyPortals(authed.user.name, `Updated bench profile for ${employee.name}`, employee.id);
    res.json({ employee });
  }
);

app.get(
  '/api/consultancy/allocations',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('requirements:view'),
  (_req, res) => {
    res.json({ allocations: repo.allocationRequests });
  }
);

app.post(
  '/api/consultancy/allocations',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('allocations:request'),
  (req, res) => {
    const authed = req as typeof req & { user: PublicUser };
    const schema = z.object({
      requirementId: z.string().trim().min(1),
      employeeId: z.string().trim().min(1),
      allocationPercentRequested: z.number().int().min(10).max(100),
      proposedStartDate: z.string().trim().min(8).max(20),
      justification: z.string().trim().min(5).max(1000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid allocation request.', details: parsed.error.flatten() });
      return;
    }
    const requirement = repo.clientRequirements.find((r) => r.id === parsed.data.requirementId);
    if (!requirement) {
      res.status(404).json({ error: 'Client requirement not found.' });
      return;
    }
    const employee = repo.benchEmployees.find((e) => e.id === parsed.data.employeeId);
    if (!employee) {
      res.status(404).json({ error: 'Only internal bench employees can be allocated to client requirements.' });
      return;
    }
    const availableCapacity = Math.max(0, 100 - employee.allocationPercent);
    if (parsed.data.allocationPercentRequested > availableCapacity) {
      res.status(400).json({
        error: `${employee.name} only has ${availableCapacity}% available capacity (currently ${employee.allocationPercent}% allocated).`,
      });
      return;
    }
    const duplicate = repo.allocationRequests.find(
      (a) =>
        a.requirementId === requirement.id &&
        a.employeeId === employee.id &&
        a.status === 'pending_approval'
    );
    if (duplicate) {
      res.status(409).json({ error: 'A pending allocation request already exists for this employee and requirement.' });
      return;
    }

    const match = matchBenchEmployeesToRequirement(requirement, [employee], { includeFullyAllocated: true })[0];
    const allocation: AllocationRequest = {
      id: `alloc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      organisationId: repo.organisation.id,
      requirementId: requirement.id,
      requirementCode: requirement.code,
      requirementTitle: requirement.title,
      clientId: requirement.clientId,
      clientName: requirement.clientName,
      employeeId: employee.id,
      employeeCode: employee.employeeCode,
      employeeName: employee.name,
      allocationPercentRequested: parsed.data.allocationPercentRequested,
      proposedStartDate: parsed.data.proposedStartDate,
      matchScore: match?.matchScore ?? 0,
      justification: parsed.data.justification,
      requestedByUserId: authed.user.id,
      requestedByName: authed.user.name,
      requestedAt: new Date().toISOString(),
      status: 'pending_approval',
    };
    repo.allocationRequests.unshift(allocation);

    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'allocation.requested',
      'AllocationRequest',
      allocation.id,
      `Requested ${allocation.allocationPercentRequested}% allocation of ${employee.name} to ${requirement.code}`
    );

    // Notify Admin approvers
    for (const admin of repo.users.filter((u) => u.portal === 'admin' && u.status === 'active')) {
      addNotification(
        admin.id,
        'admin',
        'approval',
        'Bench Allocation Approval Required',
        `${authed.user.name} requested ${employee.name} (${allocation.matchScore}% fit) for ${requirement.clientName} · ${requirement.code}.`
      );
    }
    notifyConsultancyPortals(
      authed.user.name,
      `Submitted allocation request: ${employee.name} → ${requirement.code}`,
      allocation.id
    );
    res.status(201).json({ allocation });
  }
);

app.post(
  '/api/consultancy/allocations/:id/decision',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('allocations:approve'),
  (req, res) => {
    const authed = req as typeof req & { user: PublicUser };
    const allocation = repo.allocationRequests.find((a) => a.id === req.params.id);
    if (!allocation) {
      res.status(404).json({ error: 'Allocation request not found.' });
      return;
    }
    if (allocation.status !== 'pending_approval') {
      res.status(400).json({ error: `Allocation request is already ${allocation.status}.` });
      return;
    }
    // Enforce no self-approval governance rule
    if (allocation.requestedByUserId === authed.user.id) {
      res.status(403).json({ error: 'Segregation of duties violation: requester cannot self-approve an allocation request.' });
      return;
    }

    const schema = z.object({
      decision: z.enum(['approved', 'rejected']),
      reason: z.string().trim().min(3).max(600),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid decision and reason.' });
      return;
    }

    const nowIso = new Date().toISOString();
    allocation.status = parsed.data.decision;
    allocation.approvedByUserId = authed.user.id;
    allocation.approvedByName = authed.user.name;
    allocation.decisionReason = parsed.data.reason;
    allocation.decidedAt = nowIso;

    if (parsed.data.decision === 'approved') {
      const employee = repo.benchEmployees.find((e) => e.id === allocation.employeeId);
      const requirement = repo.clientRequirements.find((r) => r.id === allocation.requirementId);
      if (employee && requirement) {
        const nextAlloc = Math.min(100, employee.allocationPercent + allocation.allocationPercentRequested);
        employee.allocationPercent = nextAlloc;
        employee.benchStatus = nextAlloc >= 100 ? 'allocated' : 'partially_allocated';
        employee.currentClientName = requirement.clientName;
        employee.currentRequirementId = requirement.id;
        employee.allocatedSince = allocation.proposedStartDate;
        employee.updatedAt = nowIso;

        if (!requirement.allocatedEmployeeIds.includes(employee.id)) {
          requirement.allocatedEmployeeIds.push(employee.id);
        }
        requirement.fulfilledCount = requirement.allocatedEmployeeIds.length;
        requirement.status =
          requirement.fulfilledCount >= requirement.headcountNeeded ? 'fulfilled' : 'partially_fulfilled';
        requirement.updatedAt = nowIso;
      }
    }

    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      `allocation.${parsed.data.decision}`,
      'AllocationRequest',
      allocation.id,
      `${parsed.data.decision.toUpperCase()} allocation for ${allocation.employeeName} → ${allocation.requirementCode}: ${parsed.data.reason}`
    );

    addNotification(
      allocation.requestedByUserId,
      'hr',
      'approval',
      `Allocation Request ${parsed.data.decision === 'approved' ? 'Approved' : 'Rejected'}`,
      `${authed.user.name} ${parsed.data.decision} ${allocation.employeeName} for ${allocation.requirementCode}.`
    );
    notifyConsultancyPortals(
      authed.user.name,
      `${parsed.data.decision === 'approved' ? 'Approved' : 'Rejected'} ${allocation.employeeName} → ${allocation.requirementCode}`,
      allocation.id
    );

    res.json({ allocation });
  }
);

app.post(
  '/api/consultancy/allocations/:id/release',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('bench:manage'),
  (req, res) => {
    const authed = req as typeof req & { user: PublicUser };
    const allocation = repo.allocationRequests.find((a) => a.id === req.params.id);
    if (!allocation) {
      res.status(404).json({ error: 'Allocation record not found.' });
      return;
    }
    if (allocation.status !== 'approved') {
      res.status(400).json({ error: 'Only active approved allocations can be rolled off to bench.' });
      return;
    }
    const schema = z.object({
      reason: z.string().trim().min(3).max(600).default('Project milestone completed; returned to internal bench.'),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid release reason.' });
      return;
    }

    const nowIso = new Date().toISOString();
    allocation.status = 'released';
    allocation.releasedAt = nowIso;
    allocation.releaseReason = parsed.data.reason;

    const employee = repo.benchEmployees.find((e) => e.id === allocation.employeeId);
    const requirement = repo.clientRequirements.find((r) => r.id === allocation.requirementId);
    if (employee) {
      const nextAlloc = Math.max(0, employee.allocationPercent - allocation.allocationPercentRequested);
      employee.allocationPercent = nextAlloc;
      if (nextAlloc === 0) {
        employee.benchStatus = 'available';
        employee.currentClientName = undefined;
        employee.currentRequirementId = undefined;
        employee.allocatedSince = undefined;
        employee.benchSince = nowIso.slice(0, 10);
      } else {
        employee.benchStatus = 'partially_allocated';
      }
      employee.updatedAt = nowIso;
    }
    if (requirement) {
      requirement.allocatedEmployeeIds = requirement.allocatedEmployeeIds.filter((id) => id !== allocation.employeeId);
      requirement.fulfilledCount = requirement.allocatedEmployeeIds.length;
      if (requirement.status === 'fulfilled' || requirement.status === 'partially_fulfilled') {
        requirement.status = requirement.fulfilledCount === 0 ? 'open' : 'partially_fulfilled';
      }
      requirement.updatedAt = nowIso;
    }

    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'allocation.released',
      'AllocationRequest',
      allocation.id,
      `Rolled off ${allocation.employeeName} from ${allocation.requirementCode}: ${parsed.data.reason}`
    );
    notifyConsultancyPortals(
      authed.user.name,
      `Rolled off ${allocation.employeeName} back to bench`,
      allocation.id
    );
    res.json({ allocation });
  }
);

// ---------------------------------------------------------------------------
// MULTI-SOURCE CANDIDATE INTEGRATION, EMPLOYEE REFERRALS & CLIENT FULFILMENT
// ---------------------------------------------------------------------------

function buildResumeNameMap(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const r of repo.resumes) {
    const arr = map.get(r.candidateId) || [];
    arr.push(r.fileName);
    map.set(r.candidateId, arr);
  }
  return map;
}

function recordConnectorIngestion(sourceLabel: string) {
  const normalized = sourceLabel.trim().toLowerCase();
  const conn = repo.sourceConnectors.find(
    (c) =>
      c.platform.toLowerCase() === normalized ||
      normalized.includes(c.platform.toLowerCase().split(' ')[0])
  );
  if (conn) {
    conn.ingestedCount += 1;
    conn.lastIngestedAt = new Date().toISOString();
  }
}

function parseAnalyticsPeriod(raw: unknown): SourceAnalyticsPeriod {
  const s = String(raw || '90d').trim().toLowerCase();
  if (s === '30d' || s === '90d' || s === '180d' || s === 'all') return s;
  return '90d';
}

function buildAcquisitionAnalytics(periodRaw: SourceAnalyticsPeriod = 'all'): AcquisitionAnalytics {
  const period = parseAnalyticsPeriod(periodRaw);
  const periodDays = getPeriodDays(period);
  const budgetFactor = getPeriodBudgetFactor(period);
  const cutoffMs = periodDays ? Date.now() - periodDays * 86_400_000 : 0;
  const inWindow = (isoDate: string | undefined) => {
    if (!periodDays || !isoDate) return true;
    const ms = new Date(isoDate).getTime();
    return Number.isNaN(ms) ? true : ms >= cutoffMs;
  };

  const filteredCandidates = repo.candidates.filter((c) => inWindow(c.createdAt));
  const filteredReferrals = repo.referrals.filter((r) => inWindow(r.referralDate || r.updatedAt));
  const filteredSubmissions = repo.clientSubmissions.filter((s) => inWindow(s.createdAt));
  const filteredInterviews = repo.clientInterviews.filter((i) => i.status !== 'cancelled' && inWindow(i.scheduledAt));
  const filteredOnboardings = repo.offerOnboardings.filter((o) => inWindow(o.createdAt));
  const filteredApps = repo.applications.filter((a) => inWindow(a.appliedAt));

  const totalCandidates = filteredCandidates.length;
  const totalReferrals = filteredReferrals.length;
  const totalSubmissions = filteredSubmissions.length;
  const totalInterviews = filteredInterviews.length;
  const totalSelected = filteredSubmissions.filter((s) => s.status === 'selected').length;
  const totalOffersAccepted = filteredOnboardings.filter((o) =>
    ['offer_accepted', 'bgv', 'documents_pending', 'onboarding', 'joining_confirmed'].includes(o.stage)
  ).length;
  const totalJoined = filteredOnboardings.filter((o) => o.stage === 'joining_confirmed').length;
  const totalConverted = repo.candidateConversions.filter((c) => inWindow(c.convertedAt)).length;

  const refSelectedOrJoined = filteredReferrals.filter((r) => ['selected', 'joined'].includes(r.status)).length;
  const referralSuccessRate = totalReferrals > 0 ? Math.round((refSelectedOrJoined / totalReferrals) * 100) : 0;
  const submissionConversionRate = totalSubmissions > 0 ? Math.round((totalSelected / totalSubmissions) * 100) : 0;
  const interviewToSelectionRatio = totalInterviews > 0 ? Math.round((totalSelected / totalInterviews) * 100) : 0;
  const offerAcceptanceRate =
    filteredOnboardings.length > 0 ? Math.round((totalOffersAccepted / filteredOnboardings.length) * 100) : 0;

  const avgTimeToHireDays =
    filteredOnboardings.length > 0
      ? Math.round(
          filteredOnboardings.reduce((acc, o) => {
            const cand = repo.candidates.find((c) => c.id === o.candidateId);
            if (!cand) return acc + 18;
            const days = Math.max(
              1,
              Math.round((new Date(o.createdAt).getTime() - new Date(cand.createdAt).getTime()) / 86_400_000)
            );
            return acc + days;
          }, 0) / filteredOnboardings.length
        )
      : 0;

  const budgetMap = new Map<CandidateSourcePlatform, SourceChannelBudget>();
  for (const b of repo.sourceChannelBudgets) budgetMap.set(b.source, b);

  type Bucket = {
    source: CandidateSourcePlatform;
    applications: number;
    screenedIds: Set<string>;
    shortlistedIds: Set<string>;
    submissionIds: Set<string>;
    submissions: number;
    interviews: number;
    interviewedIds: Set<string>;
    selectedIds: Set<string>;
    joinedIds: Set<string>;
    offerTotalIds: Set<string>;
    offerAcceptedIds: Set<string>;
    matchScores: number[];
    timeToHireDaysList: number[];
    realizedRevenue: number;
    pipelineRevenue: number;
  };

  const buckets = new Map<CandidateSourcePlatform, Bucket>();
  const ensureBucket = (rawSource: string | undefined): Bucket => {
    const key = normalizeCandidateSource(rawSource);
    let entry = buckets.get(key);
    if (!entry) {
      entry = {
        source: key,
        applications: 0,
        screenedIds: new Set(),
        shortlistedIds: new Set(),
        submissionIds: new Set(),
        submissions: 0,
        interviews: 0,
        interviewedIds: new Set(),
        selectedIds: new Set(),
        joinedIds: new Set(),
        offerTotalIds: new Set(),
        offerAcceptedIds: new Set(),
        matchScores: [],
        timeToHireDaysList: [],
        realizedRevenue: 0,
        pipelineRevenue: 0,
      };
      buckets.set(key, entry);
    }
    return entry;
  };

  // Seed all configured source channels so Focus 4 always appear even with zero records in a narrow period
  for (const b of repo.sourceChannelBudgets) {
    ensureBucket(b.source);
  }

  const reqBillingMap = new Map<string, number>();
  for (const r of repo.clientRequirements) {
    reqBillingMap.set(r.id, r.billingRateMonthly);
  }

  const defaultHireRevenue = (src: CandidateSourcePlatform): number =>
    budgetMap.get(src)?.avgPlacementRevenue || 350000;

  for (const c of filteredCandidates) {
    const entry = ensureBucket(c.source);
    entry.applications += 1;
    if (c.hrVerified) entry.screenedIds.add(c.id);

    const candApps = filteredApps.filter((a) => a.candidateId === c.id);
    for (const a of candApps) {
      if (a.matching?.matchPercentage) entry.matchScores.push(a.matching.matchPercentage);
      if (['screened', 'shortlisted', 'interview', 'assessment', 'offer', 'hired'].includes(a.stage)) {
        entry.screenedIds.add(c.id);
      }
      if (['shortlisted', 'interview', 'assessment', 'offer', 'hired'].includes(a.stage)) {
        entry.shortlistedIds.add(c.id);
      }
      if (['interview', 'assessment', 'offer', 'hired'].includes(a.stage)) {
        entry.interviewedIds.add(c.id);
      }
      if (a.stage === 'offer') {
        entry.offerTotalIds.add(c.id);
        entry.selectedIds.add(c.id);
      }
      if (a.stage === 'hired') {
        entry.offerTotalIds.add(c.id);
        entry.offerAcceptedIds.add(c.id);
        entry.joinedIds.add(c.id);
      }
    }
  }

  for (const s of filteredSubmissions) {
    const entry = ensureBucket(s.candidateSource);
    entry.submissions += 1;
    entry.submissionIds.add(s.candidateId);
    entry.screenedIds.add(s.candidateId);
    entry.matchScores.push(s.matchScore);
    if (['shortlisted', 'interview_scheduled', 'selected'].includes(s.status)) {
      entry.shortlistedIds.add(s.candidateId);
    }
    if (s.status === 'interview_scheduled') entry.interviewedIds.add(s.candidateId);
    if (s.status === 'selected') {
      entry.selectedIds.add(s.candidateId);
      const reqRev = reqBillingMap.get(s.requirementId);
      if (reqRev && reqRev > 0) {
        // Annualized consultancy margin attribution (approx 1 month billing equivalent placement fee)
        entry.pipelineRevenue += reqRev;
      } else {
        entry.pipelineRevenue += defaultHireRevenue(entry.source);
      }
    }
  }

  for (const i of filteredInterviews) {
    const entry = ensureBucket(i.candidateSource);
    entry.interviews += 1;
    entry.interviewedIds.add(i.candidateId);
    entry.shortlistedIds.add(i.candidateId);
  }

  // Also count native HR interviews for time/conversion accuracy
  for (const i of repo.interviews) {
    if (i.status === 'cancelled' || !inWindow(i.scheduledDate)) continue;
    const cand = repo.candidates.find((c) => c.id === i.candidateId);
    if (!cand) continue;
    const entry = ensureBucket(cand.source);
    if (!entry.interviewedIds.has(cand.id)) {
      entry.interviews += 1;
      entry.interviewedIds.add(cand.id);
    }
  }

  const realizedHireCandidatesBySource = new Map<CandidateSourcePlatform, Set<string>>();
  for (const o of filteredOnboardings) {
    const entry = ensureBucket(o.candidateSource);
    entry.offerTotalIds.add(o.candidateId);
    if (['offer_accepted', 'bgv', 'documents_pending', 'onboarding', 'joining_confirmed'].includes(o.stage)) {
      entry.offerAcceptedIds.add(o.candidateId);
    }
    const cand = repo.candidates.find((c) => c.id === o.candidateId);
    if (cand) {
      const days = Math.max(
        1,
        Math.round((new Date(o.createdAt).getTime() - new Date(cand.createdAt).getTime()) / 86_400_000)
      );
      entry.timeToHireDaysList.push(days);
    }
    if (o.stage === 'joining_confirmed') {
      entry.joinedIds.add(o.candidateId);
      let set = realizedHireCandidatesBySource.get(entry.source);
      if (!set) {
        set = new Set();
        realizedHireCandidatesBySource.set(entry.source, set);
      }
      set.add(o.candidateId);
      const reqRev = reqBillingMap.get(o.requirementId);
      entry.realizedRevenue += reqRev && reqRev > 0 ? Math.round(reqRev * 1.15) : defaultHireRevenue(entry.source);
    }
  }

  // Attribute joined revenue for native HR hires not already in client onboardings
  for (const [src, b] of buckets.entries()) {
    const alreadyCounted = realizedHireCandidatesBySource.get(src) || new Set<string>();
    for (const cid of b.joinedIds) {
      if (!alreadyCounted.has(cid)) {
        b.realizedRevenue += defaultHireRevenue(src);
      }
    }
  }

  const sourceBreakdown: SourceRoiRow[] = Array.from(buckets.values())
    .map((v) => {
      const budget = budgetMap.get(v.source);
      const baseSpend = Math.round((budget?.annualBudget || 0) * budgetFactor);
      const referralBonusCommit =
        v.source === 'Employee Referral' && repo.referralRewardPolicy.enabled
          ? filteredReferrals.filter((r) => ['eligible', 'approved', 'paid', 'joined'].includes(r.status)).length *
            (repo.referralRewardPolicy.defaultRewardAmount || 0)
          : 0;
      const spend = Math.max(baseSpend, referralBonusCommit);
      const targetCph = budget?.targetCph || 70000;
      const costType = budget?.costType || 'internal_ops';

      const screened = v.screenedIds.size;
      const shortlisted = v.shortlistedIds.size;
      const selected = v.selectedIds.size;
      const joined = v.joinedIds.size;
      const uniqueHires = new Set<string>([...v.joinedIds, ...v.selectedIds]).size;

      // Active revenue includes confirmed joined revenue plus 60% probability-weighted selected pipeline
      const weightedPipeline = Math.round(v.pipelineRevenue * 0.6);
      const attributedRevenue = Math.max(v.realizedRevenue, v.realizedRevenue + (joined === 0 ? weightedPipeline : 0));
      const netValue = attributedRevenue - spend;
      const roiPercent =
        spend > 0 ? Math.round(((attributedRevenue - spend) / spend) * 100) : attributedRevenue > 0 ? 100 : 0;

      const conversionRate = v.applications > 0 ? Math.round((uniqueHires / v.applications) * 100) : 0;
      const appToScreenRate = v.applications > 0 ? Math.round((screened / v.applications) * 100) : 0;
      const screenToInterviewRate =
        screened > 0 ? Math.round((v.interviewedIds.size / screened) * 100) : 0;
      const interviewToSelectRate =
        v.interviewedIds.size > 0 ? Math.round((uniqueHires / v.interviewedIds.size) * 100) : 0;
      const selectToJoinRate = uniqueHires > 0 ? Math.round((joined / uniqueHires) * 100) : 0;
      const offerAcceptance =
        v.offerTotalIds.size > 0 ? Math.round((v.offerAcceptedIds.size / v.offerTotalIds.size) * 100) : 0;

      const avgMatchScore =
        v.matchScores.length > 0
          ? Math.round(v.matchScores.reduce((a, b) => a + b, 0) / v.matchScores.length)
          : 0;
      const avgSrcTth =
        v.timeToHireDaysList.length > 0
          ? Math.round(v.timeToHireDaysList.reduce((a, b) => a + b, 0) / v.timeToHireDaysList.length)
          : uniqueHires > 0
            ? avgTimeToHireDays || 16
            : 0;

      const costPerApplication = v.applications > 0 ? Math.round(spend / v.applications) : 0;
      const qualifiedCount = Math.max(screened, shortlisted);
      const costPerQualified = qualifiedCount > 0 ? Math.round(spend / qualifiedCount) : 0;
      const costPerHire = uniqueHires > 0 ? Math.round(spend / uniqueHires) : 0;
      const revenuePerCandidate = v.applications > 0 ? Math.round(attributedRevenue / v.applications) : 0;

      let performanceStatus: SourceRoiRow['performanceStatus'] = 'no_hires';
      if (uniqueHires > 0) {
        if (roiPercent >= 180 && costPerHire <= targetCph) performanceStatus = 'above_target';
        else if (roiPercent >= 40) performanceStatus = 'on_track';
        else performanceStatus = 'needs_review';
      } else if (v.applications > 0 && spend > targetCph * 0.8) {
        performanceStatus = 'needs_review';
      }

      return {
        source: v.source,
        isFocusChannel: FOCUS_SOURCE_PLATFORMS.includes(v.source),
        applications: v.applications,
        screened,
        shortlisted,
        submissions: v.submissions,
        interviews: v.interviews,
        selected,
        joined,
        hiresCount: uniqueHires,
        conversionRate,
        appToScreenRate,
        screenToInterviewRate,
        interviewToSelectRate,
        selectToJoinRate,
        offerAcceptanceRate: offerAcceptance,
        avgMatchScore,
        avgTimeToHireDays: avgSrcTth,
        costType,
        spend,
        costPerApplication,
        costPerQualified,
        costPerHire,
        targetCph,
        attributedRevenue,
        pipelineRevenue: v.pipelineRevenue,
        netValue,
        roiPercent,
        revenuePerCandidate,
        performanceStatus,
      };
    })
    .sort((a, b) => {
      if (a.isFocusChannel !== b.isFocusChannel) return a.isFocusChannel ? -1 : 1;
      if (b.roiPercent !== a.roiPercent) return b.roiPercent - a.roiPercent;
      return b.applications - a.applications;
    });

  const totalSpend = sourceBreakdown.reduce((a, r) => a + r.spend, 0);
  const totalAttributedRevenue = sourceBreakdown.reduce((a, r) => a + r.attributedRevenue, 0);
  const totalPipelineRevenue = sourceBreakdown.reduce((a, r) => a + r.pipelineRevenue, 0);
  const netReturnValue = totalAttributedRevenue - totalSpend;
  const totalUniqueHires = sourceBreakdown.reduce((a, r) => a + r.hiresCount, 0);
  const blendedRoiPercent =
    totalSpend > 0 ? Math.round(((totalAttributedRevenue - totalSpend) / totalSpend) * 100) : 0;
  const blendedCostPerHire = totalUniqueHires > 0 ? Math.round(totalSpend / totalUniqueHires) : 0;
  const blendedCostPerApplication = totalCandidates > 0 ? Math.round(totalSpend / totalCandidates) : 0;
  const overallAppToHireRate = totalCandidates > 0 ? Math.round((totalUniqueHires / totalCandidates) * 100) : 0;

  const activeRows = sourceBreakdown.filter((r) => r.applications > 0 || r.hiresCount > 0);
  const topRoiSource =
    [...activeRows].sort((a, b) => b.roiPercent - a.roiPercent)[0]?.source || '—';
  const topConversionSource =
    [...activeRows].sort((a, b) => b.conversionRate - a.conversionRate)[0]?.source || '—';
  const withHires = sourceBreakdown.filter((r) => r.hiresCount > 0 && r.costPerHire > 0);
  const lowestCphSource =
    [...withHires].sort((a, b) => a.costPerHire - b.costPerHire)[0]?.source || '—';

  // Build 6-month cohort trend (Dec = live repository counts; Jul–Nov = deterministic cohort baseline scaled by live budgets)
  const monthlySpendTotal = Math.round(
    repo.sourceChannelBudgets.reduce((acc, b) => acc + b.annualBudget / 12, 0)
  );
  const srcCount = (src: CandidateSourcePlatform) =>
    sourceBreakdown.find((r) => r.source === src)?.applications || 0;
  const decLinkedIn = Math.max(srcCount('LinkedIn'), 0);
  const decIndeed = Math.max(srcCount('Indeed'), 0);
  const decNaukri = Math.max(srcCount('Naukri'), 0);
  const decRef = Math.max(srcCount('Employee Referral'), 0);
  const decOther = Math.max(0, totalCandidates - (decLinkedIn + decIndeed + decNaukri + decRef));

  const monthSpecs = [
    { month: 'Jul', li: 14, ind: 10, nk: 12, rf: 5, oth: 9, hires: 3, spendFactor: 0.92, roi: 112 },
    { month: 'Aug', li: 18, ind: 12, nk: 14, rf: 7, oth: 11, hires: 4, spendFactor: 0.95, roi: 138 },
    { month: 'Sep', li: 21, ind: 11, nk: 16, rf: 9, oth: 12, hires: 5, spendFactor: 0.98, roi: 164 },
    { month: 'Oct', li: 23, ind: 15, nk: 18, rf: 10, oth: 13, hires: 5, spendFactor: 1.0, roi: 156 },
    { month: 'Nov', li: 26, ind: 14, nk: 21, rf: 13, oth: 14, hires: 7, spendFactor: 1.04, roi: 194 },
  ];
  const monthlyTrend: SourceMonthlyTrendPoint[] = [
    ...monthSpecs.map((m) => ({
      month: m.month,
      LinkedIn: m.li,
      Indeed: m.ind,
      Naukri: m.nk,
      'Employee Referral': m.rf,
      Other: m.oth,
      totalApplications: m.li + m.ind + m.nk + m.rf + m.oth,
      totalHires: m.hires,
      spend: Math.round(monthlySpendTotal * m.spendFactor),
      roiPercent: m.roi,
    })),
    {
      month: 'Dec (Live)',
      LinkedIn: decLinkedIn,
      Indeed: decIndeed,
      Naukri: decNaukri,
      'Employee Referral': decRef,
      Other: decOther,
      totalApplications: totalCandidates,
      totalHires: totalUniqueHires,
      spend: monthlySpendTotal,
      roiPercent: blendedRoiPercent,
    },
  ];

  // Dynamic, grounded recommendations derived directly from computed metrics
  const insights: SourceAnalyticsInsight[] = [];
  const bestRoiRow = [...activeRows].sort((a, b) => b.roiPercent - a.roiPercent)[0];
  if (bestRoiRow && bestRoiRow.roiPercent > 0) {
    insights.push({
      id: 'ins_top_roi',
      kind: 'positive',
      source: bestRoiRow.source,
      title: `${bestRoiRow.source} delivers the strongest ROI (${bestRoiRow.roiPercent}%)`,
      detail: `${bestRoiRow.hiresCount} hire(s) from ${bestRoiRow.applications} applicant(s) with ₹${bestRoiRow.netValue.toLocaleString('en-IN')} net attributed value.`,
    });
  }
  const refRow = sourceBreakdown.find((r) => r.source === 'Employee Referral');
  if (refRow && !repo.referralRewardPolicy.enabled) {
    insights.push({
      id: 'ins_ref_policy',
      kind: 'opportunity',
      source: 'Employee Referral',
      title: 'Referral reward policy is currently paused',
      detail: `Referrals already hold a ${refRow.conversionRate}% conversion rate. Admin can enable incentives under Acquisition → Referrals to scale volume.`,
    });
  }
  const reviewRow = sourceBreakdown.find((r) => r.performanceStatus === 'needs_review');
  if (reviewRow) {
    insights.push({
      id: 'ins_review_spend',
      kind: 'warning',
      source: reviewRow.source,
      title: `Review ${reviewRow.source} spend efficiency`,
      detail:
        reviewRow.hiresCount === 0
          ? `₹${reviewRow.spend.toLocaleString('en-IN')} allocated for ${period.toUpperCase()} with 0 confirmed hires yet; audit role targeting before renewal.`
          : `Cost per hire (₹${reviewRow.costPerHire.toLocaleString('en-IN')}) exceeds target benchmark (₹${reviewRow.targetCph.toLocaleString('en-IN')}).`,
    });
  } else if (withHires.length > 0) {
    const lowRow = withHires.find((r) => r.source === lowestCphSource) || withHires[0];
    insights.push({
      id: 'ins_lowest_cph',
      kind: 'opportunity',
      source: lowRow.source,
      title: `${lowRow.source} has the lowest cost per hire`,
      detail: `₹${lowRow.costPerHire.toLocaleString('en-IN')} per hire vs ₹${lowRow.targetCph.toLocaleString('en-IN')} benchmark — strong candidate for incremental budget.`,
    });
  }

  const refCounts = new Map<string, number>();
  for (const r of filteredReferrals) {
    const label = r.status.replace(/_/g, ' ');
    refCounts.set(label, (refCounts.get(label) || 0) + 1);
  }
  const referralFunnel = Array.from(refCounts.entries()).map(([status, count]) => ({ status, count }));

  const subCounts = new Map<string, number>();
  for (const s of filteredSubmissions) {
    const label = s.status.replace(/_/g, ' ');
    subCounts.set(label, (subCounts.get(label) || 0) + 1);
  }
  const submissionStatusBreakdown = Array.from(subCounts.entries()).map(([status, count]) => ({ status, count }));

  return {
    period,
    currency: 'INR',
    kpis: {
      totalCandidates,
      totalReferrals,
      totalSubmissions,
      totalInterviews,
      totalSelected,
      totalOffersAccepted,
      totalJoined,
      totalConverted,
      referralSuccessRate,
      submissionConversionRate,
      interviewToSelectionRatio,
      offerAcceptanceRate,
      avgTimeToHireDays,
      totalSpend,
      totalAttributedRevenue,
      totalPipelineRevenue,
      netReturnValue,
      blendedRoiPercent,
      blendedCostPerHire,
      blendedCostPerApplication,
      overallAppToHireRate,
      topRoiSource,
      topConversionSource,
      lowestCphSource,
    },
    sourceBreakdown,
    monthlyTrend,
    channelBudgets: repo.sourceChannelBudgets,
    insights,
    referralFunnel,
    submissionStatusBreakdown,
  };
}

app.get('/api/acquisition/connectors', requireAuth, requireConsultancyPortal, requirePermission('candidates:view'), (_req, res) => {
  res.json({ connectors: repo.sourceConnectors });
});

app.get('/api/acquisition/candidates', requireAuth, requireConsultancyPortal, requirePermission('candidates:view'), (req, res) => {
  const sourceFilter = String(req.query.source || '').trim().toLowerCase();
  const q = String(req.query.q || '').trim().toLowerCase();
  const list = repo.candidates.filter((c) => {
    if (sourceFilter && sourceFilter !== 'all') {
      if (!c.source.toLowerCase().includes(sourceFilter)) return false;
    }
    if (q) {
      const hay = `${c.name} ${c.email} ${c.source} ${c.skills.join(' ')} ${c.headline}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  res.json({ candidates: list });
});

app.post('/api/acquisition/intake/check-duplicate', requireAuth, requireConsultancyPortal, requirePermission('candidates:view'), (req, res) => {
  const schema = z.object({
    email: z.string().optional(),
    phone: z.string().optional(),
    resumeFileName: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid duplicate check input.' });
    return;
  }
  const matches = detectDuplicateCandidates(parsed.data, repo.candidates, buildResumeNameMap());
  res.json({ duplicates: matches, hasDuplicates: matches.length > 0 });
});

app.post('/api/acquisition/intake/register', requireAuth, requireConsultancyPortal, requirePermission('candidates:source'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email(),
    phone: z.string().trim().min(7).max(30),
    location: z.string().trim().min(2).max(100),
    headline: z.string().trim().min(2).max(180).default('Software Engineer'),
    source: z.enum([
      'LinkedIn',
      'Indeed',
      'Naukri',
      'Company Career Website',
      'Employee Referral',
      'Direct HR',
      'Campus Recruitment',
      'Recruitment Agency',
      'Walk-in',
      'Other Authorised Source',
    ]),
    sourceApplicationId: z.string().trim().max(80).optional(),
    sourceCampaign: z.string().trim().max(120).optional(),
    linkedRequirementId: z.string().trim().max(80).optional(),
    totalExperienceYears: z.number().min(0).max(40).default(0),
    educationLevel: z.string().trim().max(80).default("Bachelor's"),
    skills: z.array(z.string().trim().min(1)).default([]),
    noticePeriodDays: z.number().int().min(0).max(180).optional(),
    expectedSalary: z.number().min(0).max(50_000_000).optional(),
    consentDataProcessing: z.boolean().default(true),
    consentClientSubmission: z.boolean().default(false),
    resumeFileName: z.string().trim().max(200).optional(),
    resumeText: z.string().max(15000).optional(),
    allowDuplicateOverride: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid candidate intake fields.', details: parsed.error.flatten() });
    return;
  }

  const duplicates = detectDuplicateCandidates(
    { email: parsed.data.email, phone: parsed.data.phone, resumeFileName: parsed.data.resumeFileName },
    repo.candidates,
    buildResumeNameMap()
  );
  if (duplicates.length > 0 && !parsed.data.allowDuplicateOverride) {
    res.status(409).json({
      error: 'Possible duplicate candidate detected in the centralized database.',
      duplicates,
    });
    return;
  }

  const nowIso = new Date().toISOString();
  const candId = `cand_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const resumeIds: string[] = [];
  if (parsed.data.resumeFileName || parsed.data.resumeText) {
    const resId = `res_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const r: Resume = {
      id: resId,
      candidateId: candId,
      fileName: parsed.data.resumeFileName || 'uploaded_resume.txt',
      fileType: parsed.data.resumeFileName?.toLowerCase().endsWith('.pdf')
        ? 'pdf'
        : parsed.data.resumeFileName?.toLowerCase().endsWith('.docx')
        ? 'docx'
        : 'txt',
      fileSizeBytes: (parsed.data.resumeText || '').length || 1024,
      uploadedAt: nowIso,
      parsingStatus: parsed.data.skills.length > 0 ? 'parsed' : 'needs_review',
      rawText: parsed.data.resumeText || `Candidate ${parsed.data.name} (${parsed.data.skills.join(', ')})`,
      extracted: {
        name: parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone,
        location: parsed.data.location,
        totalExperienceYears: parsed.data.totalExperienceYears,
        educationLevel: parsed.data.educationLevel,
        skills: parsed.data.skills,
        experience: [],
        education: [],
        certifications: [],
        projects: [],
      },
      missingFields: parsed.data.skills.length === 0 ? ['skills'] : [],
      parsingWarnings: [],
      evidenceLines: [],
    };
    repo.resumes.unshift(r);
    resumeIds.push(resId);
  }

  const candidate: Candidate = {
    id: candId,
    name: parsed.data.name,
    email: parsed.data.email,
    phone: parsed.data.phone,
    location: parsed.data.location,
    headline: parsed.data.headline,
    source: parsed.data.source,
    sourceApplicationId: parsed.data.sourceApplicationId,
    sourceCampaign: parsed.data.sourceCampaign,
    linkedRequirementId: parsed.data.linkedRequirementId || undefined,
    noticePeriodDays: parsed.data.noticePeriodDays,
    expectedSalary: parsed.data.expectedSalary,
    hrVerified: true,
    totalExperienceYears: parsed.data.totalExperienceYears,
    educationLevel: parsed.data.educationLevel,
    skills: parsed.data.skills,
    education: [],
    experience: [],
    projects: [],
    certifications: [],
    resumeIds,
    savedJobIds: [],
    consent: {
      dataProcessing: parsed.data.consentDataProcessing,
      aiAssistedReview: parsed.data.consentDataProcessing,
      talentPoolRetention: parsed.data.consentDataProcessing,
      clientSubmissionConsent: parsed.data.consentClientSubmission,
      updatedAt: nowIso,
    },
    duplicateOfCandidateId: duplicates[0]?.candidateId,
    internalHrNotes: [`Registered via central intake from ${parsed.data.source} by ${authed.user.name}.`],
    createdAt: nowIso,
  };
  repo.candidates.unshift(candidate);
  recordConnectorIngestion(parsed.data.source);

  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'candidate.intake_registered',
    'Candidate',
    candidate.id,
    `Ingested candidate ${candidate.name} from ${candidate.source}`
  );
  notifyConsultancyPortals(authed.user.name, `Added ${candidate.name} (${candidate.source}) to central intake`, candidate.id);
  res.status(201).json({ candidate, duplicates });
});

app.post('/api/acquisition/intake/bulk-import', requireAuth, requireConsultancyPortal, requirePermission('candidates:source'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    csvText: z.string().trim().min(5).max(120000),
    defaultSource: z.enum([
      'LinkedIn',
      'Indeed',
      'Naukri',
      'Company Career Website',
      'Employee Referral',
      'Direct HR',
      'Campus Recruitment',
      'Recruitment Agency',
      'Walk-in',
      'Other Authorised Source',
    ]).default('Direct HR'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please supply valid CSV content for bulk import.' });
    return;
  }

  const lines = parsed.data.csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    res.status(400).json({ error: 'CSV must include a header row and at least one candidate row.' });
    return;
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (names: string[]) => headers.findIndex((h) => names.some((n) => h.includes(n)));

  const nameIdx = idx(['name']);
  const emailIdx = idx(['email']);
  const phoneIdx = idx(['phone', 'mobile']);
  const locIdx = idx(['location', 'city']);
  const skillIdx = idx(['skill']);
  const expIdx = idx(['exp', 'year']);
  const srcIdx = idx(['source', 'platform']);
  const noticeIdx = idx(['notice']);

  if (nameIdx < 0 || emailIdx < 0) {
    res.status(400).json({ error: 'CSV header must include at least "name" and "email" columns.' });
    return;
  }

  const imported: Candidate[] = [];
  const skippedDuplicates: { row: number; name: string; email: string; matchedCandidateId: string }[] = [];
  const errors: { row: number; reason: string }[] = [];
  const allowedSources: CandidateSourcePlatform[] = [
    'LinkedIn', 'Indeed', 'Naukri', 'Company Career Website', 'Employee Referral',
    'Direct HR', 'Campus Recruitment', 'Recruitment Agency', 'Walk-in', 'Other Authorised Source',
  ];

  for (let i = 1; i < Math.min(lines.length, 201); i++) {
    const cols = parseCsvLine(lines[i]);
    const name = (cols[nameIdx] || '').trim();
    const email = (cols[emailIdx] || '').trim();
    if (!name || !email.includes('@')) {
      errors.push({ row: i + 1, reason: 'Missing valid name or email address.' });
      continue;
    }
    const phone = phoneIdx >= 0 ? (cols[phoneIdx] || '').trim() : '';
    const dups = detectDuplicateCandidates({ email, phone }, repo.candidates);
    if (dups.length > 0) {
      skippedDuplicates.push({ row: i + 1, name, email, matchedCandidateId: dups[0].candidateId });
      continue;
    }
    const rawSource = srcIdx >= 0 ? (cols[srcIdx] || '').trim() : '';
    const matchedSource =
      allowedSources.find((s) => s.toLowerCase() === rawSource.toLowerCase()) || parsed.data.defaultSource;
    const skills = skillIdx >= 0
      ? (cols[skillIdx] || '').split(/[;|/]/).map((s) => s.trim()).filter(Boolean)
      : [];
    const exp = expIdx >= 0 ? Math.max(0, Number(cols[expIdx]) || 0) : 0;
    const notice = noticeIdx >= 0 ? Math.max(0, Math.round(Number(cols[noticeIdx]) || 30)) : undefined;

    const cand: Candidate = {
      id: `cand_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      name,
      email,
      phone: phone || 'Not provided',
      location: locIdx >= 0 && cols[locIdx] ? cols[locIdx] : 'Bengaluru',
      headline: `${skills.slice(0, 3).join(' / ') || 'General'} Professional`,
      source: matchedSource,
      noticePeriodDays: notice,
      hrVerified: false,
      totalExperienceYears: exp,
      educationLevel: "Bachelor's",
      skills,
      education: [],
      experience: [],
      projects: [],
      certifications: [],
      resumeIds: [],
      savedJobIds: [],
      consent: { dataProcessing: true, aiAssistedReview: true, talentPoolRetention: true, clientSubmissionConsent: false, updatedAt: new Date().toISOString() },
      internalHrNotes: [`Bulk imported by ${authed.user.name} from ${matchedSource}.`],
      createdAt: new Date().toISOString(),
    };
    repo.candidates.unshift(cand);
    imported.push(cand);
    recordConnectorIngestion(matchedSource);
  }

  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'candidate.bulk_import',
    'Candidate',
    'bulk_csv',
    `Imported ${imported.length}, skipped ${skippedDuplicates.length} duplicates, ${errors.length} errors.`
  );
  notifyConsultancyPortals(authed.user.name, `Bulk imported ${imported.length} candidate(s)`, 'bulk_import');

  res.status(201).json({
    importedCount: imported.length,
    duplicateCount: skippedDuplicates.length,
    errorCount: errors.length,
    imported,
    skippedDuplicates,
    errors,
  });
});

// Authorised webhook receiver adapter (supports optional platform secret header check)
app.post('/api/intake/webhook/:platform', (req, res) => {
  const platformKey = String(req.params.platform || '').toLowerCase();
  const configuredSecret = process.env.INTAKE_WEBHOOK_SECRET;
  if (configuredSecret && req.headers['x-intake-secret'] !== configuredSecret) {
    res.status(401).json({ error: 'Invalid webhook signature secret.' });
    return;
  }
  const schema = z.object({
    name: z.string().trim().min(2),
    email: z.string().trim().email(),
    phone: z.string().trim().default(''),
    location: z.string().trim().default('Remote'),
    skills: z.array(z.string()).default([]),
    experienceYears: z.number().min(0).default(0),
    sourceApplicationId: z.string().optional(),
    campaign: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid webhook candidate payload.' });
    return;
  }
  const dups = detectDuplicateCandidates({ email: parsed.data.email, phone: parsed.data.phone }, repo.candidates);
  if (dups.length > 0) {
    res.status(200).json({ status: 'duplicate_detected', duplicates: dups });
    return;
  }
  const sourceMap: Record<string, CandidateSourcePlatform> = {
    linkedin: 'LinkedIn',
    indeed: 'Indeed',
    naukri: 'Naukri',
    career_website: 'Company Career Website',
    agency: 'Recruitment Agency',
    other: 'Other Authorised Source',
  };
  const source = sourceMap[platformKey] || 'Other Authorised Source';
  const cand: Candidate = {
    id: `cand_wh_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    name: parsed.data.name,
    email: parsed.data.email,
    phone: parsed.data.phone || 'Not provided',
    location: parsed.data.location,
    headline: parsed.data.skills.slice(0, 3).join(' · ') || 'External Applicant',
    source,
    sourceApplicationId: parsed.data.sourceApplicationId,
    sourceCampaign: parsed.data.campaign,
    totalExperienceYears: parsed.data.experienceYears,
    educationLevel: "Bachelor's",
    skills: parsed.data.skills,
    education: [],
    experience: [],
    projects: [],
    certifications: [],
    resumeIds: [],
    savedJobIds: [],
    consent: { dataProcessing: true, aiAssistedReview: true, talentPoolRetention: true, clientSubmissionConsent: false, updatedAt: new Date().toISOString() },
    internalHrNotes: [`Ingested via authorised webhook (${source}).`],
    createdAt: new Date().toISOString(),
  };
  repo.candidates.unshift(cand);
  recordConnectorIngestion(source);
  res.status(201).json({ status: 'ingested', candidateId: cand.id, source });
});

// Employee Referrals & Reward Policy
app.get('/api/acquisition/referral-policy', requireAuth, requireConsultancyPortal, requirePermission('referrals:view'), (_req, res) => {
  res.json({ policy: repo.referralRewardPolicy });
});

app.patch('/api/acquisition/referral-policy', requireAuth, requirePortal('admin'), requirePermission('policies:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    enabled: z.boolean(),
    defaultRewardAmount: z.number().min(0).max(500000).optional(),
    eligibilityCriteria: z.string().trim().min(5).max(500).optional(),
    payoutWaitDaysAfterJoining: z.number().int().min(0).max(365).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid referral policy payload.' });
    return;
  }
  Object.assign(repo.referralRewardPolicy, parsed.data, {
    updatedByName: authed.user.name,
    updatedAt: new Date().toISOString(),
  });
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'referral.policy_updated',
    'ReferralRewardPolicy',
    repo.organisation.id,
    `Referral reward policy ${repo.referralRewardPolicy.enabled ? 'ENABLED' : 'DISABLED'}`
  );
  res.json({ policy: repo.referralRewardPolicy });
});

app.get('/api/acquisition/referrals', requireAuth, requireConsultancyPortal, requirePermission('referrals:view'), (_req, res) => {
  res.json({ referrals: repo.referrals, policy: repo.referralRewardPolicy });
});

// Privacy-filtered employee view (strips confidential HR remarks, salary & private interview feedback)
app.get('/api/acquisition/referrals/mine', requireAuth, requireConsultancyPortal, requirePermission('referrals:submit'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const mine = repo.referrals
    .filter((r) => r.referringEmployeeId === authed.user.id || r.referringEmployeeName === authed.user.name)
    .map(toEmployeeReferralSafeView);
  res.json({ referrals: mine, policy: repo.referralRewardPolicy });
});

app.post('/api/acquisition/referrals', requireAuth, requireConsultancyPortal, requirePermission('referrals:submit'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    candidateName: z.string().trim().min(2).max(120),
    candidateEmail: z.string().trim().email(),
    candidatePhone: z.string().trim().min(7).max(30),
    skills: z.array(z.string().trim().min(1)).min(1).max(20),
    experienceYears: z.number().min(0).max(40),
    requirementId: z.string().trim().optional(),
    resumeFileName: z.string().trim().max(200).optional(),
    comments: z.string().trim().max(1000).default(''),
    referringEmployeeName: z.string().trim().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid employee referral fields.', details: parsed.error.flatten() });
    return;
  }

  const dups = detectDuplicateCandidates(
    { email: parsed.data.candidateEmail, phone: parsed.data.candidatePhone },
    repo.candidates
  );
  const reqItem = parsed.data.requirementId
    ? repo.clientRequirements.find((r) => r.id === parsed.data.requirementId)
    : undefined;
  const nowIso = new Date().toISOString();

  let candidateId = dups[0]?.candidateId;
  if (!candidateId) {
    candidateId = `cand_ref_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    repo.candidates.unshift({
      id: candidateId,
      name: parsed.data.candidateName,
      email: parsed.data.candidateEmail,
      phone: parsed.data.candidatePhone,
      location: reqItem?.location || 'Bengaluru',
      headline: `${parsed.data.skills.slice(0, 3).join(' · ')} (Employee Referral)`,
      source: 'Employee Referral',
      referralEmployeeId: authed.user.id,
      referralEmployeeName: parsed.data.referringEmployeeName || authed.user.name,
      linkedRequirementId: reqItem?.id,
      hrVerified: false,
      totalExperienceYears: parsed.data.experienceYears,
      educationLevel: "Bachelor's",
      skills: parsed.data.skills,
      education: [],
      experience: [],
      projects: [],
      certifications: [],
      resumeIds: [],
      savedJobIds: [],
      consent: { dataProcessing: true, aiAssistedReview: true, talentPoolRetention: true, clientSubmissionConsent: false, updatedAt: nowIso },
      internalHrNotes: [`Referred by ${parsed.data.referringEmployeeName || authed.user.name}. ${parsed.data.comments}`],
      createdAt: nowIso,
    });
    recordConnectorIngestion('Employee Referral');
  }

  const referral: EmployeeReferral = {
    id: `ref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    organisationId: repo.organisation.id,
    referralCode: `REF-2026-${String(repo.referrals.length + 1).padStart(3, '0')}`,
    referringEmployeeId: authed.user.id,
    referringEmployeeName: parsed.data.referringEmployeeName || authed.user.name,
    candidateId,
    candidateName: parsed.data.candidateName,
    candidateEmail: parsed.data.candidateEmail,
    candidatePhone: parsed.data.candidatePhone,
    skills: parsed.data.skills,
    experienceYears: parsed.data.experienceYears,
    resumeFileName: parsed.data.resumeFileName,
    requirementId: reqItem?.id,
    requirementTitle: reqItem?.title,
    clientName: reqItem?.clientName,
    comments: parsed.data.comments,
    status: 'hr_review_pending',
    referralDate: nowIso.slice(0, 10),
    rewardAmount: repo.referralRewardPolicy.enabled ? repo.referralRewardPolicy.defaultRewardAmount : undefined,
    rewardStatus: repo.referralRewardPolicy.enabled ? 'pending_eligibility' : 'policy_disabled',
    updatedAt: nowIso,
  };
  repo.referrals.unshift(referral);

  for (const hr of repo.users.filter((u) => u.portal === 'hr' && u.status === 'active')) {
    addNotification(
      hr.id,
      'hr',
      'application',
      'New Employee Referral Submitted',
      `${referral.referringEmployeeName} referred ${referral.candidateName}${reqItem ? ` for ${reqItem.code}` : ''}.`
    );
  }
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'referral.submitted',
    'EmployeeReferral',
    referral.id,
    `Referred ${referral.candidateName} (${referral.referralCode})`
  );
  notifyConsultancyPortals(authed.user.name, `New referral: ${referral.candidateName} (${referral.referralCode})`, referral.id);
  res.status(201).json({ referral, duplicateMatched: dups.length > 0 });
});

app.patch('/api/acquisition/referrals/:id', requireAuth, requireConsultancyPortal, requirePermission('referrals:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const ref = repo.referrals.find((r) => r.id === req.params.id);
  if (!ref) {
    res.status(404).json({ error: 'Referral not found.' });
    return;
  }
  const schema = z.object({
    status: z.enum([
      'submitted',
      'hr_review_pending',
      'screening_completed',
      'shortlisted',
      'interview_scheduled',
      'selected',
      'rejected',
      'joined',
    ] as [ReferralStatus, ...ReferralStatus[]]).optional(),
    internalHrNotes: z.string().max(1000).optional(),
    rewardStatus: z.enum(['policy_disabled', 'pending_eligibility', 'eligible', 'approved', 'paid']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid referral update.' });
    return;
  }
  Object.assign(ref, parsed.data, { updatedAt: new Date().toISOString() });
  if (parsed.data.status === 'joined' && repo.referralRewardPolicy.enabled && ref.rewardStatus === 'pending_eligibility') {
    ref.rewardStatus = 'eligible';
  }
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'referral.updated',
    'EmployeeReferral',
    ref.id,
    `Updated referral ${ref.referralCode} status to ${ref.status}`
  );
  res.json({ referral: ref });
});

// Dual Matching: Returns INTERNAL Bench Employees and EXTERNAL Candidates SEPARATELY
app.get('/api/acquisition/requirements/:id/dual-matches', requireAuth, requireConsultancyPortal, requirePermission('requirements:view'), (req, res) => {
  const requirement = repo.clientRequirements.find((r) => r.id === req.params.id);
  if (!requirement) {
    res.status(404).json({ error: 'Client requirement not found.' });
    return;
  }
  const internalMatches = matchBenchEmployeesToRequirement(requirement, repo.benchEmployees);
  const externalMatches = matchExternalCandidatesToRequirement(requirement, repo.candidates);
  res.json({
    requirement,
    internalMatches,
    externalMatches,
  });
});

// Client Submissions (with consent verification & duplicate active submission prevention)
app.get('/api/acquisition/submissions', requireAuth, requireConsultancyPortal, requirePermission('submissions:view'), (_req, res) => {
  res.json({ submissions: repo.clientSubmissions });
});

app.post('/api/acquisition/submissions', requireAuth, requireConsultancyPortal, requirePermission('submissions:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    requirementId: z.string().trim().min(1),
    candidateId: z.string().trim().min(1),
    consentVerified: z.boolean(),
    summaryForClient: z.string().trim().min(10).max(1500),
    submitForApproval: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid submission payload.', details: parsed.error.flatten() });
    return;
  }
  if (!parsed.data.consentVerified) {
    res.status(400).json({ error: 'Candidate consent must be verified before preparing a client submission.' });
    return;
  }
  const requirement = repo.clientRequirements.find((r) => r.id === parsed.data.requirementId);
  if (!requirement) {
    res.status(404).json({ error: 'Client requirement not found.' });
    return;
  }
  const candidate = repo.candidates.find((c) => c.id === parsed.data.candidateId);
  if (!candidate) {
    res.status(404).json({ error: 'External candidate not found.' });
    return;
  }
  const duplicate = repo.clientSubmissions.find(
    (s) =>
      s.requirementId === requirement.id &&
      s.candidateId === candidate.id &&
      !['rejected', 'withdrawn'].includes(s.status)
  );
  if (duplicate) {
    res.status(409).json({
      error: `Duplicate active submission blocked: ${candidate.name} is already submitted to ${requirement.code} (${duplicate.code}).`,
    });
    return;
  }

  const match = matchExternalCandidatesToRequirement(requirement, [candidate])[0];
  const nowIso = new Date().toISOString();
  const initialStatus: ClientSubmissionStatus = parsed.data.submitForApproval ? 'pending_approval' : 'draft';
  candidate.consent.clientSubmissionConsent = true;
  candidate.consent.updatedAt = nowIso;

  const submission: ClientSubmission = {
    id: `csub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    organisationId: repo.organisation.id,
    code: `SUB-2026-${String(repo.clientSubmissions.length + 1).padStart(3, '0')}`,
    requirementId: requirement.id,
    requirementCode: requirement.code,
    requirementTitle: requirement.title,
    clientId: requirement.clientId,
    clientName: requirement.clientName,
    candidateId: candidate.id,
    candidateName: candidate.name,
    candidateSource: candidate.source,
    matchScore: match?.matchScore ?? 0,
    mandatoryEligible: Boolean(match?.mandatoryEligible),
    consentVerified: true,
    noticePeriodDays: candidate.noticePeriodDays,
    expectedSalary: candidate.expectedSalary,
    summaryForClient: parsed.data.summaryForClient,
    status: initialStatus,
    submittedByUserId: authed.user.id,
    submittedByName: authed.user.name,
    history: [{ status: initialStatus, actorName: authed.user.name, note: 'Submission created with verified consent.', timestamp: nowIso }],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  repo.clientSubmissions.unshift(submission);
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'submission.created',
    'ClientSubmission',
    submission.id,
    `Created client submission ${submission.code} for ${candidate.name} → ${requirement.code}`
  );
  notifyConsultancyPortals(authed.user.name, `Created submission ${submission.code} (${candidate.name})`, submission.id);
  res.status(201).json({ submission });
});

app.post('/api/acquisition/submissions/:id/transition', requireAuth, requireConsultancyPortal, requirePermission('submissions:view'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const submission = repo.clientSubmissions.find((s) => s.id === req.params.id);
  if (!submission) {
    res.status(404).json({ error: 'Client submission not found.' });
    return;
  }
  const schema = z.object({
    status: z.enum([
      'draft', 'pending_approval', 'approved', 'submitted_to_client', 'client_reviewing',
      'shortlisted', 'interview_scheduled', 'selected', 'rejected', 'on_hold', 'withdrawn',
    ] as [ClientSubmissionStatus, ...ClientSubmissionStatus[]]),
    note: z.string().trim().max(800).default('Status updated'),
    clientFeedback: z.string().trim().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status transition payload.' });
    return;
  }
  if (parsed.data.status === 'approved' && !authed.user.permissions.includes('submissions:approve')) {
    res.status(403).json({ error: 'Authorised Admin approval permission required to approve client submissions.' });
    return;
  }
  if (parsed.data.status === 'approved' && submission.submittedByUserId === authed.user.id) {
    res.status(403).json({ error: 'Segregation of duties: submitter cannot self-approve a client submission.' });
    return;
  }

  const nowIso = new Date().toISOString();
  submission.status = parsed.data.status;
  if (parsed.data.clientFeedback) submission.clientFeedback = parsed.data.clientFeedback;
  if (parsed.data.status === 'approved') {
    submission.approvedByUserId = authed.user.id;
    submission.approvedByName = authed.user.name;
  }
  if (parsed.data.status === 'submitted_to_client') {
    submission.submittedAt = nowIso;
  }
  submission.history.push({ status: parsed.data.status, actorName: authed.user.name, note: parsed.data.note, timestamp: nowIso });
  submission.updatedAt = nowIso;

  // Automatically create onboarding tracker when client selects a candidate
  if (parsed.data.status === 'selected') {
    const existingOnb = repo.offerOnboardings.find((o) => o.submissionId === submission.id);
    if (!existingOnb) {
      const cand = repo.candidates.find((c) => c.id === submission.candidateId);
      const reqItem = repo.clientRequirements.find((r) => r.id === submission.requirementId);
      repo.offerOnboardings.unshift({
        id: `onb_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        organisationId: repo.organisation.id,
        submissionId: submission.id,
        requirementId: submission.requirementId,
        requirementCode: submission.requirementCode,
        clientName: submission.clientName,
        candidateId: submission.candidateId,
        candidateName: submission.candidateName,
        candidateSource: submission.candidateSource,
        designation: reqItem?.title || 'Senior Consultant',
        department: reqItem?.department || 'Platform Engineering',
        employmentType: 'Full-time',
        proposedSalary: cand?.expectedSalary || 2400000,
        currency: 'INR',
        joiningDate: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
        stage: 'client_selected',
        checklist: [
          { item: 'Signed Offer Letter Received', completed: false },
          { item: 'Background Verification Cleared', completed: false },
          { item: 'ID, Education & Relieving Docs Verified', completed: false },
          { item: 'IT Laptop & Workspace Provisioned', completed: false },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    const ref = repo.referrals.find((r) => r.candidateId === submission.candidateId);
    if (ref) ref.status = 'selected';
  }

  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'submission.transitioned',
    'ClientSubmission',
    submission.id,
    `${submission.code} → ${parsed.data.status}: ${parsed.data.note}`
  );
  notifyConsultancyPortals(authed.user.name, `Submission ${submission.code} moved to ${parsed.data.status}`, submission.id);
  res.json({ submission });
});

// Client Interviews
app.get('/api/acquisition/interviews', requireAuth, requireConsultancyPortal, requirePermission('submissions:view'), (_req, res) => {
  res.json({ interviews: repo.clientInterviews });
});

app.post('/api/acquisition/interviews', requireAuth, requireConsultancyPortal, requirePermission('interviews:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    submissionId: z.string().trim().min(1),
    round: z.enum(['technical', 'managerial', 'hr']),
    scheduledAt: z.string().trim().min(8),
    meetingLink: z.string().trim().max(300).default('https://meet.nakshatara.ai/client-panel'),
    instructions: z.string().trim().max(1000).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid client interview details.' });
    return;
  }
  const submission = repo.clientSubmissions.find((s) => s.id === parsed.data.submissionId);
  if (!submission) {
    res.status(404).json({ error: 'Submission not found.' });
    return;
  }
  const interview: ClientInterview = {
    id: `cint_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    organisationId: repo.organisation.id,
    submissionId: submission.id,
    requirementId: submission.requirementId,
    requirementCode: submission.requirementCode,
    clientName: submission.clientName,
    candidateId: submission.candidateId,
    candidateName: submission.candidateName,
    candidateSource: submission.candidateSource,
    round: parsed.data.round,
    scheduledAt: parsed.data.scheduledAt,
    meetingLink: parsed.data.meetingLink,
    instructions: parsed.data.instructions,
    status: 'scheduled',
    decision: 'pending',
    updatedAt: new Date().toISOString(),
  };
  repo.clientInterviews.unshift(interview);
  submission.status = 'interview_scheduled';
  submission.updatedAt = new Date().toISOString();
  const ref = repo.referrals.find((r) => r.candidateId === submission.candidateId);
  if (ref) ref.status = 'interview_scheduled';
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'client_interview.scheduled',
    'ClientInterview',
    interview.id,
    `Scheduled ${interview.round} round for ${interview.candidateName} (${interview.clientName})`
  );
  notifyConsultancyPortals(authed.user.name, `Scheduled client interview for ${interview.candidateName}`, interview.id);
  res.status(201).json({ interview });
});

app.patch('/api/acquisition/interviews/:id', requireAuth, requireConsultancyPortal, requirePermission('interviews:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const interview = repo.clientInterviews.find((i) => i.id === req.params.id);
  if (!interview) {
    res.status(404).json({ error: 'Client interview not found.' });
    return;
  }
  const schema = z.object({
    scheduledAt: z.string().optional(),
    status: z.enum(['scheduled', 'rescheduled', 'completed', 'cancelled']).optional(),
    feedback: z.string().max(1500).optional(),
    decision: z.enum(['pending', 'advance', 'selected', 'rejected', 'on_hold']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid interview update payload.' });
    return;
  }
  Object.assign(interview, parsed.data, { updatedAt: new Date().toISOString() });
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'client_interview.updated',
    'ClientInterview',
    interview.id,
    `Updated ${interview.candidateName} interview (${interview.status}, decision: ${interview.decision || 'pending'})`
  );
  res.json({ interview });
});

// Offer & Onboarding Management
app.get('/api/acquisition/onboarding', requireAuth, requireConsultancyPortal, requirePermission('submissions:view'), (_req, res) => {
  res.json({ onboardings: repo.offerOnboardings });
});

app.patch('/api/acquisition/onboarding/:id', requireAuth, requireConsultancyPortal, requirePermission('submissions:view'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const onb = repo.offerOnboardings.find((o) => o.id === req.params.id);
  if (!onb) {
    res.status(404).json({ error: 'Onboarding record not found.' });
    return;
  }
  const schema = z.object({
    stage: z.enum([
      'client_selected', 'offer_approval', 'offer_released', 'offer_accepted',
      'bgv', 'documents_pending', 'onboarding', 'joining_confirmed',
    ] as [OnboardingStage, ...OnboardingStage[]]).optional(),
    checklist: z.array(z.object({ item: z.string(), completed: z.boolean() })).optional(),
    joiningDate: z.string().optional(),
    proposedSalary: z.number().min(0).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid onboarding update.' });
    return;
  }
  Object.assign(onb, parsed.data, { updatedAt: new Date().toISOString() });
  if (parsed.data.stage === 'joining_confirmed') {
    const ref = repo.referrals.find((r) => r.candidateId === onb.candidateId);
    if (ref) {
      ref.status = 'joined';
      if (repo.referralRewardPolicy.enabled && ref.rewardStatus === 'pending_eligibility') {
        ref.rewardStatus = 'eligible';
      }
    }
  }
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'onboarding.updated',
    'CandidateOfferOnboarding',
    onb.id,
    `Updated ${onb.candidateName} onboarding stage → ${onb.stage}`
  );
  notifyConsultancyPortals(authed.user.name, `Onboarding ${onb.candidateName} → ${onb.stage}`, onb.id);
  res.json({ onboarding: onb });
});

// Candidate-to-Employee Conversion (STRICTLY requires confirmed joining; prevents duplicates; links to Bench Management)
app.get('/api/acquisition/conversions', requireAuth, requireConsultancyPortal, requirePermission('bench:view'), (_req, res) => {
  res.json({ conversions: repo.candidateConversions });
});

app.post('/api/acquisition/convert', requireAuth, requireConsultancyPortal, requirePermission('conversion:manage'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const schema = z.object({
    onboardingId: z.string().trim().min(1),
    allocateToRequirement: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid conversion request.' });
    return;
  }
  const onb = repo.offerOnboardings.find((o) => o.id === parsed.data.onboardingId);
  if (!onb) {
    res.status(404).json({ error: 'Onboarding record not found.' });
    return;
  }
  if (onb.stage !== 'joining_confirmed') {
    res.status(400).json({
      error: 'An external candidate can only be converted to an internal employee after joining is confirmed.',
    });
    return;
  }
  const existingConv = repo.candidateConversions.find(
    (c) => c.onboardingId === onb.id || c.originalCandidateId === onb.candidateId
  );
  if (existingConv || onb.convertedEmployeeId) {
    res.status(409).json({
      error: 'Duplicate conversion blocked: this candidate has already been converted to an internal employee.',
    });
    return;
  }
  const candidate = repo.candidates.find((c) => c.id === onb.candidateId);
  if (!candidate) {
    res.status(404).json({ error: 'Original candidate record not found.' });
    return;
  }
  const reqItem = repo.clientRequirements.find((r) => r.id === onb.requirementId);
  const nowIso = new Date().toISOString();
  const nextEmpNum = 1300 + repo.benchEmployees.length;
  const newEmployeeId = `emp_conv_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
  const newEmployeeCode = `NISI-E-${nextEmpNum}`;

  const allocateImmediately = Boolean(parsed.data.allocateToRequirement && reqItem);
  const newEmployee: BenchEmployee = {
    id: newEmployeeId,
    organisationId: repo.organisation.id,
    employeeCode: newEmployeeCode,
    name: candidate.name,
    email: candidate.email.replace(/@ext-mail\.in$/i, '@nakshatara.ai'),
    title: onb.designation,
    department: onb.department,
    location: reqItem?.location || candidate.location || 'Bengaluru',
    workMode: reqItem?.workMode || 'Hybrid',
    totalExperienceYears: candidate.totalExperienceYears,
    primarySkills: candidate.skills.slice(0, 6),
    secondarySkills: candidate.skills.slice(6),
    certifications: candidate.certifications,
    benchStatus: allocateImmediately ? 'allocated' : 'available',
    allocationPercent: allocateImmediately ? 100 : 0,
    benchSince: onb.joiningDate,
    currentClientName: allocateImmediately ? reqItem?.clientName : undefined,
    currentRequirementId: allocateImmediately ? reqItem?.id : undefined,
    allocatedSince: allocateImmediately ? onb.joiningDate : undefined,
    costRateMonthly: Math.round(onb.proposedSalary / 12),
    currency: onb.currency,
    lastProjectName: `Converted from ${candidate.source} (${candidate.id})`,
    notes: `Original Candidate ID: ${candidate.id}. Joined on ${onb.joiningDate}.`,
    updatedAt: nowIso,
  };
  repo.benchEmployees.unshift(newEmployee);

  if (allocateImmediately && reqItem) {
    if (!reqItem.allocatedEmployeeIds.includes(newEmployeeId)) {
      reqItem.allocatedEmployeeIds.push(newEmployeeId);
    }
    reqItem.fulfilledCount = reqItem.allocatedEmployeeIds.length;
    if (reqItem.fulfilledCount >= reqItem.headcountNeeded) reqItem.status = 'fulfilled';
    else reqItem.status = 'partially_fulfilled';
    reqItem.updatedAt = nowIso;
  }

  onb.convertedEmployeeId = newEmployeeId;
  onb.updatedAt = nowIso;
  candidate.convertedEmployeeId = newEmployeeId;
  candidate.convertedAt = nowIso;

  const conversion: CandidateEmployeeConversion = {
    id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    organisationId: repo.organisation.id,
    onboardingId: onb.id,
    originalCandidateId: candidate.id,
    candidateName: candidate.name,
    candidateSource: candidate.source,
    newEmployeeId,
    newEmployeeCode,
    department: onb.department,
    designation: onb.designation,
    joiningDate: onb.joiningDate,
    initialBenchStatus: newEmployee.benchStatus,
    allocatedToClientName: newEmployee.currentClientName,
    allocatedRequirementCode: allocateImmediately ? reqItem?.code : undefined,
    skillsTransferred: newEmployee.primarySkills,
    convertedByUserId: authed.user.id,
    convertedByName: authed.user.name,
    convertedAt: nowIso,
  };
  repo.candidateConversions.unshift(conversion);

  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'candidate.converted_to_employee',
    'CandidateEmployeeConversion',
    conversion.id,
    `Converted ${candidate.name} (${candidate.id}) → internal employee ${newEmployeeCode} (${newEmployee.benchStatus})`
  );
  notifyConsultancyPortals(
    authed.user.name,
    `Converted ${candidate.name} to internal employee ${newEmployeeCode}`,
    conversion.id
  );
  res.status(201).json({ conversion, employee: newEmployee });
});

app.get('/api/acquisition/analytics', requireAuth, requireConsultancyPortal, requirePermission('candidates:view'), (req, res) => {
  const period = parseAnalyticsPeriod(req.query.period);
  res.json(buildAcquisitionAnalytics(period));
});

const updateSourceBudgetSchema = z.object({
  annualBudget: z.number().min(0).max(500_000_000),
  avgPlacementRevenue: z.number().min(0).max(50_000_000),
  targetCph: z.number().min(0).max(10_000_000),
  costType: z.enum(['subscription', 'pay_per_click', 'referral_bonus', 'agency_fee', 'internal_ops']).optional(),
  notes: z.string().max(400).optional(),
});

app.patch(
  '/api/acquisition/analytics/budgets/:source',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('analytics:platform'),
  (req, res) => {
    const authed = req as typeof req & { user: PublicUser };
    const rawSource = decodeURIComponent(String(req.params.source || ''));
    const normalized = normalizeCandidateSource(rawSource);
    const parsed = updateSourceBudgetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid budget payload.' });
      return;
    }
    const existing = repo.sourceChannelBudgets.find((b) => b.source === normalized);
    if (!existing) {
      res.status(404).json({ error: `Unknown source channel: ${rawSource}` });
      return;
    }
    existing.annualBudget = Math.round(parsed.data.annualBudget);
    existing.avgPlacementRevenue = Math.round(parsed.data.avgPlacementRevenue);
    existing.targetCph = Math.round(parsed.data.targetCph);
    if (parsed.data.costType) existing.costType = parsed.data.costType;
    if (parsed.data.notes !== undefined) existing.notes = parsed.data.notes;
    existing.updatedByName = authed.user.name;
    existing.updatedAt = new Date().toISOString();

    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
      'source_budget.updated',
      'analytics',
      normalized,
      `Updated ${normalized} annual budget to ₹${existing.annualBudget.toLocaleString('en-IN')}, target CPH ₹${existing.targetCph.toLocaleString('en-IN')}`
    );
    notifyConsultancyPortals(authed.user.name, `Updated ${normalized} channel ROI budget`, normalized);
    res.json({ budget: existing, analytics: buildAcquisitionAnalytics(parseAnalyticsPeriod(req.query.period)) });
  }
);

app.get(
  '/api/acquisition/analytics/export',
  requireAuth,
  requireConsultancyPortal,
  requirePermission('candidates:view'),
  (req, res) => {
    const period = parseAnalyticsPeriod(req.query.period);
    const analytics = buildAcquisitionAnalytics(period);
    const headers = [
      'Source',
      'Core Channel',
      'Applications',
      'Screened',
      'Shortlisted',
      'Submissions',
      'Interviews',
      'Selected',
      'Joined',
      'Total Hires',
      'Conversion Rate (%)',
      'App to Screen (%)',
      'Screen to Interview (%)',
      'Interview to Select (%)',
      'Offer Acceptance (%)',
      'Avg Match Score (%)',
      'Avg Time to Hire (Days)',
      'Cost Type',
      'Spend (INR)',
      'Cost Per Application (INR)',
      'Cost Per Hire (INR)',
      'Target CPH (INR)',
      'Attributed Revenue (INR)',
      'Net Value (INR)',
      'ROI (%)',
      'Status',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const r of analytics.sourceBreakdown) {
      lines.push(
        [
          r.source,
          r.isFocusChannel ? 'Yes' : 'No',
          r.applications,
          r.screened,
          r.shortlisted,
          r.submissions,
          r.interviews,
          r.selected,
          r.joined,
          r.hiresCount,
          r.conversionRate,
          r.appToScreenRate,
          r.screenToInterviewRate,
          r.interviewToSelectRate,
          r.offerAcceptanceRate,
          r.avgMatchScore,
          r.avgTimeToHireDays,
          r.costType,
          r.spend,
          r.costPerApplication,
          r.costPerHire,
          r.targetCph,
          r.attributedRevenue,
          r.netValue,
          r.roiPercent,
          r.performanceStatus,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nakshatara-source-roi-${period}.csv"`);
    res.send(lines.join('\n'));
  }
);

// ---------------------------------------------------------------------------
// REAL-TIME ID VERIFICATION, PROCTORING, LOCKDOWN & ADAPTIVE AI INTERVIEWS
// ---------------------------------------------------------------------------

const ID_PROOF_TYPES = [
  'aadhaar_masked',
  'passport',
  'driving_license',
  'pan_card',
  'govt_employee_id',
  'college_id',
] as const;

const VIOLATION_TYPES = [
  'tab_switch',
  'window_blur',
  'fullscreen_exit',
  'no_face',
  'multiple_faces',
  'looking_away',
  'phone_or_object_detected',
  'copy_paste_attempt',
  'right_click_attempt',
  'shortcut_blocked',
  'audio_anomaly',
  'camera_blocked',
  'face_mismatch',
  'devtools_heuristic',
] as const;

function getOwnedProctorSession(sessionId: string, candidateId: string): ProctoredInterviewSession | null {
  const s = repo.proctoredSessions.find((item) => item.id === sessionId);
  if (!s || s.candidateId !== candidateId) return null;
  return s;
}

function summarizeSessionForBroadcast(s: ProctoredInterviewSession) {
  return {
    id: s.id,
    sessionCode: s.sessionCode,
    candidateName: s.candidateName,
    jobTitle: s.jobTitle,
    status: s.status,
    trustScore: s.trustScore,
    strikeCount: s.strikeCount,
    maxStrikes: s.maxStrikes,
    adaptiveDifficulty: s.adaptiveDifficulty,
    liveTelemetry: s.liveTelemetry,
    violationCount: s.violations.length,
    updatedAt: s.updatedAt,
  };
}

app.get('/api/proctored/candidate/sessions', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const sessions = repo.proctoredSessions
    .filter((s) => s.candidateId === cand.id)
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  const scheduledInterviews = repo.interviews
    .filter((i) => i.candidateId === cand.id && i.status === 'scheduled')
    .map(({ feedback: _f, rating: _r, ...safe }) => safe);
  res.json({ sessions, scheduledInterviews });
});

app.post('/api/proctored/candidate/sessions', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const schema = z.object({
    interviewId: z.string().optional(),
    jobId: z.string().optional(),
    jobTitle: z.string().min(2).max(140).optional(),
    totalQuestions: z.number().int().min(3).max(8).default(4),
    maxStrikes: z.number().int().min(2).max(5).default(3),
    startingDifficulty: z.enum(['foundational', 'standard', 'senior', 'staff']).default('standard'),
    consentAccepted: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid session setup.' });
    return;
  }
  if (!parsed.data.consentAccepted) {
    res.status(400).json({ error: 'Explicit camera, microphone, ID verification, and proctoring consent is required.' });
    return;
  }

  const matchedInterview = parsed.data.interviewId
    ? repo.interviews.find((i) => i.id === parsed.data.interviewId && i.candidateId === cand.id)
    : undefined;
  const matchedJob = parsed.data.jobId ? repo.jobs.find((j) => j.id === parsed.data.jobId) : undefined;
  const jobTitle = matchedInterview?.jobTitle || matchedJob?.title || parsed.data.jobTitle || 'Senior Software Engineer';

  const now = new Date().toISOString();
  const session: ProctoredInterviewSession = {
    id: `proc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    organisationId: repo.organisation.id,
    interviewId: matchedInterview?.id,
    jobId: matchedJob?.id,
    jobTitle,
    candidateId: cand.id,
    candidateName: cand.name,
    candidateEmail: cand.email,
    sessionCode: generateSessionCode(),
    status: 'identity_pending',
    lockdownMode: true,
    adaptiveDifficulty: parsed.data.startingDifficulty,
    totalQuestions: parsed.data.totalQuestions,
    maxStrikes: parsed.data.maxStrikes,
    strikeCount: 0,
    trustScore: 100,
    consentAccepted: true,
    consentAcceptedAt: now,
    frameAuditCount: 0,
    turns: [],
    violations: [],
    liveWarnings: [],
    createdAt: now,
    updatedAt: now,
  };

  repo.proctoredSessions.unshift(session);
  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'candidate' },
    'proctored_session.created',
    'proctored_interview',
    session.id,
    `Created proctored AI interview session ${session.sessionCode} for ${jobTitle}`
  );
  realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
  res.status(201).json({ session });
});

app.post('/api/proctored/candidate/sessions/:id/verify-id', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Proctored session not found.' });
    return;
  }

  const schema = z.object({
    idType: z.enum(ID_PROOF_TYPES),
    declaredIdNumber: z.string().min(4).max(40),
    idImageDataUrl: z.string().optional(),
    selfieDataUrl: z.string().optional(),
    mode: z.enum(['gemini_vision', 'manual_hr_review']).default('gemini_vision'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ID verification payload.' });
    return;
  }

  const maskedTail = maskIdNumber(parsed.data.declaredIdNumber);
  const idParsed = parsed.data.idImageDataUrl ? parseDataUrlImage(parsed.data.idImageDataUrl) : null;
  const selfieParsed = parsed.data.selfieDataUrl ? parseDataUrlImage(parsed.data.selfieDataUrl) : null;

  if (parsed.data.mode === 'gemini_vision') {
    if (!idParsed || !selfieParsed) {
      res.status(400).json({ error: 'Both a clear ID proof image and a live webcam selfie (JPEG/PNG/WebP) are required.' });
      return;
    }
    try {
      const visionResult = await verifyIdProofAndFaceWithGemini({
        candidateName: session.candidateName,
        idType: parsed.data.idType,
        declaredIdNumber: parsed.data.declaredIdNumber,
        idImageBase64: idParsed.base64,
        idMimeType: idParsed.mimeType,
        selfieBase64: selfieParsed.base64,
        selfieMimeType: selfieParsed.mimeType,
      });

      session.idVerification = {
        idType: parsed.data.idType,
        declaredIdNumberMasked: maskedTail,
        ...visionResult,
        verificationMode: 'gemini_vision',
        idCardThumbnailUrl: parsed.data.idImageDataUrl,
        selfieThumbnailUrl: parsed.data.selfieDataUrl,
        hrOverrideStatus: visionResult.aiRecommendation === 'approved_for_entry' ? 'pending' : 'flagged',
        verifiedAt: new Date().toISOString(),
      };
      session.updatedAt = new Date().toISOString();

      if (visionResult.faceMatchVerdict === 'mismatch') {
        const penalty = computeUpdatedTrustScore(session.trustScore, 'face_mismatch');
        session.trustScore = penalty.trustScoreAfter;
        session.violations.unshift({
          id: `viol_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          sessionId: session.id,
          type: 'face_mismatch',
          severity: 'critical',
          description: `ID portrait vs live selfie mismatch (${visionResult.faceMatchConfidence}% confidence). Flagged for HR review.`,
          strikeCountAfter: session.strikeCount,
          trustScoreAfter: session.trustScore,
          timestamp: new Date().toISOString(),
        });
      }

      realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
      addAudit(
        { id: authed.user.id, name: authed.user.name, portal: 'candidate' },
        'proctored_session.id_verified',
        'proctored_interview',
        session.id,
        `ID proof submitted (${parsed.data.idType}, AI verdict: ${visionResult.aiRecommendation}, match ${visionResult.faceMatchConfidence}%)`
      );
      res.json({ session, idVerification: session.idVerification });
    } catch (err) {
      const status = (err as Error & { statusCode?: number }).statusCode || 502;
      res.status(status).json({ error: (err as Error).message || 'AI ID verification failed.' });
    }
    return;
  }

  // Manual HR Review Queue path (when candidate prefers human check or AI Vision key isn't available)
  session.idVerification = {
    idType: parsed.data.idType,
    declaredIdNumberMasked: maskedTail,
    extractedName: session.candidateName,
    detectedIdType: parsed.data.idType.replace(/_/g, ' '),
    maskedIdNumber: maskedTail,
    isValidIdDocument: true,
    hasPortraitPhoto: Boolean(idParsed),
    nameMatchesCandidate: true,
    faceMatchConfidence: 0,
    faceMatchVerdict: 'review_needed',
    glareOrBlurScore: 70,
    tamperSignals: [],
    aiRecommendation: 'hr_manual_review',
    aiRationale: 'Submitted with masked ID reference for human HR identity verification review.',
    verificationMode: 'manual_hr_review',
    idCardThumbnailUrl: idParsed ? parsed.data.idImageDataUrl : undefined,
    selfieThumbnailUrl: selfieParsed ? parsed.data.selfieDataUrl : undefined,
    hrOverrideStatus: 'pending',
    verifiedAt: new Date().toISOString(),
  };
  session.updatedAt = new Date().toISOString();
  realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
  res.json({ session, idVerification: session.idVerification });
});

app.post('/api/proctored/candidate/sessions/:id/liveness', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Proctored session not found.' });
    return;
  }

  const schema = z.object({
    centerHoldCompleted: z.boolean(),
    turnLeftCompleted: z.boolean(),
    turnRightCompleted: z.boolean(),
    blinkOrMotionCompleted: z.boolean(),
    livenessScore: z.number().min(0).max(100),
    environmentCheck: z.object({
      cameraOk: z.boolean(),
      micOk: z.boolean(),
      fullscreenReady: z.boolean(),
      lightingScore: z.number().min(0).max(100),
      noiseFloorLevel: z.number().min(0).max(100),
      singleScreenConfirmed: z.boolean(),
    }),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid liveness payload.' });
    return;
  }
  const passed =
    parsed.data.centerHoldCompleted &&
    parsed.data.turnLeftCompleted &&
    parsed.data.turnRightCompleted &&
    parsed.data.blinkOrMotionCompleted;

  const now = new Date().toISOString();
  session.livenessCheck = {
    passed,
    centerHoldCompleted: parsed.data.centerHoldCompleted,
    turnLeftCompleted: parsed.data.turnLeftCompleted,
    turnRightCompleted: parsed.data.turnRightCompleted,
    blinkOrMotionCompleted: parsed.data.blinkOrMotionCompleted,
    livenessScore: Math.round(parsed.data.livenessScore),
    completedAt: now,
  };
  session.environmentCheck = {
    ...parsed.data.environmentCheck,
    lightingScore: Math.round(parsed.data.environmentCheck.lightingScore),
    noiseFloorLevel: Math.round(parsed.data.environmentCheck.noiseFloorLevel),
    checkedAt: now,
  };
  if (session.idVerification && passed && session.environmentCheck.singleScreenConfirmed) {
    session.status = 'ready';
  }
  session.updatedAt = now;
  realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
  res.json({ session });
});

app.post('/api/proctored/candidate/sessions/:id/start', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Proctored session not found.' });
    return;
  }
  if (!session.idVerification) {
    res.status(400).json({ error: 'ID proof verification must be completed before starting.' });
    return;
  }

  const job = session.jobId ? repo.jobs.find((j) => j.id === session.jobId) : undefined;
  const skills = job?.requiredSkills || ['System Design', 'Problem Solving', 'Backend Architecture'];

  if (session.turns.length === 0) {
    try {
      const q = await generateAdaptiveProctoredQuestion({
        jobTitle: session.jobTitle,
        jobSkills: skills,
        difficulty: session.adaptiveDifficulty,
        questionNumber: 1,
        totalQuestions: session.totalQuestions,
        previousTranscript: [],
      });
      session.turns.push({
        turnNumber: 1,
        question: q.question,
        focusArea: q.focusArea,
        difficulty: session.adaptiveDifficulty,
        askedAt: new Date().toISOString(),
      });
    } catch (err) {
      const status = (err as Error & { statusCode?: number }).statusCode || 502;
      res.status(status).json({ error: (err as Error).message || 'Could not generate opening interview question.' });
      return;
    }

    // Generate optional coding challenge asynchronously-safe before interview
    try {
      const cc = await generateCodingChallengeForRole({
        jobTitle: session.jobTitle,
        difficulty: session.adaptiveDifficulty,
      });
      session.codeChallenge = cc;
    } catch {
      // Coding sandbox stays optional if model times out
    }
  }

  const now = new Date().toISOString();
  session.status = 'live';
  session.startedAt = session.startedAt || now;
  session.updatedAt = now;

  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: 'candidate' },
    'proctored_session.started',
    'proctored_interview',
    session.id,
    `Started locked proctored AI interview ${session.sessionCode}`
  );
  realtimeHub.recordActivity({
    type: 'interview_scheduled',
    actorName: session.candidateName,
    actorPortal: 'candidate',
    summary: `Entered locked AI Proctored Interview (${session.sessionCode}) for ${session.jobTitle}`,
    entityId: session.id,
  });
  realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
  res.json({ session });
});

app.post('/api/proctored/candidate/sessions/:id/telemetry', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Proctored session not found.' });
    return;
  }
  const schema = z.object({
    faceCount: z.number().int().min(0).max(10),
    gazeStatus: z.enum(['center', 'left', 'right', 'down', 'up', 'off_frame']),
    headPoseScore: z.number().min(0).max(100),
    lightingScore: z.number().min(0).max(100),
    audioLevel: z.number().min(0).max(100),
    cameraBlocked: z.boolean(),
    fullscreenActive: z.boolean(),
    windowFocused: z.boolean(),
    trackerMode: z.enum(['native_face_detector', 'cv_hybrid']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid telemetry payload.' });
    return;
  }
  session.liveTelemetry = { ...parsed.data, timestamp: new Date().toISOString() };
  session.updatedAt = new Date().toISOString();
  realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
  res.json({ ok: true, trustScore: session.trustScore, strikeCount: session.strikeCount, status: session.status });
});

app.post('/api/proctored/candidate/sessions/:id/violation', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Proctored session not found.' });
    return;
  }
  if (session.status === 'completed' || session.status === 'terminated_integrity') {
    res.json({ session, ignored: true });
    return;
  }

  const schema = z.object({
    type: z.enum(VIOLATION_TYPES),
    description: z.string().min(3).max(400).optional(),
    snapshotDataUrl: z.string().optional(),
    telemetry: z
      .object({
        faceCount: z.number().int().min(0).max(10).optional(),
        gazeStatus: z.enum(['center', 'left', 'right', 'down', 'up', 'off_frame']).optional(),
        audioLevel: z.number().min(0).max(100).optional(),
        windowFocused: z.boolean().optional(),
        fullscreenActive: z.boolean().optional(),
      })
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid violation payload.' });
    return;
  }

  const calc = computeUpdatedTrustScore(session.trustScore, parsed.data.type);
  session.trustScore = calc.trustScoreAfter;
  if (calc.countsAsStrike) {
    session.strikeCount += 1;
  }

  const snapshotSafe = parsed.data.snapshotDataUrl && parseDataUrlImage(parsed.data.snapshotDataUrl)
    ? parsed.data.snapshotDataUrl
    : undefined;

  const event: ProctorViolationEvent = {
    id: `viol_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    sessionId: session.id,
    type: parsed.data.type,
    severity: calc.severity,
    description: parsed.data.description || VIOLATION_POLICY[parsed.data.type].label,
    strikeCountAfter: session.strikeCount,
    trustScoreAfter: session.trustScore,
    telemetry: parsed.data.telemetry,
    snapshotDataUrl: snapshotSafe,
    timestamp: new Date().toISOString(),
  };

  session.violations.unshift(event);
  if (session.violations.length > 50) session.violations.length = 50;

  if (session.strikeCount >= session.maxStrikes) {
    session.status = 'terminated_integrity';
    session.completedAt = new Date().toISOString();
  } else if (calc.countsAsStrike) {
    session.status = 'paused_violation';
  }
  session.updatedAt = new Date().toISOString();

  // Notify HR & Admin live
  realtimeHub.broadcastToPortal('hr', 'proctor:violation', {
    session: summarizeSessionForBroadcast(session),
    event: { ...event, snapshotDataUrl: undefined },
  });
  realtimeHub.broadcastToPortal('admin', 'proctor:violation', {
    session: summarizeSessionForBroadcast(session),
    event: { ...event, snapshotDataUrl: undefined },
  });

  if (calc.severity === 'high' || calc.severity === 'critical') {
    const hrUsers = repo.users.filter((u) => u.portal === 'hr' && u.status === 'active');
    for (const hr of hrUsers.slice(0, 3)) {
      addNotification(
        hr.id,
        'hr',
        'security',
        `Proctor Alert: ${calc.label}`,
        `${session.candidateName} (${session.sessionCode}) — Strike ${session.strikeCount}/${session.maxStrikes}, Trust ${session.trustScore}%`
      );
    }
    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: 'candidate' },
      `proctor.violation.${parsed.data.type}`,
      'proctored_interview',
      session.id,
      event.description,
      { strikeCount: session.strikeCount, trustScore: session.trustScore }
    );
  }

  res.status(201).json({ session, event });
});

app.post('/api/proctored/candidate/sessions/:id/resume', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Proctored session not found.' });
    return;
  }
  if (session.status === 'terminated_integrity') {
    res.status(403).json({ error: 'Maximum integrity strikes reached. Session is locked for HR review.' });
    return;
  }
  session.status = 'live';
  session.updatedAt = new Date().toISOString();
  realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
  res.json({ session });
});

app.post('/api/proctored/candidate/sessions/:id/frame-audit', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Proctored session not found.' });
    return;
  }
  const schema = z.object({ frameDataUrl: z.string().min(50) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Webcam frame is required.' });
    return;
  }
  const img = parseDataUrlImage(parsed.data.frameDataUrl);
  if (!img) {
    res.status(400).json({ error: 'Invalid image format or size (JPEG/PNG/WebP max ~2.5MB).' });
    return;
  }
  try {
    const audit = await analyzeProctorFrameWithGemini({
      frameBase64: img.base64,
      mimeType: img.mimeType,
      jobTitle: session.jobTitle,
    });
    session.lastFrameAudit = audit;
    session.frameAuditCount += 1;
    session.updatedAt = new Date().toISOString();

    let triggeredViolation: ProctorViolationEvent | null = null;
    if (audit.flagged) {
      const vType =
        audit.suspiciousObjects.length > 0
          ? 'phone_or_object_detected'
          : audit.faceCount > 1
            ? 'multiple_faces'
            : audit.faceCount === 0
              ? 'no_face'
              : audit.attentionStatus === 'obstructed'
                ? 'camera_blocked'
                : 'looking_away';
      const calc = computeUpdatedTrustScore(session.trustScore, vType);
      session.trustScore = calc.trustScoreAfter;
      if (calc.countsAsStrike) session.strikeCount += 1;
      triggeredViolation = {
        id: `viol_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sessionId: session.id,
        type: vType,
        severity: calc.severity,
        description: `AI Vision Scan: ${audit.summary}${audit.suspiciousObjects.length ? ` (Detected: ${audit.suspiciousObjects.join(', ')})` : ''}`,
        strikeCountAfter: session.strikeCount,
        trustScoreAfter: session.trustScore,
        snapshotDataUrl: parsed.data.frameDataUrl,
        timestamp: new Date().toISOString(),
      };
      session.violations.unshift(triggeredViolation);
      if (session.strikeCount >= session.maxStrikes) {
        session.status = 'terminated_integrity';
        session.completedAt = new Date().toISOString();
      } else if (calc.countsAsStrike) {
        session.status = 'paused_violation';
      }
      realtimeHub.broadcastToPortal('hr', 'proctor:violation', {
        session: summarizeSessionForBroadcast(session),
        event: { ...triggeredViolation, snapshotDataUrl: undefined },
      });
    } else {
      realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
    }

    res.json({ session, audit, triggeredViolation });
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 502;
    res.status(status).json({ error: (err as Error).message || 'AI frame audit unavailable.' });
  }
});

app.post('/api/proctored/candidate/sessions/:id/answer', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Proctored session not found.' });
    return;
  }
  const schema = z.object({
    answer: z.string().min(5).max(5000),
    transcriptSource: z.enum(['web_speech', 'typed']).default('typed'),
    elapsedSeconds: z.number().min(0).max(3600).default(30),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please provide a fuller answer.' });
    return;
  }

  const currentTurn = session.turns[session.turns.length - 1];
  if (!currentTurn || currentTurn.candidateAnswer) {
    res.status(400).json({ error: 'No pending interview question to answer.' });
    return;
  }

  try {
    const scored = await scoreProctoredAnswer({
      jobTitle: session.jobTitle,
      difficulty: currentTurn.difficulty,
      question: currentTurn.question,
      answer: parsed.data.answer,
    });
    currentTurn.candidateAnswer = parsed.data.answer;
    currentTurn.transcriptSource = parsed.data.transcriptSource;
    currentTurn.elapsedSeconds = Math.round(parsed.data.elapsedSeconds);
    currentTurn.trustScoreAtTurn = session.trustScore;
    currentTurn.aiScore = scored.aiScore;
    currentTurn.technicalDepthScore = scored.technicalDepthScore;
    currentTurn.communicationScore = scored.communicationScore;
    currentTurn.evidenceNote = scored.evidenceNote;
    currentTurn.answeredAt = new Date().toISOString();

    const nextDifficulty = computeNextDifficulty(session.adaptiveDifficulty, scored.aiScore);
    session.adaptiveDifficulty = nextDifficulty;

    let nextQuestionGenerated = false;
    if (session.turns.length < session.totalQuestions) {
      const job = session.jobId ? repo.jobs.find((j) => j.id === session.jobId) : undefined;
      const nextQ = await generateAdaptiveProctoredQuestion({
        jobTitle: session.jobTitle,
        jobSkills: job?.requiredSkills || ['System Design', 'Problem Solving', 'Architecture'],
        difficulty: nextDifficulty,
        questionNumber: session.turns.length + 1,
        totalQuestions: session.totalQuestions,
        previousTranscript: session.turns.map((t) => ({
          question: t.question,
          answer: t.candidateAnswer,
          score: t.aiScore,
        })),
      });
      session.turns.push({
        turnNumber: session.turns.length + 1,
        question: nextQ.question,
        focusArea: nextQ.focusArea,
        difficulty: nextDifficulty,
        askedAt: new Date().toISOString(),
      });
      nextQuestionGenerated = true;
    }

    session.updatedAt = new Date().toISOString();
    realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
    res.json({ session, scored, nextDifficulty, nextQuestionGenerated });
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 502;
    res.status(status).json({ error: (err as Error).message || 'Could not evaluate answer.' });
  }
});

app.post('/api/proctored/candidate/sessions/:id/code-submit', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session || !session.codeChallenge) {
    res.status(404).json({ error: 'Coding challenge not found for this session.' });
    return;
  }
  const schema = z.object({ submission: z.string().min(5).max(8000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please write code before submitting.' });
    return;
  }
  try {
    const evalRes = await evaluateProctoredCodeWithGemini({
      jobTitle: session.jobTitle,
      language: session.codeChallenge.language,
      prompt: session.codeChallenge.prompt,
      submission: parsed.data.submission,
    });
    session.codeChallenge = {
      ...session.codeChallenge,
      submission: parsed.data.submission,
      ...evalRes,
      submittedAt: new Date().toISOString(),
    };
    session.updatedAt = new Date().toISOString();
    realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
    res.json({ session, evaluation: session.codeChallenge });
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 502;
    res.status(status).json({ error: (err as Error).message || 'Could not evaluate code submission.' });
  }
});

app.post('/api/proctored/candidate/sessions/:id/complete', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Proctored session not found.' });
    return;
  }
  try {
    const report = await generateProctoredSessionReport(session);
    session.aiSummaryReport = report;
    if (session.status !== 'terminated_integrity') {
      session.status = report.integrityVerdict === 'flagged_high_risk' ? 'under_hr_review' : 'completed';
    }
    session.completedAt = session.completedAt || new Date().toISOString();
    session.updatedAt = new Date().toISOString();

    realtimeHub.broadcastToPortal('hr', 'proctor:update', { session: summarizeSessionForBroadcast(session) });
    addAudit(
      { id: authed.user.id, name: authed.user.name, portal: 'candidate' },
      'proctored_session.completed',
      'proctored_interview',
      session.id,
      `Completed ${session.sessionCode} — Readiness ${report.overallReadinessScore}/100, Trust ${session.trustScore}/100 (${report.integrityVerdict})`
    );
    res.json({ session, report });
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 502;
    res.status(status).json({ error: (err as Error).message || 'Could not generate integrity scorecard.' });
  }
});

// Candidate voice readout helper (reuses existing Gemini TTS model)
app.post('/api/proctored/candidate/sessions/:id/speak', requireAuth, requirePortal('candidate'), async (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  const text = String(req.body?.text || '').trim();
  if (!text) {
    res.status(400).json({ error: 'Text is required.' });
    return;
  }
  try {
    const audio = await synthesizeInterviewerSpeech(text);
    res.json(audio);
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 502;
    res.status(status).json({ error: (err as Error).message || 'Voice synthesis unavailable.' });
  }
});

// Acknowledge live HR warning banner inside locked room
app.post('/api/proctored/candidate/sessions/:id/warnings/:warnId/ack', requireAuth, requirePortal('candidate'), (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  const cand = getCandidateForUser(authed.user);
  const session = getOwnedProctorSession(req.params.id, cand.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  const warn = session.liveWarnings.find((w) => w.id === req.params.warnId);
  if (warn) warn.acknowledged = true;
  session.updatedAt = new Date().toISOString();
  res.json({ session });
});

// ---------------- HR & ADMIN PROCTOR MONITOR ROUTES ----------------

app.get('/api/proctored/hr/sessions', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  if (authed.user.portal !== 'hr' && authed.user.portal !== 'admin') {
    res.status(403).json({ error: 'Restricted to HR and Admin accounts.' });
    return;
  }
  const sessions = [...repo.proctoredSessions].sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  const summary = {
    total: sessions.length,
    liveNow: sessions.filter((s) => s.status === 'live' || s.status === 'paused_violation').length,
    flaggedOrReview: sessions.filter(
      (s) =>
        s.status === 'under_hr_review' ||
        s.status === 'terminated_integrity' ||
        s.idVerification?.hrOverrideStatus === 'flagged'
    ).length,
    avgTrustScore: sessions.length
      ? Math.round(sessions.reduce((sum, s) => sum + s.trustScore, 0) / sessions.length)
      : 100,
    totalViolations: sessions.reduce((sum, s) => sum + s.violations.length, 0),
  };
  res.json({ sessions, summary });
});

app.get('/api/proctored/hr/sessions/:id', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  if (authed.user.portal !== 'hr' && authed.user.portal !== 'admin') {
    res.status(403).json({ error: 'Restricted to HR and Admin accounts.' });
    return;
  }
  const session = repo.proctoredSessions.find((s) => s.id === req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  res.json({ session });
});

app.post('/api/proctored/hr/sessions/:id/review-id', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  if (authed.user.portal !== 'hr' && authed.user.portal !== 'admin') {
    res.status(403).json({ error: 'Restricted to HR and Admin accounts.' });
    return;
  }
  const session = repo.proctoredSessions.find((s) => s.id === req.params.id);
  if (!session || !session.idVerification) {
    res.status(404).json({ error: 'ID verification record not found.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['verified', 'flagged', 'rejected']),
    note: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid ID review decision.' });
    return;
  }
  session.idVerification.hrOverrideStatus = parsed.data.status;
  session.idVerification.hrOverrideByName = authed.user.name;
  session.idVerification.hrOverrideNote = parsed.data.note || '';
  session.updatedAt = new Date().toISOString();

  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'proctored_session.id_reviewed',
    'proctored_interview',
    session.id,
    `HR marked ID proof as ${parsed.data.status}${parsed.data.note ? `: ${parsed.data.note}` : ''}`
  );
  res.json({ session });
});

app.post('/api/proctored/hr/sessions/:id/hr-decision', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  if (authed.user.portal !== 'hr' && authed.user.portal !== 'admin') {
    res.status(403).json({ error: 'Restricted to HR and Admin accounts.' });
    return;
  }
  const session = repo.proctoredSessions.find((s) => s.id === req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  const schema = z.object({
    decision: z.enum(['approved', 'flag_manual_review', 'retest_required']),
    note: z.string().min(3).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Decision and brief HR rationale are required.' });
    return;
  }
  session.hrReviewDecision = parsed.data.decision;
  session.hrReviewNote = parsed.data.note;
  session.hrReviewedByName = authed.user.name;
  session.hrReviewedAt = new Date().toISOString();
  if (parsed.data.decision === 'flag_manual_review') session.status = 'under_hr_review';
  else if (parsed.data.decision === 'approved' && session.completedAt) session.status = 'completed';
  session.updatedAt = new Date().toISOString();

  addAudit(
    { id: authed.user.id, name: authed.user.name, portal: authed.user.portal },
    'proctored_session.hr_decision',
    'proctored_interview',
    session.id,
    `HR recorded decision: ${parsed.data.decision} — ${parsed.data.note}`
  );
  res.json({ session });
});

app.post('/api/proctored/hr/sessions/:id/warn', requireAuth, (req, res) => {
  const authed = req as typeof req & { user: PublicUser };
  if (authed.user.portal !== 'hr' && authed.user.portal !== 'admin') {
    res.status(403).json({ error: 'Restricted to HR and Admin accounts.' });
    return;
  }
  const session = repo.proctoredSessions.find((s) => s.id === req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  const schema = z.object({ message: z.string().min(3).max(300) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a warning message for the candidate.' });
    return;
  }
  const warning = {
    id: `warn_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    sessionId: session.id,
    senderUserId: authed.user.id,
    senderName: authed.user.name,
    message: parsed.data.message,
    acknowledged: false,
    createdAt: new Date().toISOString(),
  };
  session.liveWarnings.unshift(warning);
  session.updatedAt = new Date().toISOString();

  // Push live warning directly to the candidate's locked browser screen!
  const candUser = repo.users.find((u) => u.email.toLowerCase() === session.candidateEmail.toLowerCase());
  if (candUser) {
    realtimeHub.sendToUser(candUser.id, 'proctor:warning', { sessionId: session.id, warning });
  }
  res.status(201).json({ session, warning });
});

// ---------------------------------------------------------------------------
// GLOBAL ECOSYSTEM ROUTER (Eligibility, Immigration, Vendors, Workforce, 16-Agent Orchestrator)
// ---------------------------------------------------------------------------
app.use(
  '/api/ecosystem',
  createEcosystemRouter({
    repo,
    requireAuth,
    requirePortal,
    requirePermission,
    addAudit,
  })
);

app.use(
  '/api/recordings',
  createRecordingRouter({
    repo,
    requireAuth,
    requirePortal,
    requirePermission,
    addAudit,
  })
);

// ---------------------------------------------------------------------------
// VITE DEV MIDDLEWARE / PRODUCTION STATIC SERVING
// ---------------------------------------------------------------------------
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`NAKSHATARA AI server listening on http://localhost:${port}`);
  });
}

startServer();
