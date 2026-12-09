-- CINEFLOW durable production and creative studio schema.
-- PostgreSQL 15+. Apply after the initial SaaS schema. All tenant-owned
-- records include organization_id and use composite foreign keys where possible.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS saas;

CREATE TABLE IF NOT EXISTS saas.generation_jobs (
  job_id text PRIMARY KEY,
  organization_id text NOT NULL,
  project_id text NOT NULL,
  production_id text,
  idempotency_key text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('image', 'text-to-video', 'image-to-video', 'reference-to-video')),
  status text NOT NULL CHECK (status IN ('queued','submitting','running','succeeded','failed','cancelled','needs_attention')),
  input jsonb NOT NULL,
  provider_job_id text,
  provider_status_url text,
  provider_cancel_url text,
  output_artifact_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  error jsonb,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts > 0),
  estimated_cost_usd numeric(12,6),
  actual_cost_usd numeric(12,6),
  reserved_cost_usd numeric(12,6) NOT NULL DEFAULT 0,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  UNIQUE (organization_id, idempotency_key),
  UNIQUE (organization_id, job_id)
);
CREATE INDEX IF NOT EXISTS generation_jobs_org_status_created
  ON saas.generation_jobs (organization_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS generation_jobs_project_created
  ON saas.generation_jobs (organization_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS generation_jobs_provider_job
  ON saas.generation_jobs (provider, provider_job_id) WHERE provider_job_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS saas.usage_reservations (
  reservation_id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id text NOT NULL,
  job_id text NOT NULL,
  reserved_usd numeric(12,6) NOT NULL CHECK (reserved_usd >= 0),
  settled_usd numeric(12,6),
  status text NOT NULL CHECK (status IN ('reserved','settled','released')),
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  UNIQUE (organization_id, job_id),
  FOREIGN KEY (organization_id, job_id)
    REFERENCES saas.generation_jobs (organization_id, job_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS saas.character_profiles (
  character_id text PRIMARY KEY,
  organization_id text NOT NULL,
  project_id text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  canonical_traits jsonb NOT NULL DEFAULT '{}'::jsonb,
  reference_asset_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, character_id)
);
CREATE INDEX IF NOT EXISTS character_profiles_project
  ON saas.character_profiles (organization_id, project_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS saas.environment_profiles (
  environment_id text PRIMARY KEY,
  organization_id text NOT NULL,
  project_id text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  canonical_traits jsonb NOT NULL DEFAULT '{}'::jsonb,
  reference_asset_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, environment_id)
);
CREATE INDEX IF NOT EXISTS environment_profiles_project
  ON saas.environment_profiles (organization_id, project_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS saas.studio_documents (
  document_id text PRIMARY KEY,
  organization_id text NOT NULL,
  project_id text NOT NULL,
  production_id text,
  document_type text NOT NULL CHECK (document_type IN ('script','creative_brief','storyboard','shot_list','timeline','edit_plan')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  content jsonb NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, document_id)
);
CREATE INDEX IF NOT EXISTS studio_documents_project
  ON saas.studio_documents (organization_id, project_id, document_type, updated_at DESC);

CREATE TABLE IF NOT EXISTS saas.studio_asset_links (
  organization_id text NOT NULL,
  project_id text NOT NULL,
  asset_id text NOT NULL,
  role text NOT NULL,
  character_id text,
  environment_id text,
  scene_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, project_id, asset_id, role)
);
CREATE INDEX IF NOT EXISTS studio_asset_links_scene
  ON saas.studio_asset_links (organization_id, project_id, scene_id);

-- Enforce tenant isolation at the database boundary as defense in depth.
ALTER TABLE saas.generation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.usage_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.character_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.environment_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.studio_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.studio_asset_links ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['generation_jobs','usage_reservations','character_profiles','environment_profiles','studio_documents','studio_asset_links']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON saas.%I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON saas.%I USING (organization_id = current_setting(''app.organization_id'', true)) WITH CHECK (organization_id = current_setting(''app.organization_id'', true))',
      t
    );
  END LOOP;
END $$;
