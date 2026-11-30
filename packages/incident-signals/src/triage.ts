import crypto from "node:crypto";
import {
  newId,
  type BasisClass,
  type EvidenceItemRecord,
  type ProvenanceClass,
  type ScenarioSignalRecord
} from "@phantom/domain";
import type { CreateIncidentSignalInput } from "./schema.js";

export interface TriageGuidanceAction {
  title: string;
  channel: string;
  officialUrl: string;
  reviewedAt: string;
  guidance: string;
}

export interface IncidentTriageResponse {
  urgency: "immediate_official_channel" | "prompt_self_check" | "preventive_review";
  incidentType: CreateIncidentSignalInput["incidentType"];
  headline: string;
  actions: TriageGuidanceAction[];
  disclaimer: string;
}

export interface SelfAttestationEnvelope {
  sourceClass: "self_attestation";
  basisClass: Extract<BasisClass, "USER_ATTESTED">;
  provenanceClass: ProvenanceClass;
  safeSummary: string;
  evidenceItem: EvidenceItemRecord;
  signalRecord: ScenarioSignalRecord;
}

export interface IncidentTriageAndEnvelope {
  triage: IncidentTriageResponse;
  envelope: SelfAttestationEnvelope;
}

const REVIEWED_AT = "2026-11-30";

const OFFICIAL_NCRP_ACTION: TriageGuidanceAction = {
  title: "Report suspected cybercrime or financial fraud to 1930 / NCRP",
  channel: "National Cyber Crime Reporting Portal (NCRP) / Helpline 1930",
  officialUrl: "https://cybercrime.gov.in/webform/crimecatdes.aspx",
  reviewedAt: REVIEWED_AT,
  guidance:
    "Contact your bank/PSP immediately and report via 1930 or cybercrime.gov.in. Preserve original evidence outside PHANTOM; never upload OTPs, PINs, or identity numbers."
};

const OFFICIAL_BANK_PSP_ACTION: TriageGuidanceAction = {
  title: "Contact your bank or UPI PSP through verified official channels",
  channel: "Official Bank / Payment Service Provider Support",
  officialUrl: "https://www.npci.org.in/fraud-awareness",
  reviewedAt: REVIEWED_AT,
  guidance:
    "Use only the official phone number or in-app support inside your verified bank/UPI app to report suspicious requests, coerced transfers, or unauthorised access."
};

const OFFICIAL_DOT_SANCHAR_SAATHI_ACTION: TriageGuidanceAction = {
  title: "Check mobile connections and report fraud communications on DoT Sanchar Saathi",
  channel: "DoT Sanchar Saathi (TAFCOP / Chakshu / CEIR)",
  officialUrl: "https://www.eservices.dot.gov.in/service-list",
  reviewedAt: REVIEWED_AT,
  guidance:
    "Contact your telecom operator immediately for sudden service loss, and use official DoT Sanchar Saathi services (TAFCOP, Chakshu, CEIR) directly."
};

const OFFICIAL_UIDAI_ACTION: TriageGuidanceAction = {
  title: "Review UIDAI authentication history and enable biometric lock",
  channel: "UIDAI Official Services",
  officialUrl: "https://uidai.gov.in/ml/authentication",
  reviewedAt: REVIEWED_AT,
  guidance:
    "Check your authentication history and manage biometric lock directly on UIDAI's official portal or mAadhaar app. Never enter Aadhaar, VID, or OTP into PHANTOM."
};

const OFFICIAL_UIDAI_BIOLOCK_ACTION: TriageGuidanceAction = {
  title: "Enable Aadhaar Biometric Lock via UIDAI",
  channel: "UIDAI Online Services",
  officialUrl: "https://www.uidai.gov.in/en/aadhaar-online-services",
  reviewedAt: REVIEWED_AT,
  guidance:
    "Use UIDAI's official biometric lock/unlock control to restrict unrecognised biometric authentications."
};

const OFFICIAL_I4C_DIGITAL_ARREST_ACTION: TriageGuidanceAction = {
  title: "Follow I4C Digital Arrest advisory and verify authority claims independently",
  channel: "I4C / National Cybercrime Threat Analytics Unit",
  officialUrl:
    "https://cybercrime.gov.in/Webform/theme/resources/advisories/ADVISORYTAU-ADV-003DigitalArrest06.03.2025.pdf",
  reviewedAt: REVIEWED_AT,
  guidance:
    "Indian law enforcement does not conduct 'digital arrests' or demand money over calls. Disconnect immediately, verify via official directories, and report on 1930 / NCRP."
};

const OFFICIAL_CERTIN_APK_ACTION: TriageGuidanceAction = {
  title: "Follow CERT-In guidance for suspicious APK installations",
  channel: "CERT-In Official Advisory",
  officialUrl:
    "https://www.cert-in.org.in/",
  reviewedAt: REVIEWED_AT,
  guidance:
    "Disable unknown-source app installs, avoid granting accessibility permissions to unverified apps, and consult your device vendor and bank/PSP directly. PHANTOM does not scan or clean devices."
};

const OFFICIAL_CERTIN_SCREENSHARE_ACTION: TriageGuidanceAction = {
  title: "Follow CERT-In guidance on screen-sharing and remote-access abuse",
  channel: "CERT-In Vulnerability Notes",
  officialUrl:
    "https://www.cert-in.org.in/s2cMainServlet?VLCODE=CIAD-2020-0003&pageid=PUBVLNOTES02",
  reviewedAt: REVIEWED_AT,
  guidance:
    "End any active screen-sharing session, uninstall unrecognised remote-access tools, and contact your bank/PSP via official channels if financial credentials or approvals were exposed."
};

function selectTriageGuidance(input: CreateIncidentSignalInput): IncidentTriageResponse {
  const actions: TriageGuidanceAction[] = [];
  let urgency: IncidentTriageResponse["urgency"] = "prompt_self_check";
  let headline = "User-attested defensive check recorded.";

  switch (input.signalType) {
    case "payment_authorised_under_deception":
    case "suspicious_payment_request":
      urgency =
        input.signalType === "payment_authorised_under_deception" ||
        input.paymentAuthorisedUnderDeception === true
          ? "immediate_official_channel"
          : "prompt_self_check";
      headline =
        input.incidentType === "AUTHORISED_UNDER_DECEPTION"
          ? "Suspected authorised push-payment manipulation recorded (distinct from unauthorised account takeover)."
          : "Suspicious payment or collect request recorded for defensive review.";
      actions.push(OFFICIAL_BANK_PSP_ACTION, OFFICIAL_NCRP_ACTION);
      break;

    case "unexpected_sim_or_service_loss":
      urgency = "immediate_official_channel";
      headline = "Sudden mobile service loss reported; prioritise official telecom operator and bank checks.";
      actions.push(OFFICIAL_DOT_SANCHAR_SAATHI_ACTION, OFFICIAL_BANK_PSP_ACTION, OFFICIAL_NCRP_ACTION);
      break;

    case "unrecognised_uidai_authentication":
      urgency = "prompt_self_check";
      headline = "Unrecognised identity-authentication concern recorded without storing any Aadhaar or VID value.";
      actions.push(OFFICIAL_UIDAI_ACTION, OFFICIAL_UIDAI_BIOLOCK_ACTION, OFFICIAL_NCRP_ACTION);
      break;

    case "digital_arrest_or_authority_call":
      urgency = "immediate_official_channel";
      headline = "Suspected authority impersonation / digital-arrest coercion signal recorded.";
      actions.push(OFFICIAL_I4C_DIGITAL_ARREST_ACTION, OFFICIAL_NCRP_ACTION, OFFICIAL_DOT_SANCHAR_SAATHI_ACTION);
      break;

    case "suspected_malicious_apk_install":
      urgency = "immediate_official_channel";
      headline = "Suspected malicious APK installation recorded; PHANTOM cannot inspect or clean your device.";
      actions.push(OFFICIAL_CERTIN_APK_ACTION, OFFICIAL_BANK_PSP_ACTION, OFFICIAL_NCRP_ACTION);
      break;

    case "suspected_remote_access_abuse":
      urgency = "immediate_official_channel";
      headline = "Suspected remote-access / screen-sharing abuse recorded.";
      actions.push(OFFICIAL_CERTIN_SCREENSHARE_ACTION, OFFICIAL_BANK_PSP_ACTION, OFFICIAL_NCRP_ACTION);
      break;

    case "unrecognised_linked_device":
    case "unexpected_account_recovery_alert":
      urgency = "immediate_official_channel";
      headline = "Account access or linked-device concern recorded; review official provider security settings.";
      actions.push(OFFICIAL_BANK_PSP_ACTION, OFFICIAL_NCRP_ACTION);
      break;

    case "impersonation_profile_or_message":
      urgency = "prompt_self_check";
      headline = "Impersonation concern recorded; use official platform reporting and trusted-channel verification.";
      actions.push(OFFICIAL_NCRP_ACTION, OFFICIAL_DOT_SANCHAR_SAATHI_ACTION);
      break;

    case "general_preventive_check":
      urgency = "preventive_review";
      headline = "Preventive readiness check recorded.";
      actions.push(OFFICIAL_DOT_SANCHAR_SAATHI_ACTION, OFFICIAL_UIDAI_BIOLOCK_ACTION);
      break;
  }

  return {
    urgency,
    incidentType: input.incidentType,
    headline,
    actions,
    disclaimer:
      "PHANTOM records only structured enum signals (USER_ATTESTED). It does not submit reports to 1930/NCRP, contact banks or telecom operators, scan devices, or guarantee transaction reversal or recovery."
  };
}

function buildSafeSummary(input: CreateIncidentSignalInput): string {
  const parts = [
    `signal=${input.signalType}`,
    `incident_type=${input.incidentType}`,
    `provider_class=${input.providerClass}`,
    `occurred=${input.occurredAtApproximate}`
  ];
  if (input.contactedOfficialProvider !== undefined) {
    parts.push(`contacted_official_provider=${String(input.contactedOfficialProvider)}`);
  }
  if (input.paymentAuthorisedUnderDeception !== undefined) {
    parts.push(
      `payment_authorised_under_deception=${String(input.paymentAuthorisedUnderDeception)}`
    );
  }
  return `USER_ATTESTED incident signal (${parts.join("; ")})`;
}

/**
 * Builds immediate official triage guidance and a safe self_attestation evidence envelope (N16, AT-085, AT-086).
 */
export function buildIncidentTriageAndEnvelope(
  input: CreateIncidentSignalInput,
  workspaceId: string,
  options: {
    nowIso?: string;
    provenanceClass?: ProvenanceClass;
    retentionDays?: number;
  } = {}
): IncidentTriageAndEnvelope {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const provenanceClass: ProvenanceClass = options.provenanceClass ?? "REAL";
  const retentionDays = options.retentionDays ?? 90;

  const expiresDate = new Date(Date.parse(nowIso) + retentionDays * 24 * 60 * 60 * 1000);
  const retentionExpiresAt = expiresDate.toISOString();

  const safeSummary = buildSafeSummary(input);
  const contentHash = crypto.createHash("sha256").update(safeSummary).digest("hex");
  const evidenceId = newId("evidence");
  const signalId = newId("scenarioSignal");

  const evidenceItem: EvidenceItemRecord = {
    id: evidenceId,
    workspaceId,
    connectorId: "user_self_attestation",
    sourceClass: "self_attestation",
    canonicalSourceUri: `phantom://self-attestation/${signalId}`,
    contentHash,
    retrievedAt: nowIso,
    temporalPrecision: input.occurredAtApproximate === "unknown" ? "unknown" : "window",
    provenanceClass,
    safeExcerpt: safeSummary,
    redactionStatus: "clean",
    status: "accepted",
    retentionExpiresAt,
    createdAt: nowIso
  };

  const signalRecord: ScenarioSignalRecord = {
    id: signalId,
    workspaceId,
    signalType: input.signalType,
    incidentType: input.incidentType,
    providerClass: input.providerClass,
    basis: "USER_ATTESTED",
    safeSummary,
    occurredAtApproximate: input.occurredAtApproximate,
    recordedAt: nowIso,
    evidenceIds: [evidenceId],
    retentionExpiresAt
  };

  return {
    triage: selectTriageGuidance(input),
    envelope: {
      sourceClass: "self_attestation",
      basisClass: "USER_ATTESTED",
      provenanceClass,
      safeSummary,
      evidenceItem,
      signalRecord
    }
  };
}
