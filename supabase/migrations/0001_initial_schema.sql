-- ============================================================
-- CineFlow Phase 17 — Supabase-compatible persistent schema
-- Multi-tenant platform layer. Applies to the `cineflow` database
-- (local Postgres 16, schema identical on Supabase).
-- Migration 0001: initial schema + RLS.
-- ============================================================

-- Extensions (Supabase ships these by default).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------
-- Tenant-owned core tables. Every row carries organization_id
-- and RLS is enforced per organization (see policies below).
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
  user_id        TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,
  display_name   TEXT,
  account_status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (account_status IN ('ACTIVE', 'DISABLED', 'PENDING')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS organizations (
  organization_id TEXT PRIMARY KEY,
  owner_user_id   TEXT NOT NULL REFERENCES users(user_id),
  name            TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orgs_owner ON organizations(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_orgs_created ON organizations(created_at);

CREATE TABLE IF NOT EXISTS organization_members (
  organization_id TEXT NOT NULL REFERENCES organizations(organization_id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'EDITOR', 'VIEWER')),
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_members_user ON organization_members(user_id);
CREATE INDEX IF NOT EXISTS idx_members_role ON organization_members(role);

-- Channels: persistent channel identity incl. voice + editorial profiles.
CREATE TABLE IF NOT EXISTS channels (
  organization_id   TEXT NOT NULL REFERENCES organizations(organization_id) ON DELETE CASCADE,
  channel_id        TEXT NOT NULL,
  name              TEXT NOT NULL,
  description       TEXT,
  niche             TEXT NOT NULL,
  audience          TEXT,
  language          TEXT NOT NULL DEFAULT 'en',
  status            TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED', 'DISABLED')),
  -- defaults for production
  default_duration_sec INTEGER,
  quality_threshold    NUMERIC(3,1) NOT NULL DEFAULT 8.0,
  production_defaults  JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, channel_id)
);
CREATE INDEX IF NOT EXISTS idx_channels_niche ON channels(organization_id, niche);
CREATE INDEX IF NOT EXISTS idx_channels_status ON channels(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_channels_created ON channels(organization_id, created_at);

CREATE TABLE IF NOT EXISTS channel_voice_profiles (
  organization_id TEXT NOT NULL REFERENCES organizations(organization_id) ON DELETE CASCADE,
  channel_id      TEXT NOT NULL,
  voice_profile   JSONB NOT NULL,          -- { voiceCharacter, delivery, energy, emotion, pace, authority, warmth, drama, pauseStyle, avoid[] }
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, channel_id),
  FOREIGN KEY (organization_id, channel_id) REFERENCES channels(organization_id, channel_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS channel_editorial_profiles (
  organization_id TEXT NOT NULL REFERENCES organizations(organization_id) ON DELETE CASCADE,
  channel_id      TEXT NOT NULL,
  editorial_style JSONB NOT NULL,          -- { visualLanguage, pacingStyle, cutStyle, transitionStyle, motionStyle, captionStyle, musicStyle, sfxStyle, colorStyle, narrationStyle, openingStyle, endingStyle, visualDensity, assetReuseLimit, preferredVisualTypes[] }
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, channel_id),
  FOREIGN KEY (organization_id, channel_id) REFERENCES channels(organization_id, channel_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS projects (
  organization_id TEXT NOT NULL REFERENCES organizations(organization_id) ON DELETE CASCADE,
  project_id      TEXT NOT NULL,
  channel_id      TEXT,
  name            TEXT NOT NULL,
  description     TEXT,
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, project_id),
  FOREIGN KEY (organization_id, channel_id) REFERENCES channels(organization_id, channel_id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_projects_channel ON projects(organization_id, channel_id);
CREATE INDEX IF NOT EXISTS idx_projects_created ON projects(organization_id, created_at);

-- ------------------------------------------------------------
-- Productions: the persistent production state machine.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS productions (
  organization_id TEXT NOT NULL REFERENCES organizations(organization_id) ON DELETE CASCADE,
  production_id   TEXT NOT NULL,
  channel_id      TEXT NOT NULL,
  project_id      TEXT,
  topic           TEXT NOT NULL,
  workflow        TEXT NOT NULL DEFAULT 'standard',
  status          TEXT NOT NULL CHECK (status IN
    ('DRAFT', 'QUEUED', 'RUNNING', 'PAUSED', 'WAITING_APPROVAL', 'AWAITING_APPROVAL', 'REVISION_REQUIRED', 'VIDEO_READY', 'FAILED', 'CANCELLED')),
  current_stage   TEXT,
  tenant_owner    TEXT NOT NULL,
  created_by      TEXT,
  error_code      TEXT,
  error_message   TEXT,
  requested_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at      TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, production_id)
);
CREATE INDEX IF NOT EXISTS idx_productions_channel ON productions(organization_id, channel_id);
CREATE INDEX IF NOT EXISTS idx_productions_project ON productions(organization_id, project_id);
CREATE INDEX IF NOT EXISTS idx_productions_status ON productions(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_productions_created ON productions(organization_id, requested_at);
CREATE INDEX IF NOT EXISTS idx_productions_updated ON productions(organization_id, updated_at);

-- Per-stage production state: a row per stage with its lifecycle.
CREATE TABLE IF NOT EXISTS production_stages (
  organization_id TEXT NOT NULL,
  production_id   TEXT NOT NULL,
  stage           TEXT NOT NULL,           -- research | script | creative | scenes | visuals | timeline | editing | render | qa | final
  status          TEXT NOT NULL CHECK (status IN ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'SKIPPED', 'CANCELLED')),
  attempt         INTEGER NOT NULL DEFAULT 1,
  started_at      TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  error_code      TEXT,
  error_message   TEXT,
  PRIMARY KEY (organization_id, production_id, stage),
  FOREIGN KEY (organization_id, production_id) REFERENCES productions(organization_id, production_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_stages_status ON production_stages(organization_id, production_id, status);

-- Production event stream (drives SSE/WS progress).
CREATE TABLE IF NOT EXISTS production_events (
  event_id        BIGSERIAL PRIMARY KEY,
  organization_id TEXT NOT NULL,
  production_id   TEXT NOT NULL,
  event           TEXT NOT NULL,           -- production.started | stage.started | stage.completed | render.progress | qa.completed | video.ready | ...
  stage           TEXT,
  payload         JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, production_id) REFERENCES productions(organization_id, production_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_events_production ON production_events(organization_id, production_id, created_at);

-- Versioned pipeline documents (large immutable JSONB per production).
CREATE TABLE IF NOT EXISTS pipeline_documents (
  organization_id TEXT NOT NULL,
  production_id   TEXT NOT NULL,
  doc_type        TEXT NOT NULL CHECK (doc_type IN
    ('research_report', 'script', 'creative_blueprint', 'scene_plan', 'asset_selection', 'timeline_plan', 'edit_plan', 'quality_report')),
  version         INTEGER NOT NULL DEFAULT 1,
  document        JSONB NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, production_id, doc_type, version),
  FOREIGN KEY (organization_id, production_id) REFERENCES productions(organization_id, production_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_docs_type ON pipeline_documents(organization_id, production_id, doc_type);

-- ------------------------------------------------------------
-- Artifacts (final MP4, captions, thumbnail, reports).
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS artifacts (
  organization_id TEXT NOT NULL,
  production_id   TEXT NOT NULL,
  artifact_id     TEXT NOT NULL,
  artifact_type   TEXT NOT NULL CHECK (artifact_type IN ('video', 'captions', 'thumbnail', 'qa_report', 'editorial_report', 'metadata')),
  format          TEXT NOT NULL DEFAULT 'mp4',
  storage_key     TEXT NOT NULL,           -- relative key inside the private bucket
  size_bytes      BIGINT NOT NULL DEFAULT 0,
  duration_ms     BIGINT,
  resolution      TEXT,
  status          TEXT NOT NULL DEFAULT 'READY' CHECK (status IN ('READY', 'PENDING', 'FAILED')),
  checksum        TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, artifact_id),
  FOREIGN KEY (organization_id, production_id) REFERENCES productions(organization_id, production_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_artifacts_production ON artifacts(organization_id, production_id);
CREATE INDEX IF NOT EXISTS idx_artifacts_type ON artifacts(organization_id, artifact_type);

-- Revisions: structured, stage/region-targeted change requests.
CREATE TABLE IF NOT EXISTS revisions (
  organization_id TEXT NOT NULL,
  production_id   TEXT NOT NULL,
  revision_id     TEXT NOT NULL,
  reason          TEXT NOT NULL,
  scope           TEXT NOT NULL DEFAULT 'full' CHECK (scope IN ('full', 'stages', 'regions')),
  affected_stages TEXT[] NOT NULL DEFAULT '{}',
  affected_regions JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_change TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'ACCEPTED', 'REJECTED', 'COMPLETED')),
  created_by      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, revision_id),
  FOREIGN KEY (organization_id, production_id) REFERENCES productions(organization_id, production_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_revisions_production ON revisions(organization_id, production_id);

-- ------------------------------------------------------------
-- Agent API keys: hashed at rest, scoped, revocable, expiring.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS agent_api_keys (
  organization_id TEXT NOT NULL,
  key_id          TEXT NOT NULL,
  key_hash        TEXT NOT NULL UNIQUE,    -- sha256 of the raw key; raw shown once at creation
  label           TEXT NOT NULL,
  scopes          TEXT[] NOT NULL DEFAULT '{}',
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
  expires_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      TEXT,
  last_used_at    TIMESTAMPTZ,
  PRIMARY KEY (organization_id, key_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_keys_hash ON agent_api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_agent_keys_org ON agent_api_keys(organization_id, status);

-- ------------------------------------------------------------
-- Usage, cost, quotas, audit, notifications.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS usage_events (
  event_id        TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  channel_id      TEXT,
  production_id   TEXT,
  provider        TEXT NOT NULL,
  operation       TEXT NOT NULL,
  units           NUMERIC(20,4) NOT NULL DEFAULT 0,
  cost_usd        NUMERIC(20,8) NOT NULL DEFAULT 0,
  cost_kind       TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (cost_kind IN ('ESTIMATED', 'ACTUAL', 'UNKNOWN')),
  metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
  timestamp       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_usage_org ON usage_events(organization_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_usage_production ON usage_events(organization_id, production_id);

CREATE TABLE IF NOT EXISTS quota_limits (
  organization_id TEXT NOT NULL,
  metric          TEXT NOT NULL,
  limit_units     NUMERIC(20,4) NOT NULL,
  action          TEXT NOT NULL DEFAULT 'BLOCK' CHECK (action IN ('BLOCK', 'WARN', 'ALLOW_OVERAGE')),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, metric)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  event_id        TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  user_id         TEXT,
  action          TEXT NOT NULL,
  resource        TEXT,
  resource_id     TEXT,
  payload         JSONB NOT NULL DEFAULT '{}'::jsonb,
  timestamp       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_logs(organization_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_audit_resource ON audit_logs(organization_id, resource, resource_id);

CREATE TABLE IF NOT EXISTS notifications (
  notification_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  user_id         TEXT NOT NULL,
  event           TEXT NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT,
  production_id   TEXT,
  read            BOOLEAN NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(organization_id, user_id, read, created_at);

-- Idempotency keys for create/start/cancel/resume/revision.
CREATE TABLE IF NOT EXISTS idempotency_records (
  organization_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  operation       TEXT NOT NULL,
  resource_id     TEXT NOT NULL,
  response_hash   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_idempotency_org ON idempotency_records(organization_id, created_at);

-- ------------------------------------------------------------
-- ROW LEVEL SECURITY
-- ------------------------------------------------------------
-- Organization isolation: every tenant-owned table gets
-- `organization_id = current_setting('app.organization_id')::text`
-- enforced by RLS. The app sets that GUC per request AFTER
-- application-level authorization (Phase 15/16 remains the first
-- security layer; RLS is the second).
-- ------------------------------------------------------------

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_voice_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_editorial_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE productions ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipeline_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE quota_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_records ENABLE ROW LEVEL SECURITY;

-- FORCE: the app role owns these tables in this local setup (in Supabase the
-- app role never owns them, but forcing guarantees tenant isolation even if
-- a connection uses an owner-privileged role).
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE organization_members FORCE ROW LEVEL SECURITY;
ALTER TABLE channels FORCE ROW LEVEL SECURITY;
ALTER TABLE channel_voice_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE channel_editorial_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
ALTER TABLE productions FORCE ROW LEVEL SECURITY;
ALTER TABLE production_stages FORCE ROW LEVEL SECURITY;
ALTER TABLE production_events FORCE ROW LEVEL SECURITY;
ALTER TABLE pipeline_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE artifacts FORCE ROW LEVEL SECURITY;
ALTER TABLE revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_api_keys FORCE ROW LEVEL SECURITY;
ALTER TABLE usage_events FORCE ROW LEVEL SECURITY;
ALTER TABLE quota_limits FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE idempotency_records FORCE ROW LEVEL SECURITY;

-- Helper: whether a session-level org has been set.
CREATE OR REPLACE FUNCTION app_org() RETURNS TEXT
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.organization_id', true), '')::text;
$$;

-- Generic tenant-scoped policy for all tables carrying organization_id.
CREATE OR REPLACE FUNCTION tenant_scope_policy(table_name TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %I FOR ALL USING (organization_id = app_org()) WITH CHECK (organization_id = app_org())',
    table_name
  );
END;
$$;

SELECT tenant_scope_policy('organizations');
SELECT tenant_scope_policy('organization_members');
SELECT tenant_scope_policy('channels');
SELECT tenant_scope_policy('channel_voice_profiles');
SELECT tenant_scope_policy('channel_editorial_profiles');
SELECT tenant_scope_policy('projects');
SELECT tenant_scope_policy('productions');
SELECT tenant_scope_policy('production_stages');
SELECT tenant_scope_policy('production_events');
SELECT tenant_scope_policy('pipeline_documents');
SELECT tenant_scope_policy('artifacts');
SELECT tenant_scope_policy('revisions');
SELECT tenant_scope_policy('agent_api_keys');
SELECT tenant_scope_policy('usage_events');
SELECT tenant_scope_policy('quota_limits');
SELECT tenant_scope_policy('audit_logs');
SELECT tenant_scope_policy('notifications');
SELECT tenant_scope_policy('idempotency_records');

-- users/sessions are global (not tenant-owned); users may only see
-- themselves, sessions only their own.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_self ON users FOR ALL
  USING (user_id = NULLIF(current_setting('app.user_id', true), '')::text);
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY session_self ON sessions FOR ALL
  USING (user_id = NULLIF(current_setting('app.user_id', true), '')::text);
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;

-- Storage bucket metadata lives in Supabase storage; the artifacts table
-- above is the tenant-scoped pointer. Storage objects are additionally
-- checked by the storage service before issuing signed URLs.

DROP FUNCTION IF EXISTS tenant_scope_policy(TEXT);
