-- Channel-level research and approved niche history.
-- Every row is tenant-scoped. Research never changes the active strategy
-- until an explicit approval action creates a new strategy version.
CREATE SCHEMA IF NOT EXISTS saas;

CREATE TABLE IF NOT EXISTS saas.channel_research_runs (
  research_run_id text PRIMARY KEY,
  organization_id text NOT NULL,
  channel_id text NOT NULL,
  research_mode text NOT NULL CHECK (research_mode IN ('new_channel', 'niche_review')),
  status text NOT NULL CHECK (status IN ('researching', 'awaiting_approval', 'approved', 'cancelled')),
  replaces_strategy_version integer,
  approved_candidate_id text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, channel_id, research_run_id),
  CHECK (replaces_strategy_version IS NULL OR replaces_strategy_version > 0)
);
CREATE INDEX IF NOT EXISTS channel_research_runs_channel_recent
  ON saas.channel_research_runs (organization_id, channel_id, started_at DESC);
CREATE INDEX IF NOT EXISTS channel_research_runs_status
  ON saas.channel_research_runs (organization_id, status, started_at DESC);

CREATE TABLE IF NOT EXISTS saas.niche_candidates (
  candidate_id text PRIMARY KEY,
  organization_id text NOT NULL,
  channel_id text NOT NULL,
  research_run_id text NOT NULL,
  niche text NOT NULL,
  sub_niche text NOT NULL,
  audience text NOT NULL,
  score numeric(5,2) NOT NULL CHECK (score >= 0 AND score <= 100),
  signals jsonb NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  rationale text NOT NULL,
  risks jsonb NOT NULL DEFAULT '[]'::jsonb,
  content_angles jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence_ready boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, research_run_id, candidate_id),
  FOREIGN KEY (organization_id, channel_id, research_run_id)
    REFERENCES saas.channel_research_runs (organization_id, channel_id, research_run_id)
    ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS niche_candidates_ranked
  ON saas.niche_candidates (organization_id, research_run_id, score DESC);

CREATE TABLE IF NOT EXISTS saas.channel_strategies (
  strategy_id text PRIMARY KEY,
  organization_id text NOT NULL,
  channel_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  niche text NOT NULL,
  sub_niche text NOT NULL,
  audience text NOT NULL,
  source_research_run_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'superseded')),
  approved_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, channel_id, version),
  UNIQUE (organization_id, strategy_id),
  FOREIGN KEY (organization_id, channel_id, source_research_run_id)
    REFERENCES saas.channel_research_runs (organization_id, channel_id, research_run_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS channel_strategies_one_active
  ON saas.channel_strategies (organization_id, channel_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS channel_strategies_history
  ON saas.channel_strategies (organization_id, channel_id, version DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['channel_research_runs','niche_candidates','channel_strategies']
  LOOP
    EXECUTE format('ALTER TABLE saas.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE saas.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON saas.%I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON saas.%I USING (organization_id = current_setting(''app.organization_id'', true)) WITH CHECK (organization_id = current_setting(''app.organization_id'', true))',
      t
    );
  END LOOP;
END $$;
