-- Durable worker queue and explicitly opted-in recurring scan schedules.
-- These operational tables contain workspace/record identifiers only, never anchor values.
CREATE TABLE IF NOT EXISTS scan_connector_jobs (
  job_id TEXT PRIMARY KEY,
  scan_run_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  connector_id TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  mode TEXT NOT NULL,
  anchor_ids_json JSONB NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  enqueued_at TIMESTAMPTZ NOT NULL,
  locked_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  last_error_code TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_scan_connector_jobs_status_enqueued
  ON scan_connector_jobs (status, next_attempt_at, enqueued_at);

-- Service access to this table must be limited to the PHANTOM API/worker roles.
-- The worker revalidates active workspace, consent, anchor verification and connector allowlisting
-- through ScanOrchestrator immediately before every scheduled scan.
CREATE TABLE IF NOT EXISTS phantom_scan_schedules (
  schedule_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  anchor_ids_json JSONB NOT NULL,
  connector_ids_json JSONB NOT NULL,
  mode TEXT NOT NULL,
  interval_seconds INTEGER NOT NULL CHECK (interval_seconds >= 3600),
  next_run_at TIMESTAMPTZ NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_run_at TIMESTAMPTZ,
  locked_until TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_phantom_scan_schedules_due
  ON phantom_scan_schedules (next_run_at) WHERE enabled = TRUE;
