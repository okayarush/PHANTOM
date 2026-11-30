import { describe, expect, it } from "vitest";
import { createInMemoryRepositories } from "@phantom/db";
import { buildApp } from "@phantom/api";

describe("End-to-End Redesigned Product User Journeys", () => {
  it("verifies Journey 1 (Exposure Discovery), Journey 2 (Copilot Multi-Finding Consequence), and Journey 3 (Defence Progress & Timeline)", async () => {
    const repos = createInMemoryRepositories();
    const app = await buildApp({ repos, allowDemoOtpStub: true });

    // Sign in
    await app.inject({
      method: "POST",
      url: "/api/v1/auth/magic-link",
      payload: { email: "journey@phantom-demo.example" }
    });
    const verifyRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/verify",
      payload: { email: "journey@phantom-demo.example", code: "123456" }
    });
    const cookie = String(verifyRes.headers["set-cookie"]).split(";")[0]!;

    // Add & verify anchor + declare recovery-dependent account
    const anchorRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/anchors",
      headers: { cookie },
      payload: { anchor_type: "phone", value: "+919876543210" }
    });
    const anchor = anchorRes.json() as { id: string };
    await app.inject({
      method: "POST",
      url: `/api/v1/me/anchors/${anchor.id}/challenge`,
      headers: { cookie }
    });
    await app.inject({
      method: "POST",
      url: `/api/v1/me/anchors/${anchor.id}/verify`,
      headers: { cookie },
      payload: { challenge_code: "654321" }
    });

    const accRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/accounts",
      headers: { cookie },
      payload: {
        provider_class: "primary_email",
        label: "Primary Email",
        criticality_class: "primary_email_hub",
        depends_on_anchor_id: anchor.id,
        dependency_types: ["OTP", "recovery-channel"]
      }
    });
    expect(accRes.statusCode).toBe(201);

    // Grant consent (hosted AI off by default) and run synthetic scan
    const consentRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/consent",
      headers: { cookie },
      payload: {
        scope_version: "2026.11.v1",
        policy_version: "2026.11.v1",
        allowed_anchor_ids: [anchor.id],
        allowed_connector_ids: ["planted_demo"],
        allow_synthetic_demo: true
      }
    });
    expect(consentRes.statusCode).toBe(201);

    const scanRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/scans",
      headers: { cookie },
      payload: {
        anchor_ids: [anchor.id],
        connector_ids: ["planted_demo"],
        mode: "synthetic",
        consent_version: "2026.11.v1",
        idempotency_key: "idem_journey_e2e_01"
      }
    });
    expect(scanRes.statusCode).toBe(201);

    // Journey 1: Discover an exposed piece of information on Identity Map with evidence
    const mapRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/identity-map",
      headers: { cookie }
    });
    expect(mapRes.statusCode).toBe(200);
    const map = mapRes.json() as {
      nodes: Array<{ id: string; kind: string; label: string; whyItMatters: string; evidenceIds: string[] }>;
      relationships: Array<{ id: string; from: string; to: string; label: string; whyItMatters: string }>;
      convergenceClusters: Array<{ id: string; title: string; whyCombinedMatters: string }>;
    };
    const exposureNode = map.nodes.find((n) => n.kind === "exposure");
    expect(exposureNode).toBeDefined();
    expect(exposureNode!.whyItMatters.length).toBeGreaterThan(10);
    expect(exposureNode!.evidenceIds.length).toBeGreaterThan(0);

    // Journey 2: Explore Correlation & Attack Intelligence + Ask Copilot about combined exposures
    const corrRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/correlation-intelligence",
      headers: { cookie }
    });
    expect(corrRes.statusCode).toBe(200);
    const corr = corrRes.json() as {
      briefings: Array<{ id: string; title: string; stages: { individualExposures: unknown[]; potentialConsequences: string[] } }>;
      indiaScenarios: Array<{ scenarioKey: string; verifiedSources: Array<{ url: string; lastCheckedAt: string }> }>;
    };
    expect(corr.indiaScenarios.length).toBeGreaterThanOrEqual(7);
    expect(corr.indiaScenarios[0]!.verifiedSources[0]!.lastCheckedAt).toBe("2026-11-30");

    const copilotRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/copilot/answer",
      headers: { cookie },
      payload: {
        question: "How could these exposures be combined and what could someone potentially do?",
        context: { kind: "node", id: exposureNode!.id, label: exposureNode!.label },
        history: []
      }
    });
    expect(copilotRes.statusCode).toBe(200);
    const copilot = copilotRes.json() as {
      answer: string;
      mode: string;
      evidenceIds: string[];
      limitations: string[];
    };
    expect(copilot.mode).toBe("deterministic");
    expect(copilot.evidenceIds.length).toBeGreaterThan(0);
    expect(copilot.limitations.length).toBeGreaterThan(0);

    // Journey 3: Follow a recommendation, simulate improvement, record V1/V2, verify Timeline
    const recsRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/recommendations",
      headers: { cookie }
    });
    expect(recsRes.statusCode).toBe(200);
    const recs = (recsRes.json() as { recommendations: Array<{ actionTemplateId: string }> }).recommendations;
    expect(recs.length).toBeGreaterThan(0);

    const templateId = recs[0]!.actionTemplateId;
    const simRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/counterfactuals/simulate",
      headers: { cookie },
      payload: { control_keys: [templateId] }
    });
    expect(simRes.statusCode).toBe(200);

    const claimRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/defences",
      headers: { cookie },
      payload: {
        action_template_id: templateId,
        proof_summary: "Authenticator app enabled for Primary Email"
      }
    });
    expect(claimRes.statusCode).toBe(200);

    const postureRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/posture",
      headers: { cookie }
    });
    expect(postureRes.statusCode).toBe(200);
    const posture = postureRes.json() as {
      verified_count: number;
      timeline: Array<{ eventType: string; summary: string }>;
    };
    expect(posture.verified_count).toBeGreaterThanOrEqual(1);
    expect(posture.timeline.some((ev) => ev.eventType === "defence_verification_upgraded")).toBe(true);

    await app.close();
  });
});
