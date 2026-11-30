import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp
} from "drizzle-orm/pg-core";
import type {
  AdvisoryFreshnessStatus,
  AdversaryTier,
  AnchorStatus,
  AnchorType,
  ApplicabilityState,
  BasisClass,
  ConfidenceBand,
  ConnectorSafeErrorCode,
  ConnectorStatus,
  ConsentScope,
  CriticalityClass,
  DefenceStatus,
  DependencyType,
  DossierBaselineProfile,
  EdgeType,
  EffectivenessStatus,
  EffortBand,
  EvidenceStatus,
  ExposureLifecycleState,
  FindingType,
  HypothesisStatus,
  ModelStatus,
  PostureEventType,
  ProvenanceClass,
  ProviderClass,
  RedactionStatus,
  ResilienceClass,
  ResolutionTier,
  ScanMode,
  ScanStatus,
  SeverityLevel,
  TemporalPrecision,
  ThreatFamily,
  VerificationLevel
} from "@phantom/domain";

export const workspaces = pgTable("workspaces", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id").notNull().unique(),
  status: text("status").$type<"active" | "deleting" | "deleted">().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  userId: text("user_id").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  lastReauthAt: timestamp("last_reauth_at", { withTimezone: true, mode: "string" }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" })
});

export const consentRecords = pgTable("consent_records", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  scopeVersion: text("scope_version").notNull(),
  policyVersion: text("policy_version").notNull(),
  scopeJson: jsonb("scope_json").$type<ConsentScope>().notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true, mode: "string" }).notNull(),
  withdrawnAt: timestamp("withdrawn_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const anchors = pgTable("anchors", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  anchorType: text("anchor_type").$type<AnchorType>().notNull(),
  encryptedValue: text("encrypted_value").notNull(),
  lookupHmac: text("lookup_hmac").notNull(),
  displayLabel: text("display_label").notNull(),
  status: text("status").$type<AnchorStatus>().notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const anchorVerifications = pgTable("anchor_verifications", {
  id: text("id").primaryKey(),
  anchorId: text("anchor_id")
    .notNull()
    .references(() => anchors.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  method: text("method")
    .$type<"email_link" | "phone_otp" | "handle_challenge" | "domain_txt">()
    .notNull(),
  challengeHash: text("challenge_hash").notNull(),
  issuedAt: timestamp("issued_at", { withTimezone: true, mode: "string" }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true, mode: "string" }),
  consumedAt: timestamp("consumed_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const accountDeclarations = pgTable("account_declarations", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  providerClass: text("provider_class").$type<ProviderClass>().notNull(),
  label: text("label").notNull(),
  criticalityClass: text("criticality_class").$type<CriticalityClass>().notNull(),
  dependsOnAnchorId: text("depends_on_anchor_id").references(() => anchors.id, {
    onDelete: "set null"
  }),
  dependencyTypes: text("dependency_types").array().$type<DependencyType[]>().notNull(),
  declaredAt: timestamp("declared_at", { withTimezone: true, mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const dossierBaselineProfiles = pgTable("dossier_baseline_profiles", {
  workspaceId: text("workspace_id")
    .primaryKey()
    .references(() => workspaces.id),
  profileJson: jsonb("profile_json").$type<DossierBaselineProfile>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const scanRuns = pgTable("scan_runs", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  consentRecordId: text("consent_record_id")
    .notNull()
    .references(() => consentRecords.id),
  mode: text("mode").$type<ScanMode>().notNull(),
  status: text("status").$type<ScanStatus>().notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  anchorIds: text("anchor_ids").array().notNull(),
  connectorIds: text("connector_ids").array().notNull(),
  requestedAt: timestamp("requested_at", { withTimezone: true, mode: "string" }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const connectorRuns = pgTable("connector_runs", {
  id: text("id").primaryKey(),
  scanRunId: text("scan_run_id")
    .notNull()
    .references(() => scanRuns.id),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  connectorId: text("connector_id").notNull(),
  status: text("status").$type<"queued" | "running" | ConnectorStatus>().notNull(),
  resultCount: integer("result_count").notNull().default(0),
  safeErrorCode: text("safe_error_code").$type<ConnectorSafeErrorCode>(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const evidenceItems = pgTable("evidence_items", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  connectorRunId: text("connector_run_id").references(() => connectorRuns.id),
  connectorId: text("connector_id").notNull(),
  sourceClass: text("source_class").notNull(),
  canonicalSourceUri: text("canonical_source_uri").notNull(),
  contentHash: text("content_hash").notNull(),
  retrievedAt: timestamp("retrieved_at", { withTimezone: true, mode: "string" }).notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true, mode: "string" }),
  temporalPrecision: text("temporal_precision").$type<TemporalPrecision>().notNull(),
  provenanceClass: text("provenance_class").$type<ProvenanceClass>().notNull(),
  safeExcerpt: text("safe_excerpt").notNull(),
  redactionStatus: text("redaction_status").$type<RedactionStatus>().notNull(),
  status: text("status").$type<EvidenceStatus>().notNull(),
  structuredMetadata: jsonb("structured_metadata")
    .$type<Record<string, string | number | boolean | null>>()
    .notNull()
    .default({}),
  retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const claims = pgTable("claims", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  claimType: text("claim_type").notNull(),
  normalisedValueRef: text("normalised_value_ref").notNull(),
  displayValue: text("display_value").notNull(),
  evidenceIds: text("evidence_ids").array().notNull(),
  provenanceClass: text("provenance_class").$type<ProvenanceClass>().notNull(),
  basisClass: text("basis_class").$type<BasisClass>().notNull(),
  resolutionStatus: text("resolution_status")
    .$type<"unresolved" | "resolved" | "rejected">()
    .notNull(),
  metadata: jsonb("metadata")
    .$type<Record<string, string | number | boolean | null>>()
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const entityHypotheses = pgTable("entity_hypotheses", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  entityKind: text("entity_kind").notNull(),
  displayLabel: text("display_label").notNull(),
  resolutionTier: text("resolution_tier").$type<ResolutionTier>().notNull(),
  confidence: doublePrecision("confidence").notNull(),
  status: text("status").$type<HypothesisStatus>().notNull(),
  rejectionReason: text("rejection_reason"),
  evidenceIds: text("evidence_ids").array().notNull(),
  provenanceClass: text("provenance_class").$type<ProvenanceClass>().notNull(),
  basisClass: text("basis_class").$type<BasisClass>().notNull(),
  modelVersion: text("model_version").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const graphEdges = pgTable("graph_edges", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  fromNodeId: text("from_node_id").notNull(),
  toNodeId: text("to_node_id").notNull(),
  edgeType: text("edge_type").$type<EdgeType>().notNull(),
  validFrom: timestamp("valid_from", { withTimezone: true, mode: "string" }),
  validTo: timestamp("valid_to", { withTimezone: true, mode: "string" }),
  recordedAt: timestamp("recorded_at", { withTimezone: true, mode: "string" }).notNull(),
  supersededAt: timestamp("superseded_at", { withTimezone: true, mode: "string" }),
  temporalPrecision: text("temporal_precision").$type<TemporalPrecision>().notNull(),
  confidence: doublePrecision("confidence").notNull(),
  evidenceIds: text("evidence_ids").array().notNull(),
  provenanceClass: text("provenance_class").$type<ProvenanceClass>().notNull(),
  basisClass: text("basis_class").$type<BasisClass>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const rfmModels = pgTable("rfm_models", {
  id: text("id").primaryKey(),
  providerClass: text("provider_class").$type<ProviderClass>().notNull(),
  version: text("version").notNull(),
  modelYaml: text("model_yaml").notNull(),
  confidence: doublePrecision("confidence").notNull(),
  sourceRefs: text("source_refs").array().notNull(),
  lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true, mode: "string" }).notNull(),
  status: text("status").$type<ModelStatus>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const kfdVersions = pgTable("kfd_versions", {
  id: text("id").primaryKey(),
  version: text("version").notNull(),
  attributeClass: text("attribute_class").notNull(),
  tier: text("tier").notNull(),
  priorBand: text("prior_band").notNull(),
  rationale: text("rationale").notNull(),
  sourceRefs: text("source_refs").array().notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const threatScenarios = pgTable("threat_scenarios", {
  id: text("id").primaryKey(),
  scenarioKey: text("scenario_key").notNull().unique(),
  family: text("family").$type<ThreatFamily>().notNull(),
  title: text("title").notNull(),
  jurisdiction: text("jurisdiction").notNull(),
  status: text("status").$type<ModelStatus>().notNull(),
  currentVersionId: text("current_version_id"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const threatScenarioVersions = pgTable("threat_scenario_versions", {
  id: text("id").primaryKey(),
  scenarioId: text("scenario_id")
    .notNull()
    .references(() => threatScenarios.id),
  version: text("version").notNull(),
  definitionYaml: text("definition_yaml").notNull(),
  sourceRefs: text("source_refs").array().notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "string" }).notNull(),
  effectiveFrom: timestamp("effective_from", { withTimezone: true, mode: "string" }).notNull(),
  effectiveTo: timestamp("effective_to", { withTimezone: true, mode: "string" }),
  confidence: doublePrecision("confidence").notNull(),
  reviewerId: text("reviewer_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const defensiveControlTemplates = pgTable("defensive_control_templates", {
  id: text("id").primaryKey(),
  controlKey: text("control_key").notNull().unique(),
  title: text("title").notNull(),
  controlFamily: text("control_family").notNull(),
  officialSourceRefs: text("official_source_refs").array().notNull(),
  supportedScenarioKeys: text("supported_scenario_keys").array().notNull(),
  verificationLevelAvailable: text("verification_level_available")
    .$type<VerificationLevel>()
    .notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const scenarioAssessments = pgTable("scenario_assessments", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  scenarioKey: text("scenario_key").notNull(),
  scenarioVersionId: text("scenario_version_id").notNull(),
  family: text("family").$type<ThreatFamily>().notNull(),
  applicabilityState: text("applicability_state").$type<ApplicabilityState>().notNull(),
  assessmentBases: text("assessment_bases").array().$type<BasisClass[]>().notNull(),
  provenanceClass: text("provenance_class").$type<ProvenanceClass>().notNull(),
  confidence: doublePrecision("confidence").notNull(),
  severityBand: text("severity_band").$type<SeverityLevel | "Unassessed">().notNull(),
  evidenceIds: text("evidence_ids").array().notNull(),
  assumptionIds: text("assumption_ids").array().notNull(),
  userSignalIds: text("user_signal_ids").array().notNull(),
  controlKeys: text("control_keys").array().notNull(),
  coverageNotes: text("coverage_notes").notNull(),
  evaluatedAt: timestamp("evaluated_at", { withTimezone: true, mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const scenarioSignals = pgTable("scenario_signals", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  signalType: text("signal_type").notNull(),
  incidentType: text("incident_type").notNull(),
  providerClass: text("provider_class").$type<ProviderClass>().notNull(),
  basis: text("basis").$type<"USER_ATTESTED">().notNull(),
  safeSummary: text("safe_summary").notNull(),
  occurredAtApproximate: text("occurred_at_approximate").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true, mode: "string" }).notNull(),
  evidenceIds: text("evidence_ids").array().notNull(),
  retentionExpiresAt: timestamp("retention_expires_at", {
    withTimezone: true,
    mode: "string"
  }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const findings = pgTable("findings", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  findingType: text("finding_type").$type<FindingType>().notNull(),
  accountId: text("account_id").references(() => accountDeclarations.id, {
    onDelete: "set null"
  }),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  severity: text("severity").$type<SeverityLevel>().notNull(),
  confidence: doublePrecision("confidence").notNull(),
  freshness: doublePrecision("freshness"),
  resilienceClass: text("resilience_class").$type<ResilienceClass>(),
  breakTier: text("break_tier").$type<AdversaryTier>(),
  lastWall: text("last_wall").array(),
  oracleSensitive: boolean("oracle_sensitive"),
  evidenceIds: text("evidence_ids").array().notNull(),
  provenanceClass: text("provenance_class").$type<ProvenanceClass>().notNull(),
  basisClass: text("basis_class").$type<BasisClass>().notNull(),
  assumptionIds: text("assumption_ids").array().notNull(),
  modelVersions: jsonb("model_versions").$type<Record<string, string>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const recommendations = pgTable("recommendations", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  findingId: text("finding_id").references(() => findings.id, { onDelete: "set null" }),
  actionTemplateId: text("action_template_id").notNull(),
  title: text("title").notNull(),
  whyNow: text("why_now").notNull(),
  affectedAccountClasses: text("affected_account_classes")
    .array()
    .$type<ProviderClass[]>()
    .notNull(),
  affectedRouteCount: integer("affected_route_count").notNull().default(0),
  currentBarrier: text("current_barrier").notNull(),
  predictedBarrier: text("predicted_barrier").notNull(),
  confidence: doublePrecision("confidence").notNull(),
  effortBand: text("effort_band").$type<EffortBand>().notNull(),
  verificationLevelAvailable: text("verification_level_available")
    .$type<VerificationLevel>()
    .notNull(),
  officialSourceRefs: text("official_source_refs").array().notNull(),
  assumptionIds: text("assumption_ids").array().notNull(),
  modelVersions: jsonb("model_versions").$type<Record<string, string>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const defenceActions = pgTable("defence_actions", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  actionTemplateId: text("action_template_id").notNull(),
  status: text("status").$type<DefenceStatus>().notNull(),
  verificationLevel: text("verification_level").$type<VerificationLevel>().notNull(),
  claimedAt: timestamp("claimed_at", { withTimezone: true, mode: "string" }),
  verifiedAt: timestamp("verified_at", { withTimezone: true, mode: "string" }),
  staleAfterAt: timestamp("stale_after_at", { withTimezone: true, mode: "string" }),
  evidenceIds: text("evidence_ids").array().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const postureEvents = pgTable("posture_events", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  eventType: text("event_type").$type<PostureEventType>().notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "string" }).notNull(),
  summary: text("summary").notNull(),
  findingIds: text("finding_ids").array().notNull(),
  evidenceIds: text("evidence_ids").array().notNull(),
  modelVersions: jsonb("model_versions").$type<Record<string, string>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const auditEvents = pgTable("audit_events", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  objectType: text("object_type").notNull(),
  objectId: text("object_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  safeMetadata: jsonb("safe_metadata")
    .$type<Record<string, string | number | boolean | null>>()
    .notNull()
});

export const workspaceDeletionLedger = pgTable("workspace_deletion_ledger", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  requestId: text("request_id").notNull(),
  status: text("status").$type<"initiated" | "completed">().notNull(),
  requestedAt: timestamp("requested_at", { withTimezone: true, mode: "string" }).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  backupExpiryNote: text("backup_expiry_note").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const intelligenceAssessments = pgTable("intelligence_assessments", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  schemaVersion: text("schema_version").notNull(),
  generatedAt: timestamp("generated_at", { withTimezone: true, mode: "string" }).notNull(),
  exposureSeverity: text("exposure_severity").$type<SeverityLevel>().notNull(),
  defensiveResilience: text("defensive_resilience").$type<ResilienceClass>().notNull(),
  confidenceBand: text("confidence_band").$type<ConfidenceBand>().notNull(),
  verifiedDefenceFraction: doublePrecision("verified_defence_fraction").notNull(),
  reportJson: jsonb("report_json").$type<Record<string, unknown>>().notNull(),
  modelVersions: jsonb("model_versions").$type<Record<string, string>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const exposureLifecycleRecords = pgTable("exposure_lifecycle_records", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  claimFingerprint: text("claim_fingerprint").notNull(),
  claimType: text("claim_type").notNull(),
  normalisedValueRef: text("normalised_value_ref").notNull(),
  lifecycleState: text("lifecycle_state").$type<ExposureLifecycleState>().notNull(),
  firstObservedAt: timestamp("first_observed_at", { withTimezone: true, mode: "string" }).notNull(),
  lastObservedAt: timestamp("last_observed_at", { withTimezone: true, mode: "string" }).notNull(),
  firstScanId: text("first_scan_id"),
  lastScanId: text("last_scan_id"),
  observationCount: integer("observation_count").notNull().default(1),
  reappearanceCount: integer("reappearance_count").notNull().default(0),
  distinctSourceClasses: text("distinct_source_classes").array().notNull(),
  evidenceIds: text("evidence_ids").array().notNull(),
  provenanceClass: text("provenance_class").$type<ProvenanceClass>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const advisoryIntelligenceRecords = pgTable("advisory_intelligence_records", {
  id: text("id").primaryKey(),
  agency: text("agency").notNull(),
  advisoryId: text("advisory_id").notNull(),
  title: text("title").notNull(),
  sourceUri: text("source_uri").notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true, mode: "string" }).notNull(),
  threatFamilies: text("threat_families").array().$type<ThreatFamily[]>().notNull(),
  mappedScenarioKeys: text("mapped_scenario_keys").array().notNull(),
  mappedProviderClasses: text("mapped_provider_classes").array().$type<ProviderClass[]>().notNull(),
  summary: text("summary").notNull(),
  freshnessStatus: text("freshness_status").$type<AdvisoryFreshnessStatus>().notNull(),
  ingestedAt: timestamp("ingested_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const postureSnapshots = pgTable("posture_snapshots", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  assessmentId: text("assessment_id").references(() => intelligenceAssessments.id, {
    onDelete: "set null"
  }),
  capturedAt: timestamp("captured_at", { withTimezone: true, mode: "string" }).notNull(),
  weakestResilience: text("weakest_resilience").$type<ResilienceClass>().notNull(),
  accountResilienceJson: jsonb("account_resilience_json")
    .$type<Record<string, ResilienceClass>>()
    .notNull(),
  spofHubCount: integer("spof_hub_count").notNull().default(0),
  maxTransitiveBlastRadius: integer("max_transitive_blast_radius").notNull().default(0),
  activeExposureCount: integer("active_exposure_count").notNull().default(0),
  reappearedExposureCount: integer("reappeared_exposure_count").notNull().default(0),
  activeScenarioCount: integer("active_scenario_count").notNull().default(0),
  attestedDefenceFraction: doublePrecision("attested_defence_fraction").notNull().default(0),
  verifiedDefenceFraction: doublePrecision("verified_defence_fraction").notNull().default(0),
  staleDefenceCount: integer("stale_defence_count").notNull().default(0),
  modelVersions: jsonb("model_versions").$type<Record<string, string>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});

export const interventionOutcomes = pgTable("intervention_outcomes", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  defenceActionId: text("defence_action_id")
    .notNull()
    .references(() => defenceActions.id, { onDelete: "cascade" }),
  actionTemplateId: text("action_template_id").notNull(),
  baselineAssessmentId: text("baseline_assessment_id").references(
    () => intelligenceAssessments.id,
    { onDelete: "set null" }
  ),
  latestAssessmentId: text("latest_assessment_id").references(
    () => intelligenceAssessments.id,
    { onDelete: "set null" }
  ),
  predictedDeltaJson: jsonb("predicted_delta_json").$type<Record<string, unknown>>().notNull(),
  measuredDeltaJson: jsonb("measured_delta_json").$type<Record<string, unknown>>().notNull(),
  verificationLevel: text("verification_level").$type<VerificationLevel>().notNull(),
  effectivenessStatus: text("effectiveness_status").$type<EffectivenessStatus>().notNull(),
  durabilityChecksPassed: integer("durability_checks_passed").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  lastEvaluatedAt: timestamp("last_evaluated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow()
});
