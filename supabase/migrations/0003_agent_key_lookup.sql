-- ============================================================
-- CineFlow Phase 17 — migration 0003
-- Security-definer lookup for agent key authentication.
--
-- Agent API keys authenticate BEFORE the tenant is known: the caller
-- presents a raw key, we hash it, and must find the row by key_hash.
-- RLS cannot scope this lookup to a tenant (we do not know the tenant
-- yet). The key_hash is a 256-bit high-entropy secret — a caller can
-- only hit this function by already possessing the key. The function
-- runs with the owner's privileges (bypasses RLS) but ONLY returns the
-- single row matching the exact hash; it exposes no listing capability.
-- ============================================================

CREATE OR REPLACE FUNCTION agent_key_by_hash(p_key_hash TEXT)
RETURNS TABLE (
  organization_id TEXT,
  key_id         TEXT,
  key_hash       TEXT,
  label          TEXT,
  scopes         TEXT[],
  status         TEXT,
  expires_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT ak.organization_id, ak.key_id, ak.key_hash, ak.label, ak.scopes,
         ak.status, ak.expires_at, ak.created_at
  FROM agent_api_keys ak
  WHERE ak.key_hash = p_key_hash
  LIMIT 1;
END;
$$;

-- Only the runtime app role may execute this lookup. Migrations can be
-- applied before the role is provisioned, so grant conditionally here.
REVOKE ALL ON FUNCTION agent_key_by_hash(TEXT) FROM PUBLIC;
DO $grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cineflow_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION agent_key_by_hash(TEXT) TO cineflow_app';
  ELSE
    RAISE NOTICE 'cineflow_app role not present yet, grant EXECUTE after provisioning it';
  END IF;
END;
$grant$;
