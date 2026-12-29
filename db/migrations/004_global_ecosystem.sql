-- Migration 004: Global Recruitment, Eligibility/Immigration, Vendor Management,
-- Workforce Intelligence & Multi-Agent Orchestration Ecosystem.
-- Safe, additive, idempotent migration (never drops or modifies existing tables).

CREATE TABLE IF NOT EXISTS client_policies (
  id VARCHAR(80) PRIMARY KEY,
  client_id VARCHAR(80) NOT NULL REFERENCES client_accounts(id) ON DELETE CASCADE,
  client_name VARCHAR(200) NOT NULL,
  country VARCHAR(100) NOT NULL,
  jurisdiction VARCHAR(160) NOT NULL,
  policy_title VARCHAR(200) NOT NULL,
  effective_date DATE NOT NULL,
  review_age_threshold_min INT NULL,
  review_age_threshold_max INT NULL,
  work_authorization_required JSONB NOT NULL DEFAULT '[]'::jsonb,
  sponsorship_available BOOLEAN NOT NULL DEFAULT FALSE,
  background_check_level VARCHAR(60) NOT NULL DEFAULT 'standard',
  compliance_status VARCHAR(40) NOT NULL DEFAULT 'active'
    CHECK (compliance_status IN ('active', 'escalated_legal_review', 'archived')),
  conflict_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  policy_notes TEXT NOT NULL DEFAULT '',
  reviewer_notes TEXT NULL,
  reviewed_by_name VARCHAR(160) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS visa_work_auth_records (
  id VARCHAR(80) PRIMARY KEY,
  candidate_id VARCHAR(80) NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  candidate_name VARCHAR(180) NOT NULL,
  dob_consented BOOLEAN NOT NULL DEFAULT FALSE,
  date_of_birth DATE NULL,
  nationality VARCHAR(100) NULL,
  country_of_employment VARCHAR(100) NOT NULL,
  visa_category VARCHAR(60) NOT NULL,
  work_authorization_status VARCHAR(60) NOT NULL
    CHECK (work_authorization_status IN ('authorized_unrestricted', 'authorized_employer_specific', 'authorized_time_limited', 'pending_renewal', 'requires_sponsorship', 'not_authorized')),
  current_employer_sponsored BOOLEAN NOT NULL DEFAULT FALSE,
  employer_transfer_required BOOLEAN NOT NULL DEFAULT FALSE,
  future_sponsorship_required BOOLEAN NOT NULL DEFAULT FALSE,
  expiration_date DATE NULL,
  masked_document_number VARCHAR(64) NOT NULL DEFAULT 'XXXX',
  document_version INT NOT NULL DEFAULT 1,
  eligibility_status VARCHAR(40) NOT NULL DEFAULT 'pending'
    CHECK (eligibility_status IN ('verified', 'pending', 'review_required', 'not_verified', 'not_eligible_after_review')),
  rule_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  reviewer_comments TEXT NULL,
  reviewed_by_name VARCHAR(160) NULL,
  reviewed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_visa_candidate ON visa_work_auth_records(candidate_id);
CREATE INDEX IF NOT EXISTS idx_visa_expiry ON visa_work_auth_records(expiration_date);
CREATE INDEX IF NOT EXISTS idx_visa_status ON visa_work_auth_records(eligibility_status);

CREATE TABLE IF NOT EXISTS eligibility_documents (
  id VARCHAR(80) PRIMARY KEY,
  visa_record_id VARCHAR(80) NOT NULL REFERENCES visa_work_auth_records(id) ON DELETE CASCADE,
  candidate_id VARCHAR(80) NOT NULL,
  doc_type VARCHAR(80) NOT NULL,
  file_name VARCHAR(240) NOT NULL,
  masked_reference VARCHAR(80) NOT NULL,
  version INT NOT NULL DEFAULT 1,
  expires_on DATE NULL,
  verification_status VARCHAR(40) NOT NULL DEFAULT 'pending',
  uploaded_by_name VARCHAR(160) NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS immigration_access_logs (
  id VARCHAR(80) PRIMARY KEY,
  visa_record_id VARCHAR(80) NOT NULL,
  actor_user_id VARCHAR(80) NOT NULL,
  actor_name VARCHAR(160) NOT NULL,
  action VARCHAR(80) NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendors (
  id VARCHAR(80) PRIMARY KEY,
  organisation_id VARCHAR(80) NOT NULL,
  name VARCHAR(200) NOT NULL,
  country VARCHAR(100) NOT NULL,
  primary_contact_name VARCHAR(160) NOT NULL,
  primary_contact_email VARCHAR(200) NOT NULL,
  specializations JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(30) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'probation', 'inactive')),
  msa_number VARCHAR(80) NOT NULL,
  msa_expires_on DATE NULL,
  avg_response_hours NUMERIC(6,1) NOT NULL DEFAULT 24.0,
  commission_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 12.0,
  client_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendor_submissions (
  id VARCHAR(80) PRIMARY KEY,
  vendor_id VARCHAR(80) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  requirement_id VARCHAR(80) NOT NULL,
  candidate_name VARCHAR(180) NOT NULL,
  candidate_email VARCHAR(200) NOT NULL,
  candidate_phone VARCHAR(40) NULL,
  skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  experience_years NUMERIC(4,1) NOT NULL DEFAULT 0,
  bill_rate_hourly NUMERIC(10,2) NOT NULL DEFAULT 0,
  currency VARCHAR(10) NOT NULL DEFAULT 'USD',
  duplicate_match_candidate_id VARCHAR(80) NULL,
  quality_score INT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'duplicate_flagged', 'shortlisted', 'rejected', 'placed')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workforce_engagement_signals (
  id VARCHAR(80) PRIMARY KEY,
  employee_id VARCHAR(80) NOT NULL,
  employee_name VARCHAR(180) NOT NULL,
  role_title VARCHAR(180) NOT NULL,
  consented BOOLEAN NOT NULL DEFAULT TRUE,
  engagement_score INT NOT NULL CHECK (engagement_score BETWEEN 0 AND 100),
  workload_index INT NOT NULL CHECK (workload_index BETWEEN 0 AND 100),
  bench_days INT NOT NULL DEFAULT 0,
  feedback_summary TEXT NOT NULL DEFAULT '',
  retention_risk VARCHAR(20) NOT NULL CHECK (retention_risk IN ('low', 'moderate', 'elevated')),
  recommended_action TEXT NOT NULL DEFAULT '',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agent_orchestration_runs (
  id VARCHAR(80) PRIMARY KEY,
  workflow_name VARCHAR(200) NOT NULL,
  target_type VARCHAR(40) NOT NULL,
  target_id VARCHAR(80) NOT NULL,
  target_label VARCHAR(240) NOT NULL,
  status VARCHAR(30) NOT NULL CHECK (status IN ('running', 'awaiting_human_approval', 'completed', 'failed')),
  initiated_by_name VARCHAR(160) NOT NULL,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  human_approval_note TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
