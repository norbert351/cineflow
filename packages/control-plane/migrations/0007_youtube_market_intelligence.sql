-- Durable, tenant-scoped history for comparable YouTube market snapshots.
CREATE TABLE IF NOT EXISTS saas.youtube_market_snapshots (
  snapshot_id text PRIMARY KEY,
  organization_id text NOT NULL,
  channel_id text NOT NULL DEFAULT '',
  query_key text NOT NULL,
  snapshot jsonb NOT NULL,
  captured_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS youtube_market_snapshots_lookup
  ON saas.youtube_market_snapshots (organization_id, query_key, channel_id, captured_at DESC);
ALTER TABLE saas.youtube_market_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.youtube_market_snapshots FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON saas.youtube_market_snapshots;
CREATE POLICY tenant_isolation ON saas.youtube_market_snapshots
  USING (organization_id = current_setting('app.organization_id', true))
  WITH CHECK (organization_id = current_setting('app.organization_id', true));
