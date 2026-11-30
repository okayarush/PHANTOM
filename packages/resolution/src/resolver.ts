import type {
  AnchorStatus,
  AnchorType,
  BasisClass,
  ClaimRecord,
  EntityHypothesisRecord,
  HypothesisStatus,
  ProvenanceClass,
  ResolutionTier
} from "@phantom/domain";
import { compareHandles, normaliseEmailAlias } from "./aliases.js";
import { compareIndianNames, normaliseIndianName } from "./indian-names.js";

export const RESOLVER_MODEL_VERSION = "phantom-resolver-v2.1.0";

export interface SubjectAnchorInput {
  id: string;
  type: AnchorType;
  value: string;
  status: AnchorStatus;
}

export interface SubjectContextInput {
  kind: "organisation" | "school" | "employer" | "city";
  value: string;
}

export interface WorkspaceRejectionRecord {
  workspaceId: string;
  claimFingerprint: string;
  reason?: string;
}

export interface ResolveClaimsInput {
  workspaceId: string;
  subjectAnchors: SubjectAnchorInput[];
  subjectNames?: string[];
  subjectContexts?: SubjectContextInput[];
  claims: ClaimRecord[];
  rejectedFingerprints?: WorkspaceRejectionRecord[];
  now?: string;
}

export interface ClaimResolutionDecision {
  claimId: string;
  claimFingerprint: string;
  tier: ResolutionTier;
  confidence: number;
  status: HypothesisStatus;
  allowsHighSeverity: boolean;
  rejectionReason?: string;
  matchedAnchorId?: string;
  positiveSignals: string[];
  negativeSignals: string[];
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
  modelVersion: string;
}

export interface ResolveClaimsOutput {
  workspaceId: string;
  modelVersion: string;
  decisions: ClaimResolutionDecision[];
  hypotheses: EntityHypothesisRecord[];
  rejectedNamesakeCount: number;
  contradictedCount: number;
  skippedWithoutEvidenceCount: number;
}

/**
 * Normalises anchor values deterministically for exact comparison.
 */
function normaliseAnchorValue(type: AnchorType, value: string): string {
  const trimmed = value.normalize("NFKC").trim();
  switch (type) {
    case "email":
    case "domain":
      return trimmed.toLowerCase();
    case "handle":
      return trimmed.replace(/^@+/, "").toLowerCase();
    case "phone": {
      const digits = trimmed.replace(/\D/g, "");
      // Normalise 10-digit Indian mobile numbers vs +91 prefix
      if (digits.length === 12 && digits.startsWith("91")) {
        return `+${digits}`;
      }
      if (digits.length === 10) {
        return `+91${digits}`;
      }
      return trimmed.toLowerCase();
    }
  }
}

/**
 * Deterministic fingerprint used for deduplication and workspace-scoped rejection propagation.
 */
export function createRejectionFingerprint(
  claim: Pick<ClaimRecord, "claimType" | "normalisedValueRef">
): string {
  return `${claim.claimType.trim().toLowerCase()}::${claim.normalisedValueRef.normalize("NFKC").trim().toLowerCase()}`;
}

/**
 * Builds workspace-scoped user rejection records from existing hypotheses using the
 * canonical claim fingerprint when the underlying claim is available.
 * Only explicit `rejected_by_user` hypotheses are propagated; insufficient-evidence
 * candidates and namesake collisions are never permanently suppressed across scans.
 */
export function buildWorkspaceRejectionsFromHypotheses(
  workspaceId: string,
  hypotheses: readonly EntityHypothesisRecord[],
  claims: readonly ClaimRecord[]
): WorkspaceRejectionRecord[] {
  const claimById = new Map<string, ClaimRecord>();
  for (const c of claims) {
    if (c.workspaceId === workspaceId) {
      claimById.set(c.id, c);
    }
  }

  const seen = new Set<string>();
  const rejections: WorkspaceRejectionRecord[] = [];

  for (const h of hypotheses) {
    if (h.workspaceId !== workspaceId || h.status !== "rejected_by_user") {
      continue;
    }
    const matchedClaim = h.id.startsWith("hyp_") ? claimById.get(h.id.slice(4)) : undefined;
    const claimFingerprint = matchedClaim
      ? createRejectionFingerprint(matchedClaim)
      : createRejectionFingerprint({
          claimType: h.entityKind,
          normalisedValueRef: h.displayLabel
        });

    if (seen.has(claimFingerprint)) continue;
    seen.add(claimFingerprint);

    rejections.push({
      workspaceId,
      claimFingerprint,
      reason: h.rejectionReason
    });
  }

  return rejections;
}

function strongestProvenanceRank(p: ProvenanceClass): number {
  // N8: Simulated data must never be promoted to REAL. Weakest provenance wins:
  // SYNTHETIC > PLANTED > REAL in terms of tainting derived records.
  switch (p) {
    case "SYNTHETIC":
      return 2;
    case "PLANTED":
      return 1;
    case "REAL":
      return 0;
  }
}

function mergeProvenance(list: ProvenanceClass[]): ProvenanceClass {
  let current: ProvenanceClass = "REAL";
  for (const item of list) {
    if (strongestProvenanceRank(item) > strongestProvenanceRank(current)) {
      current = item;
    }
  }
  return current;
}

function claimMatchesAnchorType(claimType: string): AnchorType | null {
  const lower = claimType.toLowerCase();
  if (lower.includes("email")) return "email";
  if (lower.includes("phone") || lower.includes("mobile")) return "phone";
  if (lower.includes("handle") || lower.includes("username")) return "handle";
  if (lower.includes("domain")) return "domain";
  return null;
}

function detectContradictions(
  claim: ClaimRecord,
  subjectContexts: SubjectContextInput[]
): string[] {
  const reasons: string[] = [];
  const meta = claim.metadata;

  if (meta.contradictsSubject === true || meta.contextConflict === true) {
    reasons.push("explicit_context_contradiction");
  }

  if (typeof meta.contradictionReason === "string" && meta.contradictionReason.length > 0) {
    reasons.push(`contradiction:${meta.contradictionReason}`);
  }

  // Incompatible city/location check against user-declared city context
  if (typeof meta.incompatibleCity === "string" && meta.incompatibleCity.length > 0) {
    reasons.push("incompatible_location");
  } else if (typeof meta.city === "string" && meta.city.length > 0) {
    const declaredCities = subjectContexts
      .filter((c) => c.kind === "city")
      .map((c) => c.value.trim().toLowerCase());
    if (
      declaredCities.length > 0 &&
      meta.cityConflictConfirmed === true &&
      !declaredCities.includes(meta.city.trim().toLowerCase())
    ) {
      reasons.push("incompatible_location");
    }
  }

  if (meta.incompatibleDates === true) {
    reasons.push("incompatible_dates");
  }

  if (meta.incompatibleAccountContext === true) {
    reasons.push("incompatible_account_context");
  }

  return reasons;
}

function countCorroboratingContexts(
  claim: ClaimRecord,
  subjectContexts: SubjectContextInput[]
): string[] {
  if (subjectContexts.length === 0) return [];
  const matched: string[] = [];

  const metaValues = [
    claim.metadata.organisation,
    claim.metadata.organization,
    claim.metadata.school,
    claim.metadata.employer,
    claim.metadata.city,
    claim.metadata.context
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.normalize("NFKC").trim().toLowerCase());

  for (const ctx of subjectContexts) {
    const ctxVal = ctx.value.normalize("NFKC").trim().toLowerCase();
    if (ctxVal.length === 0) continue;
    if (metaValues.some((mv) => mv === ctxVal || mv.includes(ctxVal) || ctxVal.includes(mv))) {
      matched.push(`context_${ctx.kind}`);
    }
  }

  return matched;
}

/**
 * Deterministic anchor-first T0–T4 identity resolver (§14.1–14.4).
 */
export function resolveClaims(input: ResolveClaimsInput): ResolveClaimsOutput {
  const now = input.now ?? new Date().toISOString();
  const verifiedAnchors = input.subjectAnchors.filter((a) => a.status === "verified");
  const subjectNames = input.subjectNames ?? [];
  const subjectContexts = input.subjectContexts ?? [];

  // Workspace-scoped user rejections only (N14 / §14.4)
  const workspaceRejections = new Map<string, WorkspaceRejectionRecord>();
  for (const rej of input.rejectedFingerprints ?? []) {
    if (rej.workspaceId === input.workspaceId) {
      workspaceRejections.set(rej.claimFingerprint, rej);
    }
  }

  // Deduplicate claims by fingerprint while merging evidenceIds
  const dedupedClaims = new Map<string, ClaimRecord>();
  let skippedWithoutEvidenceCount = 0;

  for (const claim of input.claims) {
    if (claim.workspaceId !== input.workspaceId) continue;
    // N4: Evidence or silence
    if (claim.evidenceIds.length === 0) {
      skippedWithoutEvidenceCount += 1;
      continue;
    }

    const fp = createRejectionFingerprint(claim);
    const existing = dedupedClaims.get(fp);
    if (!existing) {
      dedupedClaims.set(fp, {
        ...claim,
        evidenceIds: Array.from(new Set(claim.evidenceIds))
      });
    } else {
      dedupedClaims.set(fp, {
        ...existing,
        evidenceIds: Array.from(new Set([...existing.evidenceIds, ...claim.evidenceIds])),
        provenanceClass: mergeProvenance([existing.provenanceClass, claim.provenanceClass])
      });
    }
  }

  const decisions: ClaimResolutionDecision[] = [];
  const hypotheses: EntityHypothesisRecord[] = [];
  let rejectedNamesakeCount = 0;
  let contradictedCount = 0;

  // Deterministic ordering by claim id
  const orderedClaims = Array.from(dedupedClaims.values()).sort((a, b) =>
    a.id.localeCompare(b.id)
  );

  for (const claim of orderedClaims) {
    const fingerprint = createRejectionFingerprint(claim);
    const positiveSignals: string[] = [];
    const negativeSignals: string[] = [];

    let tier: ResolutionTier = "T4";
    let confidence = 0.1;
    let status: HypothesisStatus = "candidate";
    let rejectionReason: string | undefined;
    let matchedAnchorId: string | undefined;

    // 1. Workspace-scoped user rejection propagation
    const userRejection = workspaceRejections.get(fingerprint);
    if (userRejection) {
      tier = "T4";
      confidence = 0.05;
      status = "rejected_by_user";
      rejectionReason =
        userRejection.reason ?? "Rejected by user in this workspace";
      negativeSignals.push("workspace_user_rejection");
    } else {
      // 2. Contradiction check before graph insertion (§14.4, AT-032)
      const contradictions = detectContradictions(claim, subjectContexts);
      if (contradictions.length > 0) {
        tier = "T4";
        confidence = 0.1;
        status = "contradicted";
        rejectionReason = `Contradictory evidence detected: ${contradictions.join(", ")}`;
        negativeSignals.push(...contradictions);
        contradictedCount += 1;
      } else {
        // 3. Anchor-first matching (T0 -> T1)
        const inferredType = claimMatchesAnchorType(claim.claimType);
        const exactMatchAllowed = claim.metadata.exactMatch !== false;

        if (inferredType && exactMatchAllowed) {
          const normClaimVal = normaliseAnchorValue(inferredType, claim.normalisedValueRef);
          const exactAnchor = verifiedAnchors.find(
            (a) =>
              a.type === inferredType &&
              normaliseAnchorValue(a.type, a.value) === normClaimVal
          );
          if (exactAnchor) {
            tier = "T0";
            confidence = 0.95;
            status = "candidate";
            matchedAnchorId = exactAnchor.id;
            positiveSignals.push(`exact_verified_anchor:${exactAnchor.type}`);
          } else if (inferredType === "email") {
            const claimCanon = normaliseEmailAlias(claim.normalisedValueRef).canonical;
            const aliasAnchor = verifiedAnchors.find(
              (a) =>
                a.type === "email" &&
                normaliseEmailAlias(a.value).canonical === claimCanon &&
                claimCanon.includes("@")
            );
            if (aliasAnchor) {
              tier = "T1";
              confidence = 0.88;
              status = "candidate";
              matchedAnchorId = aliasAnchor.id;
              positiveSignals.push("alias_of_verified_anchor:email");
            }
          } else if (inferredType === "handle") {
            const handleAnchor = verifiedAnchors.find(
              (a) =>
                a.type === "handle" &&
                compareHandles(a.value, claim.normalisedValueRef).separatorInsensitiveMatch
            );
            if (handleAnchor) {
              const contexts = countCorroboratingContexts(claim, subjectContexts);
              tier = contexts.length >= 1 ? "T1" : "T2";
              confidence = contexts.length >= 1 ? 0.82 : 0.66;
              status = "candidate";
              matchedAnchorId = handleAnchor.id;
              positiveSignals.push("handle_variant_of_verified_anchor", ...contexts);
            }
          }
        }

        // Check T1 strong cross-reference to a verified anchor
        if (matchedAnchorId === undefined) {
          const crossRefId =
            typeof claim.metadata.crossRefAnchorId === "string"
              ? claim.metadata.crossRefAnchorId
              : undefined;
          const linkedVal =
            typeof claim.metadata.linkedAnchorValue === "string"
              ? claim.metadata.linkedAnchorValue
              : undefined;

          const crossRefAnchor = verifiedAnchors.find(
            (a) =>
              (crossRefId !== undefined && a.id === crossRefId) ||
              (linkedVal !== undefined &&
                normaliseAnchorValue(a.type, a.value) ===
                  normaliseAnchorValue(a.type, linkedVal))
          );

          if (crossRefAnchor) {
            tier = "T1";
            confidence = 0.85;
            status = "candidate";
            matchedAnchorId = crossRefAnchor.id;
            positiveSignals.push(`strong_anchor_cross_ref:${crossRefAnchor.type}`);
          }
        }

        // 4. Contextual / Indian name matching without verified anchor (capped at T2)
        if (matchedAnchorId === undefined) {
          const contexts = countCorroboratingContexts(claim, subjectContexts);
          const candidateName =
            typeof claim.metadata.displayName === "string"
              ? claim.metadata.displayName
              : claim.displayValue;

          const normCandidate = normaliseIndianName(candidateName, {
            expandInitialsFrom: subjectNames
          });

          let bestNameMatch:
            | {
                exact: boolean;
                tokenOrder: boolean;
                phonetic: boolean;
                initialExpanded: boolean;
              }
            | undefined;

          for (const subjName of subjectNames) {
            const cmp = compareIndianNames(candidateName, subjName, {
              expandInitialsFrom: subjectNames
            });
            if (
              cmp.exactNormalisedMatch ||
              cmp.tokenOrderMatch ||
              cmp.phoneticTransliterationMatch
            ) {
              bestNameMatch = {
                exact: cmp.exactNormalisedMatch,
                tokenOrder: cmp.tokenOrderMatch,
                phonetic: cmp.phoneticTransliterationMatch,
                initialExpanded: cmp.initialExpandedMatch
              };
              break;
            }
          }

          if (bestNameMatch) {
            if (bestNameMatch.exact || bestNameMatch.tokenOrder) {
              positiveSignals.push("consistent_name_variant");
            }
            if (bestNameMatch.phonetic && !bestNameMatch.exact && !bestNameMatch.tokenOrder) {
              positiveSignals.push("indic_transliteration_candidate");
            }
            if (normCandidate.hasIndicScript) {
              positiveSignals.push("indic_script_observed");
            }
            if (bestNameMatch.initialExpanded) {
              positiveSignals.push("evidenced_initial_expansion");
            }
          }

          if (contexts.length > 0) {
            positiveSignals.push(...contexts);
          }

          // Evidence-based resolution without name-frequency authority:
          // - T2 requires corroborated context (>=2 independent contexts, or Indic transliteration + >=1 context).
          // - Name-only matches (0 verified anchors, 0-1 contexts) are retained uniformly as T3 low-confidence candidates.
          // - T4 rejected_namesake is reserved strictly for observed multi-candidate collisions; insufficient evidence stays candidate.
          if (claim.metadata.multiCandidateCollision === true && contexts.length === 0) {
            tier = "T4";
            confidence = 0.15;
            status = "rejected_namesake";
            rejectionReason =
              "Observed multi-candidate collision without corroborating context";
            negativeSignals.push("multi_candidate_collision", "no_verified_anchor");
            rejectedNamesakeCount += 1;
          } else if (
            (normCandidate.hasIndicScript && bestNameMatch?.phonetic && contexts.length >= 1) ||
            (bestNameMatch && contexts.length >= 2)
          ) {
            tier = "T2";
            confidence = normCandidate.hasIndicScript ? 0.62 : 0.68;
            status = "candidate";
          } else if (bestNameMatch) {
            tier = "T3";
            confidence = contexts.length === 1 ? 0.45 : 0.38;
            status = "candidate";
            negativeSignals.push("no_verified_anchor", "name_only_weak_evidence");
          } else {
            tier = "T4";
            confidence = 0.1;
            status = "candidate";
            rejectionReason = "Insufficient identity evidence in checked sources";
            negativeSignals.push("insufficient_identity_evidence");
          }
        }
      }
    }

    // §14.1: T3 or T4 candidate cannot create a high-severity finding
    const allowsHighSeverity =
      (tier === "T0" || tier === "T1") &&
      status !== "contradicted" &&
      status !== "rejected_namesake" &&
      status !== "rejected_by_user";

    decisions.push({
      claimId: claim.id,
      claimFingerprint: fingerprint,
      tier,
      confidence,
      status,
      allowsHighSeverity,
      rejectionReason,
      matchedAnchorId,
      positiveSignals,
      negativeSignals,
      evidenceIds: claim.evidenceIds,
      provenanceClass: claim.provenanceClass,
      basisClass: claim.basisClass,
      modelVersion: RESOLVER_MODEL_VERSION
    });

    hypotheses.push({
      id: `hyp_${claim.id}`,
      workspaceId: input.workspaceId,
      entityKind: claim.claimType,
      displayLabel: claim.displayValue,
      resolutionTier: tier,
      confidence,
      status,
      rejectionReason,
      evidenceIds: claim.evidenceIds,
      provenanceClass: claim.provenanceClass,
      basisClass: claim.basisClass,
      modelVersion: RESOLVER_MODEL_VERSION,
      createdAt: now
    });
  }

  return {
    workspaceId: input.workspaceId,
    modelVersion: RESOLVER_MODEL_VERSION,
    decisions,
    hypotheses,
    rejectedNamesakeCount,
    contradictedCount,
    skippedWithoutEvidenceCount
  };
}
