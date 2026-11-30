import type { ConfidenceBand } from "@phantom/domain";
import {
  createLlmAdapterFromEnv,
  DefensiveReasoningService,
  validateDefensiveOutput,
  type DefensiveFactBundle
} from "@phantom/safety";
import type {
  AuthRecoveryWeaknessItem,
  CompositeRiskBreakdown,
  CrossExposureRelationship,
  DefensiveGapItem,
  IdentityCoverageSummary,
  IntelligenceExplanation,
  SynthesisedThreatScenario
} from "./types.js";

function toConfidenceBand(score: number): ConfidenceBand {
  if (score >= 0.75) return "High";
  if (score >= 0.45) return "Medium";
  return "Low";
}

function getReasoningService(provided?: DefensiveReasoningService): DefensiveReasoningService {
  return provided ?? new DefensiveReasoningService(createLlmAdapterFromEnv());
}

function ensureDefensiveText(text: string, safeFallback: string): string {
  const check = validateDefensiveOutput(text);
  return check.allowed ? text : safeFallback;
}

async function resolvePhrasing(
  bundle: DefensiveFactBundle,
  deterministicText: string,
  safeFallback: string,
  reasoningService?: DefensiveReasoningService
): Promise<{
  whatObserved: string;
  reasoningMode: "deterministic_template" | "llm_rewritten";
}> {
  const safeDeterministic = ensureDefensiveText(deterministicText, safeFallback);
  const service = getReasoningService(reasoningService);
  const result = await service.explain(bundle);

  if (result.mode === "llm_rewritten") {
    const check = validateDefensiveOutput(result.summary);
    if (check.allowed) {
      return {
        whatObserved: result.summary,
        reasoningMode: "llm_rewritten"
      };
    }
  }

  return {
    whatObserved: safeDeterministic,
    reasoningMode: "deterministic_template"
  };
}

/**
 * Builds a defensive, 6-question explanation for a cross-exposure relationship.
 */
export async function buildRelationshipExplanation(
  rel: CrossExposureRelationship,
  controls: readonly DefensiveGapItem[],
  reasoningService?: DefensiveReasoningService
): Promise<IntelligenceExplanation> {
  const recommendedControlTitles = controls.map((c) => c.title);
  const deterministicObserved = `${rel.summary} (kind: ${rel.kind}, classification: ${rel.confidenceClass}, basis: ${rel.basisClass}, provenance: ${rel.provenanceClass}).`;

  const { whatObserved, reasoningMode } = await resolvePhrasing(
    {
      title: `Relationship ${rel.relationshipId}`,
      summary: deterministicObserved,
      evidenceIds: rel.evidenceIds,
      safeExcerpts: [rel.summary],
      assumptions: rel.cannotBePromotedToVerifiedFact
        ? ["Unverified hypothesis; requires independent corroboration."]
        : [],
      modelVersions: rel.modelVersions,
      recommendedControlTitles
    },
    deterministicObserved,
    `Observed cross-exposure relationship (${rel.kind}) with ${rel.confidenceClass} confidence.`,
    reasoningService
  );

  const whyItMatters = ensureDefensiveText(
    `This ${rel.kind.replaceAll("_", " ")} link connects ${rel.sourceNodeId} and ${rel.targetNodeId}, which can affect account recovery or public correlation surface.`,
    "This relationship links observed identifiers or accounts and may affect recovery or exposure surface."
  );

  const whatRemainsUnknown = rel.cannotBePromotedToVerifiedFact
    ? "This relationship is not promoted to a verified fact; independent ownership or provider confirmation is missing."
    : "Provider-internal access controls and live account state are not directly observable from public or user-declared sources.";

  const whatUserCanDo =
    recommendedControlTitles.length > 0
      ? recommendedControlTitles
      : ["Review and decouple unnecessary public identifier links and strengthen recovery channels."];

  return {
    subjectId: rel.relationshipId,
    subjectKind: "relationship",
    whatObserved,
    supportingEvidenceIds: [...rel.evidenceIds],
    whyItMatters,
    confidence: toConfidenceBand(rel.confidence),
    whatRemainsUnknown,
    whatUserCanDo,
    reasoningMode
  };
}

/**
 * Builds a defensive, 6-question explanation for a threat scenario assessment.
 */
export async function buildScenarioExplanation(
  scenario: SynthesisedThreatScenario,
  reasoningService?: DefensiveReasoningService
): Promise<IntelligenceExplanation> {
  const recommendedControlTitles = scenario.defensiveControls.map((c) => c.title);
  const deterministicObserved = `Scenario ${scenario.scenarioKey} (${scenario.family}) is in state ${scenario.applicabilityState}. ${scenario.whyRelevant}`;

  const { whatObserved, reasoningMode } = await resolvePhrasing(
    {
      title: `Scenario ${scenario.scenarioKey}`,
      summary: deterministicObserved,
      evidenceIds: scenario.supportingEvidenceIds,
      safeExcerpts: [scenario.whyRelevant, ...scenario.observableSignals],
      assumptions: scenario.missingEvidence,
      modelVersions: { scenario_family: scenario.family },
      applicabilityState: scenario.applicabilityState,
      recommendedControlTitles
    },
    deterministicObserved,
    `Scenario ${scenario.scenarioKey} is evaluated as ${scenario.applicabilityState} based on defensive conditions.`,
    reasoningService
  );

  const signalNote =
    scenario.observableSignals.length > 0
      ? `Observable defensive conditions: ${scenario.observableSignals.join(", ")}.`
      : "Relevant defensive conditions apply to your declared account classes.";

  const whyItMatters = ensureDefensiveText(
    `${signalNote} This indicates defensive conditions to harden, not an observed compromise.`,
    "Defensive conditions indicate areas to harden; this does not represent an observed compromise."
  );

  const missingParts: string[] = [];
  if (scenario.missingEvidence.length > 0) {
    missingParts.push(`Missing evidence: ${scenario.missingEvidence.join("; ")}.`);
  }
  if (scenario.whatSystemCannotEstablish) {
    missingParts.push(scenario.whatSystemCannotEstablish);
  }
  const whatRemainsUnknown =
    missingParts.join(" ") ||
    "Live provider telemetry and unassessed external sources cannot be established.";

  const whatUserCanDo =
    recommendedControlTitles.length > 0
      ? recommendedControlTitles
      : ["Apply the mapped defensive controls and record verification evidence."];

  return {
    subjectId: scenario.scenarioKey,
    subjectKind: "scenario",
    whatObserved,
    supportingEvidenceIds: [...scenario.supportingEvidenceIds],
    whyItMatters,
    confidence: scenario.confidenceLevel,
    whatRemainsUnknown,
    whatUserCanDo,
    reasoningMode
  };
}

/**
 * Builds a defensive, 6-question explanation for an authentication/recovery weakness.
 */
export async function buildWeaknessExplanation(
  weakness: AuthRecoveryWeaknessItem,
  controls: readonly DefensiveGapItem[],
  reasoningService?: DefensiveReasoningService
): Promise<IntelligenceExplanation> {
  const matchingControls = controls
    .filter((c) => c.affectedAccountClasses.includes(weakness.providerClass))
    .map((c) => c.title);
  const fallbackControls =
    matchingControls.length > 0 ? matchingControls : controls.map((c) => c.title);

  const breakTierNote = weakness.breakTier ? `, modelled break tier ${weakness.breakTier}` : "";
  const deterministicObserved = `${weakness.accountLabel} (${weakness.providerClass}, ${weakness.criticalityClass}) has resilience class ${weakness.resilienceClass}${breakTierNote}.`;

  const { whatObserved, reasoningMode } = await resolvePhrasing(
    {
      title: `Account ${weakness.accountLabel}`,
      summary: deterministicObserved,
      evidenceIds: [],
      safeExcerpts: [deterministicObserved],
      assumptions: weakness.assumptionsUsed,
      modelVersions: weakness.modelVersions,
      resilienceClass: weakness.resilienceClass,
      recommendedControlTitles: fallbackControls
    },
    deterministicObserved,
    `Account ${weakness.accountLabel} is modelled at resilience class ${weakness.resilienceClass}.`,
    reasoningService
  );

  const lastWallNote =
    weakness.lastWall.length > 0
      ? `Current last-wall factors: ${weakness.lastWall.join(", ")}.`
      : "Recovery dependencies determine the account's resilience ceiling.";
  const oracleNote = weakness.oracleSensitive
    ? " Recovery flows may be sensitive to channel-possession assumptions."
    : "";

  const whyItMatters = ensureDefensiveText(
    `${lastWallNote}${oracleNote} Strengthening weak recovery factors improves account resilience.`,
    "Weak recovery dependencies lower account resilience and should be hardened."
  );

  const whatRemainsUnknown =
    weakness.assumptionsUsed.length > 0
      ? `Modelled under assumptions: ${weakness.assumptionsUsed.join("; ")}. Provider-internal anti-abuse and fraud controls are not directly observable.`
      : "Provider-internal anti-abuse and live session protections are not directly observable.";

  const whatUserCanDo =
    fallbackControls.length > 0
      ? fallbackControls
      : ["Upgrade recovery factors to phishing-resistant MFA or hardware/passkey authentication."];

  return {
    subjectId: weakness.accountId,
    subjectKind: "weakness",
    whatObserved,
    supportingEvidenceIds: [],
    whyItMatters,
    confidence: toConfidenceBand(weakness.confidence),
    whatRemainsUnknown,
    whatUserCanDo,
    reasoningMode
  };
}

export interface BuildAssessmentExplanationsInput {
  assessmentId: string;
  compositeRisk: CompositeRiskBreakdown;
  identityCoverage: IdentityCoverageSummary;
  relationships: readonly CrossExposureRelationship[];
  scenarios: readonly SynthesisedThreatScenario[];
  weaknesses: readonly AuthRecoveryWeaknessItem[];
  defensiveGaps: readonly DefensiveGapItem[];
  evidenceIds: readonly string[];
  reasoningService?: DefensiveReasoningService;
}

/**
 * Builds the full set of IntelligenceExplanation records for an assessment,
 * answering all 6 required questions for the assessment summary, relationships,
 * threat scenarios, and authentication/recovery weaknesses.
 */
export async function buildAssessmentExplanations(
  input: BuildAssessmentExplanationsInput
): Promise<IntelligenceExplanation[]> {
  const service = getReasoningService(input.reasoningService);
  const gapTitles = input.defensiveGaps.map((g) => g.title);

  const overallObserved = `Assessment ${input.assessmentId} evaluated ${input.identityCoverage.verifiedAnchorsCount} verified anchor(s) and ${input.identityCoverage.declaredAccountsCount} declared account(s): exposure severity ${input.compositeRisk.exposureSeverity}, defensive resilience ${input.compositeRisk.defensiveResilience}, ${input.compositeRisk.deduplicatedClusterCount} deduplicated exposure cluster(s).`;

  const { whatObserved: assessmentObserved, reasoningMode } = await resolvePhrasing(
    {
      title: `Assessment ${input.assessmentId}`,
      summary: overallObserved,
      evidenceIds: input.evidenceIds,
      safeExcerpts: [overallObserved],
      assumptions: input.identityCoverage.uncheckedOrUnavailableSources,
      modelVersions: { synthesis: "1.0.0" },
      resilienceClass: input.compositeRisk.defensiveResilience,
      recommendedControlTitles: gapTitles
    },
    overallObserved,
    `Assessment ${input.assessmentId} completed with exposure severity ${input.compositeRisk.exposureSeverity} and resilience ${input.compositeRisk.defensiveResilience}.`,
    service
  );

  const assessmentExplanation: IntelligenceExplanation = {
    subjectId: input.assessmentId,
    subjectKind: "assessment",
    whatObserved: assessmentObserved,
    supportingEvidenceIds: [...input.evidenceIds],
    whyItMatters: ensureDefensiveText(
      `Overall posture reflects ${input.compositeRisk.exposureSeverity} exposure severity and ${input.compositeRisk.defensiveResilience} defensive resilience (${Math.round(input.compositeRisk.verifiedDefenceFraction * 100)}% verified defences).`,
      "Overall posture summarises observed exposure and modelled recovery resilience."
    ),
    confidence: input.compositeRisk.confidenceBand,
    whatRemainsUnknown:
      input.identityCoverage.uncheckedOrUnavailableSources.length > 0
        ? `Unchecked or unavailable sources: ${input.identityCoverage.uncheckedOrUnavailableSources.join(", ")}. No observation does not prove absence of exposure.`
        : "No observation in checked sources does not prove absence of exposure.",
    whatUserCanDo:
      gapTitles.length > 0
        ? gapTitles
        : ["Verify defensive controls on critical accounts and review unconfirmed hypotheses."],
    reasoningMode
  };

  const [relationshipExplanations, scenarioExplanations, weaknessExplanations] =
    await Promise.all([
      Promise.all(
        input.relationships.map((rel) =>
          buildRelationshipExplanation(rel, input.defensiveGaps, service)
        )
      ),
      Promise.all(
        input.scenarios.map((scenario) => buildScenarioExplanation(scenario, service))
      ),
      Promise.all(
        input.weaknesses.map((weakness) =>
          buildWeaknessExplanation(weakness, input.defensiveGaps, service)
        )
      )
    ]);

  return [
    assessmentExplanation,
    ...relationshipExplanations,
    ...scenarioExplanations,
    ...weaknessExplanations
  ];
}
