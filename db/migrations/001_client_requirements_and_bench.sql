-- Safe Additive Migration: 001_client_requirements_and_bench.sql
-- Extends NAKSHATARA AI PostgreSQL schema with Client Requirement Management
-- and Bench Management WITHOUT dropping or altering existing recruitment tables.
-- Internal bench employees (`bench_employees`) are strictly separated from
-- external recruitment candidates (`candidates`).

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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fulfilled_not_negative CHECK (fulfilled_count >= 0)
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

CREATE INDEX IF NOT EXISTS idx_client_requirements_client_status
  ON client_requirements (client_id, status);

CREATE INDEX IF NOT EXISTS idx_client_requirements_priority
  ON client_requirements (priority, target_start_date);

CREATE INDEX IF NOT EXISTS idx_bench_employees_status_dept
  ON bench_employees (bench_status, department);

CREATE INDEX IF NOT EXISTS idx_bench_employees_skills_gin
  ON bench_employees USING GIN (primary_skills);

CREATE INDEX IF NOT EXISTS idx_allocation_requests_status
  ON allocation_requests (status, requirement_id, employee_id);
