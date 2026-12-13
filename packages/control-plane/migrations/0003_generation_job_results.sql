-- Durable generation-job results and worker leases.
-- The business record remains PostgreSQL-authoritative; BullMQ is transport only.
ALTER TABLE saas.generation_jobs
  ADD COLUMN IF NOT EXISTS result jsonb,
  ADD COLUMN IF NOT EXISTS lease_owner text,
  ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_heartbeat_at timestamptz;

CREATE INDEX IF NOT EXISTS generation_jobs_recovery
  ON saas.generation_jobs (status, lease_expires_at, updated_at)
  WHERE status IN ('queued', 'submitting', 'running');
