-- Tenant-scoped project asset catalog for generated image/video outputs.
CREATE TABLE IF NOT EXISTS saas.project_assets (
  organization_id text NOT NULL,
  project_id text NOT NULL,
  asset_id text NOT NULL,
  asset_type text NOT NULL CHECK (asset_type IN ('image', 'video')),
  provider text NOT NULL,
  provider_asset_id text NOT NULL,
  source_url text NOT NULL,
  storage_key text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  checksum text NOT NULL CHECK (checksum ~ '^[a-f0-9]{64}$'),
  width integer,
  height integer,
  duration_ms bigint,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, asset_id),
  UNIQUE (organization_id, provider, provider_asset_id)
);

CREATE INDEX IF NOT EXISTS project_assets_project_created
  ON saas.project_assets (organization_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS project_assets_checksum
  ON saas.project_assets (organization_id, checksum);

ALTER TABLE saas.project_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.project_assets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_assets_tenant_isolation ON saas.project_assets;
CREATE POLICY project_assets_tenant_isolation ON saas.project_assets
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), ''))
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), ''));

DO $grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cineflow_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON saas.project_assets TO cineflow_app';
  END IF;
END;
$grant$;
