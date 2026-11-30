import { buildApp } from "../apps/api/src/app.js";
import { createInMemoryRepositories } from "@phantom/db";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Stage 3 demonstration failed: ${message}`);
}

async function main(): Promise<void> {
  process.env.PHANTOM_DEMO_OTP_STUB = "true";
  const repos = createInMemoryRepositories();
  const app = await buildApp({ repos, allowDemoOtpStub: true });
  const email = "aarav.demo@phantom-test.invalid";
  let sessionToken = "";

  async function request<T>(method: "GET" | "POST", url: string, payload?: unknown): Promise<{ status: number; body: T }> {
    const pending = app.inject({
      method,
      url,
      headers: {
        ...(sessionToken ? { cookie: `phantom_session=${sessionToken}` } : {}),
        ...(payload === undefined ? {} : { "content-type": "application/json" })
      },
      payload: payload === undefined ? undefined : JSON.stringify(payload)
    }) as unknown as Promise<{ statusCode: number; json<U>(): U }>;
    const response = await pending;
    const body = response.json<T>();
    if (response.statusCode >= 400) {
      throw new Error(`Stage 3 request failed: ${method} ${url} (${response.statusCode})`);
    }
    return { status: response.statusCode, body };
  }

  try {
    await request("POST", "/api/v1/auth/magic-link", { email });
    const authenticated = await request<{ workspace_id: string; session_token: string }>(
      "POST", "/api/v1/auth/verify", { email, code: "123456" }
    );
    sessionToken = authenticated.body.session_token;
    assert(authenticated.body.workspace_id && sessionToken, "synthetic account authentication");

    const createdAnchor = await request<{ id: string; status: string }>("POST", "/api/v1/me/anchors", {
      anchor_type: "email", value: email
    });
    await request("POST", `/api/v1/me/anchors/${createdAnchor.body.id}/challenge`, { method: "email_link" });
    const verifiedAnchor = await request<{ status: string }>(
      "POST", `/api/v1/me/anchors/${createdAnchor.body.id}/verify`, { challenge_code: "654321" }
    );
    assert(verifiedAnchor.body.status === "verified", "verified synthetic email anchor");

    const createdPhone = await request<{ id: string }>("POST", "/api/v1/me/anchors", {
      anchor_type: "phone", value: "+15555550123"
    });
    await request("POST", `/api/v1/me/anchors/${createdPhone.body.id}/challenge`, { method: "phone_otp" });
    const verifiedPhone = await request<{ status: string }>(
      "POST", `/api/v1/me/anchors/${createdPhone.body.id}/verify`, { challenge_code: "654321" }
    );
    assert(verifiedPhone.body.status === "verified", "verified synthetic phone anchor");

    await request("POST", "/api/v1/me/consent", {
      scope_version: "stage3-synthetic-v1",
      policy_version: "stage3-synthetic-v1",
      allowed_anchor_ids: [createdAnchor.body.id, createdPhone.body.id],
      allowed_connector_ids: ["planted_demo", "synthetic_dossier", "public_document_index"],
      allow_synthetic_demo: true
    });
    await request("POST", "/api/v1/me/accounts", {
      provider_class: "primary_email",
      label: "Synthetic primary email account",
      criticality_class: "primary_email_hub",
      depends_on_anchor_id: createdAnchor.body.id,
      dependency_types: ["recovery-channel", "OTP"]
    });
    await request("POST", "/api/v1/me/accounts", {
      provider_class: "telecom_mobile",
      label: "Synthetic mobile account",
      criticality_class: "telecom_number",
      depends_on_anchor_id: createdPhone.body.id,
      dependency_types: ["OTP", "recovery-channel"]
    });
    await request("POST", "/api/v1/me/accounts", {
      provider_class: "payments_upi",
      label: "Synthetic UPI account",
      criticality_class: "payments",
      depends_on_anchor_id: createdPhone.body.id,
      dependency_types: ["OTP", "device-binding"]
    });

    const scan = await request<{ scan: { id: string; status: string } }>("POST", "/api/v1/me/scans", {
      anchor_ids: [createdAnchor.body.id, createdPhone.body.id],
      connector_ids: ["planted_demo", "synthetic_dossier", "public_document_index"],
      mode: "synthetic",
      consent_version: "stage3-synthetic-v1",
      idempotency_key: "stage3-synthetic-scan-001"
    });
    assert(["succeeded", "partial"].includes(scan.body.scan.status), "scan completed with cached synthetic connectors");

    const evidence = await request<{ items: Array<{ provenanceClass?: string }> }>("GET", "/api/v1/me/evidence");
    assert(evidence.body.items.length > 0, "evidence persisted after in-memory redaction gate");
    const discoveries = await request<{ discoveries: unknown[] }>("GET", "/api/v1/me/discoveries");
    const findings = await request<{ findings: unknown[] }>("GET", "/api/v1/me/findings");
    const claims = await repos.graph.listClaims(authenticated.body.workspace_id);
    const baseline = await request<{ assessment: Record<string, unknown> }>("POST", "/api/v1/me/assessments", {});
    const assessment = baseline.body.assessment as {
      assessmentId: string;
      compositeRisk: { factors: unknown[] };
      postureCounterfactuals: Array<{ outcomeBasis: string; verifiedRealWorldChange: boolean }>;
      relevantThreatScenarios: unknown[];
      authAndRecoveryWeaknesses: unknown[];
      crossExposureRelationships: unknown[];
      evidenceAndProvenanceIndex: Array<{ provenanceClass: string }>;
    };
    assert(assessment.assessmentId, "assessment persisted");
    assert(discoveries.body.discoveries.length > 0, "cross-source discovery emitted from synthetic public-document evidence and a verified mobile dependency hub");
    assert(assessment.compositeRisk.factors.length > 0, "composite risk has factor explanations");
    assert(assessment.evidenceAndProvenanceIndex.every((item) => ["PLANTED", "SYNTHETIC"].includes(item.provenanceClass)), "all demo evidence remains labelled synthetic or planted");
    assert(assessment.postureCounterfactuals.every((item) => item.outcomeBasis === "MODELLED_OUTCOME" && item.verifiedRealWorldChange === false), "counterfactuals stay modelled-only");
    await request("GET", `/api/v1/me/assessments/${assessment.assessmentId}/relationships`);
    await request("GET", `/api/v1/me/assessments/${assessment.assessmentId}/scenarios`);
    await request("GET", `/api/v1/me/assessments/${assessment.assessmentId}/risk-breakdown`);
    await request("POST", `/api/v1/me/assessments/${assessment.assessmentId}/counterfactuals`, {});
    const weaknesses = await request<{ weaknesses: { weaknessClusters?: unknown[] } }>("GET", "/api/v1/me/weaknesses");
    await request("POST", "/api/v1/me/counterfactuals/simulate", {
      control_keys: ["decouple_sms_recovery_to_authenticator_or_passkey"]
    });
    await request("GET", "/api/v1/me/posture/drift");
    await request("GET", "/api/v1/me/preventive-plan");
    await request("GET", "/api/v1/advisories/india");
    await request("POST", "/api/v1/me/defences", { action_template_id: "review_sanchar_saathi_tafcop_connections" });
    const subsequentScan = await request<{ scan: { status: string } }>("POST", "/api/v1/me/scans", {
      anchor_ids: [createdAnchor.body.id, createdPhone.body.id],
      connector_ids: ["planted_demo", "synthetic_dossier", "public_document_index"],
      mode: "synthetic",
      consent_version: "stage3-synthetic-v1",
      idempotency_key: "stage3-synthetic-scan-002"
    });
    assert(["succeeded", "partial"].includes(subsequentScan.body.scan.status), "subsequent comparable scan completed");
    const lifecycle = await request<{ lifecycle: unknown[] }>("GET", "/api/v1/me/exposures/lifecycle");
    assert(lifecycle.body.lifecycle.length > 0, "exposure lifecycle persisted across comparable scans");
    await request("GET", "/api/v1/me/posture/evolution");
    const followup = await request<{ assessment: { assessmentId: string } }>("POST", "/api/v1/me/assessments", {});
    const comparison = await request<{ comparison: unknown }>("GET", "/api/v1/me/assessments/compare");
    const interventions = await request<{ outcomes: Array<{ verificationLevel: string; effectivenessStatus: string }> }>("GET", "/api/v1/me/interventions/effectiveness");

    assert(comparison.body.comparison, "assessment comparison returned");
    assert(interventions.body.outcomes.length > 0, "intervention outcome tracked through reassessment");
    assert(interventions.body.outcomes.every((outcome) => outcome.verificationLevel === "V1" && outcome.effectivenessStatus !== "effective_verified"), "self-attested intervention is never reported as independently verified");
    console.log(JSON.stringify({
      demo: "synthetic_backend_cycle",
      workspaceId: authenticated.body.workspace_id,
      scanStatus: scan.body.scan.status,
      subsequentScanStatus: subsequentScan.body.scan.status,
      evidenceCount: evidence.body.items.length,
      discoveryCount: discoveries.body.discoveries.length,
      findingCount: findings.body.findings.length,
      typedClaimCount: claims.length,
      typedClaimKinds: [...new Set(claims.map((claim) => claim.claimType))],
      identityRelationships: assessment.crossExposureRelationships.length,
      alaRfmWeaknesses: assessment.authAndRecoveryWeaknesses.length,
      weaknessModelCalculated: Boolean(weaknesses.body.weaknesses),
      itslScenarios: assessment.relevantThreatScenarios.length,
      compositeRiskFactors: assessment.compositeRisk.factors.length,
      counterfactualCount: assessment.postureCounterfactuals.length,
      followupAssessmentId: followup.body.assessment.assessmentId,
      interventionCount: interventions.body.outcomes.length,
      lifecycleRecordCount: lifecycle.body.lifecycle.length,
      comparison: "returned",
      providerNetworkCalls: 0,
      aadhaarPersisted: false
    }, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Stage 3 demonstration failed.");
  process.exitCode = 1;
});
