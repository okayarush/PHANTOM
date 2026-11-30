import type {
  BasisClass,
  IdentityMapCertainty,
  IdentityMapNodeKind,
  ProvenanceClass,
  ResilienceClass,
  VerificationLevel
} from "@/api/types";

export function describeResilience(level?: ResilienceClass | string): {
  label: string;
  summary: string;
  needsAttention: boolean;
} {
  switch (level) {
    case "R0":
      return {
        label: "Critical gap",
        summary: "No independent protection layer remains if this credential is exposed.",
        needsAttention: true
      };
    case "R1":
      return {
        label: "Single barrier",
        summary: "Only one shared protection layer stands between exposure and account access.",
        needsAttention: true
      };
    case "R2":
      return {
        label: "Partial protection",
        summary: "Some barriers exist, though a shared recovery channel still weakens resilience.",
        needsAttention: true
      };
    case "R3":
      return {
        label: "Layered protection",
        summary: "Strong independent barriers reduce the chance of single-point takeover.",
        needsAttention: false
      };
    case "R4":
      return {
        label: "Strong independent protection",
        summary: "Multiple independent verification barriers protect this service.",
        needsAttention: false
      };
    case "UNMODELLABLE":
    default:
      return {
        label: "Needs more details",
        summary: "PHANTOM does not have enough declared details to model protection layers.",
        needsAttention: false
      };
  }
}

export function describeVerification(level: VerificationLevel): {
  label: string;
  detail: string;
} {
  switch (level) {
    case "V0":
      return { label: "Not started", detail: "Recommended step, not yet acted on" };
    case "V1":
      return { label: "Marked complete by you", detail: "Self-reported — not independently verified" };
    case "V2":
      return { label: "Verified with supporting proof", detail: "You attached a non-sensitive proof summary" };
    case "V3":
      return { label: "Independently verified", detail: "Confirmed via authorised integration" };
  }
}

export function describeCertainty(c: IdentityMapCertainty): {
  label: string;
  detail: string;
} {
  switch (c) {
    case "confirmed":
      return { label: "Supported by evidence", detail: "Backed by direct evidence or your verified setup" };
    case "plausible":
      return { label: "Plausible connection", detail: "Strong correlation, worth reviewing" };
    case "uncertain":
      return { label: "Uncertain — needs your review", detail: "Could be a namesake or incomplete match" };
    case "contradicted":
      return { label: "Marked not you", detail: "Excluded based on your feedback" };
  }
}

export function describeProvenance(p: ProvenanceClass): {
  label: string;
  isDemo: boolean;
} {
  if (p === "REAL") {
    return { label: "Observed source", isDemo: false };
  }
  return { label: "Simulated demo data", isDemo: true };
}

export function describeBasis(b: BasisClass | string): string {
  switch (b) {
    case "OBSERVED":
      return "Observed in a checked source";
    case "USER_ATTESTED":
      return "Provided or confirmed by you";
    case "ASSUMED":
      return "Based on standard account assumptions";
    case "MODELLED":
      return "Modelled from your identity structure";
    default:
      return "Workspace record";
  }
}

export function describeEffort(effort: string): string {
  switch (effort) {
    case "low":
      return "Quick (~5 min)";
    case "medium":
      return "Moderate (~15 min)";
    case "high":
      return "Involved (~30+ min)";
    default:
      return "Moderate";
  }
}

export function describeScenarioState(state: string): {
  label: string;
  needsReview: boolean;
} {
  switch (state) {
    case "INDICATED":
      return { label: "Relevant to your findings", needsReview: true };
    case "PARTIALLY_INDICATED":
      return { label: "Partially relevant", needsReview: true };
    case "UNASSESSED":
      return { label: "Not yet assessed", needsReview: false };
    default:
      return { label: "Not seen in checked sources", needsReview: false };
  }
}

export function describeNodeKind(kind: IdentityMapNodeKind): string {
  switch (kind) {
    case "self":
      return "Your Identity";
    case "anchor":
      return "Verified Anchor";
    case "account":
      return "Declared Service";
    case "exposure":
      return "Discovered Exposure";
    case "hypothesis":
      return "Possible Match";
    case "source":
      return "Checked Source";
  }
}

export function describeTrajectory(trajectory: string): {
  label: string;
  tone: "improving" | "attention" | "neutral";
} {
  switch (trajectory) {
    case "improving":
      return { label: "Protection improving", tone: "improving" };
    case "deteriorating":
      return { label: "Needs defensive attention", tone: "attention" };
    case "stable":
      return { label: "Steady posture", tone: "neutral" };
    default:
      return { label: "Building scan history", tone: "neutral" };
  }
}
