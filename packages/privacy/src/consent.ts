import { SafeApiError } from "@phantom/domain";

export type ConsentStatus = "active" | "paused" | "withdrawn";

export interface ConsentRecord {
  consentId: string;
  workspaceId: string;
  policyVersion: string;
  status: ConsentStatus;
  allowedAnchorIds: readonly string[];
  allowedConnectorIds: readonly string[];
  grantedAt: string;
  withdrawnAt?: string | null;
}

/**
 * Enforces §13.6 granular consent before a scan can be queued or executed.
 * Throws SafeApiError on missing, paused, withdrawn, or out-of-scope consent.
 */
export function assertConsentAllowsScan(
  consent: ConsentRecord | null | undefined,
  anchorIds: readonly string[],
  connectorIds: readonly string[]
): void {
  if (!consent) {
    throw new SafeApiError("CONSENT_REQUIRED", 403, "Active consent is required before scanning.");
  }
  if (consent.status === "withdrawn") {
    throw new SafeApiError("CONSENT_WITHDRAWN", 403, "Consent has been withdrawn.");
  }
  if (consent.status !== "active") {
    throw new SafeApiError("CONSENT_REQUIRED", 403, "Consent is not active.");
  }
  if (anchorIds.length === 0) {
    throw new SafeApiError("VALIDATION_ERROR", 400, "At least one anchor is required for a scan.");
  }
  if (connectorIds.length === 0) {
    throw new SafeApiError("VALIDATION_ERROR", 400, "At least one connector is required for a scan.");
  }

  const allowedAnchors = new Set(consent.allowedAnchorIds);
  for (const anchorId of anchorIds) {
    if (!allowedAnchors.has(anchorId)) {
      throw new SafeApiError(
        "CONSENT_REQUIRED",
        403,
        "Consent does not cover all requested anchors."
      );
    }
  }

  const allowedConnectors = new Set(consent.allowedConnectorIds);
  for (const connectorId of connectorIds) {
    if (!allowedConnectors.has(connectorId)) {
      throw new SafeApiError(
        "CONSENT_REQUIRED",
        403,
        "Consent does not cover all requested connectors."
      );
    }
  }
}
