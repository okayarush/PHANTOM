import type { ScenarioSignalRecord } from "@phantom/domain";
import { AARAV_DEMO_FIXTURE, AARAV_DEMO_TIMESTAMP, AARAV_DEMO_WORKSPACE_ID } from "./aarav-demo.js";

export interface P0ScenarioFixtureCard {
  scenarioKey:
    | "IN-TEL-001"
    | "IN-PAY-002"
    | "IN-SOC-001"
    | "IN-IDN-001"
    | "IN-DEV-001"
    | "IN-ACC-002";
  title: string;
  provenanceClass: "PLANTED" | "SYNTHETIC";
  expectedApplicabilityState: "ELEVATED_CONDITIONS" | "INDICATED" | "USER_REPORTED";
  basisLabel: string;
  limitationNote: string;
  extraSignal?: ScenarioSignalRecord;
}

/**
 * Six P0 demo scenario fixtures (§24.4A).
 */
export const P0_SCENARIO_FIXTURES: readonly P0ScenarioFixtureCard[] = [
  {
    scenarioKey: "IN-TEL-001",
    title: "Telecom dependency concentration",
    provenanceClass: "SYNTHETIC",
    expectedApplicabilityState: "ELEVATED_CONDITIONS",
    basisLabel: "USER_ATTESTED + MODELLED",
    limitationNote:
      "Shows blast radius across declared accounts and user-performed Sanchar Saathi check; no operator SIM-swap visibility."
  },
  {
    scenarioKey: "IN-PAY-002",
    title: "UPI / Authorised Push-Payment (APP) deception surface",
    provenanceClass: "PLANTED",
    expectedApplicabilityState: "INDICATED",
    basisLabel: "OBSERVED + MODELLED + USER_ATTESTED",
    limitationNote:
      "Modelled social-engineering surface only; distinct from unauthorised account takeover and makes no transaction-detection claim.",
    extraSignal: {
      id: "sig_p0pay0020000000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      signalType: "payment_authorised_under_deception",
      incidentType: "AUTHORISED_UNDER_DECEPTION",
      providerClass: "payments_upi",
      basis: "USER_ATTESTED",
      safeSummary:
        "USER_ATTESTED incident signal (signal=payment_authorised_under_deception; incident_type=AUTHORISED_UNDER_DECEPTION; provider_class=payments_upi; occurred=today)",
      occurredAtApproximate: "today",
      recordedAt: AARAV_DEMO_TIMESTAMP,
      evidenceIds: ["evd_aaravplanted000000000001"],
      retentionExpiresAt: "2027-02-28T10:00:00.000Z"
    }
  },
  {
    scenarioKey: "IN-SOC-001",
    title: "Digital-arrest / authority impersonation readiness",
    provenanceClass: "SYNTHETIC",
    expectedApplicabilityState: "ELEVATED_CONDITIONS",
    basisLabel: "OBSERVED + ASSUMED",
    limitationNote:
      "I4C advisory-backed guidance; no victim status is inferred from a phone number or public profile, and no scam script is generated."
  },
  {
    scenarioKey: "IN-IDN-001",
    title: "Aadhaar/KYC authentication-history concern",
    provenanceClass: "SYNTHETIC",
    expectedApplicabilityState: "USER_REPORTED",
    basisLabel: "USER_ATTESTED + ASSUMED",
    limitationNote:
      "Recorded without any Aadhaar number, VID, OTP, or raw authentication screenshot.",
    extraSignal: AARAV_DEMO_FIXTURE.incidentSignals[0]
  },
  {
    scenarioKey: "IN-DEV-001",
    title: "Malicious APK / device advisory relevance",
    provenanceClass: "SYNTHETIC",
    expectedApplicabilityState: "INDICATED",
    basisLabel: "OBSERVED + USER_ATTESTED",
    limitationNote:
      "Synthetic CERT-In advisory match produces defensive guidance only; PHANTOM does not scan or clean the device."
  },
  {
    scenarioKey: "IN-ACC-002",
    title: "Social-account impersonation candidate",
    provenanceClass: "SYNTHETIC",
    expectedApplicabilityState: "INDICATED",
    basisLabel: "OBSERVED",
    limitationNote:
      "Unverified candidate resembling a verified handle; accusation gate requires user confirmation before labelling as impersonation."
  }
];
