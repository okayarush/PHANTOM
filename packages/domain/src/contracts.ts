import { z } from "zod";
import type {
  AdvisoryFreshnessStatus,
  AdversaryTier,
  AnchorStatus,
  AnchorType,
  ApplicabilityState,
  BasisClass,
  ConfidenceBand,
  ConnectorStatus,
  CriticalityClass,
  DefenceStatus,
  DependencyType,
  EdgeType,
  EffectivenessStatus,
  EffortBand,
  EvidenceStatus,
  ExposureLifecycleState,
  FindingType,
  HypothesisStatus,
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
} from "./enums.js";

// §12.2 Connector contract
export interface VerifiedAnchor {
  id: string;
  type: AnchorType;
  value: string; // Decrypted only for the duration of the connector call.
  verifiedAt: string;
}

export interface ConnectorContext {
  scanRunId: string;
  workspaceId: string;
  consentVersion: string;
  anchors: VerifiedAnchor[];
  mode: ScanMode;
  deadlineAt: string;
  requestId: string;
}

export interface ConnectorObservation {
  connectorId: string;
  sourceClass: string;
  sourceUri: string;
  observedAt?: string;
  temporalPrecision?: TemporalPrecision;
  retrievedAt: string;
  contentType?: string;
  safeToFetchAgain: boolean;
  rawText?: string; // Volatile memory only; never log, queue, stage or persist before redaction.
  sanitisedObjectRef?: string;
  metadata: Record<string, string | number | boolean | null>;
  provenanceClass: ProvenanceClass;
}

export type ConnectorSafeErrorCode =
  | "RATE_LIMITED"
  | "SOURCE_UNAVAILABLE"
  | "AUTH_CONFIGURATION"
  | "POLICY_BLOCKED"
  | "UNSUPPORTED_ANCHOR"
  | "PARSE_FAILED"
  | "TIMEOUT"
  | "INTERNAL_ERROR";

export interface ConnectorResult {
  status: ConnectorStatus;
  observations: ConnectorObservation[];
  resultCount: number;
  retryAfterSeconds?: number;
  safeErrorCode?: ConnectorSafeErrorCode;
}

export interface Connector {
  id: string;
  version: string;
  minIntervalSeconds: number;
  supportedAnchorTypes: AnchorType[];
  run(context: ConnectorContext): Promise<ConnectorResult>;
}

// Sanitised output emitted by isolated connector worker (rawText stripped)
export interface SanitisedObservation {
  connectorId: string;
  sourceClass: string;
  canonicalSourceUri: string;
  observedAt?: string;
  temporalPrecision: TemporalPrecision;
  retrievedAt: string;
  safeExcerpt: string;
  contentHash: string;
  redactionStatus: RedactionStatus;
  redactionApplied: boolean;
  redactionRuleVersion: string;
  redactionCountBucket: "0" | "1-5" | "6+";
  metadata: Record<string, string | number | boolean | null>;
  provenanceClass: ProvenanceClass;
}

export interface SanitisedConnectorResult {
  status: ConnectorStatus;
  observations: SanitisedObservation[];
  rejectedCount: number;
  resultCount: number;
  retryAfterSeconds?: number;
  safeErrorCode?: ConnectorSafeErrorCode;
}

// Queue contract (InMemory / Postgres / SQS-compatible)
export interface ScanConnectorJob {
  jobId: string;
  scanRunId: string;
  workspaceId: string;
  connectorId: string;
  consentVersion: string;
  mode: ScanMode;
  anchorIds: string[];
  attempt: number;
  idempotencyKey: string;
  enqueuedAt: string;
}

export interface JobQueue {
  enqueue(job: ScanConnectorJob): Promise<void>;
  dequeue?(maxMessages?: number): Promise<ScanConnectorJob[]>;
  ack?(jobId: string): Promise<void>;
  nack?(jobId: string, safeErrorCode?: string, maxAttempts?: number): Promise<void>;
}

// §16.5 Dossier Baseline Profile (boolean attribute-class toggles only; zero personal values)
export const DossierBaselineProfileSchema = z
  .object({
    name_and_name_variants_assumed_known: z.boolean().default(true),
    father_name_class_assumed_known: z.boolean().default(true),
    age_band_class_assumed_known: z.boolean().default(true),
    gender_class_assumed_known: z.boolean().default(true),
    current_or_previous_address_class_assumed_known: z.boolean().default(true),
    alternate_contact_class_assumed_known: z.boolean().default(true),
    telecom_metadata_class_assumed_known: z.boolean().default(true),
    government_identifier_class_assumed_known: z.boolean().default(true),
    payment_attribute_class_assumed_known: z.boolean().default(false)
  })
  .strict();

export type DossierBaselineProfile = z.infer<typeof DossierBaselineProfileSchema>;

export const DEFAULT_DOSSIER_BASELINE_PROFILE: DossierBaselineProfile = {
  name_and_name_variants_assumed_known: true,
  father_name_class_assumed_known: true,
  age_band_class_assumed_known: true,
  gender_class_assumed_known: true,
  current_or_previous_address_class_assumed_known: true,
  alternate_contact_class_assumed_known: true,
  telecom_metadata_class_assumed_known: true,
  government_identifier_class_assumed_known: true,
  payment_attribute_class_assumed_known: false
};

// Core Domain Records (§10.2)
export interface WorkspaceRecord {
  id: string;
  ownerUserId: string;
  status: "active" | "deleting" | "deleted";
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  workspaceId: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  lastReauthAt: string;
  expiresAt: string;
  revokedAt?: string;
}

export interface ConsentScope {
  allowedAnchorIds: string[];
  allowedConnectorIds: string[];
  allowSyntheticDemo: boolean;
  allowHostedLlmReasoning?: boolean;
}

export interface ConsentRecord {
  id: string;
  workspaceId: string;
  scopeVersion: string;
  policyVersion: string;
  scopeJson: ConsentScope;
  acceptedAt: string;
  withdrawnAt?: string;
}

export interface AnchorRecord {
  id: string;
  workspaceId: string;
  anchorType: AnchorType;
  encryptedValue: string;
  lookupHmac: string;
  displayLabel: string;
  status: AnchorStatus;
  verifiedAt?: string;
  createdAt: string;
}

export interface AnchorVerificationRecord {
  id: string;
  anchorId: string;
  workspaceId: string;
  method: "email_link" | "phone_otp" | "handle_challenge" | "domain_txt";
  challengeHash: string;
  issuedAt: string;
  expiresAt: string;
  verifiedAt?: string;
  consumedAt?: string;
}

export interface AccountDeclarationRecord {
  id: string;
  workspaceId: string;
  providerClass: ProviderClass;
  label: string;
  criticalityClass: CriticalityClass;
  dependsOnAnchorId?: string;
  dependencyTypes: DependencyType[];
  declaredAt: string;
}

export interface ScanRunRecord {
  id: string;
  workspaceId: string;
  consentRecordId: string;
  mode: ScanMode;
  status: ScanStatus;
  idempotencyKey: string;
  anchorIds: string[];
  connectorIds: string[];
  requestedAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface ConnectorRunRecord {
  id: string;
  scanRunId: string;
  workspaceId: string;
  connectorId: string;
  status: "queued" | "running" | ConnectorStatus;
  resultCount: number;
  safeErrorCode?: ConnectorSafeErrorCode;
  startedAt?: string;
  completedAt?: string;
}

export interface EvidenceItemRecord {
  id: string;
  workspaceId: string;
  connectorRunId?: string;
  connectorId: string;
  sourceClass: string;
  canonicalSourceUri: string;
  contentHash: string;
  retrievedAt: string;
  observedAt?: string;
  temporalPrecision: TemporalPrecision;
  provenanceClass: ProvenanceClass;
  safeExcerpt: string;
  redactionStatus: RedactionStatus;
  status: EvidenceStatus;
  structuredMetadata?: Record<string, string | number | boolean | null>;
  retentionExpiresAt?: string;
  createdAt: string;
}

export interface ClaimRecord {
  id: string;
  workspaceId: string;
  claimType: string;
  normalisedValueRef: string;
  displayValue: string;
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
  resolutionStatus: "unresolved" | "resolved" | "rejected";
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface EntityHypothesisRecord {
  id: string;
  workspaceId: string;
  entityKind: string;
  displayLabel: string;
  resolutionTier: ResolutionTier;
  confidence: number;
  status: HypothesisStatus;
  rejectionReason?: string;
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
  modelVersion: string;
  createdAt: string;
}

export interface GraphEdgeRecord {
  id: string;
  workspaceId: string;
  fromNodeId: string;
  toNodeId: string;
  edgeType: EdgeType;
  validFrom?: string;
  validTo?: string;
  recordedAt: string;
  supersededAt?: string;
  temporalPrecision: TemporalPrecision;
  confidence: number;
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
}

export interface FindingRecord {
  id: string;
  workspaceId: string;
  findingType: FindingType;
  accountId?: string;
  title: string;
  summary: string;
  severity: SeverityLevel;
  confidence: number;
  freshness: number | null;
  resilienceClass?: ResilienceClass;
  breakTier?: AdversaryTier;
  lastWall?: string[];
  oracleSensitive?: boolean;
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
  assumptionIds: string[];
  modelVersions: Record<string, string>;
  createdAt: string;
}

export interface ScenarioAssessmentRecord {
  id: string;
  workspaceId: string;
  scenarioKey: string;
  scenarioVersionId: string;
  family: ThreatFamily;
  applicabilityState: ApplicabilityState;
  assessmentBases: BasisClass[];
  provenanceClass: ProvenanceClass;
  confidence: number;
  severityBand: SeverityLevel | "Unassessed";
  evidenceIds: string[];
  assumptionIds: string[];
  userSignalIds: string[];
  controlKeys: string[];
  coverageNotes: string;
  evaluatedAt: string;
}

export interface ScenarioSignalRecord {
  id: string;
  workspaceId: string;
  signalType: string;
  incidentType: string;
  providerClass: ProviderClass;
  basis: "USER_ATTESTED";
  safeSummary: string;
  occurredAtApproximate: string;
  recordedAt: string;
  evidenceIds: string[];
  retentionExpiresAt: string;
}

export interface RecommendationRecord {
  id: string;
  workspaceId: string;
  findingId?: string;
  actionTemplateId: string;
  title: string;
  whyNow: string;
  affectedAccountClasses: ProviderClass[];
  affectedRouteCount: number;
  currentBarrier: string;
  predictedBarrier: string;
  confidence: number;
  effortBand: EffortBand;
  verificationLevelAvailable: VerificationLevel;
  officialSourceRefs: string[];
  assumptionIds: string[];
  modelVersions: Record<string, string>;
  createdAt: string;
}

export interface DefenceActionRecord {
  id: string;
  workspaceId: string;
  actionTemplateId: string;
  status: DefenceStatus;
  verificationLevel: VerificationLevel;
  claimedAt?: string;
  verifiedAt?: string;
  staleAfterAt?: string;
  evidenceIds: string[];
  updatedAt: string;
}

export interface PostureEventRecord {
  id: string;
  workspaceId: string;
  eventType: PostureEventType;
  occurredAt: string;
  summary: string;
  findingIds: string[];
  evidenceIds: string[];
  modelVersions: Record<string, string>;
}

export interface AuditEventRecord {
  id: string;
  workspaceId: string;
  actorId: string;
  action: string;
  objectType: string;
  objectId: string;
  createdAt: string;
  safeMetadata: Record<string, string | number | boolean | null>;
}

export interface DeletionReceipt {
  workspaceId: string;
  requestId: string;
  status: "initiated" | "completed";
  requestedAt: string;
  completedAt?: string;
  backupExpiryNote: string;
}

// Phase I & J Persisted Records
export interface PersistedIntelligenceAssessmentRecord {
  id: string;
  workspaceId: string;
  schemaVersion: string;
  generatedAt: string;
  exposureSeverity: SeverityLevel;
  defensiveResilience: ResilienceClass;
  confidenceBand: ConfidenceBand;
  verifiedDefenceFraction: number;
  reportJson: Record<string, unknown>;
  modelVersions: Record<string, string>;
  createdAt: string;
}

export interface ExposureLifecycleRecord {
  id: string;
  workspaceId: string;
  claimFingerprint: string;
  claimType: string;
  normalisedValueRef: string;
  lifecycleState: ExposureLifecycleState;
  firstObservedAt: string;
  lastObservedAt: string;
  firstScanId?: string;
  lastScanId?: string;
  observationCount: number;
  reappearanceCount: number;
  distinctSourceClasses: string[];
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  updatedAt: string;
}

export interface AdvisoryIntelligenceRecord {
  id: string;
  agency: string;
  advisoryId: string;
  title: string;
  sourceUri: string;
  publishedAt: string;
  threatFamilies: ThreatFamily[];
  mappedScenarioKeys: string[];
  mappedProviderClasses: ProviderClass[];
  summary: string;
  freshnessStatus: AdvisoryFreshnessStatus;
  ingestedAt: string;
}

export interface PostureSnapshotRecord {
  id: string;
  workspaceId: string;
  assessmentId?: string;
  capturedAt: string;
  weakestResilience: ResilienceClass;
  accountResilienceJson: Record<string, ResilienceClass>;
  spofHubCount: number;
  maxTransitiveBlastRadius: number;
  activeExposureCount: number;
  reappearedExposureCount: number;
  activeScenarioCount: number;
  attestedDefenceFraction: number;
  verifiedDefenceFraction: number;
  staleDefenceCount: number;
  modelVersions: Record<string, string>;
  createdAt: string;
}

export interface InterventionOutcomeRecord {
  id: string;
  workspaceId: string;
  defenceActionId: string;
  actionTemplateId: string;
  baselineAssessmentId?: string;
  latestAssessmentId?: string;
  predictedDeltaJson: Record<string, unknown>;
  measuredDeltaJson: Record<string, unknown>;
  verificationLevel: VerificationLevel;
  effectivenessStatus: EffectivenessStatus;
  durabilityChecksPassed: number;
  createdAt: string;
  lastEvaluatedAt: string;
}
