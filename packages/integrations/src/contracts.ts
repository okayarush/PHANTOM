import type { VerificationLevel } from "@phantom/domain";

export type IntegrationFamilyId =
  | "telecom_operator"
  | "payment_ecosystem"
  | "identity_ecosystem"
  | "endpoint_security";

export interface IntegrationConsentContext {
  readonly workspaceId: string;
  readonly consentRecordId: string;
  readonly scopeVersion: string;
  readonly grantedScopes: readonly string[];
  readonly expiresAt: string;
}

export interface IntegrationSignalEnvelope<TPayload> {
  readonly integrationId: IntegrationFamilyId;
  readonly status: "UNSUPPORTED_INTEGRATION" | "AVAILABLE";
  readonly verificationLevel: VerificationLevel;
  readonly observedAt: string;
  readonly payload: TPayload;
}

/**
 * Future read-only, consent-scoped DoT / telecom operator signal contract.
 * Never scrapes SMS, call logs, or tower location (N14).
 */
export interface TelecomOperatorSignalPayload {
  readonly simSwapCoolingPeriodActive: boolean;
  readonly portOutLockEnabled: boolean;
  readonly esimTransferCountLast30dBucket: "0" | "1" | "2+" | "unknown";
  readonly dndOrFraudAlertOptIn: boolean;
}

export interface TelecomOperatorSignalIntegration {
  readonly id: "telecom_operator";
  readonly readOnly: true;
  fetchSignal(
    context: IntegrationConsentContext,
    verifiedPhoneAnchorId: string
  ): Promise<IntegrationSignalEnvelope<TelecomOperatorSignalPayload>>;
}

/**
 * Future read-only, consent-scoped UPI / bank security posture & V3 verification contract.
 * Zero transaction scraping, zero account balances, zero UPI PINs or credentials (N10, N14, N16).
 */
export interface PaymentEcosystemSignalPayload {
  readonly upiAppDeviceBindingActive: boolean;
  readonly internationalUpiDisabled: boolean;
  readonly dailyLimitTierConfigured: boolean;
  readonly positivePayOptIn: boolean;
}

export interface PaymentEcosystemSignalIntegration {
  readonly id: "payment_ecosystem";
  readonly readOnly: true;
  fetchSignal(
    context: IntegrationConsentContext,
    accountDeclarationId: string
  ): Promise<IntegrationSignalEnvelope<PaymentEcosystemSignalPayload>>;
}

/**
 * Future read-only, consent-scoped UIDAI / DigiLocker V3 lock-status attestation contract.
 * Zero Aadhaar number storage, hashing, or raw identity document persistence (N2, N16).
 */
export interface IdentityEcosystemSignalPayload {
  readonly biometricLockEnabled: boolean;
  readonly demographicLockEnabled: boolean;
  readonly virtualIdActive: boolean;
  readonly digilockerMfaEnabled: boolean;
}

export interface IdentityEcosystemSignalIntegration {
  readonly id: "identity_ecosystem";
  readonly readOnly: true;
  fetchSignal(
    context: IntegrationConsentContext
  ): Promise<IntegrationSignalEnvelope<IdentityEcosystemSignalPayload>>;
}

/**
 * Future read-only, consent-scoped authorised OS / MDM posture signal contract.
 * Zero unconsented installed-app, SMS, call, or file scraping (N14).
 */
export interface EndpointSecuritySignalPayload {
  readonly osSecurityPatchCurrent: boolean;
  readonly deviceLockEnabled: boolean;
  readonly unknownSourcesBlocked: boolean;
  readonly playProtectOrSystemIntegrityOk: boolean;
}

export interface EndpointSecuritySignalIntegration {
  readonly id: "endpoint_security";
  readonly readOnly: true;
  fetchSignal(
    context: IntegrationConsentContext,
    deviceRegistrationId: string
  ): Promise<IntegrationSignalEnvelope<EndpointSecuritySignalPayload>>;
}
