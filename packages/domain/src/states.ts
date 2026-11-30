import type { DefenceStatus, EvidenceStatus, ScanStatus } from "./enums.js";
import { SafeApiError } from "./errors.js";

const SCAN_TRANSITIONS: Record<ScanStatus, readonly ScanStatus[]> = {
  created: ["queued", "cancelled", "failed"],
  queued: ["running", "cancelled", "failed"],
  running: ["succeeded", "partial", "failed", "cancelled"],
  succeeded: [],
  partial: [],
  failed: [],
  cancelled: []
};

const EVIDENCE_TRANSITIONS: Record<EvidenceStatus, readonly EvidenceStatus[]> = {
  received: ["sanitising", "rejected"],
  sanitising: ["accepted", "rejected"],
  accepted: ["retained", "expired"],
  rejected: [],
  retained: ["expired"],
  expired: []
};

const DEFENCE_TRANSITIONS: Record<DefenceStatus, readonly DefenceStatus[]> = {
  recommended: ["claimed", "superseded"],
  claimed: ["verified", "invalidated", "superseded", "recommended"],
  verified: ["invalidated", "superseded"],
  invalidated: ["claimed", "superseded"],
  superseded: []
};

export function assertScanTransition(from: ScanStatus, to: ScanStatus): void {
  if (!SCAN_TRANSITIONS[from].includes(to)) {
    throw new SafeApiError(
      "INVALID_STATE_TRANSITION",
      409,
      `Invalid scan transition from ${from} to ${to}.`
    );
  }
}

export function assertEvidenceTransition(from: EvidenceStatus, to: EvidenceStatus): void {
  if (!EVIDENCE_TRANSITIONS[from].includes(to)) {
    throw new SafeApiError(
      "INVALID_STATE_TRANSITION",
      409,
      `Invalid evidence transition from ${from} to ${to}.`
    );
  }
}

export function assertDefenceTransition(from: DefenceStatus, to: DefenceStatus): void {
  if (!DEFENCE_TRANSITIONS[from].includes(to)) {
    throw new SafeApiError(
      "INVALID_STATE_TRANSITION",
      409,
      `Invalid defence transition from ${from} to ${to}.`
    );
  }
}
