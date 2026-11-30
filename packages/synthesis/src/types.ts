import type {
  AdversaryTier,
  AnchorType,
  ApplicabilityState,
  BasisClass,
  ConfidenceBand,
  CriticalityClass,
  EffortBand,
  HypothesisStatus,
  InterventionOutcomeRecord,
  ProvenanceClass,
  ProviderClass,
  ResilienceClass,
  ResolutionTier,
  SeverityLevel,
  ThreatFamily,
  VerificationLevel
} from "@phantom/domain";
import type { HistoricalExposureSummary, StructuralWeaknessModel } from "@phantom/graph";
import type {
  PostureDriftReport,
  PredictiveCounterfactualResult,
  PreventiveActionPlan
} from "@phantom/recommendations";
import type { CrossSourceDiscovery } from "./cross-source-discovery.js";

export const SYNTHESIS_SCHEMA_VERSION = "2.0.0";

export type RelationshipConfidenceClass =
  | "confirmed"
  | "plausible"
  | "unsupported_hypothesis";

export type CrossExposureRelationshipKind =
  | "email_account_dependency"
  | "phone_identity_relationship"
  | "public_document_attribute"
  | "domain_public_infrastructure"
  | "username_verified_alias"
  | "historical_current_continuity"
  | "auth_recovery_weakness";

export interface CrossExposureRelationship {
  relationshipId: string;
  kind: CrossExposureRelationshipKind;
  confidenceClass: RelationshipConfidenceClass;
  confidence: number;
  basisClass: BasisClass;
  provenanceClass: ProvenanceClass;
  sourceNodeId: string;
  targetNodeId: string;
  summary: string;
  evidenceIds: string[];
  modelVersions: Record<string, string>;
  cannotBePromotedToVerifiedFact: boolean;
}

export type CoverageFindingState =
  | "no_findings"
  | "not_checked"
  | "unsupported"
  | "inconclusive"
  | "evidenced";

export interface RiskFactorContribution {
  factorKey: string;
  category:
    | "exposure_severity"
    | "evidence_reliability"
    | "attribution_confidence"
    | "source_freshness"
    | "cross_source_corroboration"
    | "authentication_equivalence"
    | "recovery_feasibility"
    | "threat_scenario_applicability"
    | "defensive_controls";
  level: string;
  weightNote: string;
  evidenceIds: string[];
}

export interface CompositeRiskBreakdown {
  exposureSeverity: SeverityLevel;
  exploitability: "High" | "Medium" | "Low" | "Unmodellable";
  defensiveResilience: ResilienceClass;
  confidence: number;
  confidenceBand: ConfidenceBand;
  deduplicatedClusterCount: number;
  rawSignalCount: number;
  corroborationBonusCapped: number;
  verifiedDefenceFraction: number;
  factors: RiskFactorContribution[];
  methodologyNote: string;
}

export interface SynthesisedThreatScenario {
  scenarioKey: string;
  family: ThreatFamily;
  applicabilityState: ApplicabilityState;
  assessmentBases: BasisClass[];
  provenanceClass: ProvenanceClass;
  whyRelevant: string;
  supportingEvidenceIds: string[];
  missingEvidence: string[];
  observableSignals: string[];
  inferableSignals: string[];
  integrationDependentSignals: string[];
  confidenceLevel: ConfidenceBand;
  confidence: number;
  defensiveControls: Array<{
    controlKey: string;
    title: string;
    category: string;
    officialSourceRefs: string[];
    verificationLevelAvailable: VerificationLevel;
  }>;
  whatSystemCannotEstablish: string;
}

export interface IntelligenceExplanation {
  subjectId: string;
  subjectKind: "assessment" | "relationship" | "scenario" | "weakness";
  whatObserved: string;
  supportingEvidenceIds: string[];
  whyItMatters: string;
  confidence: ConfidenceBand;
  whatRemainsUnknown: string;
  whatUserCanDo: string[];
  reasoningMode: "deterministic_template" | "llm_rewritten";
}

export interface ExposureSummaryItem {
  id: string;
  title: string;
  summary: string;
  severity: SeverityLevel;
  confidence: number;
  confidenceBand: ConfidenceBand;
  resolutionTier?: ResolutionTier;
  hypothesisStatus?: HypothesisStatus;
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
  evidenceIds: string[];
}

export interface AuthRecoveryWeaknessItem {
  accountId: string;
  accountLabel: string;
  providerClass: ProviderClass;
  criticalityClass: CriticalityClass;
  resilienceClass: ResilienceClass;
  breakTier?: AdversaryTier;
  oracleSensitive: boolean;
  lastWall: string[];
  severity: SeverityLevel;
  confidence: number;
  assumptionsUsed: string[];
  modelVersions: Record<string, string>;
}

export interface DefensiveGapItem {
  gapId: string;
  title: string;
  affectedAccountClasses: ProviderClass[];
  currentBarrier: string;
  recommendedControlKey: string;
  verificationLevelAvailable: VerificationLevel;
}

export interface PostureCounterfactualOutcome {
  scenarioKind:
    | "secure_exposed_account"
    | "strengthen_recovery_dependency"
    | "decouple_public_identifier";
  actionTemplateId: string;
  title: string;
  outcomeBasis: "MODELLED_OUTCOME";
  verifiedRealWorldChange: false;
  affectedAccountCount: number;
  affectedRouteCount: number;
  beforeWeakestResilience: ResilienceClass;
  afterWeakestResilience: ResilienceClass;
  summary: string;
  effortBand: EffortBand;
  officialSourceRefs: string[];
}

export interface EvidenceProvenanceRef {
  evidenceId: string;
  sourceClass: string;
  canonicalSourceUri: string;
  provenanceClass: ProvenanceClass;
  observedAt?: string;
  retrievedAt: string;
  safeExcerpt: string;
}

export interface IdentityCoverageSummary {
  verifiedAnchorsCount: number;
  anchorTypesCovered: AnchorType[];
  declaredAccountsCount: number;
  stateByAnchorType: Record<AnchorType, CoverageFindingState>;
  checkedConnectors: string[];
  uncheckedOrUnavailableSources: string[];
  unsupportedEcosystemIntegrations: string[];
}

export interface IntelligenceAssessmentReport {
  schemaVersion: typeof SYNTHESIS_SCHEMA_VERSION;
  assessmentId: string;
  workspaceId: string;
  generatedAt: string;
  identityCoverage: IdentityCoverageSummary;
  confirmedExposure: ExposureSummaryItem[];
  probableExposure: ExposureSummaryItem[];
  unresolvedHypotheses: ExposureSummaryItem[];
  crossExposureRelationships: CrossExposureRelationship[];
  authAndRecoveryWeaknesses: AuthRecoveryWeaknessItem[];
  compositeRisk: CompositeRiskBreakdown;
  relevantThreatScenarios: SynthesisedThreatScenario[];
  defensiveGaps: DefensiveGapItem[];
  prioritisedRecommendations: Array<{
    actionTemplateId: string;
    title: string;
    whyNow: string;
    affectedRouteCount: number;
    effortBand: EffortBand;
    verificationLevelAvailable: VerificationLevel;
    officialSourceRefs: string[];
  }>;
  postureCounterfactuals: PostureCounterfactualOutcome[];
  explanations: IntelligenceExplanation[];
  evidenceAndProvenanceIndex: EvidenceProvenanceRef[];
  exposureLifecycle?: HistoricalExposureSummary;
  crossSourceDiscoveries?: CrossSourceDiscovery[];
  structuralWeaknesses?: StructuralWeaknessModel;
  predictiveCounterfactuals?: PredictiveCounterfactualResult[];
  postureDrift?: PostureDriftReport;
  preventivePlan?: PreventiveActionPlan;
  interventionOutcomes?: InterventionOutcomeRecord[];
  coverageLimitations: {
    noFindingsCount: number;
    notCheckedCount: number;
    unsupportedCount: number;
    inconclusiveCount: number;
    disclaimer: string;
  };
  modelVersions: Record<string, string>;
}

export interface AssessmentComparison {
  baselineAssessmentId: string;
  currentAssessmentId: string;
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
