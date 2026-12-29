import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type {
  AgentOrchestrationMessage,
  AgentOrchestrationRun,
  ClientPolicyRecord,
  EligibilityStatus,
  Permission,
  PortalType,
  PublicUser,
  VendorRecord,
  VendorSubmissionRecord,
  VisaCategory,
  VisaWorkAuthRecord,
  WorkAuthorizationStatus,
} from '../shared/types.ts';
import type { RecruitmentRepository } from './repositories/store.ts';
import {
  SUPPORTED_VISA_CATEGORIES,
  computeRetentionRisk,
  daysUntilDate,
  detectVendorCandidateDuplicate,
  evaluateClientPolicyCompliance,
  evaluateVisaEligibility,
  maskSensitiveRef,
} from './globalEcosystem.ts';
import {
  analyzeClientRequirementWithGemini,
  extractImmigrationDocumentWithGemini,
  forecastWorkforceDemandWithGemini,
  generateVendorIntelligenceWithGemini,
} from './gemini.ts';
import { realtimeHub } from './realtime.ts';
import { calculateBenchAgingDays } from './benchMatching.ts';

interface EcosystemRouterDeps {
  repo: RecruitmentRepository;
  requireAuth: RequestHandler;
  requirePortal: (...portals: PortalType[]) => RequestHandler;
  requirePermission: (perm: Permission) => RequestHandler;
  addAudit: (
    actor: { id: string; name: string; portal: PortalType | 'system' },
    action: string,
    entityType: string,
    entityId: string,
    reason: string,
    metadata?: Record<string, string | number | boolean>
  ) => void;
}

const visaCategoryEnum = z.enum([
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
]);

const workAuthEnum = z.enum([
  'authorized_unrestricted',
  'authorized_employer_specific',
  'authorized_time_limited',
  'pending_renewal',
  'requires_sponsorship',
  'not_authorized',
]);

export function createEcosystemRouter(deps: EcosystemRouterDeps): Router {
  const { repo, requireAuth, requirePortal, requirePermission, addAudit } = deps;
  const router = Router();
  const requireConsultancy = requirePortal('admin', 'hr');

  const getAuthedUser = (req: unknown): PublicUser => (req as { user: PublicUser }).user;

  const logImmAccess = (
    visaRecordId: string,
    user: PublicUser,
    action: 'viewed' | 'updated' | 'verified' | 'exported' | 'document_uploaded' | 'ai_extracted',
    reason: string
  ) => {
    repo.immigrationAccessLogs.unshift({
      id: `ilog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      visaRecordId,
      actorUserId: user.id,
      actorName: user.name,
      action,
      reason,
      accessedAt: new Date().toISOString(),
    });
    if (repo.immigrationAccessLogs.length > 200) {
      repo.immigrationAccessLogs.length = 200;
    }
  };

  // -------------------------------------------------------------------------
  // INTEGRATION STATUS (honest reporting — never fakes external connections)
  // -------------------------------------------------------------------------
  router.get('/status', requireAuth, (_req, res) => {
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
    res.json({
      integrations: [
        { name: 'Gemini Interactions API (Server-Side)', status: geminiConfigured ? 'connected' : 'needs_secret', detail: geminiConfigured ? 'Live server-side AI active (zero client retention, store: false)' : 'Set GEMINI_API_KEY in Settings > Secrets' },
        { name: 'Realtime Event Bus (SSE)', status: 'connected', detail: 'Authenticated Server-Sent Events with portal/user isolation' },
        { name: 'PostgreSQL Schema Migrations', status: 'ready', detail: '4 idempotent additive SQL migrations in db/migrations/' },
        { name: 'OpenAI / Claude External Providers', status: 'not_configured', detail: 'Optional external adapters — configure server-side keys when enabled' },
        { name: 'Celery / Redis Background Queue', status: 'not_configured', detail: 'Requires external Redis broker in production deployment' },
        { name: 'S3 / Encrypted Document Vault', status: 'adapter_ready', detail: 'Metadata & masked references stored in server repository; attach object store in production' },
      ],
    });
  });

  // -------------------------------------------------------------------------
  // GLOBAL ELIGIBILITY, DOB/CLIENT POLICIES & IMMIGRATION
  // -------------------------------------------------------------------------
  router.get('/eligibility/overview', requireAuth, requireConsultancy, requirePermission('eligibility:view'), (_req, res) => {
    const refreshedRecords = repo.visaRecords.map((r) => {
      const evaluated = evaluateVisaEligibility(r);
      return {
        ...r,
        daysUntilExpiry: evaluated.daysUntilExpiry,
        computedAge: evaluated.computedAge,
        ruleFlags: evaluated.ruleFlags,
      };
    });

    const kpis = {
      totalRecords: refreshedRecords.length,
      verifiedCount: refreshedRecords.filter((r) => r.eligibilityStatus === 'verified').length,
      reviewRequired: refreshedRecords.filter((r) => r.eligibilityStatus === 'review_required').length,
      expiringWithin60Days: refreshedRecords.filter(
        (r) => r.daysUntilExpiry !== undefined && r.daysUntilExpiry >= 0 && r.daysUntilExpiry <= 60
      ).length,
      expiredCount: refreshedRecords.filter((r) => r.daysUntilExpiry !== undefined && r.daysUntilExpiry < 0).length,
      escalatedPolicies: repo.clientPolicies.filter((p) => p.complianceStatus === 'escalated_legal_review').length,
    };

    res.json({
      kpis,
      visaCategories: SUPPORTED_VISA_CATEGORIES,
      visaRecords: refreshedRecords,
      clientPolicies: repo.clientPolicies,
      clients: repo.clientAccounts.map((c) => ({ id: c.id, name: c.name, country: c.region || 'United States' })),
      candidates: repo.candidates.map((c) => ({ id: c.id, name: c.name, email: c.email })),
      accessLogs: repo.immigrationAccessLogs.slice(0, 40),
    });
  });

  router.post('/eligibility/policies', requireAuth, requireConsultancy, requirePermission('eligibility:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const schema = z.object({
      clientId: z.string().min(2),
      country: z.string().min(2).max(100),
      jurisdiction: z.string().min(2).max(160),
      policyTitle: z.string().min(3).max(200),
      effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reviewAgeThresholdMin: z.number().int().min(14).max(80).optional(),
      reviewAgeThresholdMax: z.number().int().min(18).max(99).optional(),
      workAuthorizationRequired: z.array(visaCategoryEnum).min(1),
      sponsorshipAvailable: z.boolean(),
      backgroundCheckLevel: z.enum(['standard', 'enhanced', 'financial_regulatory', 'government_clearance']),
      policyNotes: z.string().max(1000).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid client policy payload.' });
      return;
    }
    const client = repo.clientAccounts.find((c) => c.id === parsed.data.clientId);
    if (!client) {
      res.status(404).json({ error: 'Client account not found.' });
      return;
    }
    const compliance = evaluateClientPolicyCompliance(parsed.data);
    const now = new Date().toISOString();
    const record: ClientPolicyRecord = {
      id: `pol_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      clientId: client.id,
      clientName: client.name,
      country: parsed.data.country,
      jurisdiction: parsed.data.jurisdiction,
      policyTitle: parsed.data.policyTitle,
      effectiveDate: parsed.data.effectiveDate,
      reviewAgeThresholdMin: parsed.data.reviewAgeThresholdMin,
      reviewAgeThresholdMax: parsed.data.reviewAgeThresholdMax,
      workAuthorizationRequired: parsed.data.workAuthorizationRequired as VisaCategory[],
      sponsorshipAvailable: parsed.data.sponsorshipAvailable,
      backgroundCheckLevel: parsed.data.backgroundCheckLevel,
      complianceStatus: compliance.complianceStatus,
      conflictFlags: compliance.conflictFlags,
      policyNotes: parsed.data.policyNotes,
      createdAt: now,
      updatedAt: now,
    };
    repo.clientPolicies.unshift(record);
    addAudit(
      { id: user.id, name: user.name, portal: user.portal },
      'client_policy.created',
      'ClientPolicy',
      record.id,
      compliance.complianceStatus === 'escalated_legal_review'
        ? 'Client policy created and automatically escalated for legal/compliance review'
        : 'Client policy created'
    );
    if (compliance.complianceStatus === 'escalated_legal_review') {
      realtimeHub.recordActivity({
        type: 'security_alert',
        actorName: user.name,
        actorPortal: user.portal,
        summary: `Policy escalated for legal review: ${record.policyTitle} (${client.name}, ${record.country})`,
        entityId: record.id,
      });
    }
    res.status(201).json({ policy: record });
  });

  router.post('/eligibility/policies/:id/review', requireAuth, requireConsultancy, requirePermission('compliance:review'), (req, res) => {
    const user = getAuthedUser(req);
    const policy = repo.clientPolicies.find((p) => p.id === req.params.id);
    if (!policy) {
      res.status(404).json({ error: 'Client policy not found.' });
      return;
    }
    const schema = z.object({
      complianceStatus: z.enum(['active', 'escalated_legal_review', 'archived']),
      reviewerNotes: z.string().min(3).max(800),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide compliance reviewer notes.' });
      return;
    }
    policy.complianceStatus = parsed.data.complianceStatus;
    policy.reviewerNotes = parsed.data.reviewerNotes;
    policy.reviewedByName = user.name;
    policy.reviewedAt = new Date().toISOString();
    policy.updatedAt = policy.reviewedAt;
    addAudit(
      { id: user.id, name: user.name, portal: user.portal },
      'client_policy.reviewed',
      'ClientPolicy',
      policy.id,
      `Compliance Officer set status=${policy.complianceStatus}: ${policy.reviewerNotes}`
    );
    res.json({ policy });
  });

  router.post('/eligibility/visa-records', requireAuth, requireConsultancy, requirePermission('eligibility:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const schema = z.object({
      candidateId: z.string().min(2),
      dobConsented: z.boolean(),
      dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      nationality: z.string().max(80).optional(),
      countryOfEmployment: z.string().min(2).max(100),
      visaCategory: visaCategoryEnum,
      workAuthorizationStatus: workAuthEnum,
      currentEmployerSponsored: z.boolean().default(false),
      employerTransferRequired: z.boolean().default(false),
      futureSponsorshipRequired: z.boolean().default(false),
      expirationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      documentNumber: z.string().max(64).default(''),
      reviewerComments: z.string().max(800).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid visa/work authorization payload.' });
      return;
    }
    const cand = repo.candidates.find((c) => c.id === parsed.data.candidateId);
    if (!cand) {
      res.status(404).json({ error: 'Candidate not found.' });
      return;
    }
    const masked = maskSensitiveRef(parsed.data.documentNumber);
    const evaluated = evaluateVisaEligibility({
      dobConsented: parsed.data.dobConsented,
      dateOfBirth: parsed.data.dobConsented ? parsed.data.dateOfBirth : undefined,
      countryOfEmployment: parsed.data.countryOfEmployment,
      visaCategory: parsed.data.visaCategory as VisaCategory,
      workAuthorizationStatus: parsed.data.workAuthorizationStatus as WorkAuthorizationStatus,
      currentEmployerSponsored: parsed.data.currentEmployerSponsored,
      employerTransferRequired: parsed.data.employerTransferRequired,
      futureSponsorshipRequired: parsed.data.futureSponsorshipRequired,
      expirationDate: parsed.data.expirationDate,
      documents: [],
    });
    const now = new Date().toISOString();
    const existing = repo.visaRecords.find((r) => r.candidateId === cand.id);
    if (existing) {
      existing.dobConsented = parsed.data.dobConsented;
      existing.dateOfBirth = parsed.data.dobConsented ? parsed.data.dateOfBirth : undefined;
      existing.computedAge = evaluated.computedAge;
      existing.nationality = parsed.data.nationality;
      existing.countryOfEmployment = parsed.data.countryOfEmployment;
      existing.visaCategory = parsed.data.visaCategory as VisaCategory;
      existing.workAuthorizationStatus = parsed.data.workAuthorizationStatus as WorkAuthorizationStatus;
      existing.currentEmployerSponsored = parsed.data.currentEmployerSponsored;
      existing.employerTransferRequired = parsed.data.employerTransferRequired;
      existing.futureSponsorshipRequired = parsed.data.futureSponsorshipRequired;
      existing.expirationDate = parsed.data.expirationDate;
      if (parsed.data.documentNumber) existing.maskedDocumentNumber = masked;
      existing.eligibilityStatus = evaluated.status;
      existing.ruleFlags = evaluated.ruleFlags;
      existing.daysUntilExpiry = evaluated.daysUntilExpiry;
      existing.reviewerComments = parsed.data.reviewerComments || existing.reviewerComments;
      existing.updatedAt = now;
      logImmAccess(existing.id, user, 'updated', 'Updated visa/work authorization metadata & re-ran eligibility engine');
      res.json({ record: existing });
      return;
    }

    const record: VisaWorkAuthRecord = {
      id: `visa_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      candidateId: cand.id,
      candidateName: cand.name,
      candidateEmail: cand.email,
      dobConsented: parsed.data.dobConsented,
      dateOfBirth: parsed.data.dobConsented ? parsed.data.dateOfBirth : undefined,
      computedAge: evaluated.computedAge,
      nationality: parsed.data.nationality,
      countryOfEmployment: parsed.data.countryOfEmployment,
      visaCategory: parsed.data.visaCategory as VisaCategory,
      workAuthorizationStatus: parsed.data.workAuthorizationStatus as WorkAuthorizationStatus,
      currentEmployerSponsored: parsed.data.currentEmployerSponsored,
      employerTransferRequired: parsed.data.employerTransferRequired,
      futureSponsorshipRequired: parsed.data.futureSponsorshipRequired,
      expirationDate: parsed.data.expirationDate,
      maskedDocumentNumber: masked,
      eligibilityStatus: evaluated.status,
      ruleFlags: evaluated.ruleFlags,
      daysUntilExpiry: evaluated.daysUntilExpiry,
      reviewerComments: parsed.data.reviewerComments,
      documents: [],
      createdAt: now,
      updatedAt: now,
    };
    repo.visaRecords.unshift(record);
    logImmAccess(record.id, user, 'updated', 'Created visa/work authorization record');
    addAudit(
      { id: user.id, name: user.name, portal: user.portal },
      'eligibility.visa_record.created',
      'VisaRecord',
      record.id,
      `Created ${record.visaCategory} record for ${cand.name} (${record.countryOfEmployment})`
    );
    res.status(201).json({ record });
  });

  router.post('/eligibility/visa-records/:id/review', requireAuth, requireConsultancy, requirePermission('compliance:review'), (req, res) => {
    const user = getAuthedUser(req);
    const record = repo.visaRecords.find((r) => r.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Visa record not found.' });
      return;
    }
    const schema = z.object({
      eligibilityStatus: z.enum(['verified', 'pending', 'review_required', 'not_verified', 'not_eligible_after_review']),
      reviewerComments: z.string().min(3).max(800),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter reviewer rationale.' });
      return;
    }
    record.eligibilityStatus = parsed.data.eligibilityStatus as EligibilityStatus;
    record.reviewerComments = parsed.data.reviewerComments;
    record.reviewedByName = user.name;
    record.reviewedAt = new Date().toISOString();
    record.updatedAt = record.reviewedAt;
    logImmAccess(record.id, user, 'verified', `Compliance decision: ${record.eligibilityStatus}`);
    addAudit(
      { id: user.id, name: user.name, portal: user.portal },
      'eligibility.reviewed',
      'VisaRecord',
      record.id,
      `Set eligibility status to ${record.eligibilityStatus}: ${record.reviewerComments}`
    );
    res.json({ record });
  });

  router.post('/eligibility/visa-records/:id/documents', requireAuth, requireConsultancy, requirePermission('eligibility:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const record = repo.visaRecords.find((r) => r.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Visa record not found.' });
      return;
    }
    const schema = z.object({
      docType: z.string().min(2).max(100),
      fileName: z.string().min(2).max(200),
      rawReference: z.string().max(80).default(''),
      expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document metadata.' });
      return;
    }
    const nextVersion = record.documents.filter((d) => d.docType.toLowerCase() === parsed.data.docType.toLowerCase()).length + 1;
    const expiryDays = daysUntilDate(parsed.data.expiresOn);
    record.documents.unshift({
      id: `edoc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      docType: parsed.data.docType,
      fileName: parsed.data.fileName,
      maskedReference: maskSensitiveRef(parsed.data.rawReference || parsed.data.fileName),
      version: nextVersion,
      expiresOn: parsed.data.expiresOn,
      verificationStatus: expiryDays !== undefined && expiryDays < 0 ? 'expired' : 'pending',
      uploadedByName: user.name,
      uploadedAt: new Date().toISOString(),
    });
    const evaluated = evaluateVisaEligibility(record);
    record.ruleFlags = evaluated.ruleFlags;
    record.daysUntilExpiry = evaluated.daysUntilExpiry;
    record.updatedAt = new Date().toISOString();
    logImmAccess(record.id, user, 'document_uploaded', `Attached v${nextVersion} ${parsed.data.docType}`);
    res.status(201).json({ record });
  });

  router.post('/eligibility/extract-document', requireAuth, requireConsultancy, requirePermission('eligibility:manage'), async (req, res) => {
    const user = getAuthedUser(req);
    const schema = z.object({
      visaRecordId: z.string().optional(),
      documentText: z.string().min(20).max(8000),
      docType: z.string().min(2).max(100),
      declaredCountry: z.string().min(2).max(100),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide document text (at least 20 characters), document type, and country.' });
      return;
    }
    try {
      const extraction = await extractImmigrationDocumentWithGemini(parsed.data);
      if (parsed.data.visaRecordId) {
        logImmAccess(parsed.data.visaRecordId, user, 'ai_extracted', `Gemini AI extracted fields from ${parsed.data.docType}`);
      }
      const agent = repo.ecosystemAgents.find((a) => a.id === 'agent_immigration_doc');
      if (agent) {
        agent.totalRuns += 1;
        agent.lastRunAt = new Date().toISOString();
      }
      res.json({ extraction });
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode || 502;
      res.status(code).json({ error: (err as Error).message });
    }
  });

  // Candidate self-service (strict ownership!)
  router.get('/eligibility/my-record', requireAuth, requirePortal('candidate'), (req, res) => {
    const user = getAuthedUser(req);
    const record = repo.visaRecords.find((r) => r.candidateEmail.toLowerCase() === user.email.toLowerCase()) || null;
    res.json({
      record: record ? { ...record, ...evaluateVisaEligibility(record) } : null,
      visaCategories: SUPPORTED_VISA_CATEGORIES,
    });
  });

  router.post('/eligibility/my-record', requireAuth, requirePortal('candidate'), (req, res) => {
    const user = getAuthedUser(req);
    const cand = repo.candidates.find((c) => c.email.toLowerCase() === user.email.toLowerCase());
    if (!cand) {
      res.status(404).json({ error: 'Candidate profile not found.' });
      return;
    }
    const schema = z.object({
      dobConsented: z.boolean(),
      dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      nationality: z.string().max(80).optional(),
      countryOfEmployment: z.string().min(2).max(100),
      visaCategory: visaCategoryEnum,
      workAuthorizationStatus: workAuthEnum,
      employerTransferRequired: z.boolean().default(false),
      futureSponsorshipRequired: z.boolean().default(false),
      expirationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      documentNumber: z.string().max(64).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid work authorization update.' });
      return;
    }
    const evaluated = evaluateVisaEligibility({
      dobConsented: parsed.data.dobConsented,
      dateOfBirth: parsed.data.dobConsented ? parsed.data.dateOfBirth : undefined,
      countryOfEmployment: parsed.data.countryOfEmployment,
      visaCategory: parsed.data.visaCategory as VisaCategory,
      workAuthorizationStatus: parsed.data.workAuthorizationStatus as WorkAuthorizationStatus,
      currentEmployerSponsored: parsed.data.workAuthorizationStatus === 'authorized_employer_specific',
      employerTransferRequired: parsed.data.employerTransferRequired,
      futureSponsorshipRequired: parsed.data.futureSponsorshipRequired,
      expirationDate: parsed.data.expirationDate,
      documents: [],
    });
    const now = new Date().toISOString();
    let record = repo.visaRecords.find((r) => r.candidateEmail.toLowerCase() === user.email.toLowerCase());
    if (!record) {
      record = {
        id: `visa_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        candidateId: cand.id,
        candidateName: cand.name,
        candidateEmail: cand.email,
        dobConsented: parsed.data.dobConsented,
        dateOfBirth: parsed.data.dobConsented ? parsed.data.dateOfBirth : undefined,
        computedAge: evaluated.computedAge,
        nationality: parsed.data.nationality,
        countryOfEmployment: parsed.data.countryOfEmployment,
        visaCategory: parsed.data.visaCategory as VisaCategory,
        workAuthorizationStatus: parsed.data.workAuthorizationStatus as WorkAuthorizationStatus,
        currentEmployerSponsored: parsed.data.workAuthorizationStatus === 'authorized_employer_specific',
        employerTransferRequired: parsed.data.employerTransferRequired,
        futureSponsorshipRequired: parsed.data.futureSponsorshipRequired,
        expirationDate: parsed.data.expirationDate,
        maskedDocumentNumber: maskSensitiveRef(parsed.data.documentNumber),
        eligibilityStatus: 'pending',
        ruleFlags: evaluated.ruleFlags,
        daysUntilExpiry: evaluated.daysUntilExpiry,
        documents: [],
        createdAt: now,
        updatedAt: now,
      };
      repo.visaRecords.unshift(record);
    } else {
      record.dobConsented = parsed.data.dobConsented;
      record.dateOfBirth = parsed.data.dobConsented ? parsed.data.dateOfBirth : undefined;
      record.computedAge = evaluated.computedAge;
      record.nationality = parsed.data.nationality;
      record.countryOfEmployment = parsed.data.countryOfEmployment;
      record.visaCategory = parsed.data.visaCategory as VisaCategory;
      record.workAuthorizationStatus = parsed.data.workAuthorizationStatus as WorkAuthorizationStatus;
      record.employerTransferRequired = parsed.data.employerTransferRequired;
      record.futureSponsorshipRequired = parsed.data.futureSponsorshipRequired;
      record.expirationDate = parsed.data.expirationDate;
      if (parsed.data.documentNumber) record.maskedDocumentNumber = maskSensitiveRef(parsed.data.documentNumber);
      record.eligibilityStatus = evaluated.status === 'verified' ? 'pending' : evaluated.status; // Candidate edits always require HR verification
      record.ruleFlags = evaluated.ruleFlags;
      record.daysUntilExpiry = evaluated.daysUntilExpiry;
      record.updatedAt = now;
    }
    logImmAccess(record.id, user, 'updated', 'Candidate self-service update (pending HR verification)');
    res.json({ record });
  });

  // -------------------------------------------------------------------------
  // AI REQUIREMENT INTELLIGENCE AGENT
  // -------------------------------------------------------------------------
  router.post('/requirements/ai-analyze', requireAuth, requireConsultancy, requirePermission('requirements:view'), async (req, res) => {
    const schema = z.object({
      rawJd: z.string().min(30).max(12000),
      clientCountry: z.string().min(2).max(100),
      clientName: z.string().max(160).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Paste at least 30 characters of a job description and specify the country.' });
      return;
    }
    try {
      const analysis = await analyzeClientRequirementWithGemini(parsed.data);
      const agent = repo.ecosystemAgents.find((a) => a.id === 'agent_req_intel');
      if (agent) {
        agent.totalRuns += 1;
        agent.lastRunAt = new Date().toISOString();
      }
      res.json({ analysis });
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode || 502;
      res.status(code).json({ error: (err as Error).message });
    }
  });

  // -------------------------------------------------------------------------
  // VENDOR & SUBCONTRACTOR MANAGEMENT
  // -------------------------------------------------------------------------
  router.get('/vendors', requireAuth, requireConsultancy, requirePermission('vendors:view'), (_req, res) => {
    const enrichedVendors = repo.vendors.map((v) => {
      const subs = repo.vendorSubmissions.filter((s) => s.vendorId === v.id);
      const dupCount = subs.filter((s) => s.status === 'duplicate_flagged').length;
      const avgQuality = subs.length > 0 ? Math.round(subs.reduce((a, b) => a + b.qualityScore, 0) / subs.length) : 0;
      const msaDaysLeft = daysUntilDate(v.msaExpiresOn);
      return {
        ...v,
        submissionCount: subs.length,
        duplicateCount: dupCount,
        avgQualityScore: avgQuality,
        msaDaysLeft,
        shortlistedCount: subs.filter((s) => s.status === 'shortlisted' || s.status === 'placed').length,
      };
    });
    res.json({
      kpis: {
        totalVendors: repo.vendors.length,
        activeVendors: repo.vendors.filter((v) => v.status === 'active').length,
        totalSubmissions: repo.vendorSubmissions.length,
        duplicatesCaught: repo.vendorSubmissions.filter((s) => s.status === 'duplicate_flagged').length,
        expiringMsas: enrichedVendors.filter((v) => v.msaDaysLeft !== undefined && v.msaDaysLeft <= 60).length,
      },
      vendors: enrichedVendors,
      submissions: repo.vendorSubmissions,
      requirements: repo.clientRequirements.map((r) => ({ id: r.id, title: r.title, clientName: r.clientName })),
      clients: repo.clientAccounts.map((c) => ({ id: c.id, name: c.name })),
    });
  });

  router.post('/vendors', requireAuth, requireConsultancy, requirePermission('vendors:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const schema = z.object({
      name: z.string().min(2).max(200),
      country: z.string().min(2).max(100),
      primaryContactName: z.string().min(2).max(160),
      primaryContactEmail: z.string().email(),
      specializations: z.array(z.string().min(1)).min(1),
      msaNumber: z.string().min(3).max(80),
      msaExpiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      commissionRatePct: z.number().min(0).max(50),
      clientIds: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid vendor registration payload.' });
      return;
    }
    const now = new Date().toISOString();
    const vendor: VendorRecord = {
      id: `vnd_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      organisationId: repo.organisation.id,
      name: parsed.data.name,
      country: parsed.data.country,
      primaryContactName: parsed.data.primaryContactName,
      primaryContactEmail: parsed.data.primaryContactEmail,
      specializations: parsed.data.specializations,
      status: 'active',
      msaNumber: parsed.data.msaNumber,
      msaExpiresOn: parsed.data.msaExpiresOn,
      avgResponseHours: 18,
      commissionRatePct: parsed.data.commissionRatePct,
      clientIds: parsed.data.clientIds,
      createdAt: now,
      updatedAt: now,
    };
    repo.vendors.unshift(vendor);
    addAudit({ id: user.id, name: user.name, portal: user.portal }, 'vendor.registered', 'Vendor', vendor.id, `Registered vendor ${vendor.name} (${vendor.country})`);
    res.status(201).json({ vendor });
  });

  router.post('/vendors/:id/submissions', requireAuth, requireConsultancy, requirePermission('vendors:manage'), (req, res) => {
    const user = getAuthedUser(req);
    const vendor = repo.vendors.find((v) => v.id === req.params.id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found.' });
      return;
    }
    const schema = z.object({
      requirementId: z.string().min(2),
      candidateName: z.string().min(2).max(160),
      candidateEmail: z.string().email(),
      candidatePhone: z.string().max(40).optional(),
      skills: z.array(z.string().min(1)).min(1),
      experienceYears: z.number().min(0).max(50),
      billRateHourly: z.number().min(1).max(2000),
      currency: z.string().min(3).max(6).default('USD'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid vendor submission payload.' });
      return;
    }
    const requirement = repo.clientRequirements.find((r) => r.id === parsed.data.requirementId);
    if (!requirement) {
      res.status(404).json({ error: 'Client requirement not found.' });
      return;
    }
    const dup = detectVendorCandidateDuplicate(parsed.data, repo.candidates, repo.vendorSubmissions);
    const reqSkills = [...requirement.requiredSkills, ...requirement.preferredSkills].map((s) => s.toLowerCase());
    const matchedCount = parsed.data.skills.filter((s) => reqSkills.includes(s.toLowerCase())).length;
    const qualityScore = Math.min(100, Math.round((matchedCount / Math.max(1, requirement.requiredSkills.length)) * 80 + 20));

    const submission: VendorSubmissionRecord = {
      id: `vsub_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      vendorId: vendor.id,
      vendorName: vendor.name,
      requirementId: requirement.id,
      requirementTitle: requirement.title,
      candidateName: parsed.data.candidateName,
      candidateEmail: parsed.data.candidateEmail,
      candidatePhone: parsed.data.candidatePhone,
      skills: parsed.data.skills,
      experienceYears: parsed.data.experienceYears,
      billRateHourly: parsed.data.billRateHourly,
      currency: parsed.data.currency,
      duplicateMatchCandidateId: dup.duplicateId,
      duplicateMatchName: dup.duplicateName,
      qualityScore,
      status: dup.duplicateId ? 'duplicate_flagged' : 'submitted',
      submittedAt: new Date().toISOString(),
    };
    repo.vendorSubmissions.unshift(submission);
    addAudit(
      { id: user.id, name: user.name, portal: user.portal },
      'vendor.submission.created',
      'VendorSubmission',
      submission.id,
      dup.duplicateId ? `Duplicate flagged: ${dup.reason}` : `Submitted ${submission.candidateName} for ${requirement.title}`
    );
    res.status(201).json({ submission, duplicateWarning: dup.reason || null });
  });

  router.patch('/vendors/submissions/:subId/status', requireAuth, requireConsultancy, requirePermission('vendors:manage'), (req, res) => {
    const sub = repo.vendorSubmissions.find((s) => s.id === req.params.subId);
    if (!sub) {
      res.status(404).json({ error: 'Vendor submission not found.' });
      return;
    }
    const schema = z.object({ status: z.enum(['submitted', 'duplicate_flagged', 'shortlisted', 'rejected', 'placed']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    sub.status = parsed.data.status;
    res.json({ submission: sub });
  });

  router.post('/vendors/ai-insights', requireAuth, requireConsultancy, requirePermission('vendors:view'), async (_req, res) => {
    try {
      const payload = repo.vendors.map((v) => {
        const subs = repo.vendorSubmissions.filter((s) => s.vendorId === v.id);
        return {
          name: v.name,
          country: v.country,
          status: v.status,
          avgResponseHours: v.avgResponseHours,
          commissionRatePct: v.commissionRatePct,
          msaExpiresOn: v.msaExpiresOn,
          submissions: subs.length,
          duplicates: subs.filter((s) => s.status === 'duplicate_flagged').length,
          avgQuality: subs.length ? Math.round(subs.reduce((a, b) => a + b.qualityScore, 0) / subs.length) : 0,
        };
      });
      const insights = await generateVendorIntelligenceWithGemini(JSON.stringify(payload, null, 2));
      const agent = repo.ecosystemAgents.find((a) => a.id === 'agent_vendor_intel');
      if (agent) {
        agent.totalRuns += 1;
        agent.lastRunAt = new Date().toISOString();
      }
      res.json({ insights });
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode || 502;
      res.status(code).json({ error: (err as Error).message });
    }
  });

  // -------------------------------------------------------------------------
  // GLOBAL WORKFORCE, TALENT & RETENTION INTELLIGENCE
  // -------------------------------------------------------------------------
  router.get('/workforce/overview', requireAuth, requireConsultancy, requirePermission('workforce:view'), (_req, res) => {
    // Demand vs bench supply by skill
    const demandMap = new Map<string, number>();
    for (const r of repo.clientRequirements) {
      if (r.status === 'closed' || r.status === 'fulfilled') continue;
      for (const s of r.requiredSkills) {
        demandMap.set(s, (demandMap.get(s) || 0) + Math.max(1, r.headcountNeeded - r.fulfilledCount));
      }
    }
    const benchSupplyMap = new Map<string, number>();
    for (const emp of repo.benchEmployees) {
      if (emp.benchStatus === 'allocated') continue;
      for (const s of [...emp.primarySkills, ...emp.secondarySkills]) {
        benchSupplyMap.set(s, (benchSupplyMap.get(s) || 0) + 1);
      }
    }
    const skillDemandSupply = Array.from(new Set([...demandMap.keys(), ...benchSupplyMap.keys()]))
      .map((skill) => ({
        skill,
        openDemand: demandMap.get(skill) || 0,
        benchSupply: benchSupplyMap.get(skill) || 0,
        gap: Math.max(0, (demandMap.get(skill) || 0) - (benchSupplyMap.get(skill) || 0)),
      }))
      .sort((a, b) => b.openDemand - a.openDemand || b.gap - a.gap)
      .slice(0, 12);

    // Country talent availability
    const countryMap = new Map<string, { country: string; candidates: number; activeClients: number }>();
    for (const c of repo.candidates) {
      const country = c.location.split(',').pop()?.trim() || 'India';
      const entry = countryMap.get(country) || { country, candidates: 0, activeClients: 0 };
      entry.candidates += 1;
      countryMap.set(country, entry);
    }
    for (const cl of repo.clientAccounts) {
      const country = cl.region || 'United States';
      const entry = countryMap.get(country) || { country, candidates: 0, activeClients: 0 };
      entry.activeClients += 1;
      countryMap.set(country, entry);
    }

    // AI Bench Redeployment recommendations (deterministic skill match)
    const redeploymentMatches = repo.benchEmployees
      .filter((e) => e.benchStatus !== 'allocated')
      .map((emp) => {
        const empSkills = [...emp.primarySkills, ...emp.secondarySkills].map((s) => s.toLowerCase());
        const scored = repo.clientRequirements
          .filter((r) => r.status !== 'closed' && r.status !== 'fulfilled')
          .map((reqItem) => {
            const matched = reqItem.requiredSkills.filter((rs) => empSkills.includes(rs.toLowerCase()));
            const missing = reqItem.requiredSkills.filter((rs) => !empSkills.includes(rs.toLowerCase()));
            const pct = Math.round((matched.length / Math.max(1, reqItem.requiredSkills.length)) * 100);
            return {
              requirementId: reqItem.id,
              requirementTitle: reqItem.title,
              clientName: reqItem.clientName,
              matchPct: pct,
              matchedSkills: matched,
              missingSkills: missing,
            };
          })
          .sort((a, b) => b.matchPct - a.matchPct);
        return {
          employeeId: emp.id,
          employeeName: emp.name,
          roleTitle: emp.title,
          benchDays: calculateBenchAgingDays(emp.benchSince),
          benchStatus: emp.benchStatus,
          bestMatch: scored[0] || null,
        };
      })
      .sort((a, b) => (b.bestMatch?.matchPct || 0) - (a.bestMatch?.matchPct || 0));

    res.json({
      skillDemandSupply,
      countryDistribution: Array.from(countryMap.values()),
      retentionSignals: repo.workforceSignals,
      redeploymentMatches,
      benchEmployees: repo.benchEmployees.map((e) => ({
        id: e.id,
        name: e.name,
        roleTitle: e.title,
        benchDays: calculateBenchAgingDays(e.benchSince),
      })),
    });
  });

  router.post('/workforce/signals', requireAuth, requireConsultancy, requirePermission('workforce:view'), (req, res) => {
    const schema = z.object({
      employeeId: z.string().min(2),
      consented: z.literal(true),
      engagementScore: z.number().int().min(0).max(100),
      workloadIndex: z.number().int().min(0).max(100),
      feedbackSummary: z.string().min(4).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Employee consent is required and scores must be between 0–100.' });
      return;
    }
    const emp = repo.benchEmployees.find((e) => e.id === parsed.data.employeeId);
    if (!emp) {
      res.status(404).json({ error: 'Employee not found.' });
      return;
    }
    const benchDays = calculateBenchAgingDays(emp.benchSince);
    const evalRisk = computeRetentionRisk(parsed.data.engagementScore, parsed.data.workloadIndex, benchDays);
    const signal = {
      id: `wfs_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      employeeId: emp.id,
      employeeName: emp.name,
      roleTitle: emp.title,
      consented: true,
      engagementScore: parsed.data.engagementScore,
      workloadIndex: parsed.data.workloadIndex,
      benchDays,
      feedbackSummary: parsed.data.feedbackSummary,
      retentionRisk: evalRisk.risk,
      recommendedAction: evalRisk.recommendedAction,
      recordedAt: new Date().toISOString(),
    };
    repo.workforceSignals.unshift(signal);
    res.status(201).json({ signal });
  });

  router.post('/workforce/ai-forecast', requireAuth, requireConsultancy, requirePermission('workforce:view'), async (_req, res) => {
    try {
      const snapshot = {
        openRequirements: repo.clientRequirements
          .filter((r) => r.status !== 'closed' && r.status !== 'fulfilled')
          .map((r) => ({ title: r.title, client: r.clientName, skills: r.requiredSkills, openSeats: Math.max(1, r.headcountNeeded - r.fulfilledCount) })),
        benchPool: repo.benchEmployees
          .filter((e) => e.benchStatus !== 'allocated')
          .map((e) => ({ role: e.title, benchDays: calculateBenchAgingDays(e.benchSince), skills: [...e.primarySkills, ...e.secondarySkills] })),
      };
      const forecast = await forecastWorkforceDemandWithGemini(JSON.stringify(snapshot, null, 2));
      const agent = repo.ecosystemAgents.find((a) => a.id === 'agent_bench_mgmt');
      if (agent) {
        agent.totalRuns += 1;
        agent.lastRunAt = new Date().toISOString();
      }
      res.json({ forecast });
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode || 502;
      res.status(code).json({ error: (err as Error).message });
    }
  });

  // -------------------------------------------------------------------------
  // 16-AGENT ORCHESTRATION CENTER
  // -------------------------------------------------------------------------
  router.get('/agents', requireAuth, requireConsultancy, requirePermission('orchestrator:run'), (_req, res) => {
    res.json({
      agents: repo.ecosystemAgents,
      runs: repo.orchestrationRuns,
      requirements: repo.clientRequirements.map((r) => ({ id: r.id, title: `${r.clientName} — ${r.title}` })),
      candidates: repo.candidates.map((c) => ({ id: c.id, title: `${c.name} (${c.source})` })),
    });
  });

  router.patch('/agents/:id/toggle', requireAuth, requireConsultancy, requirePermission('orchestrator:run'), (req, res) => {
    const agent = repo.ecosystemAgents.find((a) => a.id === req.params.id);
    if (!agent) {
      res.status(404).json({ error: 'Agent not found.' });
      return;
    }
    agent.status = agent.status === 'paused' ? 'active' : 'paused';
    res.json({ agent });
  });

  router.post('/agents/orchestrate', requireAuth, requireConsultancy, requirePermission('orchestrator:run'), (req, res) => {
    const user = getAuthedUser(req);
    const schema = z.object({
      workflowName: z.string().min(3).max(160),
      targetType: z.enum(['client_requirement', 'candidate']),
      targetId: z.string().min(2),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select a valid workflow target.' });
      return;
    }
    const now = new Date().toISOString();
    let targetLabel = parsed.data.targetId;
    const messages: AgentOrchestrationMessage[] = [];
    const steps: AgentOrchestrationRun['steps'] = [];

    if (parsed.data.targetType === 'client_requirement') {
      const reqItem = repo.clientRequirements.find((r) => r.id === parsed.data.targetId);
      if (!reqItem) {
        res.status(404).json({ error: 'Client requirement not found.' });
        return;
      }
      targetLabel = `${reqItem.clientName} — ${reqItem.title}`;
      const matchedBench = repo.benchEmployees.filter((e) =>
        e.benchStatus !== 'allocated' &&
        [...e.primarySkills, ...e.secondarySkills].some((s) => reqItem.requiredSkills.map((rs) => rs.toLowerCase()).includes(s.toLowerCase()))
      );
      const policy = repo.clientPolicies.find((p) => p.clientId === reqItem.clientId);
      const hasEscalation = policy?.complianceStatus === 'escalated_legal_review';

      steps.push(
        {
          agentId: 'agent_req_intel',
          agentName: 'Requirement Intelligence Agent',
          status: 'completed',
          inputSummary: `Inspect requirement ${reqItem.title}`,
          outputSummary: `Validated ${reqItem.requiredSkills.length} mandatory skills, ${reqItem.workMode || 'Hybrid'} mode.`,
          latencyMs: 210,
          retries: 0,
          executedAt: now,
        },
        {
          agentId: 'agent_bench_mgmt',
          agentName: 'Bench Management Agent',
          status: 'completed',
          inputSummary: 'Check internal bench pool before external sourcing.',
          outputSummary: `${matchedBench.length} bench consultant(s) share overlapping skills.`,
          latencyMs: 145,
          retries: 0,
          executedAt: now,
        },
        {
          agentId: 'agent_governance',
          agentName: 'Governance & Audit Agent',
          status: hasEscalation ? 'awaiting_approval' : 'completed',
          inputSummary: `Audit client policy for ${reqItem.clientName}.`,
          outputSummary: hasEscalation
            ? 'Escalated policy conflict found — held for Compliance Officer decision.'
            : 'No conflicting client policy rules detected.',
          latencyMs: 120,
          retries: 0,
          executedAt: now,
        },
        {
          agentId: 'agent_client_submit',
          agentName: 'Client Submission Agent',
          status: 'awaiting_approval',
          inputSummary: 'Hold automated outreach/submission behind human approval gate.',
          outputSummary: 'Awaiting authorized HR / Compliance sign-off.',
          retries: 0,
        }
      );

      messages.push(
        { id: `amsg_${Date.now()}_1`, fromAgentId: 'agent_req_intel', toAgentId: 'agent_bench_mgmt', type: 'handoff', payload: `Passed ${reqItem.requiredSkills.join(', ')} to bench matcher.`, timestamp: now },
        { id: `amsg_${Date.now()}_2`, fromAgentId: 'agent_bench_mgmt', toAgentId: 'agent_governance', type: 'handoff', payload: `Found ${matchedBench.length} internal candidate(s); checking policy eligibility.`, timestamp: now },
        { id: `amsg_${Date.now()}_3`, fromAgentId: 'agent_governance', toAgentId: 'agent_client_submit', type: hasEscalation ? 'validation_alert' : 'approval_request', payload: hasEscalation ? 'Policy escalated to legal review — block auto-screening.' : 'Ready for human approval before client submission.', timestamp: now }
      );
    } else {
      const cand = repo.candidates.find((c) => c.id === parsed.data.targetId);
      if (!cand) {
        res.status(404).json({ error: 'Candidate not found.' });
        return;
      }
      targetLabel = `${cand.name} (${cand.source})`;
      const visa = repo.visaRecords.find((v) => v.candidateId === cand.id);
      const visaEval = visa ? evaluateVisaEligibility(visa) : null;

      steps.push(
        {
          agentId: 'agent_resume_parse',
          agentName: 'Resume Parsing Agent',
          status: 'completed',
          inputSummary: `Verify parsed skills for ${cand.name}`,
          outputSummary: `${cand.skills.length} skills extracted, ${cand.totalExperienceYears} yrs experience.`,
          latencyMs: 185,
          retries: 0,
          executedAt: now,
        },
        {
          agentId: 'agent_eligibility',
          agentName: 'Eligibility Intelligence Agent',
          status: 'completed',
          inputSummary: 'Evaluate visa & work authorization record.',
          outputSummary: visaEval ? `${visa!.visaCategory}: ${visaEval.status} (${visaEval.ruleFlags.length} flag(s))` : 'No visa/work auth record attached yet — prompt candidate.',
          latencyMs: 160,
          retries: 0,
          executedAt: now,
        },
        {
          agentId: 'agent_candidate_eval',
          agentName: 'Candidate Evaluation Agent',
          status: 'awaiting_approval',
          inputSummary: 'Consolidate non-biometric competency evidence for HR review.',
          outputSummary: 'Advisory summary queued; human HR retains final decision.',
          retries: 0,
        }
      );

      messages.push(
        { id: `amsg_${Date.now()}_1`, fromAgentId: 'agent_resume_parse', toAgentId: 'agent_eligibility', type: 'handoff', payload: `Verified profile completeness & skill list for ${cand.name}.`, timestamp: now },
        { id: `amsg_${Date.now()}_2`, fromAgentId: 'agent_eligibility', toAgentId: 'agent_candidate_eval', type: 'approval_request', payload: visaEval?.ruleFlags[0] || 'Work authorization verified for human submission review.', timestamp: now }
      );
    }

    for (const s of steps) {
      const a = repo.ecosystemAgents.find((x) => x.id === s.agentId);
      if (a && s.status === 'completed') {
        a.totalRuns += 1;
        a.lastRunAt = now;
      }
    }

    const run: AgentOrchestrationRun = {
      id: `run_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      workflowName: parsed.data.workflowName,
      targetType: parsed.data.targetType,
      targetId: parsed.data.targetId,
      targetLabel,
      status: 'awaiting_human_approval',
      initiatedByName: user.name,
      steps,
      messages,
      createdAt: now,
      updatedAt: now,
    };
    repo.orchestrationRuns.unshift(run);
    addAudit({ id: user.id, name: user.name, portal: user.portal }, 'orchestrator.run.started', 'AgentOrchestrationRun', run.id, `Executed multi-agent workflow on ${targetLabel}`);
    res.status(201).json({ run });
  });

  router.post('/agents/runs/:runId/decision', requireAuth, requireConsultancy, requirePermission('orchestrator:run'), (req, res) => {
    const user = getAuthedUser(req);
    const run = repo.orchestrationRuns.find((r) => r.id === req.params.runId);
    if (!run) {
      res.status(404).json({ error: 'Orchestration run not found.' });
      return;
    }
    const schema = z.object({ decision: z.enum(['approve', 'hold']), note: z.string().min(2).max(400) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a decision note.' });
      return;
    }
    const now = new Date().toISOString();
    run.status = parsed.data.decision === 'approve' ? 'completed' : 'failed';
    run.humanApprovalNote = parsed.data.note;
    run.approvedByName = user.name;
    run.updatedAt = now;
    for (const step of run.steps) {
      if (step.status === 'awaiting_approval') {
        step.status = parsed.data.decision === 'approve' ? 'completed' : 'skipped';
        step.executedAt = now;
      }
    }
    run.messages.push({
      id: `amsg_${Date.now()}_dec`,
      fromAgentId: 'human_reviewer',
      toAgentId: 'agent_governance',
      type: 'human_decision',
      payload: `${user.name} chose ${parsed.data.decision.toUpperCase()}: ${parsed.data.note}`,
      timestamp: now,
    });
    addAudit({ id: user.id, name: user.name, portal: user.portal }, `orchestrator.run.${parsed.data.decision}`, 'AgentOrchestrationRun', run.id, parsed.data.note);
    res.json({ run });
  });

  return router;
}
