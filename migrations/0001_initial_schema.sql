-- PHANTOM v3.1 Initial PostgreSQL 16 Schema
-- Enforces N1 (no takedown/removal), N2 (no Aadhaar storage), N3 (workspace RLS),
-- N4 (evidence/model lineage), N8 (provenance_class), N10 (no third-party credentials).

BEGIN;

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('active', 'deleting', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_reauth_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sessions_ws_created
  ON sessions (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS consent_records (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  scope_version TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  scope_json JSONB NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL,
  withdrawn_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consent_records_ws_created
  ON consent_records (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS anchors (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  anchor_type TEXT NOT NULL CHECK (anchor_type IN ('email', 'phone', 'handle', 'domain')),
  encrypted_value TEXT NOT NULL,
  lookup_hmac TEXT NOT NULL,
  display_label TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'revoked')),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, lookup_hmac)
);

CREATE INDEX IF NOT EXISTS idx_anchors_ws_status
  ON anchors (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_anchors_ws_created
  ON anchors (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS anchor_verifications (
  id TEXT PRIMARY KEY,
  anchor_id TEXT NOT NULL REFERENCES anchors(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  method TEXT NOT NULL CHECK (method IN ('email_link', 'phone_otp', 'handle_challenge', 'domain_txt')),
  challenge_hash TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_anchor_verifications_ws_created
  ON anchor_verifications (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS account_declarations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  provider_class TEXT NOT NULL,
  label TEXT NOT NULL,
  criticality_class TEXT NOT NULL,
  depends_on_anchor_id TEXT REFERENCES anchors(id) ON DELETE SET NULL,
  dependency_types TEXT[] NOT NULL DEFAULT '{}',
  declared_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_declarations_ws_created
  ON account_declarations (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS dossier_baseline_profiles (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id),
  profile_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scan_runs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  consent_record_id TEXT NOT NULL REFERENCES consent_records(id),
  mode TEXT NOT NULL CHECK (mode IN ('live', 'cached', 'synthetic')),
  status TEXT NOT NULL CHECK (status IN ('created', 'queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled')),
  idempotency_key TEXT NOT NULL,
  anchor_ids TEXT[] NOT NULL DEFAULT '{}',
  connector_ids TEXT[] NOT NULL DEFAULT '{}',
  requested_at TIMESTAMPTZ NOT NULL,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_scan_runs_ws_status
  ON scan_runs (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_scan_runs_ws_created
  ON scan_runs (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS connector_runs (
  id TEXT PRIMARY KEY,
  scan_run_id TEXT NOT NULL REFERENCES scan_runs(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  connector_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'complete', 'partial', 'no_observation', 'blocked', 'failed')),
  result_count INTEGER NOT NULL DEFAULT 0,
  safe_error_code TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_connector_runs_ws_status
  ON connector_runs (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_connector_runs_ws_created
  ON connector_runs (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS evidence_items (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  connector_run_id TEXT REFERENCES connector_runs(id),
  connector_id TEXT NOT NULL,
  source_class TEXT NOT NULL,
  canonical_source_uri TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  retrieved_at TIMESTAMPTZ NOT NULL,
  observed_at TIMESTAMPTZ,
  temporal_precision TEXT NOT NULL CHECK (temporal_precision IN ('exact', 'window', 'unknown')),
  provenance_class TEXT NOT NULL CHECK (provenance_class IN ('REAL', 'PLANTED', 'SYNTHETIC')),
  safe_excerpt TEXT NOT NULL CHECK (length(safe_excerpt) <= 500),
  redaction_status TEXT NOT NULL CHECK (redaction_status IN ('clean', 'redacted', 'rejected')),
  status TEXT NOT NULL CHECK (status IN ('received', 'sanitising', 'accepted', 'rejected', 'retained', 'expired')),
  retention_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_evidence_items_ws_status
  ON evidence_items (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_evidence_items_ws_created
  ON evidence_items (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  claim_type TEXT NOT NULL,
  normalised_value_ref TEXT NOT NULL,
  display_value TEXT NOT NULL,
  evidence_ids TEXT[] NOT NULL CHECK (cardinality(evidence_ids) > 0),
  provenance_class TEXT NOT NULL CHECK (provenance_class IN ('REAL', 'PLANTED', 'SYNTHETIC')),
  basis_class TEXT NOT NULL CHECK (basis_class IN ('OBSERVED', 'CORRELATED', 'MODELLED', 'USER_ATTESTED', 'ASSUMED')),
  resolution_status TEXT NOT NULL CHECK (resolution_status IN ('unresolved', 'resolved', 'rejected')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_claims_ws_created
  ON claims (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS entity_hypotheses (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  entity_kind TEXT NOT NULL,
  display_label TEXT NOT NULL,
  resolution_tier TEXT NOT NULL CHECK (resolution_tier IN ('T0', 'T1', 'T2', 'T3', 'T4')),
  confidence DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('candidate', 'confirmed_by_user', 'rejected_by_user', 'rejected_namesake', 'contradicted')),
  rejection_reason TEXT,
  evidence_ids TEXT[] NOT NULL CHECK (cardinality(evidence_ids) > 0),
  provenance_class TEXT NOT NULL CHECK (provenance_class IN ('REAL', 'PLANTED', 'SYNTHETIC')),
  basis_class TEXT NOT NULL CHECK (basis_class IN ('OBSERVED', 'CORRELATED', 'MODELLED', 'USER_ATTESTED', 'ASSUMED')),
  model_version TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_entity_hypotheses_ws_status
  ON entity_hypotheses (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_entity_hypotheses_ws_created
  ON entity_hypotheses (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS graph_edges (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  from_node_id TEXT NOT NULL,
  to_node_id TEXT NOT NULL,
  edge_type TEXT NOT NULL,
  valid_from TIMESTAMPTZ,
  valid_to TIMESTAMPTZ,
  recorded_at TIMESTAMPTZ NOT NULL,
  superseded_at TIMESTAMPTZ,
  temporal_precision TEXT NOT NULL CHECK (temporal_precision IN ('exact', 'window', 'unknown')),
  confidence DOUBLE PRECISION NOT NULL,
  evidence_ids TEXT[] NOT NULL CHECK (cardinality(evidence_ids) > 0),
  provenance_class TEXT NOT NULL CHECK (provenance_class IN ('REAL', 'PLANTED', 'SYNTHETIC')),
  basis_class TEXT NOT NULL CHECK (basis_class IN ('OBSERVED', 'CORRELATED', 'MODELLED', 'USER_ATTESTED', 'ASSUMED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_graph_edges_ws_created
  ON graph_edges (workspace_id, created_at DESC);

-- Shared versioned catalogue tables (no workspace_id, no personal data)
CREATE TABLE IF NOT EXISTS rfm_models (
  id TEXT PRIMARY KEY,
  provider_class TEXT NOT NULL,
  version TEXT NOT NULL,
  model_yaml TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL,
  source_refs TEXT[] NOT NULL DEFAULT '{}',
  last_verified_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'reviewed', 'published', 'retired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider_class, version)
);

CREATE TABLE IF NOT EXISTS kfd_versions (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  attribute_class TEXT NOT NULL,
  tier TEXT NOT NULL,
  prior_band TEXT NOT NULL,
  rationale TEXT NOT NULL,
  source_refs TEXT[] NOT NULL DEFAULT '{}',
  reviewed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS threat_scenarios (
  id TEXT PRIMARY KEY,
  scenario_key TEXT NOT NULL UNIQUE,
  family TEXT NOT NULL,
  title TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'reviewed', 'published', 'retired')),
  current_version_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS threat_scenario_versions (
  id TEXT PRIMARY KEY,
  scenario_id TEXT NOT NULL REFERENCES threat_scenarios(id),
  version TEXT NOT NULL,
  definition_yaml TEXT NOT NULL,
  source_refs TEXT[] NOT NULL DEFAULT '{}',
  reviewed_at TIMESTAMPTZ NOT NULL,
  effective_from TIMESTAMPTZ NOT NULL,
  effective_to TIMESTAMPTZ,
  confidence DOUBLE PRECISION NOT NULL,
  reviewer_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scenario_id, version)
);

CREATE TABLE IF NOT EXISTS defensive_control_templates (
  id TEXT PRIMARY KEY,
  control_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  control_family TEXT NOT NULL,
  official_source_refs TEXT[] NOT NULL DEFAULT '{}',
  supported_scenario_keys TEXT[] NOT NULL DEFAULT '{}',
  verification_level_available TEXT NOT NULL CHECK (verification_level_available IN ('V0', 'V1', 'V2', 'V3')),
  reviewed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Workspace-scoped scenario, finding, recommendation, defence, posture, audit & deletion tables
CREATE TABLE IF NOT EXISTS scenario_assessments (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  scenario_key TEXT NOT NULL,
  scenario_version_id TEXT NOT NULL,
  family TEXT NOT NULL,
  applicability_state TEXT NOT NULL,
  assessment_bases TEXT[] NOT NULL DEFAULT '{}',
  provenance_class TEXT NOT NULL CHECK (provenance_class IN ('REAL', 'PLANTED', 'SYNTHETIC')),
  confidence DOUBLE PRECISION NOT NULL,
  severity_band TEXT NOT NULL,
  evidence_ids TEXT[] NOT NULL DEFAULT '{}',
  assumption_ids TEXT[] NOT NULL DEFAULT '{}',
  user_signal_ids TEXT[] NOT NULL DEFAULT '{}',
  control_keys TEXT[] NOT NULL DEFAULT '{}',
  coverage_notes TEXT NOT NULL,
  evaluated_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    cardinality(evidence_ids) > 0
    OR cardinality(assumption_ids) > 0
    OR cardinality(user_signal_ids) > 0
  )
);

CREATE INDEX IF NOT EXISTS idx_scenario_assessments_ws_created
  ON scenario_assessments (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS scenario_signals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  signal_type TEXT NOT NULL,
  incident_type TEXT NOT NULL,
  provider_class TEXT NOT NULL,
  basis TEXT NOT NULL CHECK (basis = 'USER_ATTESTED'),
  safe_summary TEXT NOT NULL CHECK (length(safe_summary) <= 500),
  occurred_at_approximate TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL,
  evidence_ids TEXT[] NOT NULL CHECK (cardinality(evidence_ids) > 0),
  retention_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scenario_signals_ws_created
  ON scenario_signals (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS findings (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  finding_type TEXT NOT NULL,
  account_id TEXT REFERENCES account_declarations(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  severity TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL,
  freshness DOUBLE PRECISION,
  resilience_class TEXT,
  break_tier TEXT,
  last_wall TEXT[],
  oracle_sensitive BOOLEAN,
  evidence_ids TEXT[] NOT NULL DEFAULT '{}',
  provenance_class TEXT NOT NULL CHECK (provenance_class IN ('REAL', 'PLANTED', 'SYNTHETIC')),
  basis_class TEXT NOT NULL CHECK (basis_class IN ('OBSERVED', 'CORRELATED', 'MODELLED', 'USER_ATTESTED', 'ASSUMED')),
  assumption_ids TEXT[] NOT NULL DEFAULT '{}',
  model_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    cardinality(evidence_ids) > 0
    OR (
      basis_class IN ('MODELLED', 'ASSUMED')
      AND cardinality(assumption_ids) > 0
      AND model_versions <> '{}'::jsonb
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_findings_ws_created
  ON findings (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS recommendations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  finding_id TEXT REFERENCES findings(id) ON DELETE SET NULL,
  action_template_id TEXT NOT NULL,
  title TEXT NOT NULL,
  why_now TEXT NOT NULL,
  affected_account_classes TEXT[] NOT NULL DEFAULT '{}',
  affected_route_count INTEGER NOT NULL DEFAULT 0,
  current_barrier TEXT NOT NULL,
  predicted_barrier TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL,
  effort_band TEXT NOT NULL CHECK (effort_band IN ('low', 'medium', 'high')),
  verification_level_available TEXT NOT NULL CHECK (verification_level_available IN ('V0', 'V1', 'V2', 'V3')),
  official_source_refs TEXT[] NOT NULL DEFAULT '{}',
  assumption_ids TEXT[] NOT NULL DEFAULT '{}',
  model_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recommendations_ws_created
  ON recommendations (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS defence_actions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  action_template_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('recommended', 'claimed', 'verified', 'invalidated', 'superseded')),
  verification_level TEXT NOT NULL CHECK (verification_level IN ('V0', 'V1', 'V2', 'V3')),
  claimed_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  stale_after_at TIMESTAMPTZ,
  evidence_ids TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_defence_actions_ws_status
  ON defence_actions (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_defence_actions_ws_created
  ON defence_actions (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS posture_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  event_type TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  summary TEXT NOT NULL,
  finding_ids TEXT[] NOT NULL DEFAULT '{}',
  evidence_ids TEXT[] NOT NULL DEFAULT '{}',
  model_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_posture_events_ws_created
  ON posture_events (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_audit_events_ws_created
  ON audit_events (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_deletion_ledger (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  request_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('initiated', 'completed')),
  requested_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  backup_expiry_note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_deletion_ledger_ws_created
  ON workspace_deletion_ledger (workspace_id, created_at DESC);

-- N3: Row-Level Security (RLS) on every user-owned table
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'sessions',
    'consent_records',
    'anchors',
    'anchor_verifications',
    'account_declarations',
    'dossier_baseline_profiles',
    'scan_runs',
    'connector_runs',
    'evidence_items',
    'claims',
    'entity_hypotheses',
    'graph_edges',
    'scenario_assessments',
    'scenario_signals',
    'findings',
    'recommendations',
    'defence_actions',
    'posture_events',
    'audit_events',
    'workspace_deletion_ledger'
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
