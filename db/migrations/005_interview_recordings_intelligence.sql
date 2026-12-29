-- Migration 005: AI Interview Recording, Video Intelligence, Transcription &
-- Complete Candidate Performance Analytics Ecosystem.
-- Safe, additive, idempotent migration (never drops existing tables).

CREATE TABLE IF NOT EXISTS candidate_interview_consents (
  id VARCHAR(80) PRIMARY KEY,
  candidate_id VARCHAR(80) NOT NULL,
  interview_session_id VARCHAR(80) NOT NULL,
  consent_granted BOOLEAN NOT NULL,
  consent_scope VARCHAR(200) NOT NULL DEFAULT 'video_audio_recording_and_content_evaluation',
  consent_version VARCHAR(30) NOT NULL DEFAULT '2026.1',
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS interview_recordings (
  id VARCHAR(80) PRIMARY KEY,
  interview_id VARCHAR(80) NULL,
  candidate_id VARCHAR(80) NOT NULL,
  candidate_name VARCHAR(180) NOT NULL,
  candidate_email VARCHAR(200) NOT NULL,
  job_requirement_id VARCHAR(80) NULL,
  job_title VARCHAR(200) NOT NULL,
  client_id VARCHAR(80) NULL,
  client_name VARCHAR(200) NULL,
  interview_type VARCHAR(80) NOT NULL DEFAULT 'Technical Interview',
  storage_key VARCHAR(300) NOT NULL,
  recording_format VARCHAR(16) NOT NULL DEFAULT 'mp4',
  file_size_bytes BIGINT NOT NULL DEFAULT 0,
  sha256_checksum VARCHAR(64) NULL,
  video_duration_sec NUMERIC(10,2) NOT NULL DEFAULT 0,
  recording_start_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  recording_end_time TIMESTAMPTZ NULL,
  upload_status VARCHAR(40) NOT NULL DEFAULT 'recording',
  processing_status VARCHAR(40) NOT NULL DEFAULT 'pending',
  transcription_status VARCHAR(40) NOT NULL DEFAULT 'pending',
  ai_analysis_status VARCHAR(40) NOT NULL DEFAULT 'pending',
  completion_status VARCHAR(40) NOT NULL DEFAULT 'in_progress',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rec_candidate ON interview_recordings(candidate_id);
CREATE INDEX IF NOT EXISTS idx_rec_status ON interview_recordings(completion_status, ai_analysis_status);

CREATE TABLE IF NOT EXISTS interview_video_metadata (
  recording_id VARCHAR(80) PRIMARY KEY REFERENCES interview_recordings(id) ON DELETE CASCADE,
  container_format VARCHAR(60) NULL,
  video_codec VARCHAR(60) NULL,
  width INT NULL,
  height INT NULL,
  fps NUMERIC(6,2) NULL,
  bitrate_kbps INT NULL,
  transcoded_to_mp4 BOOLEAN NOT NULL DEFAULT FALSE,
  integrity_verified BOOLEAN NOT NULL DEFAULT FALSE,
  missing_segments_count INT NOT NULL DEFAULT 0,
  interruptions_count INT NOT NULL DEFAULT 0,
  quality_label VARCHAR(40) NOT NULL DEFAULT 'unknown'
);

CREATE TABLE IF NOT EXISTS interview_audio_metadata (
  recording_id VARCHAR(80) PRIMARY KEY REFERENCES interview_recordings(id) ON DELETE CASCADE,
  audio_available BOOLEAN NOT NULL DEFAULT FALSE,
  audio_codec VARCHAR(60) NULL,
  sample_rate_hz INT NULL,
  channels INT NULL,
  audibility_label VARCHAR(40) NOT NULL DEFAULT 'unknown',
  background_noise_label VARCHAR(40) NOT NULL DEFAULT 'unknown',
  transcription_confidence NUMERIC(5,2) NULL
);

CREATE TABLE IF NOT EXISTS interview_transcripts (
  id VARCHAR(80) PRIMARY KEY,
  recording_id VARCHAR(80) NOT NULL REFERENCES interview_recordings(id) ON DELETE CASCADE,
  language VARCHAR(20) NOT NULL DEFAULT 'en',
  original_transcript TEXT NOT NULL DEFAULT '',
  corrected_transcript TEXT NULL,
  corrected_by_name VARCHAR(160) NULL,
  confidence_label VARCHAR(40) NOT NULL DEFAULT 'pending',
  error_message TEXT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transcript_segments (
  id VARCHAR(80) PRIMARY KEY,
  transcript_id VARCHAR(80) NOT NULL REFERENCES interview_transcripts(id) ON DELETE CASCADE,
  speaker VARCHAR(30) NOT NULL CHECK (speaker IN ('interviewer', 'candidate', 'system')),
  question_number INT NULL,
  start_sec NUMERIC(10,2) NOT NULL DEFAULT 0,
  end_sec NUMERIC(10,2) NOT NULL DEFAULT 0,
  text TEXT NOT NULL,
  uncertain BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS question_evaluations (
  id VARCHAR(80) PRIMARY KEY,
  recording_id VARCHAR(80) NOT NULL REFERENCES interview_recordings(id) ON DELETE CASCADE,
  question_number INT NOT NULL,
  category VARCHAR(80) NOT NULL,
  difficulty VARCHAR(30) NOT NULL,
  original_question TEXT NOT NULL,
  expected_criteria JSONB NOT NULL DEFAULT '[]'::jsonb,
  candidate_transcript TEXT NOT NULL DEFAULT '',
  start_sec NUMERIC(10,2) NOT NULL DEFAULT 0,
  end_sec NUMERIC(10,2) NOT NULL DEFAULT 0,
  relevance_score INT NOT NULL,
  correctness_score INT NOT NULL,
  understanding_score INT NOT NULL,
  completeness_score INT NOT NULL,
  problem_solving_score INT NOT NULL,
  practical_score INT NOT NULL,
  communication_score INT NOT NULL,
  total_score INT NOT NULL,
  feedback TEXT NOT NULL,
  strengths JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_concepts JSONB NOT NULL DEFAULT '[]'::jsonb,
  suggested_answer TEXT NOT NULL DEFAULT '',
  suggestions JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS candidate_performance_scores (
  recording_id VARCHAR(80) PRIMARY KEY REFERENCES interview_recordings(id) ON DELETE CASCADE,
  overall_score INT NOT NULL CHECK (overall_score BETWEEN 0 AND 100),
  technical_score INT NOT NULL,
  correctness_score INT NOT NULL,
  problem_solving_score INT NOT NULL,
  relevance_score INT NOT NULL,
  completeness_score INT NOT NULL,
  communication_score INT NOT NULL,
  weights_snapshot JSONB NOT NULL,
  executive_summary TEXT NOT NULL,
  strengths JSONB NOT NULL DEFAULT '[]'::jsonb,
  weaknesses JSONB NOT NULL DEFAULT '[]'::jsonb,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS interview_timeline_events (
  id VARCHAR(80) PRIMARY KEY,
  recording_id VARCHAR(80) NOT NULL REFERENCES interview_recordings(id) ON DELETE CASCADE,
  event_type VARCHAR(60) NOT NULL,
  label VARCHAR(240) NOT NULL,
  timestamp_sec NUMERIC(10,2) NOT NULL DEFAULT 0,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS interview_processing_jobs (
  id VARCHAR(80) PRIMARY KEY,
  recording_id VARCHAR(80) NOT NULL REFERENCES interview_recordings(id) ON DELETE CASCADE,
  stage VARCHAR(60) NOT NULL,
  status VARCHAR(30) NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed', 'skipped')),
  detail TEXT NOT NULL DEFAULT '',
  attempts INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS interview_hr_reviews (
  id VARCHAR(80) PRIMARY KEY,
  recording_id VARCHAR(80) NOT NULL REFERENCES interview_recordings(id) ON DELETE CASCADE,
  reviewer_user_id VARCHAR(80) NOT NULL,
  reviewer_name VARCHAR(160) NOT NULL,
  decision VARCHAR(50) NOT NULL
    CHECK (decision IN ('approve_next_round', 'request_another_interview', 'hold', 'reject_documented', 'submit_to_client')),
  notes TEXT NOT NULL,
  additional_evaluation TEXT NULL,
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS interview_recording_access_logs (
  id VARCHAR(80) PRIMARY KEY,
  recording_id VARCHAR(80) NOT NULL REFERENCES interview_recordings(id) ON DELETE CASCADE,
  actor_user_id VARCHAR(80) NOT NULL,
  actor_name VARCHAR(160) NOT NULL,
  action VARCHAR(40) NOT NULL CHECK (action IN ('play_token_issued', 'streamed', 'downloaded', 'transcript_edited', 'reviewed', 'retried', 'deleted')),
  reason TEXT NOT NULL DEFAULT '',
  accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
