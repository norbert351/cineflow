-- ============================================================
-- CineFlow Phase 17 — migration 0002
-- Additive: projects.kind (SERIES/CAMPAIGN/BATCH/ONE_OFF) and
-- productions.error_code already exist; add kind only if missing.
-- Non-destructive: never drops or rewrites existing data.
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'projects' AND column_name = 'kind') THEN
    ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'ONE_OFF'
      CHECK (kind IN ('SERIES', 'CAMPAIGN', 'BATCH', 'ONE_OFF'));
  END IF;
END $$;
