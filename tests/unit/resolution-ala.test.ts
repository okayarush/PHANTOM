import { describe, expect, it } from "vitest";
import {
  DEFAULT_DOSSIER_BASELINE_PROFILE,
  type AccountDeclarationRecord,
  type ClaimRecord
} from "@phantom/domain";
import { compareIndianNames, resolveClaims } from "@phantom/resolution";
import { evaluateAla } from "@phantom/ala";
import { loadDefaultKfd, loadRfmFromYaml } from "@phantom/rfm";

const SAMPLE_RFM_YAML = `
model_id: rfm-test-primary-email
version: "1.0.0"
provider_class: primary_email
status: published
jurisdiction: IN
last_verified_at: "2026-11-25"
review_owner: security-team
confidence: 0.9
criticality_class: primary_email_hub
source_refs:
  - source_id: "src_1"
    title: "Provider Recovery Docs"
    url: "https://support.example.com/recovery"
    accessed_at: "2026-11-25"
routes:
  - route_id: route_sms_recovery
    description: "SMS OTP Recovery"
    conditions:
      - condition_id: cond_email_id
        factor_type: knowledge
        attribute_class: email_address
        required: true
      - condition_id: cond_sms_otp
        factor_type: possession
        attribute_class: registered_mobile_control
        required: true
        independence_group: telecom_sim
  - route_id: route_passkey_only
    description: "Hardware Passkey Recovery"
    conditions:
      - condition_id: cond_passkey
        factor_type: possession
        attribute_class: authenticator_or_passkey_control
        required: true
        independence_group: hardware_key
`;

const LOW_CONF_RFM_YAML = `
model_id: rfm-test-low-conf
version: "1.0.0"
provider_class: banking_access
status: published
jurisdiction: IN
last_verified_at: "2026-11-25"
review_owner: security-team
confidence: 0.35
criticality_class: payments
source_refs:
  - source_id: "src_2"
    title: "Bank Recovery Docs"
    url: "https://bank.example.com/recovery"
    accessed_at: "2026-11-25"
routes:
  - route_id: route_bank_knowledge
    description: "Knowledge-only Recovery"
    conditions:
      - condition_id: cond_dob
        factor_type: knowledge
        attribute_class: dob_or_age_band
        required: true
`;

const UNKNOWN_COND_RFM_YAML = `
model_id: rfm-test-unknown
version: "1.0.0"
provider_class: payments_upi
status: published
jurisdiction: IN
last_verified_at: "2026-11-25"
review_owner: security-team
confidence: 0.85
criticality_class: payments
source_refs:
  - source_id: "src_3"
    title: "UPI Device Binding Docs"
    url: "https://upi.example.com/recovery"
    accessed_at: "2026-11-25"
routes:
  - route_id: route_unknown_device
    description: "Unknown Device Binding"
    conditions:
      - condition_id: cond_device_binding
        factor_type: possession
        attribute_class: unknown_attribute
        required: true
        independence_group: device
`;

function makeAccount(
  providerClass: AccountDeclarationRecord["providerClass"] = "primary_email"
): AccountDeclarationRecord {
  return {
    id: "acc_test_001",
    workspaceId: "ws_test_001",
    providerClass,
    label: "Test Account",
    criticalityClass: "primary_email_hub",
    dependencyTypes: ["OTP", "recovery-channel"],
    declaredAt: "2026-11-25T00:00:00.000Z"
  };
}

describe("Unit: Resolution & ALA Engine (AT-030..AT-037)", () => {
  it("AT-030: shared common Indian name alone does not merge into T0/T1/T2", () => {
    const claim: ClaimRecord = {
      id: "clm_common_name_1",
      workspaceId: "ws_test_001",
      claimType: "person_name",
      normalisedValueRef: "name:rahul sharma",
      displayValue: "Rahul Sharma",
      evidenceIds: ["evd_001"],
      provenanceClass: "REAL",
      basisClass: "OBSERVED",
      resolutionStatus: "unresolved",
      metadata: { name: "Rahul Sharma" },
      createdAt: "2026-11-25T00:00:00.000Z"
    };

    const out = resolveClaims({
      workspaceId: "ws_test_001",
      subjectAnchors: [
        {
          id: "anc_email_1",
          type: "email",
          value: "rahul.verma.99@phantom-demo.example",
          status: "verified"
        }
      ],
      subjectNames: ["Rahul Sharma"],
      claims: [claim]
    });

    const decision = out.decisions[0]!;
    // Name-only match without verified anchor or corroborating context remains a low-confidence T3 candidate
    expect(decision.tier).toBe("T3");
    expect(decision.status).toBe("candidate");
    expect(decision.allowsHighSeverity).toBe(false);
    expect(out.rejectedNamesakeCount).toBe(0);
  });

  it("AT-031: Indic transliteration match is capped at T2 (never T0 or T1)", () => {
    const cmp = compareIndianNames("आरव शर्मा", "Aarav Sharma");
    expect(cmp.phoneticTransliterationMatch).toBe(true);

    const claim: ClaimRecord = {
      id: "clm_indic_1",
      workspaceId: "ws_test_001",
      claimType: "person_name",
      normalisedValueRef: "name:आरव शर्मा",
      displayValue: "आरव शर्मा",
      evidenceIds: ["evd_002"],
      provenanceClass: "REAL",
      basisClass: "OBSERVED",
      resolutionStatus: "unresolved",
      metadata: { name: "आरव शर्मा" },
      createdAt: "2026-11-25T00:00:00.000Z"
    };

    const out = resolveClaims({
      workspaceId: "ws_test_001",
      subjectAnchors: [
        {
          id: "anc_email_2",
          type: "email",
          value: "aarav.sharma@phantom-demo.example",
          status: "verified"
        }
      ],
      subjectNames: ["Aarav Sharma"],
      claims: [claim]
    });

    const decision = out.decisions[0]!;
    expect(["T2", "T3", "T4"]).toContain(decision.tier);
    expect(decision.tier).not.toBe("T0");
    expect(decision.tier).not.toBe("T1");
  });

  it("AT-032: contradictory context prevents high severity", () => {
    // 1. Uncorroborated city mismatch alone (without confirmed conflict) stays candidate, not contradicted
    const uncorroboratedCityClaim: ClaimRecord = {
      id: "clm_city_uncorroborated",
      workspaceId: "ws_test_001",
      claimType: "person_name",
      normalisedValueRef: "name:aarav demo",
      displayValue: "Aarav Demo",
      evidenceIds: ["evd_003"],
      provenanceClass: "REAL",
      basisClass: "OBSERVED",
      resolutionStatus: "unresolved",
      metadata: {
        city: "Hyderabad"
      },
      createdAt: "2026-11-25T00:00:00.000Z"
    };

    const uncorroboratedOut = resolveClaims({
      workspaceId: "ws_test_001",
      subjectAnchors: [],
      subjectNames: ["Aarav Demo"],
      subjectContexts: [{ kind: "city", value: "Bengaluru" }],
      claims: [uncorroboratedCityClaim]
    });
    expect(uncorroboratedOut.decisions[0]!.status).toBe("candidate");
    expect(uncorroboratedOut.decisions[0]!.allowsHighSeverity).toBe(false);

    // 2. Genuine contradictory evidence produces contradicted at T4 and blocks high severity
    const claim: ClaimRecord = {
      id: "clm_contradict_1",
      workspaceId: "ws_test_001",
      claimType: "public_contact_exposure",
      normalisedValueRef: "anchor:email:aarav.demo@phantom-demo.example",
      displayValue: "aarav.demo@phantom-demo.example",
      evidenceIds: ["evd_003"],
      provenanceClass: "REAL",
      basisClass: "OBSERVED",
      resolutionStatus: "unresolved",
      metadata: {
        email: "aarav.demo@phantom-demo.example",
        incompatibleDates: true,
        contradictionReason: "conflicting_timeline_dates"
      },
      createdAt: "2026-11-25T00:00:00.000Z"
    };

    const resOut = resolveClaims({
      workspaceId: "ws_test_001",
      subjectAnchors: [
        {
          id: "anc_email_3",
          type: "email",
          value: "aarav.demo@phantom-demo.example",
          status: "verified"
        }
      ],
      subjectContexts: [{ kind: "city", value: "Bengaluru" }],
      claims: [claim]
    });

    expect(resOut.decisions[0]!.allowsHighSeverity).toBe(false);
    expect(resOut.decisions[0]!.tier).toBe("T4");
    expect(resOut.decisions[0]!.status).toBe("contradicted");

    const kfd = loadDefaultKfd();
    const rfm = loadRfmFromYaml(LOW_CONF_RFM_YAML);
    const alaOut = evaluateAla({
      workspaceId: "ws_test_001",
      account: makeAccount("banking_access"),
      rfm,
      kfd,
      hasContradiction: true,
      now: "2026-11-30T10:00:00.000Z"
    });
    expect(["Low", "Low-Medium", "Medium"]).toContain(alaOut.severity);
  });

  it("AT-033: unknown RFM condition remains unknown (not assumed breached)", () => {
    const kfd = loadDefaultKfd();
    const rfm = loadRfmFromYaml(UNKNOWN_COND_RFM_YAML);
    const alaOut = evaluateAla({
      workspaceId: "ws_test_001",
      account: makeAccount("payments_upi"),
      rfm,
      kfd,
      now: "2026-11-30T10:00:00.000Z"
    });

    expect(alaOut.routes[0]!.hasUnknownRequiredCondition).toBe(true);
    expect(alaOut.routes[0]!.collapsesAtTier).toBeNull();
  });

  it("AT-034: possession barriers are immune to K2/K3 knowledge-only tiers", () => {
    const kfd = loadDefaultKfd();
    const rfm = loadRfmFromYaml(SAMPLE_RFM_YAML);
    const alaOut = evaluateAla({
      workspaceId: "ws_test_001",
      account: makeAccount("primary_email"),
      rfm,
      kfd,
      dossierProfile: {
        ...DEFAULT_DOSSIER_BASELINE_PROFILE,
        payment_attribute_class_assumed_known: true
      },
      now: "2026-11-30T10:00:00.000Z"
    });

    const passkeyRoute = alaOut.routes.find((r) => r.routeId === "route_passkey_only")!;
    expect(passkeyRoute).toBeDefined();
    expect(passkeyRoute.conditions[0]!.statesByTier["K2"]).not.toBe("breached");
    expect(passkeyRoute.conditions[0]!.statesByTier["K3"]).not.toBe("breached");
    expect(passkeyRoute.collapsesAtTier).toBeNull();
  });

  it("AT-035: RFM confidence < 0.5 caps severity at Medium", () => {
    const kfd = loadDefaultKfd();
    const rfm = loadRfmFromYaml(LOW_CONF_RFM_YAML);
    const alaOut = evaluateAla({
      workspaceId: "ws_test_001",
      account: makeAccount("banking_access"),
      rfm,
      kfd,
      resolutionTierConfidence: 0.95,
      sourceReliability: 0.95,
      now: "2026-11-30T10:00:00.000Z"
    });

    expect(alaOut.confidence).toBeLessThan(0.5);
    expect(alaOut.modelConfidence).toBe("low");
    expect(alaOut.severityCappedAtMedium).toBe(true);
    expect(["Low", "Low-Medium", "Medium"]).toContain(alaOut.severity);
  });

  it("AT-036: toggling dossier assumptions deterministically recomputes ALA", () => {
    const kfd = loadDefaultKfd();
    const rfm = loadRfmFromYaml(LOW_CONF_RFM_YAML);

    const outDisabled = evaluateAla({
      workspaceId: "ws_test_001",
      account: makeAccount("banking_access"),
      rfm,
      kfd,
      dossierProfile: {
        ...DEFAULT_DOSSIER_BASELINE_PROFILE,
        age_band_class_assumed_known: false
      },
      now: "2026-11-30T10:00:00.000Z"
    });

    const outEnabled = evaluateAla({
      workspaceId: "ws_test_001",
      account: makeAccount("banking_access"),
      rfm,
      kfd,
      dossierProfile: {
        ...DEFAULT_DOSSIER_BASELINE_PROFILE,
        age_band_class_assumed_known: true
      },
      now: "2026-11-30T10:00:00.000Z"
    });

    expect(outDisabled.assumptionsUsed).not.toEqual(outEnabled.assumptionsUsed);
    expect(outEnabled.assumptionsUsed.some((a) => a.includes("age_band_class_assumed_known"))).toBe(true);
    expect(outEnabled.routes[0]!.collapsesAtTier).not.toBeNull();
  });

  it("AT-037: byte-equivalent ALA determinism across repeated runs", () => {
    const kfd = loadDefaultKfd();
    const rfm = loadRfmFromYaml(SAMPLE_RFM_YAML);
    const input = {
      workspaceId: "ws_test_001",
      account: makeAccount("primary_email"),
      rfm,
      kfd,
      dossierProfile: DEFAULT_DOSSIER_BASELINE_PROFILE,
      now: "2026-11-30T10:00:00.000Z"
    };

    const run1 = JSON.stringify(evaluateAla(input));
    const run2 = JSON.stringify(evaluateAla(input));
    expect(run1).toBe(run2);
  });
});
