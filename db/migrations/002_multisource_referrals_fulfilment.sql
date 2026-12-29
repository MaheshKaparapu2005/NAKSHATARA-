-- Safe Additive Migration: 002_multisource_referrals_fulfilment.sql
-- Extends NAKSHATARA AI PostgreSQL schema with Multi-Source Candidate Integration,
-- Employee Referrals, Client Submissions, Client Interviews, Offer & Onboarding,
-- and Candidate-to-Employee Conversion WITHOUT dropping or altering existing records.

-- Optional additive columns on candidates (idempotent)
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
  status TEXT NOT NULL CHECK (status IN ('submitted', 'hr_review_pending', 'screening_completed', 'shortlisted', 'interview_scheduled', 'selected', 'rejected', 'joined')),
  internal_hr_notes TEXT,
  confidential_feedback TEXT,
  proposed_salary NUMERIC,
  reward_amount NUMERIC,
  reward_status TEXT NOT NULL CHECK (reward_status IN ('policy_disabled', 'pending_eligibility', 'eligible', 'approved', 'paid')),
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
  status TEXT NOT NULL CHECK (status IN ('draft', 'pending_approval', 'approved', 'submitted_to_client', 'client_reviewing', 'shortlisted', 'interview_scheduled', 'selected', 'rejected', 'on_hold', 'withdrawn')),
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
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'rescheduled', 'completed', 'cancelled')),
  feedback TEXT,
  decision TEXT CHECK (decision IN ('pending', 'advance', 'selected', 'rejected', 'on_hold')),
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
  stage TEXT NOT NULL CHECK (stage IN ('client_selected', 'offer_approval', 'offer_released', 'offer_accepted', 'bgv', 'documents_pending', 'onboarding', 'joining_confirmed')),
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

CREATE INDEX IF NOT EXISTS idx_candidate_referrals_employee ON candidate_referrals (referring_employee_id, status);
CREATE INDEX IF NOT EXISTS idx_client_submissions_req ON client_candidate_submissions (requirement_id, status);
CREATE INDEX IF NOT EXISTS idx_client_interviews_sub ON client_interviews (submission_id, status);

CREATE TABLE IF NOT EXISTS source_channel_budgets (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  annual_budget NUMERIC NOT NULL DEFAULT 0 CHECK (annual_budget >= 0),
  cost_type TEXT NOT NULL CHECK (cost_type IN ('subscription', 'pay_per_click', 'referral_bonus', 'agency_fee', 'internal_ops')),
  avg_placement_revenue NUMERIC NOT NULL DEFAULT 0 CHECK (avg_placement_revenue >= 0),
  target_cph NUMERIC NOT NULL DEFAULT 0 CHECK (target_cph >= 0),
  notes TEXT NOT NULL DEFAULT '',
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organisation_id, source)
);

