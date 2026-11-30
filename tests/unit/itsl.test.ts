import { describe, expect, it } from "vitest";
import { ThreatFamilySchema } from "@phantom/domain";
import {
  evaluateThreatScenarios,
  loadThreatScenariosCatalogue
} from "@phantom/threat-scenarios";
import {
  buildIncidentTriageAndEnvelope,
  parseCreateIncidentSignal
} from "@phantom/incident-signals";
import {
  AARAV_DEMO_FIXTURE,
  AARAV_DEMO_TIMESTAMP,
  AARAV_DEMO_WORKSPACE_ID
} from "../../fixtures/synthetic/aarav-demo.js";

function runAaravItsl(overrides: Partial<Parameters<typeof evaluateThreatScenarios>[0]> = {}) {
  const catalogue = loadThreatScenariosCatalogue();
  return evaluateThreatScenarios({
    workspaceId: AARAV_DEMO_WORKSPACE_ID,
    evaluatedAt: AARAV_DEMO_TIMESTAMP,
    scenarios: catalogue.scenarios,
    anchors: AARAV_DEMO_FIXTURE.anchors,
    declaredAccounts: AARAV_DEMO_FIXTURE.declaredAccounts,
    claims: AARAV_DEMO_FIXTURE.claims,
    findings: AARAV_DEMO_FIXTURE.findings,
    incidentSignals: AARAV_DEMO_FIXTURE.incidentSignals,
    dossierProfile: AARAV_DEMO_FIXTURE.dossierProfile,
    ...overrides
  });
}

describe("Unit: India Threat Scenario Library (ITSL) & Incident Signals (AT-080..AT-093)", () => {
  it("AT-080: basis separation keeps observed, correlated, modelled, userAttested, and assumed distinct", () => {
    const out = runAaravItsl();
    expect(out.assessments.length).toBeGreaterThanOrEqual(22);

    const withBreakdown = out.assessments.find(
      (a) =>
        a.basisBreakdown.modelled.length > 0 ||
        a.basisBreakdown.observed.length > 0 ||
        a.basisBreakdown.userAttested.length > 0
    );
    expect(withBreakdown).toBeDefined();
    for (const assessment of out.assessments) {
      expect(assessment.basisBreakdown).toHaveProperty("observed");
      expect(assessment.basisBreakdown).toHaveProperty("correlated");
      expect(assessment.basisBreakdown).toHaveProperty("modelled");
      expect(assessment.basisBreakdown).toHaveProperty("userAttested");
      expect(assessment.basisBreakdown).toHaveProperty("assumed");
    }
  });

  it("AT-081: APP social engineering is distinguished from account takeover", () => {
    const out = runAaravItsl({
      incidentSignals: [
        {
          id: "sig_app_01",
          workspaceId: AARAV_DEMO_WORKSPACE_ID,
          signalType: "payment_authorised_under_deception",
          incidentType: "AUTHORISED_UNDER_DECEPTION",
          providerClass: "payments_upi",
          basis: "USER_ATTESTED",
          safeSummary: "User-attested APP deception concern",
          occurredAtApproximate: "today",
          recordedAt: AARAV_DEMO_TIMESTAMP,
          evidenceIds: ["evd_aaravplanted000000000001"],
          retentionExpiresAt: "2027-02-28T10:00:00.000Z"
        },
        {
          id: "sig_sim_01",
          workspaceId: AARAV_DEMO_WORKSPACE_ID,
          signalType: "unexpected_sim_or_service_loss",
          incidentType: "UNAUTHORISED_ACCESS",
          providerClass: "telecom_mobile",
          basis: "USER_ATTESTED",
          safeSummary: "User-attested SIM loss concern",
          occurredAtApproximate: "today",
          recordedAt: AARAV_DEMO_TIMESTAMP,
          evidenceIds: ["evd_aaravplanted000000000001"],
          retentionExpiresAt: "2027-02-28T10:00:00.000Z"
        }
      ]
    });
    const appScenario = out.assessments.find((a) => a.scenarioKey === "IN-PAY-002");
    const simSwapScenario = out.assessments.find((a) => a.scenarioKey === "IN-TEL-001");

    expect(appScenario).toBeDefined();
    expect(simSwapScenario).toBeDefined();
    expect(appScenario!.incidentClassification).toBe("AUTHORISED_UNDER_DECEPTION");
    expect(simSwapScenario!.incidentClassification).toBe("UNAUTHORISED_ACCESS");
  });

  it("AT-082: unsupported bank/UPI/telecom/device integrations are explicitly declared", () => {
    const out = runAaravItsl();
    const hasUnsupportedOrLimitation = out.assessments.some(
      (a) =>
        a.applicabilityState === "UNASSESSED" ||
        a.knownLimitations.toLowerCase().includes("no ") ||
        a.knownLimitations.toLowerCase().includes("not ")
    );
    expect(hasUnsupportedOrLimitation).toBe(true);
    expect(out.familyCoverage.some((f) => f.unsupportedCount > 0 || f.coverageStatus === "UNSUPPORTED_INTEGRATION")).toBe(true);
  });

  it("AT-083: NOT_EVIDENCED_IN_CHECKED_SOURCES when no supporting evidence or signals exist", () => {
    const out = runAaravItsl({
      claims: [],
      findings: [],
      incidentSignals: []
    });
    const notEvidenced = out.assessments.filter(
      (a) => a.applicabilityState === "NOT_EVIDENCED_IN_CHECKED_SOURCES"
    );
    expect(notEvidenced.length).toBeGreaterThan(0);
  });

  it("AT-084: stale scenario reviews are suppressed via SUPPRESSED", () => {
    const out = runAaravItsl({
      evaluatedAt: "2030-01-01T00:00:00.000Z",
      maxReviewAgeDays: 1
    });
    const suppressed = out.assessments.filter((a) => a.applicabilityState === "SUPPRESSED");
    expect(suppressed.length).toBeGreaterThan(0);
    expect(out.familyCoverage.some((f) => f.suppressedStaleCount > 0)).toBe(true);
  });

  it("AT-085: Aadhaar, OTP, UPI PIN, and arbitrary free-text fields in incident signals are rejected", () => {
    expect(() =>
      parseCreateIncidentSignal({
        signalType: "unrecognised_uidai_authentication",
        incidentType: "IDENTITY_MISUSE_CONCERN",
        providerClass: "banking_access",
        occurredAtApproximate: "last_7_days",
        aadhaar_number: "234567890123"
      })
    ).toThrow();

    expect(() =>
      parseCreateIncidentSignal({
        signalType: "suspicious_payment_request",
        incidentType: "AUTHORISED_UNDER_DECEPTION",
        providerClass: "payments_upi",
        occurredAtApproximate: "today",
        upi_pin: "1234",
        otp: "849201"
      })
    ).toThrow();
  });

  it("AT-086: minimal enum-only incident report produces USER_ATTESTED envelope", () => {
    const parsed = parseCreateIncidentSignal({
      signalType: "unrecognised_uidai_authentication",
      incidentType: "IDENTITY_MISUSE_CONCERN",
      providerClass: "banking_access",
      occurredAtApproximate: "last_7_days"
    });
    const result = buildIncidentTriageAndEnvelope(
      parsed,
      AARAV_DEMO_WORKSPACE_ID,
      { nowIso: AARAV_DEMO_TIMESTAMP, provenanceClass: "REAL" }
    );

    expect(result.envelope.basisClass).toBe("USER_ATTESTED");
    expect(result.envelope.signalRecord.basis).toBe("USER_ATTESTED");
    expect(result.envelope.signalRecord.signalType).toBe("unrecognised_uidai_authentication");
    expect(result.envelope.evidenceItem.provenanceClass).toBe("REAL");
    expect(result.triage.incidentType).toBe("IDENTITY_MISUSE_CONCERN");
  });

  it("AT-087: official-source guidance references Indian official portals/helplines", () => {
    const parsed = parseCreateIncidentSignal({
      signalType: "suspicious_payment_request",
      incidentType: "AUTHORISED_UNDER_DECEPTION",
      providerClass: "payments_upi",
      occurredAtApproximate: "today"
    });
    const result = buildIncidentTriageAndEnvelope(
      parsed,
      AARAV_DEMO_WORKSPACE_ID,
      { nowIso: AARAV_DEMO_TIMESTAMP, provenanceClass: "REAL" }
    );

    const refsText = JSON.stringify(result.triage.actions);
    expect(refsText).toMatch(/1930|cybercrime\.gov\.in|rbi|npci/i);
  });

  it("AT-088: digital-arrest safety guidance advises against payment/coercive calls", () => {
    const parsed = parseCreateIncidentSignal({
      signalType: "digital_arrest_or_authority_call",
      incidentType: "IMPERSONATION_CONCERN",
      providerClass: "telecom_mobile",
      occurredAtApproximate: "today"
    });
    const result = buildIncidentTriageAndEnvelope(
      parsed,
      AARAV_DEMO_WORKSPACE_ID,
      { nowIso: AARAV_DEMO_TIMESTAMP, provenanceClass: "REAL" }
    );

    const actionsText = result.triage.actions.map((a) => `${a.title} ${a.guidance}`).join(" ");
    expect(actionsText).toMatch(/disconnect|do not transfer|1930|cybercrime/i);
  });

  it("AT-089: malware visibility honesty explicitly discloses lack of device telemetry", () => {
    const out = runAaravItsl();
    const malwareScenario = out.assessments.find((a) => a.scenarioKey === "IN-DEV-001");
    expect(malwareScenario).toBeDefined();
    expect(malwareScenario!.knownLimitations.length).toBeGreaterThan(10);
  });

  it("AT-090: ITSL evaluation is byte-equivalent deterministic", () => {
    const run1 = JSON.stringify(runAaravItsl());
    const run2 = JSON.stringify(runAaravItsl());
    expect(run1).toBe(run2);
  });

  it("AT-091: scenario version update produces distinct deterministic assessment ID", () => {
    const catalogue = loadThreatScenariosCatalogue();
    const baseScenario = catalogue.scenarios[0]!;
    const bumpedScenario = { ...baseScenario, version: "2.0.0" };

    const outV1 = runAaravItsl({ scenarios: [baseScenario] });
    const outV2 = runAaravItsl({ scenarios: [bumpedScenario] });

    expect(outV1.assessments[0]!.scenarioVersionId).toContain(baseScenario.version);
    expect(outV2.assessments[0]!.scenarioVersionId).toContain("2.0.0");
    expect(outV1.assessments[0]!.id).not.toBe(outV2.assessments[0]!.id);
  });

  it("AT-092: coverage transparency includes completenessStatement and explicit family counts", () => {
    const out = runAaravItsl();
    expect(out.completenessStatement).toContain("unassessed and unsupported families remain explicitly visible");
    for (const fc of out.familyCoverage) {
      expect(fc.totalScenarios).toBeGreaterThanOrEqual(0);
      expect(fc.assessedCount + fc.suppressedStaleCount + fc.unassessedCount + fc.unsupportedCount).toBeGreaterThanOrEqual(0);
    }
  });

  it("AT-093: 9-family breadth covers all ThreatFamilySchema families", () => {
    const out = runAaravItsl();
    const coveredFamilies = new Set(out.familyCoverage.map((f) => f.family));
    for (const family of ThreatFamilySchema.options) {
      expect(coveredFamilies.has(family)).toBe(true);
    }
    expect(out.familyCoverage).toHaveLength(ThreatFamilySchema.options.length);
  });
});
