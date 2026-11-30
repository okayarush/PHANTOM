import type { ControlTemplate } from "@phantom/controls";
import type { ConfidenceBand } from "@phantom/domain";
import type {
  ThreatScenarioDefinition,
  ThreatScenarioEvaluationOutput
} from "@phantom/threat-scenarios";
import type { SynthesisedThreatScenario } from "./types.js";

export interface SynthesiseThreatScenariosInput {
  evaluationOutput: ThreatScenarioEvaluationOutput;
  scenarios: ThreatScenarioDefinition[];
  controls: ControlTemplate[];
}

function toConfidenceBand(confidence: number): ConfidenceBand {
  if (confidence >= 0.75) return "High";
  if (confidence >= 0.5) return "Medium";
  return "Low";
}

function buildMissingEvidence(
  assessment: ThreatScenarioEvaluationOutput["assessments"][number],
  scenarioDef: ThreatScenarioDefinition | undefined
): string[] {
  const missing: string[] = [];

  if (assessment.basisBreakdown.observed.length === 0) {
    if (scenarioDef && scenarioDef.observable_signal_types.length > 0) {
      missing.push(
        `No observed exposure for: ${scenarioDef.observable_signal_types.join(", ")}`
      );
    } else {
      missing.push("No direct observable exposure signal in checked sources");
    }
  }

  if (assessment.basisBreakdown.userAttested.length === 0) {
    missing.push("No user-attested incident or asset confirmation recorded");
  }

  for (const integ of assessment.signalClassification.integrationDependent) {
    missing.push(`Requires external integration: ${integ}`);
  }

  return missing;
}

/**
 * Synthesises deterministic ITSL evaluation outputs into report-ready scenario summaries
 * with explicit signal classification, defensive controls, and non-establishment boundaries.
 */
export function synthesisedThreatScenariosList(
  input: SynthesiseThreatScenariosInput
): SynthesisedThreatScenario[] {
  const scenarioByKey = new Map<string, ThreatScenarioDefinition>();
  for (const s of input.scenarios) {
    scenarioByKey.set(s.scenario_key, s);
  }

  const controlByKey = new Map<string, ControlTemplate>();
  for (const c of input.controls) {
    controlByKey.set(c.control_key, c);
  }

  return input.evaluationOutput.assessments.map((assessment) => {
    const scenarioDef = scenarioByKey.get(assessment.scenarioKey);

    const defensiveControls = assessment.controlKeys
      .map((key) => controlByKey.get(key))
      .filter((c): c is ControlTemplate => c !== undefined)
      .map((c) => ({
        controlKey: c.control_key,
        title: c.title,
        category: c.category,
        officialSourceRefs: [...c.official_source_refs],
        verificationLevelAvailable: c.verification_level_available
      }));

    const whyRelevant = scenarioDef
      ? `${scenarioDef.summary} (${assessment.coverageNotes})`
      : assessment.coverageNotes;

    const whatSystemCannotEstablish =
      `PHANTOM cannot confirm active targeting, an ongoing attack, or compromise without direct authoritative evidence. ${assessment.knownLimitations}`;

    return {
      scenarioKey: assessment.scenarioKey,
      family: assessment.family,
      applicabilityState: assessment.applicabilityState,
      assessmentBases: [...assessment.assessmentBases],
      provenanceClass: assessment.provenanceClass,
      whyRelevant,
      supportingEvidenceIds: [...assessment.evidenceIds],
      missingEvidence: buildMissingEvidence(assessment, scenarioDef),
      observableSignals: [...assessment.signalClassification.observable],
      inferableSignals: [...assessment.signalClassification.inferable],
      integrationDependentSignals: [...assessment.signalClassification.integrationDependent],
      confidenceLevel: toConfidenceBand(assessment.confidence),
      confidence: assessment.confidence,
      defensiveControls,
      whatSystemCannotEstablish
    };
  });
}

export const synthesiseThreatScenarios = synthesisedThreatScenariosList;
