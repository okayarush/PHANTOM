import type { CoverageStatus, VerificationLevel } from "@phantom/domain";
import type { IntegrationFamilyId } from "./contracts.js";

export interface IntegrationReadinessEntry {
  readonly id: IntegrationFamilyId;
  readonly title: string;
  readonly available: false;
  readonly status: Extract<CoverageStatus, "UNSUPPORTED_INTEGRATION">;
  readonly verificationLevelUnlocked: Extract<VerificationLevel, "V3">;
  readonly requiredConsentScope: readonly string[];
  readonly legalAndTechnicalBlockers: readonly string[];
  readonly currentFallback: string;
}

const REGISTRY_ENTRIES: readonly IntegrationReadinessEntry[] = [
  Object.freeze({
    id: "telecom_operator",
    title: "Telecom Operator & DoT Read-Only Signal",
    available: false,
    status: "UNSUPPORTED_INTEGRATION",
    verificationLevelUnlocked: "V3",
    requiredConsentScope: Object.freeze([
      "telecom.sim_swap_status.read",
      "telecom.port_out_lock.read",
      "telecom.esim_transfer_bucket.read"
    ]),
    legalAndTechnicalBlockers: Object.freeze([
      "Requires formal DoT / TSP API onboarding and TRAI consent-artefact compliance.",
      "No consumer-facing public read-only API exists for SIM-swap or port-out lock status.",
      "N14 prohibits inferring SIM state without an authorised integration."
    ]),
    currentFallback:
      "USER_ATTESTED defence claims (V1/V2) with official TRAI/DoT Sanchar Saathi & operator self-service guidance."
  }),
  Object.freeze({
    id: "payment_ecosystem",
    title: "Payment Ecosystem (UPI / Bank Posture) Read-Only Signal",
    available: false,
    status: "UNSUPPORTED_INTEGRATION",
    verificationLevelUnlocked: "V3",
    requiredConsentScope: Object.freeze([
      "payments.security_posture.read",
      "payments.device_binding_status.read"
    ]),
    legalAndTechnicalBlockers: Object.freeze([
      "Requires RBI / NPCI / Account Aggregator framework authorisation for posture-only metadata.",
      "N10/N14/N16 prohibit storing credentials, UPI PINs, or scraping transactions/balances."
    ]),
    currentFallback:
      "USER_ATTESTED defence claims (V1) and official NPCI / bank app security-settings checklists."
  }),
  Object.freeze({
    id: "identity_ecosystem",
    title: "Identity Ecosystem (UIDAI / DigiLocker Lock-Status) Signal",
    available: false,
    status: "UNSUPPORTED_INTEGRATION",
    verificationLevelUnlocked: "V3",
    requiredConsentScope: Object.freeze([
      "identity.biometric_lock_status.read",
      "identity.digilocker_mfa_status.read"
    ]),
    legalAndTechnicalBlockers: Object.freeze([
      "Requires UIDAI AUA/KUA or DigiLocker Requester approval limited to boolean lock-status attestation.",
      "N2 strictly prohibits storing, hashing, or transmitting Aadhaar numbers outside a compliant vault."
    ]),
    currentFallback:
      "USER_ATTESTED lock-status claims (V1) with official UIDAI mAadhaar/myAadhaar lock-biometrics guidance."
  }),
  Object.freeze({
    id: "endpoint_security",
    title: "Authorised Endpoint / OS Security Posture Signal",
    available: false,
    status: "UNSUPPORTED_INTEGRATION",
    verificationLevelUnlocked: "V3",
    requiredConsentScope: Object.freeze([
      "endpoint.os_patch_posture.read",
      "endpoint.install_policy_status.read"
    ]),
    legalAndTechnicalBlockers: Object.freeze([
      "Requires first-party mobile/MDM companion app with explicit OS posture attestation APIs.",
      "N14 prohibits unconsented installed-app, SMS, call, or file inspection."
    ]),
    currentFallback:
      "USER_ATTESTED device-hygiene claims (V1) and official Android Play Protect / iOS lockdown guidance."
  })
];

export const INTEGRATION_READINESS_REGISTRY: readonly IntegrationReadinessEntry[] =
  Object.freeze(REGISTRY_ENTRIES);

export function listIntegrationReadiness(): readonly IntegrationReadinessEntry[] {
  return INTEGRATION_READINESS_REGISTRY;
}

export function getIntegrationReadiness(
  id: IntegrationFamilyId
): IntegrationReadinessEntry | undefined {
  return INTEGRATION_READINESS_REGISTRY.find((entry) => entry.id === id);
}
