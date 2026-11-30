import { z } from "zod";

export const ProvenanceClassSchema = z.enum(["REAL", "PLANTED", "SYNTHETIC"]);
export type ProvenanceClass = z.infer<typeof ProvenanceClassSchema>;

export const BasisClassSchema = z.enum([
  "OBSERVED",
  "CORRELATED",
  "MODELLED",
  "USER_ATTESTED",
  "ASSUMED"
]);
export type BasisClass = z.infer<typeof BasisClassSchema>;

export const ScanModeSchema = z.enum(["live", "cached", "synthetic"]);
export type ScanMode = z.infer<typeof ScanModeSchema>;

export const ScanStatusSchema = z.enum([
  "created",
  "queued",
  "running",
  "succeeded",
  "partial",
  "failed",
  "cancelled"
]);
export type ScanStatus = z.infer<typeof ScanStatusSchema>;

export const ConnectorStatusSchema = z.enum([
  "complete",
  "partial",
  "no_observation",
  "blocked",
  "failed"
]);
export type ConnectorStatus = z.infer<typeof ConnectorStatusSchema>;

export const EvidenceStatusSchema = z.enum([
  "received",
  "sanitising",
  "accepted",
  "rejected",
  "retained",
  "expired"
]);
export type EvidenceStatus = z.infer<typeof EvidenceStatusSchema>;

export const RedactionStatusSchema = z.enum([
  "clean",
  "redacted",
  "rejected"
]);
export type RedactionStatus = z.infer<typeof RedactionStatusSchema>;

export const DefenceStatusSchema = z.enum([
  "recommended",
  "claimed",
  "verified",
  "invalidated",
  "superseded"
]);
export type DefenceStatus = z.infer<typeof DefenceStatusSchema>;

// N2 / N3: Explicitly excludes aadhaar, pan, card, etc.
export const AnchorTypeSchema = z.enum(["email", "phone", "handle", "domain"]);
export type AnchorType = z.infer<typeof AnchorTypeSchema>;

export const AnchorStatusSchema = z.enum(["pending", "verified", "revoked"]);
export type AnchorStatus = z.infer<typeof AnchorStatusSchema>;

export const ResolutionTierSchema = z.enum(["T0", "T1", "T2", "T3", "T4"]);
export type ResolutionTier = z.infer<typeof ResolutionTierSchema>;

export const HypothesisStatusSchema = z.enum([
  "candidate",
  "confirmed_by_user",
  "rejected_by_user",
  "rejected_namesake",
  "contradicted"
]);
export type HypothesisStatus = z.infer<typeof HypothesisStatusSchema>;

export const AdversaryTierSchema = z.enum(["K0", "K1", "K2", "K3"]);
export type AdversaryTier = z.infer<typeof AdversaryTierSchema>;

export const ResilienceClassSchema = z.enum([
  "R0",
  "R1",
  "R2",
  "R3",
  "R4",
  "UNMODELLABLE"
]);
export type ResilienceClass = z.infer<typeof ResilienceClassSchema>;

export const FactorTypeSchema = z.enum([
  "knowledge",
  "possession",
  "inherence",
  "policy"
]);
export type FactorType = z.infer<typeof FactorTypeSchema>;

export const ConditionStateSchema = z.enum([
  "met",
  "plausibly_met",
  "unmet",
  "unknown"
]);
export type ConditionState = z.infer<typeof ConditionStateSchema>;

export const CriticalityClassSchema = z.enum([
  "primary_email_hub",
  "telecom_number",
  "payments",
  "messaging",
  "social",
  "commerce"
]);
export type CriticalityClass = z.infer<typeof CriticalityClassSchema>;

export const ProviderClassSchema = z.enum([
  "primary_email",
  "telecom_mobile",
  "payments_upi",
  "banking_access",
  "messaging_app",
  "social_professional",
  "cloud_appstore",
  "ecommerce_account"
]);
export type ProviderClass = z.infer<typeof ProviderClassSchema>;

export const DependencyTypeSchema = z.enum([
  "OTP",
  "device-binding",
  "recovery-channel",
  "messaging-identity",
  "notification-channel"
]);
export type DependencyType = z.infer<typeof DependencyTypeSchema>;

export const SeverityLevelSchema = z.enum([
  "Critical",
  "High",
  "Medium",
  "Low-Medium",
  "Low"
]);
export type SeverityLevel = z.infer<typeof SeverityLevelSchema>;

export const VerificationLevelSchema = z.enum(["V0", "V1", "V2", "V3"]);
export type VerificationLevel = z.infer<typeof VerificationLevelSchema>;

export const EffortBandSchema = z.enum(["low", "medium", "high"]);
export type EffortBand = z.infer<typeof EffortBandSchema>;

export const ApplicabilityStateSchema = z.enum([
  "INDICATED",
  "ELEVATED_CONDITIONS",
  "NOT_EVIDENCED_IN_CHECKED_SOURCES",
  "UNASSESSED",
  "USER_REPORTED",
  "SUPPRESSED"
]);
export type ApplicabilityState = z.infer<typeof ApplicabilityStateSchema>;

export const CoverageStatusSchema = z.enum([
  "ASSESSED",
  "PARTIALLY_ASSESSED",
  "UNASSESSED",
  "UNSUPPORTED_INTEGRATION",
  "STALE_MODEL"
]);
export type CoverageStatus = z.infer<typeof CoverageStatusSchema>;

export const IncidentTypeSchema = z.enum([
  "UNAUTHORISED_ACCESS",
  "AUTHORISED_UNDER_DECEPTION",
  "IDENTITY_MISUSE_CONCERN",
  "DEVICE_COMPROMISE_CONCERN",
  "IMPERSONATION_CONCERN",
  "PREVENTIVE_ONLY"
]);
export type IncidentType = z.infer<typeof IncidentTypeSchema>;

export const FindingTypeSchema = z.enum([
  "PUBLIC_EXPOSURE",
  "BREACH_MEMBERSHIP",
  "DOMAIN_SIGNAL",
  "RECOVERY_DEPENDENCY",
  "ALA_RESILIENCE",
  "COVERAGE_GAP",
  "THREAT_SCENARIO",
  "USER_REPORTED_SIGNAL",
  "SOCIAL_ENGINEERING_SURFACE"
]);
export type FindingType = z.infer<typeof FindingTypeSchema>;

export const EdgeTypeSchema = z.enum([
  "OWNED_ANCHOR",
  "MENTIONS_ANCHOR",
  "PUBLISHED_ON",
  "ASSOCIATED_WITH",
  "RECOVERY_DEPENDENCY",
  "OBSERVED_ALIAS_SIGNAL",
  "POSSIBLE_IMPERSONATION",
  "CONTRADICTS"
]);
export type EdgeType = z.infer<typeof EdgeTypeSchema>;

export const TemporalPrecisionSchema = z.enum(["exact", "window", "unknown"]);
export type TemporalPrecision = z.infer<typeof TemporalPrecisionSchema>;

export const ControlCategorySchema = z.enum([
  "preventive",
  "detective",
  "responsive",
  "recovery"
]);
export type ControlCategory = z.infer<typeof ControlCategorySchema>;

export const ThreatFamilySchema = z.enum([
  "telecom_number_control",
  "digital_payment_manipulation",
  "identity_kyc_misuse",
  "social_engineering_coercion",
  "device_app_compromise",
  "messaging_social_identity",
  "public_data_reputation",
  "employment_marketplace_relationship",
  "business_professional_identity"
]);
export type ThreatFamily = z.infer<typeof ThreatFamilySchema>;

export const ModelStatusSchema = z.enum([
  "draft",
  "reviewed",
  "published",
  "retired"
]);
export type ModelStatus = z.infer<typeof ModelStatusSchema>;

export const ConfidenceBandSchema = z.enum(["High", "Medium", "Low"]);
export type ConfidenceBand = z.infer<typeof ConfidenceBandSchema>;

export const PostureEventTypeSchema = z.enum([
  "scan_completed",
  "finding_new",
  "finding_changed",
  "finding_disappeared_after_comparable_scans",
  "defence_claimed",
  "defence_verification_upgraded",
  "defence_stale",
  "rfm_model_updated",
  "assumption_profile_changed",
  "incident_signal_recorded"
]);
export type PostureEventType = z.infer<typeof PostureEventTypeSchema>;

export const ExposureLifecycleStateSchema = z.enum([
  "active",
  "dormant",
  "disappeared_checked",
  "reappeared"
]);
export type ExposureLifecycleState = z.infer<typeof ExposureLifecycleStateSchema>;

export const AdvisoryFreshnessStatusSchema = z.enum(["current", "aging", "stale"]);
export type AdvisoryFreshnessStatus = z.infer<typeof AdvisoryFreshnessStatusSchema>;

export const PostureTrajectorySchema = z.enum([
  "improving",
  "stable",
  "watch",
  "deteriorating",
  "insufficient_history"
]);
export type PostureTrajectory = z.infer<typeof PostureTrajectorySchema>;

export const DriftSignalKindSchema = z.enum([
  "resilience_regression",
  "exposure_velocity_spike",
  "choke_point_concentration_increase",
  "defence_verification_decay",
  "advisory_or_model_downgrade",
  "unmitigated_critical_persistence"
]);
export type DriftSignalKind = z.infer<typeof DriftSignalKindSchema>;

export const EffectivenessStatusSchema = z.enum([
  "pending_reassessment",
  "effective_verified",
  "effective_self_attested_only",
  "partially_effective",
  "no_measurable_change",
  "regressed_or_invalidated"
]);
export type EffectivenessStatus = z.infer<typeof EffectivenessStatusSchema>;

export const CrossSourceDiscoveryKindSchema = z.enum([
  "breach_meets_active_recovery",
  "public_doc_meets_mobile_hub",
  "dev_metadata_meets_domain_posture",
  "archive_continuity_exposure",
  "canary_or_alias_propagation"
]);
export type CrossSourceDiscoveryKind = z.infer<typeof CrossSourceDiscoveryKindSchema>;
