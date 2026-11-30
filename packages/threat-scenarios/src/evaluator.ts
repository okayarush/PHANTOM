import crypto from "node:crypto";
import {
  ThreatFamilySchema,
  type AccountDeclarationRecord,
  type AdvisoryIntelligenceRecord,
  type AnchorRecord,
  type ApplicabilityState,
  type BasisClass,
  type ClaimRecord,
  type CoverageStatus,
  type DossierBaselineProfile,
  type FindingRecord,
  type IncidentType,
  type ProvenanceClass,
  type ScenarioAssessmentRecord,
  type ScenarioSignalRecord,
  type SeverityLevel,
  type ThreatFamily
} from "@phantom/domain";
import {
  isScenarioReviewStale,
  type ThreatScenarioDefinition
} from "./loader.js";
import {
  matchAdvisoriesToScenarios,
  type ScenarioAdvisoryMatch
} from "./advisory-matcher.js";

export interface ScenarioBasisBreakdown {
  observed: string[];
  correlated: string[];
  modelled: string[];
  userAttested: string[];
  assumed: string[];
}

export interface SignalClassification {
  observable: string[];
  inferable: string[];
  integrationDependent: string[];
}

export interface EvaluatedScenarioResult extends ScenarioAssessmentRecord {
  basisBreakdown: ScenarioBasisBreakdown;
  signalClassification: SignalClassification;
  incidentClassification: IncidentType;
  knownLimitations: string;
  officialSourceRefs: string[];
  noProbabilityDisclaimer: string;
  relevantAdvisories?: ScenarioAdvisoryMatch[];
  advisoryReviewRecommended?: boolean;
}

export interface FamilyCoverageSummary {
  family: ThreatFamily;
  coverageStatus: CoverageStatus;
  totalScenarios: number;
  assessedCount: number;
  suppressedStaleCount: number;
  unassessedCount: number;
  unsupportedCount: number;
  notes: string;
}

export interface ThreatScenarioEvaluationInput {
  workspaceId: string;
  evaluatedAt: string;
  scenarios: ThreatScenarioDefinition[];
  anchors: AnchorRecord[];
  declaredAccounts: AccountDeclarationRecord[];
  claims: ClaimRecord[];
  findings: FindingRecord[];
  incidentSignals: ScenarioSignalRecord[];
  dossierProfile: DossierBaselineProfile;
  advisories?: AdvisoryIntelligenceRecord[];
  assumptionIds?: string[];
  reviewedControlKeys?: Set<string>;
  maxReviewAgeDays?: number;
}

export interface ThreatScenarioEvaluationOutput {
  workspaceId: string;
  evaluatedAt: string;
  assessments: EvaluatedScenarioResult[];
  familyCoverage: FamilyCoverageSummary[];
  completenessStatement: string;
}

const NO_PROBABILITY_DISCLAIMER =
  "Ordinal applicability and confidence only; PHANTOM does not compute validated attack probabilities.";

const COMPLETENESS_STATEMENT =
  "PHANTOM covers a reviewed set of India-relevant threat scenarios; unassessed and unsupported families remain explicitly visible, and no universal protection claim is made.";

function deterministicAssessmentId(
  workspaceId: string,
  scenarioKey: string,
  version: string,
  evaluatedAt: string
): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${workspaceId}|${scenarioKey}|${version}|${evaluatedAt}`)
    .digest("hex")
    .slice(0, 24);
  return `sca_${hash}`;
}

function uniqueSorted(values: Iterable<string>): string[] {
  return Array.from(new Set(values)).sort();
}

function confidenceToNumber(band: ThreatScenarioDefinition["confidence"]): number {
  switch (band) {
    case "High":
      return 0.85;
    case "Medium":
      return 0.65;
    case "Low":
      return 0.35;
  }
}

function deriveProvenance(
  anchors: AnchorRecord[],
  claims: ClaimRecord[],
  findings: FindingRecord[],
  signals: ScenarioSignalRecord[]
): ProvenanceClass {
  const all: ProvenanceClass[] = [
    ...claims.map((c) => c.provenanceClass),
    ...findings.map((f) => f.provenanceClass)
  ];
  if (all.includes("SYNTHETIC")) return "SYNTHETIC";
  if (all.includes("PLANTED")) return "PLANTED";
  if (anchors.length > 0 || signals.length > 0) return "REAL";
  return "SYNTHETIC";
}

function buildSignalClassification(scenario: ThreatScenarioDefinition): SignalClassification {
  const observable = uniqueSorted(scenario.observable_signal_types);
  const inferable = uniqueSorted([
    ...scenario.correlated_signal_types,
    ...scenario.modelled_conditions.map((c) => c.condition_key),
    ...scenario.user_attested_signal_types
  ]);

  const integrationDependent: string[] = [];
  if (scenario.coverage_mode === "unsupported_by_product") {
    integrationDependent.push("unsupported_provider_or_operator_integration");
  }
  if (scenario.applicability_policy["never_claim_transaction_visibility_without_integration"]) {
    integrationDependent.push("live_bank_or_upi_transaction_feed");
  }
  if (scenario.applicability_policy["never_claim_sim_swap_without_operator_signal"]) {
    integrationDependent.push("telecom_operator_sim_change_feed");
  }
  if (scenario.applicability_policy["never_claim_device_scan_or_cleanup"]) {
    integrationDependent.push("endpoint_device_edr_telemetry");
  }
  if (scenario.applicability_policy["never_issue_biometric_deepfake_verdict"]) {
    integrationDependent.push("validated_media_authenticity_detector");
  }
  if (scenario.applicability_policy["never_store_aadhaar_or_biometric"]) {
    integrationDependent.push("authorised_uidai_verification_integration");
  }

  return {
    observable,
    inferable,
    integrationDependent: uniqueSorted(integrationDependent)
  };
}

function resolveIncidentClassification(
  scenario: ThreatScenarioDefinition,
  matchedSignals: ScenarioSignalRecord[]
): IncidentType {
  if (matchedSignals.length > 0) {
    const first = matchedSignals[0]!;
    if (
      scenario.applicability_policy["distinct_from_unauthorised_takeover"] === true &&
      first.incidentType === "AUTHORISED_UNDER_DECEPTION"
    ) {
      return "AUTHORISED_UNDER_DECEPTION";
    }
    return first.incidentType as IncidentType;
  }
  return "PREVENTIVE_ONLY";
}

function evaluateSingleScenario(
  scenario: ThreatScenarioDefinition,
  input: ThreatScenarioEvaluationInput,
  maxReviewAgeDays: number,
  advisoryMap: ReturnType<typeof matchAdvisoriesToScenarios>
): EvaluatedScenarioResult {
  const scenarioVersionId = `${scenario.scenario_key}@${scenario.version}`;
  const id = deterministicAssessmentId(
    input.workspaceId,
    scenario.scenario_key,
    scenario.version,
    input.evaluatedAt
  );
  const provenanceClass = deriveProvenance(
    input.anchors,
    input.claims,
    input.findings,
    input.incidentSignals
  );

  const controlKeys = input.reviewedControlKeys
    ? scenario.control_keys.filter((k) => input.reviewedControlKeys!.has(k))
    : [...scenario.control_keys];
  const resolvedControlKeys =
    controlKeys.length > 0 ? controlKeys : ["NO_REVIEWED_CONTROL_AVAILABLE"];
  const signalClassification = buildSignalClassification(scenario);

  // Gate 1: Unreviewed / draft / retired scenarios -> UNASSESSED (AT-084)
  if (scenario.status !== "reviewed" && scenario.status !== "published") {
    return {
      id,
      workspaceId: input.workspaceId,
      scenarioKey: scenario.scenario_key,
      scenarioVersionId,
      family: scenario.family,
      applicabilityState: "UNASSESSED",
      assessmentBases: ["ASSUMED"],
      provenanceClass,
      confidence: 0,
      severityBand: "Unassessed",
      evidenceIds: [],
      assumptionIds: [],
      userSignalIds: [],
      controlKeys: resolvedControlKeys,
      coverageNotes: `Scenario status is '${scenario.status}' (${scenario.coverage_mode}). ${scenario.known_limitations}`,
      evaluatedAt: input.evaluatedAt,
      basisBreakdown: {
        observed: [],
        correlated: [],
        modelled: [],
        userAttested: [],
        assumed: []
      },
      signalClassification,
      incidentClassification: "PREVENTIVE_ONLY",
      knownLimitations: scenario.known_limitations,
      officialSourceRefs: [...scenario.source_refs],
      noProbabilityDisclaimer: NO_PROBABILITY_DISCLAIMER
    };
  }

  // Gate 2: Stale review date (> maxReviewAgeDays) -> SUPPRESSED (AT-084)
  if (isScenarioReviewStale(scenario, input.evaluatedAt, maxReviewAgeDays)) {
    return {
      id,
      workspaceId: input.workspaceId,
      scenarioKey: scenario.scenario_key,
      scenarioVersionId,
      family: scenario.family,
      applicabilityState: "SUPPRESSED",
      assessmentBases: ["ASSUMED"],
      provenanceClass,
      confidence: 0,
      severityBand: "Unassessed",
      evidenceIds: [],
      assumptionIds: [],
      userSignalIds: [],
      controlKeys: resolvedControlKeys,
      coverageNotes: `Suppressed: scenario source review (${scenario.source_review_date}) exceeds ${maxReviewAgeDays} days.`,
      evaluatedAt: input.evaluatedAt,
      basisBreakdown: {
        observed: [],
        correlated: [],
        modelled: [],
        userAttested: [],
        assumed: []
      },
      signalClassification,
      incidentClassification: "PREVENTIVE_ONLY",
      knownLimitations: scenario.known_limitations,
      officialSourceRefs: [...scenario.source_refs],
      noProbabilityDisclaimer: NO_PROBABILITY_DISCLAIMER
    };
  }

  // Collect strictly separated evidence & signals by BasisClass (AT-080)
  const observedClaims = input.claims.filter(
    (c) =>
      c.basisClass === "OBSERVED" &&
      scenario.observable_signal_types.includes(c.claimType)
  );
  const correlatedClaims = input.claims.filter(
    (c) =>
      c.basisClass === "CORRELATED" &&
      scenario.correlated_signal_types.includes(c.claimType)
  );
  const modelledFindings = input.findings.filter(
    (f) =>
      f.basisClass === "MODELLED" ||
      f.findingType === "ALA_RESILIENCE" ||
      f.findingType === "RECOVERY_DEPENDENCY" ||
      f.findingType === "SOCIAL_ENGINEERING_SURFACE"
  );
  const matchedSignals = input.incidentSignals.filter((s) =>
    scenario.user_attested_signal_types.includes(s.signalType)
  );

  // Asset / declaration checks (USER_ATTESTED)
  const hasVerifiedMobile = input.anchors.some(
    (a) => a.anchorType === "phone" && a.status === "verified"
  );
  const hasPaymentAccount = input.declaredAccounts.some(
    (a) => a.providerClass === "payments_upi" || a.providerClass === "banking_access"
  );
  const hasMessagingAccount = input.declaredAccounts.some(
    (a) => a.providerClass === "messaging_app"
  );
  const mobileDependentAccounts = input.declaredAccounts.filter((a) =>
    a.dependencyTypes.includes("OTP") || a.dependencyTypes.includes("recovery-channel")
  );

  const observedRefs = uniqueSorted(observedClaims.map((c) => c.id));
  const correlatedRefs = uniqueSorted(correlatedClaims.map((c) => c.id));
  const modelledRefs = uniqueSorted(
    modelledFindings
      .filter((f) => {
        const hasWeakResilience =
          f.resilienceClass === "R0" || f.resilienceClass === "R1" || f.resilienceClass === "R2";
        const hasSimLastWall = (f.lastWall ?? []).some((w) => w.includes("mobile"));
        const wantsMobileConcentration = scenario.modelled_conditions.some((mc) =>
          mc.condition_key.includes("mobile") || mc.condition_key.includes("sim")
        );
        const wantsWeakRecovery = scenario.modelled_conditions.some(
          (mc) =>
            mc.condition_key.includes("recovery") ||
            mc.condition_key.includes("ala") ||
            mc.condition_key.includes("resilience")
        );

        if (wantsMobileConcentration && (f.findingType === "RECOVERY_DEPENDENCY" || hasSimLastWall)) {
          return true;
        }
        if (wantsWeakRecovery && hasWeakResilience) {
          return true;
        }
        if (scenario.family === "telecom_number_control") {
          return f.findingType === "RECOVERY_DEPENDENCY" || f.findingType === "ALA_RESILIENCE";
        }
        if (scenario.family === "digital_payment_manipulation") {
          return (
            f.findingType === "SOCIAL_ENGINEERING_SURFACE" ||
            (f.findingType === "ALA_RESILIENCE" && hasWeakResilience)
          );
        }
        return false;
      })
      .map((f) => f.id)
  );
  const userAttestedRefs = uniqueSorted([
    ...matchedSignals.map((s) => s.id),
    ...(hasVerifiedMobile && scenario.relevant_assets.includes("verified_mobile_anchor")
      ? ["verified_mobile_anchor"]
      : []),
    ...(hasPaymentAccount && scenario.relevant_assets.includes("declared_payment_account")
      ? ["declared_payment_account"]
      : []),
    ...(hasMessagingAccount && scenario.relevant_assets.includes("declared_messaging_account")
      ? ["declared_messaging_account"]
      : [])
  ]);

  const assumedRefs: string[] = [];
  if (
    scenario.relevant_attribute_classes.includes("telecom_metadata_class_assumed_known") &&
    input.dossierProfile.telecom_metadata_class_assumed_known
  ) {
    assumedRefs.push("dossier:telecom_metadata_class_assumed_known");
  }
  if (
    scenario.relevant_attribute_classes.includes("government_identifier_class_assumed_known") &&
    input.dossierProfile.government_identifier_class_assumed_known
  ) {
    assumedRefs.push("dossier:government_identifier_class_assumed_known");
  }
  if (
    scenario.relevant_attribute_classes.includes("name_and_name_variants_assumed_known") &&
    input.dossierProfile.name_and_name_variants_assumed_known
  ) {
    assumedRefs.push("dossier:name_and_name_variants_assumed_known");
  }

  const evidenceIds = uniqueSorted([
    ...observedClaims.flatMap((c) => c.evidenceIds),
    ...correlatedClaims.flatMap((c) => c.evidenceIds),
    ...matchedSignals.flatMap((s) => s.evidenceIds)
  ]);

  const basesPresent = new Set<BasisClass>();
  if (observedRefs.length > 0) basesPresent.add("OBSERVED");
  if (correlatedRefs.length > 0) basesPresent.add("CORRELATED");
  if (modelledRefs.length > 0) basesPresent.add("MODELLED");
  if (userAttestedRefs.length > 0) basesPresent.add("USER_ATTESTED");
  if (assumedRefs.length > 0) basesPresent.add("ASSUMED");

  // Deterministic applicability state rules (§16.9)
  let applicabilityState: ApplicabilityState = "NOT_EVIDENCED_IN_CHECKED_SOURCES";
  let severityBand: SeverityLevel | "Unassessed" = "Low";
  let coverageNotes =
    "Checked sources showed no matching exposure for this scenario (NOT_EVIDENCED_IN_CHECKED_SOURCES; does not imply no risk).";

  const hasUserReport = matchedSignals.length > 0;
  const hasObserved = observedRefs.length > 0;
  const hasModelledConcentration =
    scenario.modelled_conditions.some((mc) =>
      mc.condition_key.includes("multiple_critical_accounts_depend_on_mobile")
    ) &&
    hasVerifiedMobile &&
    mobileDependentAccounts.length >= 2;

  if (hasUserReport) {
    applicabilityState = "USER_REPORTED";
    severityBand = scenario.severity_default;
    coverageNotes =
      "User-attested incident signal recorded (USER_ATTESTED); PHANTOM has not independently verified provider or transaction state.";
  } else if (hasObserved && (hasPaymentAccount || correlatedRefs.length > 0 || modelledRefs.length > 0)) {
    applicabilityState = "INDICATED";
    severityBand = scenario.severity_default;
    coverageNotes =
      "Indicated by observed exposure claims combined with declared account context or correlated signals.";
  } else if (hasObserved || hasModelledConcentration || modelledRefs.length > 0) {
    applicabilityState = "ELEVATED_CONDITIONS";
    severityBand = scenario.severity_default;
    coverageNotes =
      "Elevated modelled conditions based on verified anchor dependencies or observed exposure.";
  } else if (basesPresent.size === 0) {
    basesPresent.add("ASSUMED");
  }

  const incidentClassification = resolveIncidentClassification(scenario, matchedSignals);
  if (
    scenario.scenario_key === "IN-PAY-002" &&
    incidentClassification === "AUTHORISED_UNDER_DECEPTION"
  ) {
    coverageNotes = `${coverageNotes} Explicitly classified as AUTHORISED_UNDER_DECEPTION (distinct from UNAUTHORISED_ACCESS / account takeover).`;
  }

  const advAnnotation = advisoryMap.get(scenario.scenario_key);

  return {
    id,
    workspaceId: input.workspaceId,
    scenarioKey: scenario.scenario_key,
    scenarioVersionId,
    family: scenario.family,
    applicabilityState,
    assessmentBases: Array.from(basesPresent).sort() as BasisClass[],
    provenanceClass,
    confidence:
      applicabilityState === "NOT_EVIDENCED_IN_CHECKED_SOURCES"
        ? 0.4
        : confidenceToNumber(scenario.confidence),
    severityBand,
    evidenceIds,
    assumptionIds: uniqueSorted(input.assumptionIds ?? []),
    userSignalIds: uniqueSorted(matchedSignals.map((s) => s.id)),
    controlKeys: resolvedControlKeys,
    coverageNotes,
    evaluatedAt: input.evaluatedAt,
    basisBreakdown: {
      observed: observedRefs,
      correlated: correlatedRefs,
      modelled: modelledRefs,
      userAttested: userAttestedRefs,
      assumed: uniqueSorted(assumedRefs)
    },
    signalClassification,
    incidentClassification,
    knownLimitations: scenario.known_limitations,
    officialSourceRefs: [...scenario.source_refs],
    noProbabilityDisclaimer: NO_PROBABILITY_DISCLAIMER,
    relevantAdvisories: advAnnotation?.relevantAdvisories ?? [],
    advisoryReviewRecommended: advAnnotation?.advisoryReviewRecommended ?? false
  };
}

function computeFamilyCoverage(
  scenarios: ThreatScenarioDefinition[],
  assessments: EvaluatedScenarioResult[]
): FamilyCoverageSummary[] {
  const families = ThreatFamilySchema.options;
  return families.map((family) => {
    const famScenarios = scenarios.filter((s) => s.family === family);
    const famAssessments = assessments.filter((a) => a.family === family);

    const suppressedStaleCount = famAssessments.filter(
      (a) => a.applicabilityState === "SUPPRESSED"
    ).length;
    const unassessedCount = famAssessments.filter(
      (a) => a.applicabilityState === "UNASSESSED"
    ).length;
    const unsupportedCount = famScenarios.filter(
      (s) => s.coverage_mode === "unsupported_by_product"
    ).length;
    const assessedCount = famAssessments.filter(
      (a) =>
        a.applicabilityState !== "SUPPRESSED" && a.applicabilityState !== "UNASSESSED"
    ).length;

    let coverageStatus: CoverageStatus = "UNASSESSED";
    let notes = "No scenarios assessed in this family.";

    if (famScenarios.length === 0) {
      coverageStatus = "UNASSESSED";
    } else if (suppressedStaleCount === famScenarios.length) {
      coverageStatus = "STALE_MODEL";
      notes = "All scenarios in this family exceeded the 180-day review window and were suppressed.";
    } else if (suppressedStaleCount > 0) {
      coverageStatus = "STALE_MODEL";
      notes = `${suppressedStaleCount} scenario(s) in this family are stale and suppressed.`;
    } else if (assessedCount === 0 && unsupportedCount > 0) {
      coverageStatus = "UNSUPPORTED_INTEGRATION";
      notes = "Requires external provider/operator integration not available in PHANTOM.";
    } else if (assessedCount === 0) {
      coverageStatus = "UNASSESSED";
      notes = "Scenarios in this family are draft/P1 and not yet modelled.";
    } else if (assessedCount < famScenarios.length) {
      coverageStatus = "PARTIALLY_ASSESSED";
      notes = `${assessedCount} of ${famScenarios.length} scenario(s) assessed; ${unassessedCount} unassessed/draft.`;
    } else {
      coverageStatus = "ASSESSED";
      notes = `All ${assessedCount} scenario(s) in this family were deterministically evaluated.`;
    }

    return {
      family,
      coverageStatus,
      totalScenarios: famScenarios.length,
      assessedCount,
      suppressedStaleCount,
      unassessedCount,
      unsupportedCount,
      notes
    };
  });
}

/**
 * Deterministic India Threat Scenario Library (ITSL) evaluator (§16.9, AT-080..AT-092).
 * Same inputs + same scenario versions always produce byte-identical output.
 */
export function evaluateThreatScenarios(
  input: ThreatScenarioEvaluationInput
): ThreatScenarioEvaluationOutput {
  const maxReviewAgeDays = input.maxReviewAgeDays ?? 180;
  const sortedScenarios = [...input.scenarios].sort((a, b) =>
    a.scenario_key.localeCompare(b.scenario_key)
  );
  const advisoryMap = matchAdvisoriesToScenarios(sortedScenarios, input.advisories ?? []);

  const assessments = sortedScenarios.map((scenario) =>
    evaluateSingleScenario(scenario, input, maxReviewAgeDays, advisoryMap)
  );

  const familyCoverage = computeFamilyCoverage(sortedScenarios, assessments);

  return {
    workspaceId: input.workspaceId,
    evaluatedAt: input.evaluatedAt,
    assessments,
    familyCoverage,
    completenessStatement: COMPLETENESS_STATEMENT
  };
}
