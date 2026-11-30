-- PHANTOM v3.1 Phase I (Intelligence Depth) & Phase J (Predictive Defence)
-- Additive PostgreSQL 16 Migration
-- Preserves N1-N16: RLS on all user-owned tables, no Aadhaar storage, evidence/model lineage.

BEGIN;

-- 1. Safe redacted structured metadata on evidence_items (I.1)
ALTER TABLE evidence_items
  ADD COLUMN IF NOT EXISTS structured_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. Persisted Intelligence Assessments (replaces volatile in-memory Map)
CREATE TABLE IF NOT EXISTS intelligence_assessments (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  schema_version TEXT NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL,
  exposure_severity TEXT NOT NULL,
  defensive_resilience TEXT NOT NULL,
  confidence_band TEXT NOT NULL,
  verified_defence_fraction DOUBLE PRECISION NOT NULL,
  report_json JSONB NOT NULL,
  model_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_intelligence_assessments_ws_gen
  ON intelligence_assessments (workspace_id, generated_at DESC);

-- 3. Historical Exposure Lifecycle Records (I.2)
CREATE TABLE IF NOT EXISTS exposure_lifecycle_records (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  claim_fingerprint TEXT NOT NULL,
  claim_type TEXT NOT NULL,
  normalised_value_ref TEXT NOT NULL,
  lifecycle_state TEXT NOT NULL CHECK (lifecycle_state IN ('active', 'dormant', 'disappeared_checked', 'reappeared')),
  first_observed_at TIMESTAMPTZ NOT NULL,
  last_observed_at TIMESTAMPTZ NOT NULL,
  first_scan_id TEXT,
  last_scan_id TEXT,
  observation_count INTEGER NOT NULL DEFAULT 1,
  reappearance_count INTEGER NOT NULL DEFAULT 0,
  distinct_source_classes TEXT[] NOT NULL DEFAULT '{}',
  evidence_ids TEXT[] NOT NULL DEFAULT '{}',
  provenance_class TEXT NOT NULL CHECK (provenance_class IN ('REAL', 'PLANTED', 'SYNTHETIC')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, claim_fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_exposure_lifecycle_ws_state
  ON exposure_lifecycle_records (workspace_id, lifecycle_state);

-- 4. Official India Advisory Intelligence Records (I.4, global non-PII catalogue)
CREATE TABLE IF NOT EXISTS advisory_intelligence_records (
  id TEXT PRIMARY KEY,
  agency TEXT NOT NULL,
  advisory_id TEXT NOT NULL,
  title TEXT NOT NULL,
  source_uri TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  threat_families TEXT[] NOT NULL DEFAULT '{}',
  mapped_scenario_keys TEXT[] NOT NULL DEFAULT '{}',
  mapped_provider_classes TEXT[] NOT NULL DEFAULT '{}',
  summary TEXT NOT NULL,
  freshness_status TEXT NOT NULL CHECK (freshness_status IN ('current', 'aging', 'stale')),
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agency, advisory_id)
);

CREATE INDEX IF NOT EXISTS idx_advisory_intelligence_published
  ON advisory_intelligence_records (published_at DESC);

-- 5. Posture Snapshots (J.3)
CREATE TABLE IF NOT EXISTS posture_snapshots (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  assessment_id TEXT REFERENCES intelligence_assessments(id) ON DELETE SET NULL,
  captured_at TIMESTAMPTZ NOT NULL,
  weakest_resilience TEXT NOT NULL,
  account_resilience_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  spof_hub_count INTEGER NOT NULL DEFAULT 0,
  max_transitive_blast_radius INTEGER NOT NULL DEFAULT 0,
  active_exposure_count INTEGER NOT NULL DEFAULT 0,
  reappeared_exposure_count INTEGER NOT NULL DEFAULT 0,
  active_scenario_count INTEGER NOT NULL DEFAULT 0,
  attested_defence_fraction DOUBLE PRECISION NOT NULL DEFAULT 0,
  verified_defence_fraction DOUBLE PRECISION NOT NULL DEFAULT 0,
  stale_defence_count INTEGER NOT NULL DEFAULT 0,
  model_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_posture_snapshots_ws_captured
  ON posture_snapshots (workspace_id, captured_at DESC);

-- 6. Closed-Loop Intervention Outcomes (J.5)
CREATE TABLE IF NOT EXISTS intervention_outcomes (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  defence_action_id TEXT NOT NULL REFERENCES defence_actions(id) ON DELETE CASCADE,
  action_template_id TEXT NOT NULL,
  baseline_assessment_id TEXT REFERENCES intelligence_assessments(id) ON DELETE SET NULL,
  latest_assessment_id TEXT REFERENCES intelligence_assessments(id) ON DELETE SET NULL,
  predicted_delta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  measured_delta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  verification_level TEXT NOT NULL CHECK (verification_level IN ('V0', 'V1', 'V2', 'V3')),
  effectiveness_status TEXT NOT NULL CHECK (
    effectiveness_status IN (
      'pending_reassessment',
      'effective_verified',
      'effective_self_attested_only',
      'partially_effective',
      'no_measurable_change',
      'regressed_or_invalidated'
    )
  ),
  durability_checks_passed INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_intervention_outcomes_ws_action
  ON intervention_outcomes (workspace_id, defence_action_id);

-- N3: Row-Level Security (RLS) on all new user-owned tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'intelligence_assessments',
    'exposure_lifecycle_records',
    'posture_snapshots',
    'intervention_outcomes'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS workspace_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY workspace_isolation ON %I USING (workspace_id = current_setting(''app.workspace_id'', true)) WITH CHECK (workspace_id = current_setting(''app.workspace_id'', true));',
      tbl
    );
  END LOOP;
END $$;

COMMIT;
