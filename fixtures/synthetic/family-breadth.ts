import type { ThreatFamily } from "@phantom/domain";

export interface ThreatFamilyBreadthFixture {
  family: ThreatFamily;
  seedScenarioKeys: string[];
  syntheticInputNotes: string;
  expectedCoverageModes: string[];
}

/**
 * 9-family breadth fixture suite (AT-093).
 * Covers all 9 ThreatFamily values from @phantom/domain.
 */
export const NINE_FAMILY_BREADTH_FIXTURES: readonly ThreatFamilyBreadthFixture[] = [
  {
    family: "telecom_number_control",
    seedScenarioKeys: ["IN-TEL-001", "IN-TEL-002", "IN-TEL-003"],
    syntheticInputNotes: "Verified mobile anchor + multi-account OTP dependency + Sanchar Saathi guidance.",
    expectedCoverageModes: ["known_in_scope", "unsupported_by_product"]
  },
  {
    family: "digital_payment_manipulation",
    seedScenarioKeys: ["IN-PAY-001", "IN-PAY-002", "IN-PAY-003", "IN-PAY-004"],
    syntheticInputNotes: "Declared UPI/bank account + APP deception distinction + AEPS unsupported integration.",
    expectedCoverageModes: ["known_in_scope", "not_yet_modelled", "unsupported_by_product"]
  },
  {
    family: "identity_kyc_misuse",
    seedScenarioKeys: ["IN-IDN-001", "IN-IDN-002"],
    syntheticInputNotes: "User-attested UIDAI authentication concern with zero Aadhaar/VID storage.",
    expectedCoverageModes: ["known_in_scope"]
  },
  {
    family: "social_engineering_coercion",
    seedScenarioKeys: ["IN-SOC-001", "IN-SOC-002", "IN-SOC-003"],
    syntheticInputNotes: "I4C Digital Arrest advisory + public contact context without scam-script generation.",
    expectedCoverageModes: ["known_in_scope"]
  },
  {
    family: "device_app_compromise",
    seedScenarioKeys: ["IN-DEV-001", "IN-DEV-002"],
    syntheticInputNotes: "CERT-In RTO/e-Challan APK advisory + screen-sharing guidance without device scan claims.",
    expectedCoverageModes: ["known_in_scope"]
  },
  {
    family: "messaging_social_identity",
    seedScenarioKeys: ["IN-ACC-001", "IN-ACC-002"],
    syntheticInputNotes: "Messaging linked-device/recovery exposure + unverified impersonation candidate.",
    expectedCoverageModes: ["known_in_scope"]
  },
  {
    family: "public_data_reputation",
    seedScenarioKeys: ["IN-DAT-001", "IN-DAT-002"],
    syntheticInputNotes: "Planted public web contact bio + breach-linked email placeholder.",
    expectedCoverageModes: ["known_in_scope"]
  },
  {
    family: "employment_marketplace_relationship",
    seedScenarioKeys: ["IN-EMP-001", "IN-REL-001"],
    syntheticInputNotes: "P1 draft taxonomy placeholders surfaced explicitly as UNASSESSED.",
    expectedCoverageModes: ["not_yet_modelled"]
  },
  {
    family: "business_professional_identity",
    seedScenarioKeys: ["IN-BIZ-001", "IN-BIZ-002"],
    syntheticInputNotes: "P1 consenting-team placeholders surfaced explicitly as UNASSESSED.",
    expectedCoverageModes: ["not_yet_modelled"]
  }
];
