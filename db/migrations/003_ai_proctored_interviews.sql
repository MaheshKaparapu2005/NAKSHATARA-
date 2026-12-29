-- Safe Additive Migration: 003_ai_proctored_interviews.sql
-- Adds Real-Time ID Verification, Face Tracking Telemetry, Malpractice Detection,
-- Lockdown Event Logs, and Adaptive AI Proctored Interviews without altering existing tables.

CREATE TABLE IF NOT EXISTS proctored_interview_sessions (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  interview_id TEXT REFERENCES interviews(id) ON DELETE SET NULL,
  job_id TEXT REFERENCES jobs(id) ON DELETE SET NULL,
  job_title TEXT NOT NULL,
  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE RESTRICT,
  candidate_name TEXT NOT NULL,
  candidate_email TEXT NOT NULL,
  session_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN (
    'identity_pending', 'ready', 'live', 'paused_violation',
    'completed', 'terminated_integrity', 'under_hr_review'
  )),
  lockdown_mode BOOLEAN NOT NULL DEFAULT TRUE,
  adaptive_difficulty TEXT NOT NULL CHECK (adaptive_difficulty IN ('foundational', 'standard', 'senior', 'staff')),
  total_questions INTEGER NOT NULL DEFAULT 5,
  max_strikes INTEGER NOT NULL DEFAULT 3,
  strike_count INTEGER NOT NULL DEFAULT 0,
  trust_score INTEGER NOT NULL DEFAULT 100 CHECK (trust_score BETWEEN 0 AND 100),
  consent_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  consent_accepted_at TIMESTAMPTZ,
  id_verification JSONB,
  liveness_check JSONB,
  environment_check JSONB,
  live_telemetry JSONB,
  turns JSONB NOT NULL DEFAULT '[]',
  code_challenge JSONB,
  ai_report JSONB,
  hr_review_decision TEXT CHECK (hr_review_decision IN ('approved', 'flag_manual_review', 'retest_required')),
  hr_review_note TEXT,
  hr_reviewed_by_name TEXT,
  hr_reviewed_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS proctor_violation_events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES proctored_interview_sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'tab_switch', 'window_blur', 'fullscreen_exit', 'no_face', 'multiple_faces',
    'looking_away', 'phone_or_object_detected', 'copy_paste_attempt',
    'right_click_attempt', 'shortcut_blocked', 'audio_anomaly',
    'camera_blocked', 'face_mismatch', 'devtools_heuristic'
  )),
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  description TEXT NOT NULL,
  strike_count_after INTEGER NOT NULL DEFAULT 0,
  trust_score_after INTEGER NOT NULL DEFAULT 100,
  telemetry JSONB,
  snapshot_data_url TEXT,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS proctor_live_warnings (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES proctored_interview_sessions(id) ON DELETE CASCADE,
  sender_user_id TEXT NOT NULL REFERENCES users(id),
  sender_name TEXT NOT NULL,
  message TEXT NOT NULL,
  acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_proctored_sessions_candidate ON proctored_interview_sessions (candidate_id, status);
CREATE INDEX IF NOT EXISTS idx_proctored_sessions_org_status ON proctored_interview_sessions (organisation_id, status);
CREATE INDEX IF NOT EXISTS idx_proctor_violations_session ON proctor_violation_events (session_id, timestamp DESC);
