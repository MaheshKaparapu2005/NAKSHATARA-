export type PortalType = 'admin' | 'hr' | 'candidate';

export type Permission =
  | 'org:manage'
  | 'admin:provision'
  | 'admin:approve'
  | 'hr:manage'
  | 'users:manage'
  | 'roles:manage'
  | 'departments:manage'
  | 'policies:manage'
  | 'agents:configure'
  | 'agents:operate'
  | 'integrations:manage'
  | 'security:view'
  | 'audit:view'
  | 'analytics:platform'
  | 'jobs:create'
  | 'jobs:edit'
  | 'jobs:approve'
  | 'jobs:publish'
  | 'jobs:view'
  | 'candidates:view'
  | 'candidates:source'
  | 'candidates:screen'
  | 'candidates:shortlist'
  | 'resumes:parse'
  | 'matching:run'
  | 'interviews:manage'
  | 'assessments:manage'
  | 'offers:manage'
  | 'communications:send'
  | 'workflows:manage'
  | 'reports:export'
  | 'candidate:self'
  | 'clients:view'
  | 'clients:manage'
  | 'requirements:view'
  | 'requirements:manage'
  | 'bench:view'
  | 'bench:manage'
  | 'allocations:request'
  | 'allocations:approve'
  | 'referrals:submit'
  | 'referrals:view'
  | 'referrals:manage'
  | 'submissions:view'
  | 'submissions:manage'
  | 'submissions:approve'
  | 'conversion:manage';

export interface Organisation {
  id: string;
  name: string;
  legalName: string;
  domain: string;
  industry: string;
  headquarters: string;
  dataRetentionDays: number;
  subscriptionTier: 'Enterprise' | 'Growth' | 'Starter';
  seatsUsed: number;
  seatsLimit: number;
  aiMonthlyQuota: number;
  aiMonthlyUsed: number;
  approvalPolicy: {
    requireAdminApprovalForJobs: boolean;
    requireTwoApproversForControlledAdmin: boolean;
    requireHumanReviewForLowConfidence: boolean;
    lowConfidenceThreshold: number;
    allowHrDirectOfferRelease: boolean;
  };
  notificationSettings: {
    emailEnabled: boolean;
    securityAlertsEnabled: boolean;
    candidateStageUpdatesEnabled: boolean;
    dailyDigestEnabled: boolean;
  };
  updatedAt: string;
}

export interface Department {
  id: string;
  name: string;
  headName: string;
  headCount: number;
  openRoles: number;
  budgetBand: string;
}

export interface Role {
  id: string;
  name: string;
  portal: PortalType;
  description: string;
  permissions: Permission[];
  isSystem: boolean;
}

export interface User {
  id: string;
  organisationId: string;
  email: string;
  name: string;
  title: string;
  department: string;
  portal: PortalType;
  roleId: string;
  permissions: Permission[];
  status: 'active' | 'inactive' | 'locked' | 'pending_activation' | 'pending_approval';
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  passwordHash: string;
  passwordSalt: string;
  failedLoginAttempts: number;
  lockedUntil?: string;
  lastLoginAt?: string;
  createdAt: string;
}

export type PublicUser = Omit<User, 'passwordHash' | 'passwordSalt'>;

export interface Session {
  token: string;
  userId: string;
  portal: PortalType;
  createdAt: string;
  expiresAt: string;
  rememberMe: boolean;
  ipAddress: string;
  userAgent: string;
}

export interface LoginHistoryEntry {
  id: string;
  userId?: string;
  email: string;
  portal: PortalType;
  success: boolean;
  reason?: string;
  ipAddress: string;
  timestamp: string;
}

export interface SecurityAlert {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: 'lockout' | 'failed_login' | 'rbac_denied' | 'admin_provisioning' | 'data_export';
  title: string;
  description: string;
  actorEmail?: string;
  resolved: boolean;
  createdAt: string;
}

export interface AdminProvisioningRequest {
  id: string;
  flowType: 'controlled_provisioning' | 'direct_invite';
  targetEmail: string;
  targetName: string;
  targetTitle: string;
  reason: string;
  requestedByUserId: string;
  requestedByName: string;
  approvedByUserId?: string;
  approvedByName?: string;
  status: 'pending_second_approval' | 'approved' | 'rejected' | 'activated';
  createdAt: string;
  updatedAt: string;
  activationToken?: string;
}

export interface MatchingRule {
  id: string;
  label: string;
  category: 'skills' | 'experience' | 'education' | 'certification';
  weight: number;
  threshold: number;
  required: boolean;
  criteria: string;
}

export interface Job {
  id: string;
  organisationId: string;
  code: string;
  title: string;
  department: string;
  location: string;
  workMode: 'On-site' | 'Hybrid' | 'Remote';
  employmentType: 'Full-time' | 'Contract' | 'Internship';
  salaryMin: number;
  salaryMax: number;
  currency: string;
  experienceMinYears: number;
  experienceMaxYears: number;
  educationLevel: string;
  requiredSkills: string[];
  preferredSkills: string[];
  certifications: string[];
  responsibilities: string[];
  description: string;
  evaluationCriteria: string[];
  screeningQuestions: string[];
  interviewQuestions: string[];
  missingInfoFlags: string[];
  openings: number;
  deadline: string;
  status: 'draft' | 'pending_approval' | 'active' | 'paused' | 'closed';
  matchingRules: MatchingRule[];
  createdByUserId: string;
  createdByName: string;
  approvedByUserId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Resume {
  id: string;
  candidateId: string;
  fileName: string;
  fileType: 'pdf' | 'docx' | 'txt';
  fileSizeBytes: number;
  uploadedAt: string;
  parsingStatus: 'parsed' | 'needs_review' | 'error';
  rawText: string;
  extracted: {
    name?: string;
    email?: string;
    phone?: string;
    location?: string;
    totalExperienceYears?: number;
    educationLevel?: string;
    skills: string[];
    experience: { company: string; role: string; duration: string; summary: string }[];
    education: { institution: string; degree: string; year: string }[];
    certifications: string[];
    projects: { name: string; description: string; tech: string[] }[];
  };
  missingFields: string[];
  parsingWarnings: string[];
  evidenceLines: { field: string; snippet: string; confidence: number }[];
}

export interface Candidate {
  id: string;
  userId?: string;
  name: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  source:
    | 'Career Portal'
    | 'Referral'
    | 'LinkedIn Authorised'
    | 'Campus Drive'
    | 'Agency Partner'
    | 'LinkedIn'
    | 'Indeed'
    | 'Naukri'
    | 'Company Career Website'
    | 'Employee Referral'
    | 'Direct HR'
    | 'Campus Recruitment'
    | 'Recruitment Agency'
    | 'Walk-in'
    | 'Other Authorised Source';
  sourceApplicationId?: string;
  sourceCampaign?: string;
  linkedRequirementId?: string;
  referralEmployeeId?: string;
  referralEmployeeName?: string;
  noticePeriodDays?: number;
  expectedSalary?: number;
  hrVerified?: boolean;
  convertedEmployeeId?: string;
  convertedAt?: string;
  totalExperienceYears: number;
  educationLevel: string;
  skills: string[];
  education: { institution: string; degree: string; year: string }[];
  experience: { company: string; role: string; duration: string; summary: string }[];
  projects: { name: string; description: string; tech: string[] }[];
  certifications: string[];
  resumeIds: string[];
  savedJobIds: string[];
  consent: {
    dataProcessing: boolean;
    aiAssistedReview: boolean;
    talentPoolRetention: boolean;
    clientSubmissionConsent?: boolean;
    updatedAt: string;
  };
  // Protected attributes are strictly optional metadata used ONLY in tests to prove exclusion from scoring
  protectedAttributes?: {
    age?: number;
    gender?: string;
    religion?: string;
    ethnicity?: string;
    nationality?: string;
    maritalStatus?: string;
  };
  duplicateOfCandidateId?: string;
  internalHrNotes: string[]; // NEVER exposed to candidate portal
  createdAt: string;
}

/** Strict candidate-safe projection — strips internal HR notes, duplicate flags, and other candidates' info */
export type CandidateSelfView = Omit<Candidate, 'internalHrNotes' | 'duplicateOfCandidateId' | 'protectedAttributes' | 'hrVerified' | 'convertedEmployeeId'>;

export interface MatchingRuleResult {
  ruleId: string;
  label: string;
  category: MatchingRule['category'];
  weight: number;
  threshold: number;
  score: number;
  maxScore: number;
  passed: boolean;
  evidenceSource: string;
  evidenceSnippet: string;
}

export interface MatchingResult {
  applicationId: string;
  jobId: string;
  candidateId: string;
  matchPercentage: number;
  skillsAlignment: number;
  experienceAlignment: number;
  educationAlignment: number;
  eligibilityStatus: 'eligible' | 'manual_review' | 'gaps_detected';
  missingRequirements: string[];
  confidence: 'high' | 'medium' | 'low';
  ruleResults: MatchingRuleResult[];
  excludedProtectedFields: string[];
  plainLanguageExplanation: string;
  llmSummary?: string;
  computedAt: string;
  scoringMethod: 'deterministic_rules_only';
}

export type ApplicationStage =
  | 'new'
  | 'parsed'
  | 'eligibility_review'
  | 'screened'
  | 'shortlisted'
  | 'interview'
  | 'assessment'
  | 'approval'
  | 'offer'
  | 'onboarding'
  | 'hired'
  | 'rejected';

export interface StageTransition {
  from: ApplicationStage | 'none';
  to: ApplicationStage;
  actorName: string;
  actorRole: string;
  reason: string;
  timestamp: string;
}

export interface Application {
  id: string;
  jobId: string;
  jobTitle: string;
  department: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  source: Candidate['source'];
  stage: ApplicationStage;
  resumeId?: string;
  matching?: MatchingResult;
  aiScreeningSummary: string;
  aiRecommendation: 'strong_fit' | 'review' | 'gaps_present';
  decisionReason?: string;
  internalNotes: { id: string; authorName: string; text: string; createdAt: string }[];
  stageHistory: StageTransition[];
  appliedAt: string;
  updatedAt: string;
}

/** Candidate-facing projection — strips internal notes, matching scores, AI recommendation, and HR evaluation details */
export interface CandidateApplicationView {
  id: string;
  jobId: string;
  jobTitle: string;
  department: string;
  stage: ApplicationStage;
  appliedAt: string;
  updatedAt: string;
  publicStatusLabel: string;
  stageTimeline: { stage: string; date: string }[];
}

export interface Interview {
  id: string;
  applicationId: string;
  jobId: string;
  jobTitle: string;
  candidateId: string;
  candidateName: string;
  round: 'Technical Screen' | 'System Design' | 'Hiring Manager' | 'Executive Final';
  scheduledDate: string;
  scheduledTime: string;
  durationMinutes: number;
  mode: 'Video' | 'On-site' | 'Phone';
  meetingLink: string;
  interviewers: string[];
  status: 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'reschedule_requested';
  feedback?: string; // internal HR only
  rating?: number; // internal HR only
  createdAt: string;
}

export interface Assessment {
  id: string;
  applicationId: string;
  jobId: string;
  jobTitle: string;
  candidateId: string;
  candidateName: string;
  title: string;
  type: 'Coding Challenge' | 'Case Study' | 'SQL & Data Task' | 'System Architecture';
  dueDate: string;
  durationMinutes: number;
  status: 'assigned' | 'in_progress' | 'submitted' | 'evaluated';
  score?: number; // internal HR only until released
  scoreReleasedToCandidate: boolean;
  submissionNote?: string;
  instructions: string;
}

export interface Offer {
  id: string;
  applicationId: string;
  jobId: string;
  jobTitle: string;
  department: string;
  candidateId: string;
  candidateName: string;
  annualCompensation: number;
  currency: string;
  bonusPercent: number;
  equityGrant?: string;
  joiningDate: string;
  location: string;
  status: 'draft' | 'pending_approval' | 'released' | 'accepted' | 'declined';
  approvedByName?: string;
  onboardingChecklist: { id: string; item: string; completed: boolean }[];
  createdAt: string;
}

export interface Approval {
  id: string;
  type: 'job_publish' | 'offer_release' | 'admin_provisioning' | 'agent_override';
  title: string;
  entityId: string;
  requestedByName: string;
  requestedByRole: string;
  status: 'pending' | 'approved' | 'rejected';
  summary: string;
  decisionNote?: string;
  createdAt: string;
  decidedAt?: string;
}

export interface Agent {
  id: string;
  key:
    | 'job_description'
    | 'sourcing'
    | 'parsing'
    | 'eligibility'
    | 'matching'
    | 'screening'
    | 'scheduling'
    | 'communication'
    | 'analytics'
    | 'career_assistant'
    | 'candidate_intake'
    | 'referral_processing'
    | 'client_req_understanding'
    | 'client_submission_assistant'
    | 'onboarding_assistant';
  name: string;
  purpose: string;
  enabledByAdmin: boolean;
  activeInHr: boolean;
  status: 'ready' | 'running' | 'paused' | 'review_required';
  requireHumanApproval: boolean;
  confidenceAverage: number;
  lastRunAt: string;
  runsLast30Days: number;
  pendingReviewCount: number;
  policySummary: string;
}

export interface AgentExecutionLog {
  id: string;
  agentKey: Agent['key'];
  agentName: string;
  action: string;
  targetType: 'job' | 'candidate' | 'application' | 'resume' | 'interview' | 'analytics';
  targetId: string;
  actor: string;
  reason: string;
  confidence?: number;
  status: 'success' | 'needs_review' | 'reverted' | 'error';
  reversible: boolean;
  revertedAt?: string;
  timestamp: string;
}

export interface WorkflowNodeConfig {
  stageTarget?: string;
  scoreThreshold?: number;
  emailSubject?: string;
  emailTemplate?: string;
  emailBody?: string;
  recipient?: 'candidate' | 'hiring_manager' | 'hr_lead';
  requireApproval?: boolean;
  delayHours?: number;
}

export interface WorkflowNode {
  id: string;
  type: 'trigger' | 'condition' | 'stage_action' | 'email_dispatch' | 'delay';
  title: string;
  subtitle: string;
  x: number;
  y: number;
  config: WorkflowNodeConfig;
}

export interface WorkflowEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  trigger: string;
  condition: string;
  action: string;
  enabled: boolean;
  runsCount: number;
  lastTriggeredAt?: string;
  updatedAt: string;
  nodes?: WorkflowNode[];
  edges?: WorkflowEdge[];
}

export interface AuditEvent {
  id: string;
  actorUserId: string;
  actorName: string;
  actorPortal: PortalType | 'system';
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  metadata?: Record<string, string | number | boolean>;
  timestamp: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  portal: PortalType;
  category: 'interview' | 'application' | 'approval' | 'security' | 'agent' | 'offer' | 'system';
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface AtsConnectorConfig {
  id: string;
  provider: 'reference_webhook' | 'greenhouse' | 'lever' | 'workday' | 'zoho_recruit';
  displayName: string;
  endpointUrl: string;
  status: 'connected' | 'disconnected' | 'error';
  syncIntervalMinutes: number;
  lastSyncAt?: string;
  jobsSynced: number;
  candidatesSynced: number;
  mode: 'reference_adapter' | 'sandbox';
}

export type EmotionLabel =
  | 'confident'
  | 'calm'
  | 'enthusiastic'
  | 'focused'
  | 'hesitant'
  | 'stressed'
  | 'neutral';

export interface EmotionSnapshot {
  dominantEmotion: EmotionLabel;
  sentiment: 'positive' | 'neutral' | 'cautious';
  confidenceScore: number; // 0-100
  clarityScore: number; // 0-100
  composureScore: number; // 0-100
  energyScore: number; // 0-100
  fillerWordCount: number;
  wordsPerMinute: number;
  coachingCue: string;
}

export interface MockInterviewTurn {
  id: string;
  speaker: 'agent' | 'candidate';
  text: string;
  timestamp: string;
  questionIndex?: number;
  focusArea?: string;
  durationSeconds?: number;
  emotion?: EmotionSnapshot;
  audioSource?: 'web_speech' | 'gemini_audio' | 'typed';
}

export interface MockInterviewFeedbackReport {
  overallReadinessScore: number; // 0-100
  hireSignal: 'strong_hire_signal' | 'hire_signal' | 'developing' | 'needs_practice';
  executiveSummary: string;
  competencies: {
    label: string;
    score: number; // 0-100
    observation: string;
  }[];
  emotionProfile: {
    dominantTone: EmotionLabel;
    avgConfidence: number;
    avgClarity: number;
    avgComposure: number;
    avgEnergy: number;
    distribution: { emotion: EmotionLabel; count: number; percent: number }[];
  };
  strengths: string[];
  growthAreas: string[];
  recommendedFollowUpQuestions: string[];
  totalFillerWords: number;
  avgWordsPerMinute: number;
  generatedAt: string;
}

export interface MockInterviewSession {
  id: string;
  candidateId: string;
  candidateName: string;
  jobId?: string;
  jobTitle: string;
  track: string;
  difficulty: 'foundational' | 'standard' | 'senior';
  totalQuestions: number;
  currentQuestionIndex: number;
  status: 'in_progress' | 'completed';
  sharedWithHr: boolean;
  turns: MockInterviewTurn[];
  report?: MockInterviewFeedbackReport;
  startedAt: string;
  completedAt?: string;
}

export interface PresenceUser {
  connectionId: string;
  userId: string;
  name: string;
  title: string;
  portal: PortalType;
  currentPath: string;
  connectedAt: string;
}

export interface DirectMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderPortal: PortalType;
  senderTitle: string;
  body: string;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  kind: 'hr_team' | 'candidate_direct';
  title: string;
  subtitle: string;
  candidateId?: string;
  candidateUserId?: string;
  jobTitle?: string;
  unreadCount: number;
  lastMessageAt?: string;
  lastMessagePreview?: string;
}

export interface RealtimeActivityItem {
  id: string;
  type: 'stage_changed' | 'interview_scheduled' | 'offer_created' | 'job_created' | 'copilot_saved' | 'message_sent' | 'security_alert' | 'workflow_run';
  actorName: string;
  actorPortal: PortalType | 'system';
  summary: string;
  entityId?: string;
  timestamp: string;
}

export type RealtimeEventType =
  | 'connected'
  | 'presence:updated'
  | 'notification:created'
  | 'message:created'
  | 'typing:update'
  | 'pipeline:updated'
  | 'activity:created';

export type OutreachRecipientStatus = 'queued' | 'sent' | 'opened' | 'replied' | 'bounced';

export interface OutreachTemplate {
  id: string;
  name: string;
  category: 'initial_outreach' | 'interview_nudge' | 'talent_pool' | 'follow_up' | 'offer_check_in';
  subject: string;
  body: string;
  updatedAt: string;
}

export interface OutreachRecipient {
  candidateId: string;
  candidateName: string;
  email: string;
  jobTitle: string;
  stage: string;
  status: OutreachRecipientStatus;
  trackingToken: string;
  renderedSubject: string;
  renderedBody: string;
  sentAt: string;
  openedAt?: string;
  repliedAt?: string;
  followUpSentAt?: string;
  followUpCount: number;
}

export interface OutreachFollowUpRule {
  enabled: boolean;
  trigger: 'no_open_after_hours' | 'no_reply_after_hours';
  delayHours: number;
  subject: string;
  body: string;
}

export interface OutreachCampaign {
  id: string;
  name: string;
  templateId?: string;
  subject: string;
  body: string;
  targetStage: string;
  jobTitleFilter?: string;
  status: 'active' | 'paused' | 'completed';
  recipients: OutreachRecipient[];
  followUpRule: OutreachFollowUpRule;
  createdByName: string;
  createdAt: string;
  lastFollowUpRunAt?: string;
}

// ---------------------------------------------------------------------------
// CONSULTANCY MODULES: CLIENT REQUIREMENT MANAGEMENT & BENCH MANAGEMENT
// Internal bench employees are strictly separated from external candidates.
// ---------------------------------------------------------------------------

export type ClientStatus = 'active' | 'on_hold' | 'inactive';

export interface ClientAccount {
  id: string;
  organisationId: string;
  code: string;
  name: string;
  industry: string;
  region: string;
  accountManager: string;
  contactName: string;
  contactEmail: string;
  status: ClientStatus;
  createdAt: string;
  updatedAt: string;
}

export type RequirementPriority = 'critical' | 'high' | 'medium' | 'low';
export type RequirementStatus = 'open' | 'partially_fulfilled' | 'fulfilled' | 'on_hold' | 'closed';

export interface ClientRequirement {
  id: string;
  organisationId: string;
  code: string;
  clientId: string;
  clientName: string;
  title: string;
  department: string;
  location: string;
  workMode: 'Onsite' | 'Hybrid' | 'Remote';
  requiredSkills: string[];
  preferredSkills: string[];
  minExperienceYears: number;
  headcountNeeded: number;
  fulfilledCount: number;
  allocatedEmployeeIds: string[];
  billingRateMonthly: number;
  currency: string;
  targetStartDate: string;
  priority: RequirementPriority;
  status: RequirementStatus;
  description: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export type BenchStatus = 'available' | 'partially_allocated' | 'notice_rolloff' | 'allocated' | 'training';

export interface BenchEmployee {
  id: string;
  organisationId: string;
  employeeCode: string;
  name: string;
  email: string;
  title: string;
  department: string;
  location: string;
  workMode: 'Onsite' | 'Hybrid' | 'Remote';
  totalExperienceYears: number;
  primarySkills: string[];
  secondarySkills: string[];
  certifications: string[];
  benchStatus: BenchStatus;
  allocationPercent: number;
  benchSince: string;
  currentClientName?: string;
  currentRequirementId?: string;
  allocatedSince?: string;
  costRateMonthly: number;
  currency: string;
  lastProjectName?: string;
  notes?: string;
  updatedAt: string;
}

export type AllocationRequestStatus = 'pending_approval' | 'approved' | 'rejected' | 'released';

export interface AllocationRequest {
  id: string;
  organisationId: string;
  requirementId: string;
  requirementCode: string;
  requirementTitle: string;
  clientId: string;
  clientName: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  allocationPercentRequested: number;
  proposedStartDate: string;
  matchScore: number;
  justification: string;
  requestedByUserId: string;
  requestedByName: string;
  requestedAt: string;
  status: AllocationRequestStatus;
  approvedByUserId?: string;
  approvedByName?: string;
  decisionReason?: string;
  decidedAt?: string;
  releasedAt?: string;
  releaseReason?: string;
}

export interface BenchMatchResult {
  employeeId: string;
  employeeCode: string;
  name: string;
  title: string;
  department: string;
  location: string;
  workMode: 'Onsite' | 'Hybrid' | 'Remote';
  benchStatus: BenchStatus;
  currentAllocationPercent: number;
  availableCapacityPercent: number;
  benchAgingDays: number;
  totalExperienceYears: number;
  matchScore: number;
  matchedRequiredSkills: string[];
  missingRequiredSkills: string[];
  matchedPreferredSkills: string[];
  breakdown: {
    requiredSkills: number;
    preferredSkills: number;
    experience: number;
    availability: number;
    location: number;
  };
  recommendation: 'strong_fit' | 'good_fit' | 'partial_fit' | 'low_fit';
  reasons: string[];
}

export interface ConsultancyOverview {
  kpis: {
    activeClients: number;
    openRequirements: number;
    totalHeadcountNeeded: number;
    totalHeadcountFulfilled: number;
    headcountGap: number;
    pendingAllocationRequests: number;
    totalBenchEmployees: number;
    availableEmployees: number;
    partiallyAllocatedEmployees: number;
    allocatedEmployees: number;
    noticeRolloffEmployees: number;
    avgBenchAgingDays: number;
    utilizationRate: number;
    monthlyOpenDemandValue: number;
  };
  agingBuckets: { bucket: string; count: number }[];
  statusBreakdown: { name: string; value: number }[];
  demandByClient: { clientName: string; needed: number; fulfilled: number; openGap: number }[];
  skillDemandSupply: { skill: string; supply: number; demand: number; gap: number }[];
  departmentUtilization: { department: string; utilization: number; total: number; available: number }[];
}

// ---------------------------------------------------------------------------
// MULTI-SOURCE CANDIDATE INTEGRATION, REFERRALS & CLIENT FULFILMENT
// External candidates remain strictly separate from internal bench employees
// until confirmed joining triggers an authorised Candidate-to-Employee conversion.
// ---------------------------------------------------------------------------

export type CandidateSourcePlatform =
  | 'LinkedIn'
  | 'Indeed'
  | 'Naukri'
  | 'Company Career Website'
  | 'Employee Referral'
  | 'Direct HR'
  | 'Campus Recruitment'
  | 'Recruitment Agency'
  | 'Walk-in'
  | 'Other Authorised Source';

export interface CandidateSourceConnector {
  id: string;
  platform: CandidateSourcePlatform;
  mode: 'authorised_api' | 'webhook' | 'email_ingestion' | 'manual_import' | 'native';
  status: 'connected' | 'requires_credentials' | 'manual_fallback';
  requiredCredentials: string[];
  approvalRequirements: string;
  webhookPath?: string;
  ingestedCount: number;
  lastIngestedAt?: string;
  notes: string;
}

export type ReferralStatus =
  | 'submitted'
  | 'hr_review_pending'
  | 'screening_completed'
  | 'shortlisted'
  | 'interview_scheduled'
  | 'selected'
  | 'rejected'
  | 'joined';

export interface ReferralRewardPolicy {
  enabled: boolean;
  defaultRewardAmount: number;
  currency: string;
  eligibilityCriteria: string;
  payoutWaitDaysAfterJoining: number;
  updatedByName?: string;
  updatedAt: string;
}

export interface EmployeeReferral {
  id: string;
  organisationId: string;
  referralCode: string;
  referringEmployeeId: string;
  referringEmployeeName: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone: string;
  skills: string[];
  experienceYears: number;
  resumeFileName?: string;
  requirementId?: string;
  requirementTitle?: string;
  clientName?: string;
  comments: string;
  status: ReferralStatus;
  referralDate: string;
  // Confidential HR fields — stripped in employee-safe projection
  internalHrNotes?: string;
  confidentialFeedback?: string;
  proposedSalary?: number;
  // Optional incentive tracking (policy disabled by default)
  rewardAmount?: number;
  rewardStatus: 'policy_disabled' | 'pending_eligibility' | 'eligible' | 'approved' | 'paid';
  updatedAt: string;
}

/** Employee-safe referral view — never exposes confidential interview feedback, salary, or internal HR remarks */
export type EmployeeReferralSafeView = Omit<
  EmployeeReferral,
  'internalHrNotes' | 'confidentialFeedback' | 'proposedSalary'
>;

export interface ExternalCandidateMatchResult {
  candidateId: string;
  name: string;
  email: string;
  source: Candidate['source'];
  headline: string;
  location: string;
  totalExperienceYears: number;
  noticePeriodDays?: number;
  expectedSalary?: number;
  consentGranted: boolean;
  convertedEmployeeId?: string;
  matchScore: number;
  mandatoryEligible: boolean;
  matchedRequiredSkills: string[];
  missingRequiredSkills: string[];
  matchedPreferredSkills: string[];
  breakdown: {
    requiredSkills: number;
    preferredSkills: number;
    experience: number;
    availability: number;
    location: number;
  };
  recommendation: 'strong_fit' | 'good_fit' | 'partial_fit' | 'manual_review';
  reasons: string[];
}

export type ClientSubmissionStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'submitted_to_client'
  | 'client_reviewing'
  | 'shortlisted'
  | 'interview_scheduled'
  | 'selected'
  | 'rejected'
  | 'on_hold'
  | 'withdrawn';

export interface ClientSubmission {
  id: string;
  organisationId: string;
  code: string;
  requirementId: string;
  requirementCode: string;
  requirementTitle: string;
  clientId: string;
  clientName: string;
  candidateId: string;
  candidateName: string;
  candidateSource: Candidate['source'];
  matchScore: number;
  mandatoryEligible: boolean;
  consentVerified: boolean;
  noticePeriodDays?: number;
  expectedSalary?: number;
  summaryForClient: string;
  status: ClientSubmissionStatus;
  clientFeedback?: string;
  submittedByUserId: string;
  submittedByName: string;
  approvedByUserId?: string;
  approvedByName?: string;
  submittedAt?: string;
  history: { status: ClientSubmissionStatus; actorName: string; note: string; timestamp: string }[];
  createdAt: string;
  updatedAt: string;
}

export type ClientInterviewRound = 'technical' | 'managerial' | 'hr';

export interface ClientInterview {
  id: string;
  organisationId: string;
  submissionId: string;
  requirementId: string;
  requirementCode: string;
  clientName: string;
  candidateId: string;
  candidateName: string;
  candidateSource: Candidate['source'];
  round: ClientInterviewRound;
  scheduledAt: string;
  meetingLink: string;
  instructions: string;
  status: 'scheduled' | 'rescheduled' | 'completed' | 'cancelled';
  feedback?: string;
  decision?: 'pending' | 'advance' | 'selected' | 'rejected' | 'on_hold';
  updatedAt: string;
}

export type OnboardingStage =
  | 'client_selected'
  | 'offer_approval'
  | 'offer_released'
  | 'offer_accepted'
  | 'bgv'
  | 'documents_pending'
  | 'onboarding'
  | 'joining_confirmed';

export interface CandidateOfferOnboarding {
  id: string;
  organisationId: string;
  submissionId: string;
  requirementId: string;
  requirementCode: string;
  clientName: string;
  candidateId: string;
  candidateName: string;
  candidateSource: Candidate['source'];
  designation: string;
  department: string;
  employmentType: 'Full-time' | 'Contract';
  proposedSalary: number;
  currency: string;
  joiningDate: string;
  stage: OnboardingStage;
  checklist: { item: string; completed: boolean }[];
  approvedByUserId?: string;
  approvedByName?: string;
  convertedEmployeeId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateEmployeeConversion {
  id: string;
  organisationId: string;
  onboardingId: string;
  originalCandidateId: string;
  candidateName: string;
  candidateSource: Candidate['source'];
  newEmployeeId: string;
  newEmployeeCode: string;
  department: string;
  designation: string;
  joiningDate: string;
  initialBenchStatus: BenchStatus;
  allocatedToClientName?: string;
  allocatedRequirementCode?: string;
  skillsTransferred: string[];
  convertedByUserId: string;
  convertedByName: string;
  convertedAt: string;
}

export interface AcquisitionAnalytics {
  kpis: {
    totalCandidates: number;
    totalReferrals: number;
    totalSubmissions: number;
    totalInterviews: number;
    totalSelected: number;
    totalOffersAccepted: number;
    totalJoined: number;
    totalConverted: number;
    referralSuccessRate: number;
    submissionConversionRate: number;
    interviewToSelectionRatio: number;
    offerAcceptanceRate: number;
    avgTimeToHireDays: number;
  };
  sourceBreakdown: {
    source: string;
    applications: number;
    screened: number;
    shortlisted: number;
    submissions: number;
    interviews: number;
    selected: number;
    joined: number;
    conversionRate: number;
  }[];
  referralFunnel: { status: string; count: number }[];
  submissionStatusBreakdown: { status: string; count: number }[];
}



