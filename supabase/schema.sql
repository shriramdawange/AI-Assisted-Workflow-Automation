-- FlowGuard Supabase/Postgres schema
-- Run in the Supabase SQL editor or through a migration before deploying.
-- The Next.js service also ensures this schema on first connection.
-- All application queries are tenant-scoped; use a least-privilege DB role.


CREATE TABLE IF NOT EXISTS workflows (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  created_by text NOT NULL,
  original_request text NOT NULL,
  goal text NOT NULL,
  status text NOT NULL,
  plan_version integer NOT NULL DEFAULT 1,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  plan_source text NOT NULL DEFAULT 'deterministic',
  idempotency_key text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS idempotency_key text;
CREATE TABLE IF NOT EXISTS workflow_tasks (
  id text PRIMARY KEY,
  workflow_id text NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  task_key text NOT NULL,
  description text NOT NULL,
  tool_name text NOT NULL,
  arguments_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  dependencies_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  expected_outcome text NOT NULL,
  failure_behavior text NOT NULL,
  risk_level text NOT NULL,
  approval_required boolean NOT NULL DEFAULT false,
  status text NOT NULL,
  attempt_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE(workflow_id, task_key)
);
CREATE TABLE IF NOT EXISTS approvals (
  id text PRIMARY KEY,
  workflow_id text NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  task_id text NOT NULL REFERENCES workflow_tasks(id) ON DELETE CASCADE,
  plan_version integer NOT NULL,
  requested_by text NOT NULL,
  decided_by text,
  decision text NOT NULL,
  approved_parameters_hash text,
  reason text,
  expires_at timestamptz NOT NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS execution_receipts (
  id text PRIMARY KEY,
  workflow_id text NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  task_id text NOT NULL REFERENCES workflow_tasks(id) ON DELETE CASCADE,
  actor_id text NOT NULL,
  tool_name text NOT NULL,
  tool_version text NOT NULL,
  execution_key text NOT NULL UNIQUE,
  input_hash text NOT NULL,
  external_reference text,
  result_status text NOT NULL,
  result_summary text NOT NULL,
  error_code text,
  retry_count integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_events (
  id text PRIMARY KEY,
  workflow_id text NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  task_id text,
  actor_id text NOT NULL,
  event_type text NOT NULL,
  event_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  correlation_id text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS workflows_tenant_idx ON workflows(tenant_id, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS workflows_idempotency_idx ON workflows(tenant_id, created_by, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS tasks_workflow_idx ON workflow_tasks(workflow_id, task_key);
CREATE INDEX IF NOT EXISTS approvals_workflow_idx ON approvals(workflow_id, decision);
CREATE INDEX IF NOT EXISTS receipts_workflow_idx ON execution_receipts(workflow_id, created_at);
CREATE INDEX IF NOT EXISTS audit_workflow_idx ON audit_events(workflow_id, created_at);
CREATE TABLE IF NOT EXISTS tool_registry (
  id text PRIMARY KEY,
  name text NOT NULL,
  version text NOT NULL,
  description text NOT NULL,
  input_schema jsonb NOT NULL,
  risk_default text NOT NULL,
  requires_approval boolean NOT NULL,
  permission_scope text NOT NULL,
  idempotency_supported boolean NOT NULL,
  enabled boolean NOT NULL,
  definition jsonb NOT NULL,
  UNIQUE(name, version)
);
CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit events are append-only';
END;
$$;
DROP TRIGGER IF EXISTS audit_events_immutable ON audit_events;
CREATE TRIGGER audit_events_immutable BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

-- The registry table is a durable reference copy. The executable registry in
-- src/lib/tools/registry.ts remains the code-level source of truth.

-- Daily Tech News scraper archive (populated by /api/news/cron and refreshes
-- when DATABASE_URL is set; the app also creates these tables on first scrape).
CREATE TABLE IF NOT EXISTS news_articles (
  id text PRIMARY KEY,
  title text NOT NULL,
  link text NOT NULL,
  summary text NOT NULL DEFAULT '',
  image_url text,
  author text,
  source_id text NOT NULL,
  source_name text NOT NULL,
  category text NOT NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  published_at timestamptz NOT NULL,
  fetched_at timestamptz NOT NULL,
  read_minutes integer NOT NULL DEFAULT 3,
  score integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS news_articles_published_idx ON news_articles(published_at DESC);
CREATE INDEX IF NOT EXISTS news_articles_category_idx ON news_articles(category, published_at DESC);
CREATE TABLE IF NOT EXISTS news_runs (
  id text PRIMARY KEY,
  started_at timestamptz NOT NULL,
  live boolean NOT NULL,
  article_count integer NOT NULL,
  live_sources integer NOT NULL,
  total_sources integer NOT NULL
);
