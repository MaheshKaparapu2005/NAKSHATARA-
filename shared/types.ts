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
  | 'conversion:manage'
  | 'eligibility:view'
  | 'eligibility:manage'
  | 'compliance:review'
  | 'vendors:view'
  | 'vendors:manage'
  | 'workforce:view'
  | 'orchestrator:run';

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
  panelScorecards?: PanelScorecardEntry[]; // internal HR only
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
  letterText?: string;
  signedByName?: string;
  signedAt?: string;
  signatureDataUrl?: string;
  signatureHash?: string;
  declinedReason?: string;
  declinedAt?: string;
  onboardingChecklist: {
    id: string;
    item: string;
    completed: boolean;
    owner?: 'hr' | 'candidate' | 'it';
    dueDate?: string;
    completedAt?: string;
    completedBy?: string;
  }[];
  benchEmployeeId?: string;
  benchEmployeeCode?: string;
  transitionedToBenchAt?: string;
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
  | 'activity:created'
  | 'proctor:update'
  | 'proctor:violation'
  | 'proctor:warning';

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

export type SourceAnalyticsPeriod = '30d' | '90d' | '180d' | 'all';

export interface SourceChannelBudget {
  source: CandidateSourcePlatform;
  /** Annualised budget baseline in INR; prorated by timeframe in analytics queries */
  annualBudget: number;
  costType: 'subscription' | 'pay_per_click' | 'referral_bonus' | 'agency_fee' | 'internal_ops';
  /** Default gross margin / placement fee value per joined or selected hire when no client requirement billing rate is linked */
  avgPlacementRevenue: number;
  /** Target Cost Per Hire benchmark in INR */
  targetCph: number;
  notes: string;
  updatedByName?: string;
  updatedAt: string;
}

export interface SourceRoiRow {
  source: CandidateSourcePlatform;
  isFocusChannel: boolean;
  applications: number;
  screened: number;
  shortlisted: number;
  submissions: number;
  interviews: number;
  selected: number;
  joined: number;
  hiresCount: number;
  conversionRate: number;
  appToScreenRate: number;
  screenToInterviewRate: number;
  interviewToSelectRate: number;
  selectToJoinRate: number;
  offerAcceptanceRate: number;
  avgMatchScore: number;
  avgTimeToHireDays: number;
  costType: SourceChannelBudget['costType'];
  spend: number;
  costPerApplication: number;
  costPerQualified: number;
  costPerHire: number;
  targetCph: number;
  attributedRevenue: number;
  pipelineRevenue: number;
  netValue: number;
  roiPercent: number;
  revenuePerCandidate: number;
  performanceStatus: 'above_target' | 'on_track' | 'needs_review' | 'no_hires';
}

export interface SourceMonthlyTrendPoint {
  month: string;
  LinkedIn: number;
  Indeed: number;
  Naukri: number;
  'Employee Referral': number;
  Other: number;
  totalApplications: number;
  totalHires: number;
  spend: number;
  roiPercent: number;
}

export interface SourceAnalyticsInsight {
  id: string;
  kind: 'positive' | 'opportunity' | 'warning';
  title: string;
  detail: string;
  source?: string;
}

export interface AcquisitionAnalytics {
  period: SourceAnalyticsPeriod;
  currency: string;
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
    totalSpend: number;
    totalAttributedRevenue: number;
    totalPipelineRevenue: number;
    netReturnValue: number;
    blendedRoiPercent: number;
    blendedCostPerHire: number;
    blendedCostPerApplication: number;
    overallAppToHireRate: number;
    topRoiSource: string;
    topConversionSource: string;
    lowestCphSource: string;
  };
  sourceBreakdown: SourceRoiRow[];
  monthlyTrend: SourceMonthlyTrendPoint[];
  channelBudgets: SourceChannelBudget[];
  insights: SourceAnalyticsInsight[];
  referralFunnel: { status: string; count: number }[];
  submissionStatusBreakdown: { status: string; count: number }[];
}

// ---------------------------------------------------------------------------
// REAL-TIME ID VERIFICATION, PROCTORING, LOCKDOWN & ADAPTIVE AI INTERVIEWS
// ---------------------------------------------------------------------------

export type IdProofType =
  | 'aadhaar_masked'
  | 'passport'
  | 'driving_license'
  | 'pan_card'
  | 'govt_employee_id'
  | 'college_id';

export type ProctorViolationType =
  | 'tab_switch'
  | 'window_blur'
  | 'fullscreen_exit'
  | 'no_face'
  | 'multiple_faces'
  | 'looking_away'
  | 'phone_or_object_detected'
  | 'copy_paste_attempt'
  | 'right_click_attempt'
  | 'shortcut_blocked'
  | 'audio_anomaly'
  | 'camera_blocked'
  | 'face_mismatch'
  | 'devtools_heuristic';

export type ProctorSeverity = 'low' | 'medium' | 'high' | 'critical';

export type ProctorSessionStatus =
  | 'identity_pending'
  | 'ready'
  | 'live'
  | 'paused_violation'
  | 'completed'
  | 'terminated_integrity'
  | 'under_hr_review';

export type AdaptiveDifficultyLevel = 'foundational' | 'standard' | 'senior' | 'staff';

export interface IdVerificationRecord {
  idType: IdProofType;
  declaredIdNumberMasked: string;
  extractedName?: string;
  detectedIdType?: string;
  maskedIdNumber?: string;
  isValidIdDocument: boolean;
  hasPortraitPhoto: boolean;
  nameMatchesCandidate: boolean;
  faceMatchConfidence: number; // 0-100
  faceMatchVerdict: 'strong_match' | 'review_needed' | 'mismatch';
  glareOrBlurScore: number; // 0-100 (higher = sharper)
  tamperSignals: string[];
  aiRecommendation: 'approved_for_entry' | 'hr_manual_review' | 'retake_required';
  aiRationale: string;
  verificationMode: 'gemini_vision' | 'manual_hr_review';
  idCardThumbnailUrl?: string;
  selfieThumbnailUrl?: string;
  hrOverrideStatus: 'pending' | 'verified' | 'flagged' | 'rejected';
  hrOverrideByName?: string;
  hrOverrideNote?: string;
  verifiedAt: string;
}

export interface LivenessCheckRecord {
  passed: boolean;
  centerHoldCompleted: boolean;
  turnLeftCompleted: boolean;
  turnRightCompleted: boolean;
  blinkOrMotionCompleted: boolean;
  livenessScore: number; // 0-100
  completedAt: string;
}

export interface EnvironmentCheckRecord {
  cameraOk: boolean;
  micOk: boolean;
  fullscreenReady: boolean;
  lightingScore: number; // 0-100
  noiseFloorLevel: number; // 0-100
  singleScreenConfirmed: boolean;
  checkedAt: string;
}

export interface ProctorTelemetrySnapshot {
  faceCount: number;
  gazeStatus: 'center' | 'left' | 'right' | 'down' | 'up' | 'off_frame';
  headPoseScore: number; // 0-100
  lightingScore: number; // 0-100
  audioLevel: number; // 0-100
  cameraBlocked: boolean;
  fullscreenActive: boolean;
  windowFocused: boolean;
  trackerMode: 'native_face_detector' | 'cv_hybrid';
  timestamp: string;
}

export interface ProctorViolationEvent {
  id: string;
  sessionId: string;
  type: ProctorViolationType;
  severity: ProctorSeverity;
  description: string;
  strikeCountAfter: number;
  trustScoreAfter: number;
  telemetry?: Partial<ProctorTelemetrySnapshot>;
  snapshotDataUrl?: string;
  timestamp: string;
}

export interface ProctorLiveWarning {
  id: string;
  sessionId: string;
  senderUserId: string;
  senderName: string;
  message: string;
  acknowledged: boolean;
  createdAt: string;
}

export interface ProctorFrameAuditResult {
  faceCount: number;
  suspiciousObjects: string[];
  spoofRisk: 'low' | 'medium' | 'high';
  attentionStatus: 'focused' | 'looking_away' | 'absent' | 'obstructed';
  flagged: boolean;
  summary: string;
  auditedAt: string;
}

export interface ProctoredInterviewTurn {
  turnNumber: number;
  question: string;
  focusArea: string;
  difficulty: AdaptiveDifficultyLevel;
  candidateAnswer?: string;
  transcriptSource?: 'web_speech' | 'typed';
  elapsedSeconds?: number;
  trustScoreAtTurn?: number;
  aiScore?: number; // 0-100
  technicalDepthScore?: number;
  communicationScore?: number;
  evidenceNote?: string;
  askedAt: string;
  answeredAt?: string;
}

export interface ProctoredCodeChallenge {
  prompt: string;
  starterCode: string;
  language: 'typescript' | 'python' | 'javascript' | 'sql' | 'pseudocode';
  submission?: string;
  aiScore?: number;
  correctnessSummary?: string;
  complexityNote?: string;
  edgeCasesMissed?: string[];
  submittedAt?: string;
}

export interface ProctoredAiSummaryReport {
  overallReadinessScore: number;
  integrityVerdict: 'high_trust' | 'moderate_review' | 'flagged_high_risk';
  hireSignal: 'strong_hire_signal' | 'hire_signal' | 'developing' | 'needs_practice';
  executiveSummary: string;
  integrityNarrative: string;
  competencies: { label: string; score: number; observation: string }[];
  strengths: string[];
  concerns: string[];
  recommendedFollowUpQuestions: string[];
  generatedAt: string;
}

export interface ProctoredInterviewSession {
  id: string;
  organisationId: string;
  interviewId?: string;
  jobId?: string;
  jobTitle: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  sessionCode: string;
  status: ProctorSessionStatus;
  lockdownMode: boolean;
  adaptiveDifficulty: AdaptiveDifficultyLevel;
  totalQuestions: number;
  maxStrikes: number;
  strikeCount: number;
  trustScore: number;
  consentAccepted: boolean;
  consentAcceptedAt?: string;
  idVerification?: IdVerificationRecord;
  livenessCheck?: LivenessCheckRecord;
  environmentCheck?: EnvironmentCheckRecord;
  liveTelemetry?: ProctorTelemetrySnapshot;
  lastFrameAudit?: ProctorFrameAuditResult;
  frameAuditCount: number;
  turns: ProctoredInterviewTurn[];
  codeChallenge?: ProctoredCodeChallenge;
  violations: ProctorViolationEvent[];
  liveWarnings: ProctorLiveWarning[];
  aiSummaryReport?: ProctoredAiSummaryReport;
  hrReviewDecision?: 'approved' | 'flag_manual_review' | 'retest_required';
  hrReviewNote?: string;
  hrReviewedByName?: string;
  hrReviewedAt?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// GLOBAL ECOSYSTEM: ELIGIBILITY, IMMIGRATION, CLIENT POLICIES,
// VENDORS, WORKFORCE INTELLIGENCE & MULTI-AGENT ORCHESTRATION
// ---------------------------------------------------------------------------

export type VisaCategory =
  | 'H-1B'
  | 'L-1A'
  | 'L-1B'
  | 'Green Card / Permanent Resident'
  | 'U.S. Citizen'
  | 'F-1 OPT'
  | 'STEM OPT'
  | 'H-4 EAD'
  | 'TN'
  | 'EU Blue Card'
  | 'UK Skilled Worker'
  | 'Other';

export type WorkAuthorizationStatus =
  | 'authorized_unrestricted'
  | 'authorized_employer_specific'
  | 'authorized_time_limited'
  | 'pending_renewal'
  | 'requires_sponsorship'
  | 'not_authorized';

export type EligibilityStatus =
  | 'verified'
  | 'pending'
  | 'review_required'
  | 'not_verified'
  | 'not_eligible_after_review';

export interface ClientPolicyRecord {
  id: string;
  clientId: string;
  clientName: string;
  country: string;
  jurisdiction: string;
  policyTitle: string;
  effectiveDate: string;
  reviewAgeThresholdMin?: number;
  reviewAgeThresholdMax?: number;
  workAuthorizationRequired: VisaCategory[];
  sponsorshipAvailable: boolean;
  backgroundCheckLevel: 'standard' | 'enhanced' | 'financial_regulatory' | 'government_clearance';
  complianceStatus: 'active' | 'escalated_legal_review' | 'archived';
  conflictFlags: string[];
  policyNotes: string;
  reviewerNotes?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EligibilityDocumentItem {
  id: string;
  docType: string;
  fileName: string;
  maskedReference: string;
  version: number;
  expiresOn?: string;
  verificationStatus: 'pending' | 'verified' | 'expired' | 'rejected';
  uploadedByName: string;
  uploadedAt: string;
}

export interface ImmigrationAccessLog {
  id: string;
  visaRecordId: string;
  actorUserId: string;
  actorName: string;
  action: 'viewed' | 'updated' | 'verified' | 'exported' | 'document_uploaded' | 'ai_extracted';
  reason: string;
  accessedAt: string;
}

export interface VisaWorkAuthRecord {
  id: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  dobConsented: boolean;
  dateOfBirth?: string; // ISO YYYY-MM-DD (only when consented)
  computedAge?: number;
  nationality?: string;
  countryOfEmployment: string;
  visaCategory: VisaCategory;
  workAuthorizationStatus: WorkAuthorizationStatus;
  currentEmployerSponsored: boolean;
  employerTransferRequired: boolean;
  futureSponsorshipRequired: boolean;
  expirationDate?: string; // ISO YYYY-MM-DD
  maskedDocumentNumber: string;
  eligibilityStatus: EligibilityStatus;
  ruleFlags: string[];
  daysUntilExpiry?: number;
  reviewerComments?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  documents: EligibilityDocumentItem[];
  createdAt: string;
  updatedAt: string;
}

export interface EligibilityExtractionResult {
  detectedVisaCategory: string;
  detectedCountry: string;
  detectedExpiryDate?: string;
  detectedEmployerBound: boolean;
  detectedReferenceMasked: string;
  inconsistencies: string[];
  recommendedReviewAction: string;
  confidenceNote: string;
  disclaimer: string;
}

export interface VendorRecord {
  id: string;
  organisationId: string;
  name: string;
  country: string;
  primaryContactName: string;
  primaryContactEmail: string;
  specializations: string[];
  status: 'active' | 'probation' | 'inactive';
  msaNumber: string;
  msaExpiresOn?: string;
  avgResponseHours: number;
  commissionRatePct: number;
  clientIds: string[];
  aiPerformanceSummary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VendorSubmissionRecord {
  id: string;
  vendorId: string;
  vendorName: string;
  requirementId: string;
  requirementTitle: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone?: string;
  skills: string[];
  experienceYears: number;
  billRateHourly: number;
  currency: string;
  duplicateMatchCandidateId?: string;
  duplicateMatchName?: string;
  qualityScore: number;
  status: 'submitted' | 'duplicate_flagged' | 'shortlisted' | 'rejected' | 'placed';
  submittedAt: string;
}

export interface WorkforceEngagementSignal {
  id: string;
  employeeId: string;
  employeeName: string;
  roleTitle: string;
  consented: boolean;
  engagementScore: number; // 0-100
  workloadIndex: number; // 0-100
  benchDays: number;
  feedbackSummary: string;
  retentionRisk: 'low' | 'moderate' | 'elevated';
  recommendedAction: string;
  recordedAt: string;
}

export interface RequirementAiExtraction {
  title: string;
  mandatorySkills: string[];
  optionalSkills: string[];
  minExperienceYears: number;
  educationLevel: string;
  location: string;
  workMode: 'Remote' | 'Hybrid' | 'Onsite';
  employmentType: string;
  salaryRangeAndCurrency: string;
  sponsorshipSummary: string;
  structuredDescription: string;
  missingInformation: string[];
  screeningCriteria: string[];
  sourcingStrategies: string[];
  policyReviewFlags: string[];
}

export interface EcosystemAgentDefinition {
  id: string;
  name: string;
  category: 'Acquisition' | 'Compliance' | 'Interview' | 'Delivery' | 'Workforce' | 'Governance';
  responsibility: string;
  inputSchema: string;
  outputSchema: string;
  requiresHumanApproval: boolean;
  status: 'active' | 'idle' | 'paused';
  totalRuns: number;
  lastRunAt?: string;
}

export interface AgentOrchestrationStep {
  agentId: string;
  agentName: string;
  status: 'pending' | 'running' | 'completed' | 'awaiting_approval' | 'failed' | 'skipped';
  inputSummary: string;
  outputSummary?: string;
  latencyMs?: number;
  retries: number;
  executedAt?: string;
}

export interface AgentOrchestrationMessage {
  id: string;
  fromAgentId: string;
  toAgentId: string;
  type: 'handoff' | 'validation_alert' | 'approval_request' | 'human_decision';
  payload: string;
  timestamp: string;
}

export interface AgentOrchestrationRun {
  id: string;
  workflowName: string;
  targetType: 'client_requirement' | 'candidate' | 'vendor';
  targetId: string;
  targetLabel: string;
  status: 'running' | 'awaiting_human_approval' | 'completed' | 'failed';
  initiatedByName: string;
  steps: AgentOrchestrationStep[];
  messages: AgentOrchestrationMessage[];
  humanApprovalNote?: string;
  approvedByName?: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// AI INTERVIEW RECORDING, VIDEO INTELLIGENCE & PERFORMANCE ANALYTICS
// ---------------------------------------------------------------------------

export type RecordingCompletionStatus =
  | 'scheduled'
  | 'in_progress'
  | 'completed'
  | 'partially_completed'
  | 'interrupted'
  | 'recording_failed'
  | 'upload_pending'
  | 'transcription_pending'
  | 'analysis_pending'
  | 'analysis_completed';

export type RecordingStageStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

export interface ScoringWeightsConfig {
  technicalKnowledge: number;
  answerCorrectness: number;
  problemSolving: number;
  answerRelevance: number;
  answerCompleteness: number;
  communicationClarity: number;
}

export interface RecordingQuestionPrompt {
  questionNumber: number;
  category: string;
  difficulty: 'foundational' | 'standard' | 'senior' | 'architect';
  question: string;
  expectedCriteria: string[];
  startSec: number;
  endSec?: number;
  candidateTypedNotes?: string;
  answeredAt?: string;
}

export interface TranscriptSegmentItem {
  id: string;
  speaker: 'interviewer' | 'candidate' | 'system';
  questionNumber?: number;
  startSec: number;
  endSec: number;
  text: string;
  uncertain?: boolean;
}

export interface InterviewTranscriptRecord {
  language: string;
  originalTranscript: string;
  correctedTranscript?: string;
  correctedByName?: string;
  correctedAt?: string;
  confidenceLabel: 'high' | 'medium' | 'uncertain' | 'pending' | 'failed';
  errorMessage?: string;
  segments: TranscriptSegmentItem[];
}

export interface QuestionEvaluationItem {
  questionNumber: number;
  category: string;
  difficulty: string;
  originalQuestion: string;
  expectedCriteria: string[];
  candidateTranscript: string;
  startSec: number;
  endSec: number;
  scores: {
    relevance: number;
    correctness: number;
    understanding: number;
    completeness: number;
    problemSolving: number;
    practical: number;
    communication: number;
  };
  totalScore: number;
  feedback: string;
  strengths: string[];
  missingConcepts: string[];
  suggestedAnswer: string;
  improvementSuggestions: string[];
}

export interface CandidatePerformanceBreakdown {
  overallScore: number;
  technicalScore: number;
  correctnessScore: number;
  problemSolvingScore: number;
  relevanceScore: number;
  completenessScore: number;
  communicationScore: number;
  weightsUsed: ScoringWeightsConfig;
  executiveSummary: string;
  strengths: string[];
  weaknesses: string[];
  evidenceNote: string;
  evaluatedAt: string;
}

export interface VideoQualityMetadata {
  available: boolean;
  containerFormat?: string;
  videoCodec?: string;
  width?: number;
  height?: number;
  fps?: number;
  bitrateKbps?: number;
  transcodedToMp4: boolean;
  integrityVerified: boolean;
  missingSegmentsCount: number;
  interruptionsCount: number;
  qualityLabel: 'good' | 'fair' | 'degraded' | 'unavailable';
}

export interface AudioQualityMetadata {
  available: boolean;
  audioCodec?: string;
  sampleRateHz?: number;
  channels?: number;
  audibilityLabel: 'clear' | 'low' | 'noisy' | 'unavailable';
  backgroundNoiseLabel: 'low' | 'moderate' | 'high' | 'unknown';
  transcriptionQualityLabel: 'high' | 'uncertain' | 'pending' | 'failed';
}

export interface InterviewTimelineEventItem {
  id: string;
  eventType: string;
  label: string;
  timestampSec: number;
  occurredAt: string;
}

export interface ProcessingJobStage {
  stage:
    | 'finalize_recording'
    | 'verify_integrity'
    | 'transcode_mp4'
    | 'store_securely'
    | 'extract_audio'
    | 'transcribe_audio'
    | 'segment_qa'
    | 'evaluate_answers'
    | 'compute_scores'
    | 'generate_summary';
  label: string;
  status: RecordingStageStatus;
  detail: string;
  attempts: number;
  updatedAt: string;
}

export interface InterviewHrReviewRecord {
  reviewerUserId: string;
  reviewerName: string;
  decision:
    | 'approve_next_round'
    | 'request_another_interview'
    | 'hold'
    | 'reject_documented'
    | 'submit_to_client';
  notes: string;
  additionalEvaluation?: string;
  reviewedAt: string;
}

export interface RecordingAccessLogItem {
  id: string;
  actorUserId: string;
  actorName: string;
  action:
    | 'play_token_issued'
    | 'streamed'
    | 'downloaded'
    | 'report_exported'
    | 'transcript_edited'
    | 'reviewed'
    | 'retried'
    | 'deleted';
  reason: string;
  accessedAt: string;
}

export interface InterviewRecordingRecord {
  id: string;
  organisationId: string;
  interviewId?: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  jobRequirementId?: string;
  jobTitle: string;
  clientId?: string;
  clientName?: string;
  interviewType: string;
  language?: string;
  consentGranted: boolean;
  consentGrantedAt: string;
  recordingFormat: 'mp4' | 'webm' | 'unknown';
  storageAvailable: boolean;
  fileSizeBytes: number;
  sha256Checksum?: string;
  videoDurationSec: number;
  chunkCount: number;
  expectedChunks: number;
  mimeTypeReceived: string;
  recordingStartTime: string;
  recordingEndTime?: string;
  uploadStatus: 'recording' | 'uploading' | 'completed' | 'failed' | 'deleted';
  processingStatus: RecordingStageStatus;
  transcriptionStatus: RecordingStageStatus;
  aiAnalysisStatus: RecordingStageStatus;
  completionStatus: RecordingCompletionStatus;
  lastError?: string;
  questions: RecordingQuestionPrompt[];
  codeSubmission?: {
    language: 'typescript' | 'python' | 'javascript' | 'sql';
    prompt: string;
    code: string;
    submittedAt: string;
  };
  bookmarks?: RecordingBookmarkItem[];
  videoMetadata?: VideoQualityMetadata;
  audioMetadata?: AudioQualityMetadata;
  transcript?: InterviewTranscriptRecord;
  questionEvaluations: QuestionEvaluationItem[];
  performanceScore?: CandidatePerformanceBreakdown;
  timelineEvents: InterviewTimelineEventItem[];
  processingJobs: ProcessingJobStage[];
  hrReview?: InterviewHrReviewRecord;
  accessLogs: RecordingAccessLogItem[];
  createdAt: string;
  updatedAt: string;
}

export interface RecordingBookmarkItem {
  id: string;
  timestampSec: number;
  label: string;
  category: 'strength' | 'concern' | 'follow_up' | 'highlight';
  createdByName: string;
  createdAt: string;
}

export interface RubricTemplateRecord {
  id: string;
  name: string;
  clientName?: string;
  description?: string;
  weights: ScoringWeightsConfig;
  createdByName: string;
  createdAt: string;
}

export interface ClientReviewFeedbackItem {
  id: string;
  recordingId: string;
  candidateRef: string;
  response: 'interested' | 'request_interview' | 'pass';
  note?: string;
  reviewerName: string;
  submittedAt: string;
}

export interface ClientReviewLinkRecord {
  id: string;
  tokenId: string;
  label: string;
  clientName: string;
  recordingIds: string[];
  createdByName: string;
  createdAt: string;
  expiresAt: string;
  revoked: boolean;
  passcodeHash?: string;
  passcodeProtected?: boolean;
  feedback: ClientReviewFeedbackItem[];
}

export interface CandidateCoachingSummary {
  recordingId: string;
  jobTitle: string;
  interviewType: string;
  status: 'processing' | 'ready' | 'unavailable';
  summaryMessage: string;
  strengths: string[];
  growthAreas: string[];
  questionTips: Array<{
    questionNumber: number;
    category: string;
    question: string;
    strengthHighlights: string[];
    coachingTips: string[];
  }>;
  fairnessNote: string;
}

export type HiringVote = 'strong_hire' | 'hire' | 'hold' | 'no_hire';

export interface PanelScorecardRatings {
  technical: number;
  problemSolving: number;
  architecture: number;
  communication: number;
  roleAlignment: number;
}

export interface PanelScorecardEntry {
  id: string;
  interviewerId: string;
  interviewerName: string;
  interviewerTitle: string;
  ratings: PanelScorecardRatings;
  averageRating: number;
  weightedScore?: number; // 0-100 score using active rubric weights
  recommendation: HiringVote;
  strengths: string;
  concerns: string;
  submittedAt: string;
}

export interface PanelScorecardSummary {
  interviewId: string;
  entries: PanelScorecardEntry[];
  totalVotes: number;
  overallAverage: number;
  weightedAverageScore?: number; // 0-100 committee weighted score
  weightsUsed?: PanelScorecardRatings;
  dimensionAverages: PanelScorecardRatings;
  voteCounts: Record<HiringVote, number>;
  consensus: 'consensus_hire' | 'consensus_hold' | 'consensus_no_hire' | 'split' | 'pending';
}

export interface StageSlaAlert {
  applicationId: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  jobId: string;
  jobTitle: string;
  department: string;
  stage: ApplicationStage;
  daysInStage: number;
  thresholdDays: number;
  severity: 'overdue' | 'warning';
  suggestedNudge: string;
  updatedAt: string;
}

export interface BulkImportCandidateRow {
  rowNumber: number;
  name: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  source: string;
  totalExperienceYears: number;
  educationLevel: string;
  skills: string[];
  status: 'new' | 'duplicate' | 'invalid';
  existingCandidateId?: string;
  existingCandidateName?: string;
  reason?: string;
}

export interface BulkImportResult {
  mode: 'preview' | 'commit';
  duplicateStrategy: 'skip' | 'merge';
  totalRows: number;
  newCount: number;
  duplicateCount: number;
  invalidCount: number;
  createdCount: number;
  mergedCount: number;
  skippedCount: number;
  rows: BulkImportCandidateRow[];
}

export interface ResumeCoachResult {
  jobId: string;
  jobTitle: string;
  atsScore: number;
  readinessLabel: 'Strong Match' | 'Competitive' | 'Needs Tailoring';
  matchedSkills: string[];
  missingSkills: string[];
  matchedKeywords: string[];
  recommendedBullets: string[];
  checklist: Array<{ id: string; label: string; passed: boolean; tip: string }>;
  summary: string;
}

export interface PanelComment {
  id: string;
  interviewId: string;
  authorId: string;
  authorName: string;
  authorTitle: string;
  body: string;
  mentions: string[];
  createdAt: string;
}

export interface InterviewerNudgeRecord {
  id: string;
  interviewId: string;
  interviewerName: string;
  sentByName: string;
  message: string;
  sentAt: string;
}

export type QuestionDifficulty = 'easy' | 'medium' | 'hard';
export type QuestionCategory = 'technical' | 'system_design' | 'problem_solving' | 'behavioral' | 'role_fit';

export interface QuestionBankItem {
  id: string;
  prompt: string;
  category: QuestionCategory;
  difficulty: QuestionDifficulty;
  roleTags: string[];
  expectedSignals: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface OfferScorecardLink {
  applicationId: string;
  candidateId: string;
  interviewId: string;
  weightedScore: number;
  overallAverage: number;
  totalVotes: number;
  consensus: PanelScorecardSummary['consensus'];
}

export interface OnboardingProgressSummary {
  total: number;
  completed: number;
  percent: number;
  readyForBench: boolean;
  pendingCandidate: number;
  pendingHr: number;
  pendingIt: number;
}

