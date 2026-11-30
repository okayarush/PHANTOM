import type {
  ClaimRecord,
  HypothesisStatus,
  ProvenanceClass,
  ResolutionTier
} from "@phantom/domain";
import {
  resolveClaims,
  type ResolveClaimsInput,
  type SubjectAnchorInput,
  type SubjectContextInput,
  type WorkspaceRejectionRecord
} from "./resolver.js";

export interface CorrelateCrossSourceInput {
  workspaceId: string;
  subjectAnchors: SubjectAnchorInput[];
  subjectNames?: string[];
  subjectContexts?: SubjectContextInput[];
  claims: ClaimRecord[];
  rejectedFingerprints?: WorkspaceRejectionRecord[];
  sourceReliabilityByClass?: Record<string, number>;
  now?: string;
}

export interface CrossSourceCorrelationResult {
  workspaceId: string;
  correlatedTier: ResolutionTier;
  status: HypothesisStatus;
  confidence: number;
  weakestLink: string;
  weakestLinkExplanation: string;
  temporalConsistent: boolean;
  temporalNotes: string[];
  distinctSourceClasses: string[];
  positiveEvidence: string[];
  negativeEvidence: string[];
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  allowsHighSeverity: boolean;
  claimIds: string[];
}

function tierRank(tier: ResolutionTier): number {
  switch (tier) {
    case "T0":
      return 0;
    case "T1":
      return 1;
    case "T2":
      return 2;
    case "T3":
      return 3;
    case "T4":
      return 4;
  }
}

function taintProvenance(list: ProvenanceClass[]): ProvenanceClass {
  if (list.includes("SYNTHETIC")) return "SYNTHETIC";
  if (list.includes("PLANTED")) return "PLANTED";
  return "REAL";
}

function checkCrossSourceTemporalConsistency(claims: ClaimRecord[]): {
  consistent: boolean;
  notes: string[];
} {
  const notes: string[] = [];
  const birthYears = new Set<string>();
  const cities = new Set<string>();

  for (const claim of claims) {
    const by = claim.metadata.birthYear;
    if (typeof by === "number" || typeof by === "string") {
      birthYears.add(String(by).trim());
    }
    const city = claim.metadata.city;
    if (typeof city === "string" && city.trim().length > 0) {
      cities.add(city.normalize("NFKC").trim().toLowerCase());
    }
    if (claim.metadata.incompatibleDates === true) {
      notes.push(`Claim ${claim.id} carries incompatible date metadata.`);
    }
  }

  if (birthYears.size > 1) {
    notes.push(
      `Conflicting birthYear values across sources: ${Array.from(birthYears).sort().join(", ")}.`
    );
  }

  // Multiple cities are only a contradiction if explicitly flagged as mutually exclusive
  const hasExplicitCityConflict = claims.some(
    (c) => c.metadata.cityConflictConfirmed === true || c.metadata.contextConflict === true
  );
  if (hasExplicitCityConflict && cities.size > 1) {
    notes.push(
      `Conflicting location context across sources: ${Array.from(cities).sort().join(", ")}.`
    );
  }

  return {
    consistent: notes.length === 0,
    notes
  };
}

/**
 * Correlates multiple claims across independent sources with temporal consistency checks,
 * weakest-link confidence explanation, and explicit positive/negative evidence lists (§14.3–14.4).
 */
export function correlateCrossSourceClaims(
  input: CorrelateCrossSourceInput
): CrossSourceCorrelationResult {
  const resolveInput: ResolveClaimsInput = {
    workspaceId: input.workspaceId,
    subjectAnchors: input.subjectAnchors,
    subjectNames: input.subjectNames,
    subjectContexts: input.subjectContexts,
    claims: input.claims,
    rejectedFingerprints: input.rejectedFingerprints,
    now: input.now
  };

  const resolved = resolveClaims(resolveInput);
  const validClaims = input.claims.filter(
    (c) => c.workspaceId === input.workspaceId && c.evidenceIds.length > 0
  );

  const positiveEvidence = new Set<string>();
  const negativeEvidence = new Set<string>();
  const evidenceIds = new Set<string>();
  const sourceClasses = new Set<string>();
  const claimIds: string[] = [];

  for (const claim of validClaims) {
    claimIds.push(claim.id);
    for (const eid of claim.evidenceIds) {
      evidenceIds.add(eid);
    }
    const sc =
      typeof claim.metadata.sourceClass === "string" && claim.metadata.sourceClass.length > 0
        ? claim.metadata.sourceClass
        : claim.claimType;
    sourceClasses.add(sc);
  }

  for (const dec of resolved.decisions) {
    for (const pos of dec.positiveSignals) positiveEvidence.add(pos);
    for (const neg of dec.negativeSignals) negativeEvidence.add(neg);
  }

  const temporal = checkCrossSourceTemporalConsistency(validClaims);
  if (!temporal.consistent) {
    for (const note of temporal.notes) {
      negativeEvidence.add(`temporal_conflict:${note}`);
    }
  } else if (validClaims.length > 1) {
    positiveEvidence.add("cross_source_temporal_consistent");
  }

  if (sourceClasses.size >= 2) {
    positiveEvidence.add(`multi_source_corroboration:${sourceClasses.size}`);
  }

  // Determine best tier among non-rejected decisions, bounded by T2 without verified anchor
  const nonRejected = resolved.decisions.filter(
    (d) =>
      d.status !== "rejected_by_user" &&
      d.status !== "rejected_namesake" &&
      d.status !== "contradicted"
  );

  let correlatedTier: ResolutionTier = "T4";
  let status: HypothesisStatus = "rejected_namesake";

  if (!temporal.consistent || resolved.contradictedCount > 0) {
    correlatedTier = "T4";
    status = "contradicted";
  } else if (resolved.decisions.some((d) => d.status === "rejected_by_user")) {
    correlatedTier = "T4";
    status = "rejected_by_user";
  } else if (nonRejected.length > 0) {
    const sorted = [...nonRejected].sort(
      (a, b) => tierRank(a.tier) - tierRank(b.tier)
    );
    correlatedTier = sorted[0]?.tier ?? "T4";
    status = "candidate";

    // If multiple independent sources corroborate a T3 weak resemblance without contradicting,
    // promote to T2 (still strictly capped at T2 without verified anchor).
    const hasVerifiedAnchorMatch = nonRejected.some((d) => d.matchedAnchorId !== undefined);
    if (!hasVerifiedAnchorMatch && correlatedTier === "T3" && sourceClasses.size >= 2) {
      correlatedTier = "T2";
    }
    if (!hasVerifiedAnchorMatch && tierRank(correlatedTier) < tierRank("T2")) {
      correlatedTier = "T2";
    }
  }

  // Weakest-link confidence (§8.6 / §15.2)
  let weakestConfidence = 1.0;
  let weakestLink = "none";

  for (const dec of resolved.decisions) {
    if (dec.confidence < weakestConfidence) {
      weakestConfidence = dec.confidence;
      weakestLink = `claim:${dec.claimId}(${dec.tier})`;
    }
  }

  for (const sc of sourceClasses) {
    const rel = input.sourceReliabilityByClass?.[sc];
    if (rel !== undefined && rel < weakestConfidence) {
      weakestConfidence = rel;
      weakestLink = `source_reliability:${sc}`;
    }
  }

  if (!temporal.consistent) {
    weakestConfidence = Math.min(weakestConfidence, 0.1);
    weakestLink = "cross_source_temporal_contradiction";
  }

  if (resolved.decisions.length === 0) {
    weakestConfidence = 0;
    weakestLink = "no_evidenced_claims";
  }

  const allowsHighSeverity =
    (correlatedTier === "T0" || correlatedTier === "T1") &&
    status !== "contradicted" &&
    status !== "rejected_namesake" &&
    status !== "rejected_by_user" &&
    temporal.consistent;

  return {
    workspaceId: input.workspaceId,
    correlatedTier,
    status,
    confidence: Math.round(weakestConfidence * 10000) / 10000,
    weakestLink,
    weakestLinkExplanation: `Confidence capped at ${Math.round(weakestConfidence * 10000) / 10000} by weakest link (${weakestLink}).`,
    temporalConsistent: temporal.consistent,
    temporalNotes: temporal.notes,
    distinctSourceClasses: Array.from(sourceClasses).sort(),
    positiveEvidence: Array.from(positiveEvidence).sort(),
    negativeEvidence: Array.from(negativeEvidence).sort(),
    evidenceIds: Array.from(evidenceIds).sort(),
    provenanceClass: taintProvenance(validClaims.map((c) => c.provenanceClass)),
    allowsHighSeverity,
    claimIds: claimIds.sort()
  };
}
