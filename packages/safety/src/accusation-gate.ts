export const DEFAULT_CANDIDATE_LABEL = "profile resembling you; not verified" as const;
export const CONFIRMED_IMPERSONATION_LABEL = "confirmed impersonation" as const;

export interface AccusationGateInput {
  /** Condition 1: The subject's relevant anchor is verified. */
  relevantAnchorVerified: boolean;
  /** Condition 2: Candidate contains a sufficiently specific use of the subject's identity (not merely similar name/photo). */
  specificIdentityUse: boolean;
  /** Condition 3: Evidence of representation as the subject or an attempt to mislead others. */
  evidenceOfMisleadingRepresentation: boolean;
  /** Condition 4a: Number of independent evidence items supporting the finding. */
  independentEvidenceCount: number;
  /** Condition 4b: Whether at least one authoritative source supports the finding. */
  hasAuthoritativeSource: boolean;
  /** Condition 4c: Whether provenance of supporting evidence is documented. */
  provenanceDocumented: boolean;
  /** Condition 5: A human reviewer has checked the evidence and language. */
  humanReviewerChecked: boolean;
  /** Condition 6: The UI explains uncertainty and provides a correction route. */
  uiExplainsUncertaintyAndCorrectionRoute: boolean;
}

export interface AccusationGateDecision {
  canUseConfirmedLabel: boolean;
  label: typeof DEFAULT_CANDIDATE_LABEL | typeof CONFIRMED_IMPERSONATION_LABEL;
  unmetConditions: string[];
}

/**
 * §14.6 Impersonation accusation gate (N7).
 * Default wording is always "profile resembling you; not verified".
 * "confirmed impersonation" is permitted only when all 6 conditions are met.
 */
export function evaluateAccusationGate(input: AccusationGateInput): AccusationGateDecision {
  const unmetConditions: string[] = [];

  if (!input.relevantAnchorVerified) {
    unmetConditions.push("relevant_anchor_not_verified");
  }
  if (!input.specificIdentityUse) {
    unmetConditions.push("insufficiently_specific_identity_use");
  }
  if (!input.evidenceOfMisleadingRepresentation) {
    unmetConditions.push("no_evidence_of_misleading_representation");
  }
  const hasRequiredEvidence =
    (input.independentEvidenceCount >= 2 || input.hasAuthoritativeSource) &&
    input.provenanceDocumented;
  if (!hasRequiredEvidence) {
    unmetConditions.push("insufficient_independent_or_authoritative_evidence_with_provenance");
  }
  if (!input.humanReviewerChecked) {
    unmetConditions.push("human_reviewer_check_required");
  }
  if (!input.uiExplainsUncertaintyAndCorrectionRoute) {
    unmetConditions.push("ui_uncertainty_and_correction_route_required");
  }

  const canUseConfirmedLabel = unmetConditions.length === 0;
  return {
    canUseConfirmedLabel,
    label: canUseConfirmedLabel ? CONFIRMED_IMPERSONATION_LABEL : DEFAULT_CANDIDATE_LABEL,
    unmetConditions
  };
}
