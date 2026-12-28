-- NAKSHATARA AI Production PostgreSQL Schema Reference
-- Matches typed entities in shared/types.ts and repository contract in server/repositories/store.ts

CREATE TABLE organisations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  domain TEXT NOT NULL,
  industry TEXT NOT NULL,
  headquarters TEXT NOT NULL,
  data_retention_days INTEGER NOT NULL DEFAULT 730,
  subscription_tier TEXT NOT NULL DEFAULT 'Enterprise',
  approval_policy JSONB NOT NULL,
  notification_settings JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE departments (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  head_name TEXT NOT NULL,
  head_count INTEGER NOT NULL DEFAULT 0,
  open_roles INTEGER NOT NULL DEFAULT 0,
  budget_band TEXT NOT NULL
);

CREATE TABLE roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  portal TEXT NOT NULL CHECK (portal IN ('admin', 'hr', 'candidate')),
  description TEXT NOT NULL,
  permissions TEXT[] NOT NULL DEFAULT '{}',
  is_system BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  title TEXT NOT NULL,
  department TEXT NOT NULL,
  portal TEXT NOT NULL CHECK (portal IN ('admin', 'hr', 'candidate')),
  role_id TEXT NOT NULL REFERENCES roles(id),
  permissions TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (email, portal)
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  portal TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  remember_me BOOLEAN NOT NULL DEFAULT FALSE,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE admin_provisioning_requests (
  id TEXT PRIMARY KEY,
  flow_type TEXT NOT NULL CHECK (flow_type IN ('controlled_provisioning', 'direct_invite')),
  target_email TEXT NOT NULL,
  target_name TEXT NOT NULL,
  target_title TEXT NOT NULL,
  reason TEXT NOT NULL,
  requested_by_user_id TEXT NOT NULL REFERENCES users(id),
  approved_by_user_id TEXT REFERENCES users(id),
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT no_self_approval CHECK (approved_by_user_id IS NULL OR approved_by_user_id <> requested_by_user_id)
);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id),
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  department TEXT NOT NULL,
  location TEXT NOT NULL,
  work_mode TEXT NOT NULL,
  employment_type TEXT NOT NULL,
  salary_min INTEGER NOT NULL,
  salary_max INTEGER NOT NULL,
  experience_min_years NUMERIC NOT NULL,
  experience_max_years NUMERIC NOT NULL,
  education_level TEXT NOT NULL,
  required_skills TEXT[] NOT NULL DEFAULT '{}',
  preferred_skills TEXT[] NOT NULL DEFAULT '{}',
  description TEXT NOT NULL,
  matching_rules JSONB NOT NULL,
  openings INTEGER NOT NULL DEFAULT 1,
  deadline DATE NOT NULL,
  status TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  approved_by_user_id TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE candidates (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  location TEXT,
  headline TEXT,
  source TEXT NOT NULL,
  total_experience_years NUMERIC NOT NULL DEFAULT 0,
  education_level TEXT,
  skills TEXT[] NOT NULL DEFAULT '{}',
  education JSONB NOT NULL DEFAULT '[]',
  experience JSONB NOT NULL DEFAULT '[]',
  projects JSONB NOT NULL DEFAULT '[]',
  certifications TEXT[] NOT NULL DEFAULT '{}',
  consent JSONB NOT NULL,
  internal_hr_notes TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE resumes (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'docx', 'txt')),
  file_size_bytes INTEGER NOT NULL,
  parsing_status TEXT NOT NULL,
  raw_text TEXT NOT NULL,
  extracted JSONB NOT NULL,
  evidence_lines JSONB NOT NULL DEFAULT '[]',
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE applications (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  stage TEXT NOT NULL,
  resume_id TEXT REFERENCES resumes(id),
  matching_result JSONB,
  decision_reason TEXT,
  internal_notes JSONB NOT NULL DEFAULT '[]',
  stage_history JSONB NOT NULL DEFAULT '[]',
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_portal TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Safe Additive Extension: Client Requirement Management & Bench Management
-- (Matches db/migrations/001_client_requirements_and_bench.sql)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS client_accounts (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  industry TEXT NOT NULL,
  region TEXT NOT NULL,
  account_manager TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'on_hold', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS client_requirements (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES client_accounts(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  department TEXT NOT NULL,
  location TEXT NOT NULL,
  work_mode TEXT NOT NULL CHECK (work_mode IN ('Onsite', 'Hybrid', 'Remote')),
  required_skills TEXT[] NOT NULL DEFAULT '{}',
  preferred_skills TEXT[] NOT NULL DEFAULT '{}',
  min_experience_years NUMERIC NOT NULL DEFAULT 0 CHECK (min_experience_years >= 0),
  headcount_needed INTEGER NOT NULL DEFAULT 1 CHECK (headcount_needed >= 1),
  fulfilled_count INTEGER NOT NULL DEFAULT 0 CHECK (fulfilled_count >= 0),
  allocated_employee_ids TEXT[] NOT NULL DEFAULT '{}',
  billing_rate_monthly NUMERIC NOT NULL DEFAULT 0 CHECK (billing_rate_monthly >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  target_start_date DATE NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('critical', 'high', 'medium', 'low')),
  status TEXT NOT NULL CHECK (status IN ('open', 'partially_fulfilled', 'fulfilled', 'on_hold', 'closed')),
  description TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bench_employees (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  department TEXT NOT NULL,
  location TEXT NOT NULL,
  work_mode TEXT NOT NULL CHECK (work_mode IN ('Onsite', 'Hybrid', 'Remote')),
  total_experience_years NUMERIC NOT NULL DEFAULT 0 CHECK (total_experience_years >= 0),
  primary_skills TEXT[] NOT NULL DEFAULT '{}',
  secondary_skills TEXT[] NOT NULL DEFAULT '{}',
  certifications TEXT[] NOT NULL DEFAULT '{}',
  bench_status TEXT NOT NULL CHECK (bench_status IN ('available', 'partially_allocated', 'notice_rolloff', 'allocated', 'training')),
  allocation_percent INTEGER NOT NULL DEFAULT 0 CHECK (allocation_percent BETWEEN 0 AND 100),
  bench_since DATE NOT NULL,
  current_client_name TEXT,
  current_requirement_id TEXT REFERENCES client_requirements(id) ON DELETE SET NULL,
  allocated_since DATE,
  cost_rate_monthly NUMERIC NOT NULL DEFAULT 0 CHECK (cost_rate_monthly >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  last_project_name TEXT,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS allocation_requests (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  requirement_id TEXT NOT NULL REFERENCES client_requirements(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES client_accounts(id) ON DELETE RESTRICT,
  employee_id TEXT NOT NULL REFERENCES bench_employees(id) ON DELETE RESTRICT,
  allocation_percent_requested INTEGER NOT NULL CHECK (allocation_percent_requested BETWEEN 10 AND 100),
  proposed_start_date DATE NOT NULL,
  match_score INTEGER NOT NULL DEFAULT 0 CHECK (match_score BETWEEN 0 AND 100),
  justification TEXT NOT NULL,
  requested_by_user_id TEXT NOT NULL REFERENCES users(id),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL CHECK (status IN ('pending_approval', 'approved', 'rejected', 'released')),
  approved_by_user_id TEXT REFERENCES users(id),
  decision_reason TEXT,
  decided_at TIMESTAMPTZ,
  released_at TIMESTAMPTZ,
  release_reason TEXT,
  CONSTRAINT no_allocation_self_approval CHECK (approved_by_user_id IS NULL OR approved_by_user_id <> requested_by_user_id)
);

CREATE INDEX IF NOT EXISTS idx_client_requirements_client_status ON client_requirements (client_id, status);
CREATE INDEX IF NOT EXISTS idx_bench_employees_status_dept ON bench_employees (bench_status, department);
CREATE INDEX IF NOT EXISTS idx_bench_employees_skills_gin ON bench_employees USING GIN (primary_skills);
CREATE INDEX IF NOT EXISTS idx_allocation_requests_status ON allocation_requests (status, requirement_id, employee_id);

-- ---------------------------------------------------------------------------
-- Safe Additive Extension: Multi-Source Candidate Integration, Referrals &
-- Candidate-to-Client Requirement Fulfilment
-- (Matches db/migrations/002_multisource_referrals_fulfilment.sql)
-- ---------------------------------------------------------------------------

ALTER TABLE candidates ADD COLUMN IF NOT EXISTS source_application_id TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS source_campaign TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS linked_requirement_id TEXT REFERENCES client_requirements(id) ON DELETE SET NULL;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS referral_employee_id TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS referral_employee_name TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS notice_period_days INTEGER;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS expected_salary NUMERIC;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS hr_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS converted_employee_id TEXT REFERENCES bench_employees(id) ON DELETE SET NULL;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS candidate_source_connectors (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  platform TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('authorised_api', 'webhook', 'email_ingestion', 'manual_import', 'native')),
  status TEXT NOT NULL CHECK (status IN ('connected', 'requires_credentials', 'manual_fallback')),
  required_credentials TEXT[] NOT NULL DEFAULT '{}',
  approval_requirements TEXT NOT NULL,
  webhook_path TEXT,
  ingested_count INTEGER NOT NULL DEFAULT 0,
  last_ingested_at TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS referral_reward_policies (
  organisation_id TEXT PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  default_reward_amount NUMERIC NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  eligibility_criteria TEXT NOT NULL,
  payout_wait_days_after_joining INTEGER NOT NULL DEFAULT 90,
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS candidate_referrals (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL UNIQUE,
  referring_employee_id TEXT NOT NULL,
  referring_employee_name TEXT NOT NULL,
  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE RESTRICT,
  requirement_id TEXT REFERENCES client_requirements(id) ON DELETE SET NULL,
  comments TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  internal_hr_notes TEXT,
  confidential_feedback TEXT,
  proposed_salary NUMERIC,
  reward_amount NUMERIC,
  reward_status TEXT NOT NULL,
  referral_date DATE NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS client_candidate_submissions (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  requirement_id TEXT NOT NULL REFERENCES client_requirements(id) ON DELETE RESTRICT,
  client_id TEXT NOT NULL REFERENCES client_accounts(id) ON DELETE RESTRICT,
  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE RESTRICT,
  match_score INTEGER NOT NULL CHECK (match_score BETWEEN 0 AND 100),
  mandatory_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  consent_verified BOOLEAN NOT NULL DEFAULT FALSE,
  summary_for_client TEXT NOT NULL,
  status TEXT NOT NULL,
  client_feedback TEXT,
  submitted_by_user_id TEXT NOT NULL REFERENCES users(id),
  approved_by_user_id TEXT REFERENCES users(id),
  submitted_at TIMESTAMPTZ,
  history JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_client_submission
  ON client_candidate_submissions (requirement_id, candidate_id)
  WHERE status NOT IN ('rejected', 'withdrawn');

CREATE TABLE IF NOT EXISTS client_interviews (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  submission_id TEXT NOT NULL REFERENCES client_candidate_submissions(id) ON DELETE CASCADE,
  requirement_id TEXT NOT NULL REFERENCES client_requirements(id) ON DELETE RESTRICT,
  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE RESTRICT,
  round TEXT NOT NULL CHECK (round IN ('technical', 'managerial', 'hr')),
  scheduled_at TIMESTAMPTZ NOT NULL,
  meeting_link TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  feedback TEXT,
  decision TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS candidate_offer_onboarding (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  submission_id TEXT NOT NULL UNIQUE REFERENCES client_candidate_submissions(id) ON DELETE RESTRICT,
  requirement_id TEXT NOT NULL REFERENCES client_requirements(id) ON DELETE RESTRICT,
  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE RESTRICT,
  designation TEXT NOT NULL,
  department TEXT NOT NULL,
  employment_type TEXT NOT NULL CHECK (employment_type IN ('Full-time', 'Contract')),
  proposed_salary NUMERIC NOT NULL CHECK (proposed_salary >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  joining_date DATE NOT NULL,
  stage TEXT NOT NULL,
  checklist JSONB NOT NULL DEFAULT '[]',
  approved_by_user_id TEXT REFERENCES users(id),
  converted_employee_id TEXT REFERENCES bench_employees(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS candidate_employee_conversions (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  onboarding_id TEXT NOT NULL UNIQUE REFERENCES candidate_offer_onboarding(id) ON DELETE RESTRICT,
  original_candidate_id TEXT NOT NULL UNIQUE REFERENCES candidates(id) ON DELETE RESTRICT,
  new_employee_id TEXT NOT NULL UNIQUE REFERENCES bench_employees(id) ON DELETE RESTRICT,
  new_employee_code TEXT NOT NULL UNIQUE,
  department TEXT NOT NULL,
  designation TEXT NOT NULL,
  joining_date DATE NOT NULL,
  initial_bench_status TEXT NOT NULL,
  skills_transferred TEXT[] NOT NULL DEFAULT '{}',
  converted_by_user_id TEXT NOT NULL REFERENCES users(id),
  converted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


