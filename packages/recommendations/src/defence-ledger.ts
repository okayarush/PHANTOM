import crypto from "node:crypto";
import {
  assertDefenceTransition,
  newId,
  SafeApiError,
  type DefenceActionRecord,
  type EvidenceItemRecord,
  type ProvenanceClass,
  type VerificationLevel
} from "@phantom/domain";
import { redactInMemory } from "@phantom/evidence";

export const DEFAULT_DEFENCE_REVIEW_DAYS = 90;

export interface ClaimDefenceInput {
  actorId: string;
  claimedAt?: string;
  reviewPeriodDays?: number;
}

export interface VerifyDefenceInput {
  targetLevel: Extract<VerificationLevel, "V2" | "V3">;
  proofArtifactText?: string;
  verifiedAt?: string;
  reviewPeriodDays?: number;
  provenanceClass?: ProvenanceClass;
  hasApprovedFirstPartySignal?: boolean;
}

export interface VerifyDefenceResult {
  action: DefenceActionRecord;
  proofEvidenceItem?: EvidenceItemRecord;
}

function addDaysIso(baseIso: string, days: number): string {
  const baseMs = Date.parse(baseIso);
  if (Number.isNaN(baseMs)) {
    throw new SafeApiError("VALIDATION_ERROR", 400, "Invalid timestamp.");
  }
  return new Date(baseMs + days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Transitions a recommended/invalidated defence action to claimed at V1 Self-attested (AT-044).
 * Never promotes to V3.
 */
export function claimDefenceAction(
  existing: DefenceActionRecord,
  input: ClaimDefenceInput
): DefenceActionRecord {
  assertDefenceTransition(existing.status, "claimed");

  const claimedAt = input.claimedAt ?? new Date().toISOString();
  const reviewDays = input.reviewPeriodDays ?? DEFAULT_DEFENCE_REVIEW_DAYS;
  const staleAfterAt = addDaysIso(claimedAt, reviewDays);

  return {
    ...existing,
    status: "claimed",
    verificationLevel: "V1",
    claimedAt,
    staleAfterAt,
    updatedAt: claimedAt
  };
}

/**
 * Upgrades a claimed defence action to V2 (redacted proof artifact) or V3 (only with approved first-party signal).
 * Rejects or redacts unsafe proof artifacts via @phantom/evidence redactInMemory (AT-045).
 */
export function verifyDefenceAction(
  existing: DefenceActionRecord,
  input: VerifyDefenceInput
): VerifyDefenceResult {
  const verifiedAt = input.verifiedAt ?? new Date().toISOString();
  const reviewDays = input.reviewPeriodDays ?? DEFAULT_DEFENCE_REVIEW_DAYS;

  if (input.targetLevel === "V3") {
    if (input.hasApprovedFirstPartySignal !== true) {
      throw new SafeApiError(
        "FORBIDDEN",
        403,
        "V3 Independently verified requires an approved first-party read-only signal; V1/V2 cannot be promoted to V3."
      );
    }
    assertDefenceTransition(existing.status, "verified");
    return {
      action: {
        ...existing,
        status: "verified",
        verificationLevel: "V3",
        verifiedAt,
        staleAfterAt: addDaysIso(verifiedAt, reviewDays),
        updatedAt: verifiedAt
      }
    };
  }

  // V2 Evidence-supported: must pass redaction gate (N2, N10, AT-045)
  if (!input.proofArtifactText || input.proofArtifactText.trim().length === 0) {
    throw new SafeApiError(
      "VALIDATION_ERROR",
      400,
      "V2 verification requires a non-empty proof artifact summary."
    );
  }

  const redaction = redactInMemory(input.proofArtifactText);
  if (redaction.rejected) {
    throw new SafeApiError(
      "SENSITIVE_DATA_REJECTED",
      400,
      "Proof artifact rejected by redaction gate."
    );
  }

  assertDefenceTransition(existing.status, "verified");

  const evidenceId = newId("evidence");
  const safeSummary = redaction.redactedText.slice(0, 500);
  const contentHash = crypto.createHash("sha256").update(safeSummary).digest("hex");

  const proofEvidenceItem: EvidenceItemRecord = {
    id: evidenceId,
    workspaceId: existing.workspaceId,
    connectorId: "user_defence_proof_v2",
    sourceClass: "user_proof_artifact",
    canonicalSourceUri: `phantom://defence-proof/${existing.id}/${evidenceId}`,
    contentHash,
    retrievedAt: verifiedAt,
    temporalPrecision: "exact",
    provenanceClass: input.provenanceClass ?? "SYNTHETIC",
    safeExcerpt: safeSummary,
    redactionStatus: redaction.redactionApplied ? "redacted" : "clean",
    status: "accepted",
    retentionExpiresAt: addDaysIso(verifiedAt, reviewDays),
    createdAt: verifiedAt
  };

  return {
    action: {
      ...existing,
      status: "verified",
      verificationLevel: "V2",
      verifiedAt,
      staleAfterAt: addDaysIso(verifiedAt, reviewDays),
      evidenceIds: [...existing.evidenceIds, evidenceId],
      updatedAt: verifiedAt
    },
    proofEvidenceItem
  };
}

/**
 * Checks if a defence action has exceeded its review period (default 90 days, §17.5).
 */
export function isDefenceStale(
  record: DefenceActionRecord,
  asOfIso: string = new Date().toISOString()
): boolean {
  if (!record.staleAfterAt) {
    return false;
  }
  const staleMs = Date.parse(record.staleAfterAt);
  const asOfMs = Date.parse(asOfIso);
  if (Number.isNaN(staleMs) || Number.isNaN(asOfMs)) {
    return false;
  }
  return asOfMs >= staleMs;
}

/**
 * §17.5: Stale means "reconfirm", never "disabled".
 */
export function getDefenceStalenessStatus(
  record: DefenceActionRecord,
  asOfIso: string = new Date().toISOString()
): "reconfirm" | "current" {
  return isDefenceStale(record, asOfIso) ? "reconfirm" : "current";
}
