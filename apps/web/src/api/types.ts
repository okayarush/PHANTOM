/**
 * Frontend view of the PHANTOM API contracts (read-only mirror).
 * Hand-maintained against apps/api routes + @phantom/synthesis types so that no backend code
 * is ever bundled. Fields the UI does not use are intentionally omitted.
 */

export type ProvenanceClass = "REAL" | "PLANTED" | "SYNTHETIC";
export type BasisClass = "OBSERVED" | "CORRELATED" | "MODELLED" | "USER_ATTESTED" | "ASSUMED" | string;
export type SeverityLevel = "Critical" | "High" | "Medium" | "Low-Medium" | "Low";
export type ResilienceClass = "R0" | "R1" | "R2" | "R3" | "R4" | "UNMODELLABLE";
export type ConfidenceBand = "High" | "Medium" | "Low" | string;
export type VerificationLevel = "V0" | "V1" | "V2" | "V3";
export type AnchorType = "email" | "phone" | "handle" | "domain";
export type ScanMode = "live" | "cached" | "synthetic";

export interface ApiErrorBody {
  error: { code: string; message: string; request_id: string };
}

export interface ConsentRecord {
  id: string;
  scopeVersion: string;
  policyVersion: string;
  scopeJson: { allowedAnchorIds: string[]; allowedConnectorIds: string[]; allowSyntheticDemo: boolean; allowHostedLlmReasoning?: boolean };
  acceptedAt: string;
}

export interface Anchor {
  id: string;
  anchor_type: AnchorType;
  display_label: string;
  status: "pending" | "verified" | "revoked";
  verified_at: string | null;
  created_at: string;
}

export interface DeclaredAccount {
  id: string;
  providerClass: string;
  label: string;
  criticalityClass: string;
  dependsOnAnchorId?: string;
  dependencyTypes: string[];
  declaredAt: string;
}

export interface ConnectorProfile {
  id: string;
  version: string;
  sourceClass: string;
  supportedAnchorTypes: AnchorType[];
}

export interface ConnectorRun {
  id: string;
  connectorId: string;
  status: string;
  resultCount?: number;
  errorCode?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface ScanRun {
  id: string;
  mode: ScanMode;
  status: string;
  anchorIds: string[];
  connectorIds: string[];
  requestedAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface ScanResponse {
  scan: ScanRun;
  deduplicated?: boolean;
  connector_runs: ConnectorRun[];
  coverage_note?: string;
}

export interface EvidenceItem {
  id: string;
  connectorId: string;
  sourceClass: string;
  canonicalSourceUri: string;
  retrievedAt: string;
  observedAt?: string;
  provenanceClass: ProvenanceClass;
  safeExcerpt: string;
  status: string;
}

export interface Hypothesis {
  id: string;
  entityKind: string;
  displayLabel: string;
  resolutionTier: string;
  confidence: number;
  status: string;
  rejectionReason?: string;
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
}

export interface GraphEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  edgeType: string;
  validFrom: string;
  validTo?: string;
  confidence: number;
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
  lineStyle: string;
  isHistorical: boolean;
}

export interface GraphResponse {
  nodes: {
    anchors: Array<{ id: string; type: AnchorType; display_label: string; status: string }>;
    accounts: DeclaredAccount[];
    hypotheses: Hypothesis[];
  };
  edges: GraphEdge[];
}

export interface Finding {
  id: string;
  findingType: string;
  accountId?: string;
  title: string;
  summary: string;
  severity: SeverityLevel;
  confidence: number;
  resilienceClass?: ResilienceClass;
  breakTier?: string;
  lastWall?: string[];
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
}

export interface Recommendation {
  id: string;
  actionTemplateId: string;
  title: string;
  whyNow: string;
  affectedAccountClasses: string[];
  affectedRouteCount: number;
  currentBarrier: string;
  predictedBarrier: string;
  confidence: number;
  effortBand: "low" | "medium" | "high";
  verificationLevelAvailable: VerificationLevel;
  officialSourceRefs: string[];
}

export interface DefenceAction {
  id: string;
  actionTemplateId: string;
  status: string;
  verificationLevel: VerificationLevel;
  evidenceIds: string[];
  updatedAt: string;
}

export interface PostureEvent {
  id: string;
  eventType: string;
  occurredAt: string;
  summary: string;
}

export interface PostureResponse {
  verified_count: number;
  total_actions: number;
  verified_fraction: number;
  actions: DefenceAction[];
  timeline: PostureEvent[];
  findings_count: number;
}

export interface PostureEvolution {
  computedAt: string;
  exposureDeltas: {
    totalScans: number;
    succeededScans: number;
    nonComparableScans: number;
    newFindingsCount: number;
    changedFindingsCount: number;
    disappearedAfterComparableScansCount: number;
    netComparableExposureDelta: number;
    absenceCaveat: string;
  };
  verifiedFractionTrend: {
    totalActions: number;
    v0RecommendedCount: number;
    v1SelfAttestedCount: number;
    v2EvidenceSupportedCount: number;
    v3IndependentlyVerifiedCount: number;
    attestedOrVerifiedFraction: number;
    independentlyVerifiedFraction: number;
  };
  staleDefenceAlerts: unknown[];
  resilienceLoweringChanges: unknown[];
}

export interface PostureDrift {
  trajectory: string;
  snapshotCount: number;
  driftSignals: Array<{ kind?: string; summary?: string; [k: string]: unknown }>;
  summary: string;
}

export interface ScenarioAssessment {
  id: string;
  scenarioKey: string;
  family: string;
  applicabilityState: string;
  assessmentBases: string[];
  provenanceClass: ProvenanceClass;
  confidence: number;
  severityBand: string;
  evidenceIds: string[];
  controlKeys: string[];
  coverageNotes: string;
  evaluatedAt: string;
  signalClassification: { observable: string[]; inferable: string[]; integrationDependent: string[] };
  incidentClassification?: string;
  knownLimitations?: string;
  officialSourceRefs: string[];
  noProbabilityDisclaimer?: string;
}

export interface ScenariosResponse {
  assessments: ScenarioAssessment[];
  total_catalogue_scenarios: number;
  family_counts: Record<string, number>;
  coverage_disclaimer: string;
}

export interface IncidentSignal {
  id: string;
  signalType: string;
  incidentType: string;
  providerClass?: string;
  basis: string;
  safeSummary: string;
  occurredAtApproximate?: string;
}

export interface LifecycleRecord {
  id: string;
  claimType: string;
  normalisedValueRef: string;
  lifecycleState: string;
  firstObservedAt: string;
  lastObservedAt: string;
  observationCount: number;
  reappearanceCount: number;
  distinctSourceClasses: string[];
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
}

export interface CrossExposureRelationship {
  relationshipId: string;
  kind: string;
  confidenceClass: "confirmed" | "plausible" | "unsupported_hypothesis";
  confidence: number;
  basisClass: BasisClass;
  provenanceClass: ProvenanceClass;
  sourceNodeId: string;
  targetNodeId: string;
  summary: string;
  evidenceIds: string[];
  cannotBePromotedToVerifiedFact: boolean;
}

export interface ExposureSummaryItem {
  id: string;
  title: string;
  summary: string;
  severity: SeverityLevel;
  confidence: number;
  confidenceBand: ConfidenceBand;
  resolutionTier?: string;
  hypothesisStatus?: string;
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
  evidenceIds: string[];
}

export interface RiskFactor {
  factorKey: string;
  category: string;
  level: string;
  weightNote: string;
  evidenceIds: string[];
}

export interface CompositeRisk {
  exposureSeverity: SeverityLevel;
  exploitability: "High" | "Medium" | "Low" | "Unmodellable";
  defensiveResilience: ResilienceClass;
  confidence: number;
  confidenceBand: ConfidenceBand;
  deduplicatedClusterCount: number;
  rawSignalCount: number;
  verifiedDefenceFraction: number;
  factors: RiskFactor[];
  methodologyNote: string;
}

export interface AccountWeakness {
  accountId: string;
  accountLabel: string;
  providerClass: string;
  criticalityClass: string;
  resilienceClass: ResilienceClass;
  breakTier?: string;
  oracleSensitive: boolean;
  lastWall: string[];
  severity: SeverityLevel;
  confidence: number;
  assumptionsUsed: string[];
}

export interface SpofHub {
  hubId: string;
  hubKind: string;
  displayLabel: string;
  directDependentCount: number;
  transitiveDependentCount: number;
  isSinglePointOfFailure: boolean;
  spofReason?: string;
}

export interface CorrelatedBarrier {
  accountId: string;
  accountLabel: string;
  nominalResilienceClass: ResilienceClass;
  effectiveResilienceClass: ResilienceClass;
  correlatedBarrierCollapse: boolean;
  sharedRootLabel: string;
  explanation: string;
}

export interface AccountDelta {
  accountId: string;
  accountLabel: string;
  beforeResilience: ResilienceClass;
  afterResilience: ResilienceClass;
  improved: boolean;
}

export interface CounterfactualResult {
  simulationId: string;
  controlKeys: string[];
  isBundle: boolean;
  title: string;
  outcomeBasis: "MODELLED_OUTCOME";
  verifiedRealWorldChange: false;
  beforeWeakestResilience: ResilienceClass;
  afterWeakestResilience: ResilienceClass;
  liftedAccountCount: number;
  spofChokePointsEliminated: number;
  correlatedCollapsesResolved: number;
  maxBlastRadiusBefore: number;
  maxBlastRadiusAfter: number;
  effortBand: string;
  verificationLevelAvailable: VerificationLevel;
  accountDeltas: AccountDelta[];
  summary: string;
}

export interface PlanItem {
  rank: number;
  stage: string;
  controlKeys: string[];
  isBundle: boolean;
  title: string;
  whyRankedHere: string;
  modelledCounterfactual: CounterfactualResult;
}

export interface Explanation {
  subjectId: string;
  subjectKind: "assessment" | "relationship" | "scenario" | "weakness";
  whatObserved: string;
  supportingEvidenceIds: string[];
  whyItMatters: string;
  confidence: ConfidenceBand;
  whatRemainsUnknown: string;
  whatUserCanDo: string[];
  reasoningMode: string;
}

export interface EvidenceRef {
  evidenceId: string;
  sourceClass: string;
  canonicalSourceUri: string;
  provenanceClass: ProvenanceClass;
  observedAt?: string;
  retrievedAt: string;
  safeExcerpt: string;
}

export interface InterventionOutcome {
  id?: string;
  defenceActionId?: string;
  verificationLevel?: VerificationLevel;
  [k: string]: unknown;
}

export interface Assessment {
  schemaVersion: string;
  assessmentId: string;
  generatedAt: string;
  identityCoverage: {
    verifiedAnchorsCount: number;
    declaredAccountsCount: number;
    checkedConnectors: string[];
    uncheckedOrUnavailableSources: string[];
    unsupportedEcosystemIntegrations: string[];
    stateByAnchorType: Record<string, string>;
  };
  confirmedExposure: ExposureSummaryItem[];
  probableExposure: ExposureSummaryItem[];
  unresolvedHypotheses: ExposureSummaryItem[];
  crossExposureRelationships: CrossExposureRelationship[];
  authAndRecoveryWeaknesses: AccountWeakness[];
  compositeRisk: CompositeRisk;
  relevantThreatScenarios: Array<{
    scenarioKey: string;
    family: string;
    applicabilityState: string;
    whyRelevant: string;
    missingEvidence: string[];
    whatSystemCannotEstablish: string;
    defensiveControls: Array<{ controlKey: string; title: string; officialSourceRefs: string[] }>;
  }>;
  defensiveGaps: Array<{ gapId: string; title: string; currentBarrier: string; recommendedControlKey: string }>;
  prioritisedRecommendations: Array<{
    actionTemplateId: string;
    title: string;
    whyNow: string;
    affectedRouteCount: number;
    effortBand: string;
    verificationLevelAvailable: VerificationLevel;
    officialSourceRefs: string[];
  }>;
  postureCounterfactuals: Array<{
    scenarioKind: string;
    actionTemplateId: string;
    title: string;
    outcomeBasis: "MODELLED_OUTCOME";
    verifiedRealWorldChange: false;
    beforeWeakestResilience: ResilienceClass;
    afterWeakestResilience: ResilienceClass;
    summary: string;
    effortBand: string;
  }>;
  explanations: Explanation[];
  evidenceAndProvenanceIndex: EvidenceRef[];
  exposureLifecycle?: {
    totalTrackedExposures: number;
    activeCount: number;
    dormantCount: number;
    disappearedCheckedCount: number;
    reappearedCount: number;
    longestPersistingDays: number;
    absenceCaveat: string;
    records: LifecycleRecord[];
  };
  crossSourceDiscoveries?: Array<{ id?: string; title?: string; summary?: string; [k: string]: unknown }>;
  structuralWeaknesses?: {
    hubs: SpofHub[];
    spofHubCount: number;
    maxTransitiveBlastRadius: number;
    correlatedBarriers: CorrelatedBarrier[];
    correlatedCollapseCount: number;
  };
  predictiveCounterfactuals?: CounterfactualResult[];
  preventivePlan?: {
    immediateHighLeverage: PlanItem[];
    structuralDecoupling: PlanItem[];
    hygieneAndReconfirmation: PlanItem[];
    methodologyNote: string;
  };
  coverageLimitations: {
    noFindingsCount: number;
    notCheckedCount: number;
    unsupportedCount: number;
    inconclusiveCount: number;
    disclaimer: string;
  };
  modelVersions: Record<string, string>;
}

export interface AssessmentHistoryItem {
  assessmentId: string;
  generatedAt: string;
  exposureSeverity: SeverityLevel;
  defensiveResilience: ResilienceClass;
  confidenceBand: ConfidenceBand;
  verifiedDefenceFraction: number;
}

export interface AssessmentComparison {
  baselineGeneratedAt: string;
  currentGeneratedAt: string;
  confirmedExposureDelta: number;
  probableExposureDelta: number;
  relationshipsDelta: number;
  weakestResilienceBefore: ResilienceClass;
  weakestResilienceAfter: ResilienceClass;
  verifiedDefenceFractionBefore: number;
  verifiedDefenceFractionAfter: number;
  newlyAddedScenarioKeys: string[];
  resolvedOrLoweredScenarioKeys: string[];
}

export interface AssumptionsResponse {
  basis: "ASSUMED";
  note: string;
  profile: Record<string, boolean>;
}

export interface ScheduleResponse {
  workspace_id: string;
  schedules: Array<{ connectorId: string; intervalSeconds?: number; nextRunAt?: string; [k: string]: unknown }>;
}

export type IdentityMapCertainty = "confirmed" | "plausible" | "uncertain" | "contradicted";
export type IdentityMapNodeKind = "self" | "anchor" | "account" | "exposure" | "hypothesis" | "source";

export interface IdentityMapNode {
  id: string;
  kind: IdentityMapNodeKind;
  subKind: string;
  label: string;
  subtitle: string;
  certainty: IdentityMapCertainty;
  status: string;
  provenanceClass: ProvenanceClass;
  basisClass: string;
  severity?: string;
  confidence?: number;
  resolutionTier?: string;
  resilienceClass?: string;
  isSpof?: boolean;
  whyItMatters: string;
  evidenceIds: string[];
  technicalMeta: Record<string, string | number | boolean | string[] | undefined>;
}

export interface IdentityMapRelationship {
  id: string;
  from: string;
  to: string;
  kind: string;
  label: string;
  certainty: IdentityMapCertainty;
  amplifiesRisk: boolean;
  whyItMatters: string;
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  basisClass: string;
  confidence: number;
}

export interface IdentityMapCluster {
  id: string;
  title: string;
  summary: string;
  whyCombinedMatters: string;
  nodeIds: string[];
  evidenceIds: string[];
  severity: string;
  provenanceClass: ProvenanceClass;
}

export interface IdentityMapResponse {
  generatedAt: string;
  nodes: IdentityMapNode[];
  relationships: IdentityMapRelationship[];
  convergenceClusters: IdentityMapCluster[];
  coverageSummary: {
    verifiedAnchorsCount: number;
    declaredAccountsCount: number;
    exposuresCount: number;
    candidateHypothesesCount: number;
    checkedSources: string[];
    uncheckedCount: number;
    unsupportedCount: number;
    weakestProvenance: ProvenanceClass;
    disclaimer: string;
  };
}

export interface CopilotContextRef {
  kind: "assessment" | "node" | "relationship" | "scenario" | "recommendation" | "correlation" | "evidence";
  id?: string;
  label?: string;
}

export interface VerifiedSourceRef {
  id: string;
  organisation: string;
  title: string;
  url: string;
  published: string;
  lastCheckedAt: string;
  keyNote: string;
}

export interface CorrelationBriefing {
  id: string;
  title: string;
  severity: string;
  confidence: "High" | "Medium" | "Low";
  provenanceClass: ProvenanceClass;
  stages: {
    individualExposures: Array<{
      id: string;
      label: string;
      source: string;
      provenanceClass: ProvenanceClass;
      evidenceIds: string[];
    }>;
    connectedInformation: string;
    combinedExposure: string;
    potentialConsequences: string[];
    defensiveActions: Array<{
      controlKey: string;
      title: string;
      effortBand: string;
    }>;
  };
  assumptions: string[];
  uncertaintyNote: string;
  relatedScenarioKeys: string[];
  evidenceIds: string[];
}

export interface IndiaScenarioBriefing {
  scenarioKey: string;
  title: string;
  illustrationKey: string;
  relevanceBand: "High Relevance" | "Medium Relevance" | "Monitoring";
  applicabilityState: string;
  provenanceClass: ProvenanceClass;
  whatItIs: string;
  whyItMatters: string;
  howPhantomConnectsIt: string;
  matchedSignals: string[];
  warningSigns: string[];
  potentialConsequences: string[];
  assumptions: string[];
  knownLimitations: string;
  defensiveControls: Array<{
    controlKey: string;
    title: string;
    stepsSummary: string;
    effortBand: string;
  }>;
  verifiedSources: VerifiedSourceRef[];
  evidenceIds: string[];
}

export interface CorrelationIntelligenceResponse {
  generatedAt: string;
  briefings: CorrelationBriefing[];
  indiaScenarios: IndiaScenarioBriefing[];
  sourceRegistryNote: string;
}

export interface CopilotAnswer {
  answer: string;
  mode: "deterministic" | "hosted_ai";
  interpretation: boolean;
  evidenceIds: string[];
  relatedNodeIds: string[];
  confidenceNote: string;
  limitations: string[];
  followUpQuestions: string[];
}

export interface WeaknessModel {
  workspaceId: string;
  computedAt: string;
  hubs: Array<{
    hubId: string;
    hubKind: "anchor" | "account";
    displayLabel: string;
    directDependentCount: number;
    transitiveDependentCount: number;
    transitiveAccountIds: string[];
    criticalClassesReached: string[];
    isSinglePointOfFailure: boolean;
    spofReason?: string;
  }>;
  spofHubCount: number;
  maxTransitiveBlastRadius: number;
  correlatedBarriers: Array<{
    accountId: string;
    accountLabel: string;
    providerClass: string;
    nominalResilienceClass: ResilienceClass;
    effectiveResilienceClass: ResilienceClass;
    correlatedBarrierCollapse: boolean;
    sharedRootHubId?: string;
    sharedRootLabel?: string;
    nominalBarrierCount: number;
    effectiveBarrierCount: number;
    explanation: string;
  }>;
  correlatedCollapseCount: number;
  oneExposureAwayCount: number;
}

export interface IndiaAdvisory {
  id: string;
  title: string;
  category: string;
  summary: string;
  officialUrl?: string;
  publishedAt?: string;
}

export interface ArtifactAnalysisResult {
  riskLevel?: string;
  summary: string;
  indicators?: string[];
  guidance?: string[];
}

export interface AwsIntegrationStatus {
  region: string;
  liveProbed: boolean;
  identity: {
    verified: boolean;
    accountMasked?: string;
    error?: string;
  };
  s3: {
    configured: boolean;
    bucket?: string;
    prefix: string;
    verified: boolean;
    error?: string;
  };
  cloudwatch: {
    configured: boolean;
    logGroup: string;
    logStream: string;
    verified: boolean;
    error?: string;
  };
  bedrock: {
    configured: boolean;
    modelId: string;
    verified: boolean;
  };
}

export interface ArchivedS3ReportSummary {
  key: string;
  bucket: string;
  sizeBytes: number;
  lastModified?: string;
  etag?: string;
  serverSideEncryption: string;
}

export interface RetrievedS3Report {
  key: string;
  bucket: string;
  etag?: string;
  lastModified?: string;
  serverSideEncryption?: string;
  payload: unknown;
}

export interface CloudWatchLogEntry {
  timestamp: string;
  eventType: string;
  data: unknown;
}
