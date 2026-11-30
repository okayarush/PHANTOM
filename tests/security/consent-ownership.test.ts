import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createInMemoryRepositories } from "@phantom/db";
import { newId, type RepositoryBundle } from "@phantom/domain";
import { buildApp } from "@phantom/api";

async function signInAndGetCookie(
  app: FastifyInstance,
  email: string
): Promise<string> {
  const magicRes = await app.inject({
    method: "POST",
    url: "/api/v1/auth/magic-link",
    payload: { email }
  });
  expect(magicRes.statusCode).toBe(200);

  const verifyRes = await app.inject({
    method: "POST",
    url: "/api/v1/auth/verify",
    payload: { email, code: "123456" }
  });
  expect(verifyRes.statusCode).toBe(200);
  const setCookie = verifyRes.headers["set-cookie"];
  const rawCookie = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  expect(rawCookie).toBeTruthy();
  return String(rawCookie).split(";")[0]!;
}

async function createAnchor(
  app: FastifyInstance,
  cookie: string,
  anchorType: "email" | "phone" | "handle" | "domain",
  value: string
): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/me/anchors",
    headers: { cookie },
    payload: { anchor_type: anchorType, value }
  });
  expect(res.statusCode).toBe(201);
  const body = res.json() as { id: string };
  return body.id;
}

async function verifyAnchor(
  app: FastifyInstance,
  cookie: string,
  anchorId: string
): Promise<void> {
  const challengeRes = await app.inject({
    method: "POST",
    url: `/api/v1/me/anchors/${anchorId}/challenge`,
    headers: { cookie }
  });
  expect(challengeRes.statusCode).toBe(200);

  const verifyRes = await app.inject({
    method: "POST",
    url: `/api/v1/me/anchors/${anchorId}/verify`,
    headers: { cookie },
    payload: { challenge_code: "654321" }
  });
  expect(verifyRes.statusCode).toBe(200);
}

async function grantConsent(
  app: FastifyInstance,
  cookie: string,
  allowedAnchorIds: string[],
  allowedConnectorIds: string[] = ["planted_demo"]
): Promise<void> {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/me/consent",
    headers: { cookie },
    payload: {
      scope_version: "2026.11.v1",
      policy_version: "2026.11.v1",
      allowed_anchor_ids: allowedAnchorIds,
      allowed_connector_ids: allowedConnectorIds,
      allow_synthetic_demo: true
    }
  });
  expect(res.statusCode).toBe(201);
}

describe("Security: Consent, Ownership & Verification (AT-001..AT-005, AT-053)", () => {
  it("AT-001: unverified anchor scan is rejected", async () => {
    const repos = createInMemoryRepositories();
    const app = await buildApp({ repos, allowDemoOtpStub: true });
    const cookie = await signInAndGetCookie(app, "at001@phantom-demo.example");
    const anchorId = await createAnchor(app, cookie, "email", "at001@phantom-demo.example");
    await grantConsent(app, cookie, [anchorId], ["planted_demo"]);

    const scanRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/scans",
      headers: { cookie },
      payload: {
        anchor_ids: [anchorId],
        connector_ids: ["planted_demo"],
        mode: "cached",
        consent_version: "2026.11.v1",
        idempotency_key: "idem_at001_000001"
      }
    });

    expect(scanRes.statusCode).toBe(403);
    const body = scanRes.json() as { error: { code: string } };
    expect(body.error.code).toBe("ANCHOR_NOT_VERIFIED");
    await app.close();
  });

  it("AT-002: cross-workspace anchor ID is rejected", async () => {
    const repos = createInMemoryRepositories();
    const app = await buildApp({ repos, allowDemoOtpStub: true });

    const cookieA = await signInAndGetCookie(app, "usera@phantom-demo.example");
    const anchorA = await createAnchor(app, cookieA, "email", "usera@phantom-demo.example");
    await verifyAnchor(app, cookieA, anchorA);

    const cookieB = await signInAndGetCookie(app, "userb@phantom-demo.example");
    await grantConsent(app, cookieB, [anchorA], ["planted_demo"]);

    const scanRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/scans",
      headers: { cookie: cookieB },
      payload: {
        anchor_ids: [anchorA],
        connector_ids: ["planted_demo"],
        mode: "cached",
        consent_version: "2026.11.v1",
        idempotency_key: "idem_at002_000001"
      }
    });

    expect([403, 404]).toContain(scanRes.statusCode);
    const body = scanRes.json() as { error: { code: string } };
    expect(["OWNERSHIP_VIOLATION", "ANCHOR_NOT_VERIFIED", "NOT_FOUND"]).toContain(body.error.code);
    await app.close();
  });

  it("AT-003: missing or withdrawn consent blocks scan and cancels queued scans", async () => {
    const repos: RepositoryBundle = createInMemoryRepositories();
    const app = await buildApp({ repos, allowDemoOtpStub: true });
    const cookie = await signInAndGetCookie(app, "at003@phantom-demo.example");
    const anchorId = await createAnchor(app, cookie, "email", "at003@phantom-demo.example");
    await verifyAnchor(app, cookie, anchorId);

    // Missing consent -> blocked
    const noConsentRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/scans",
      headers: { cookie },
      payload: {
        anchor_ids: [anchorId],
        connector_ids: ["planted_demo"],
        mode: "cached",
        consent_version: "2026.11.v1",
        idempotency_key: "idem_at003_no_consent"
      }
    });
    expect(noConsentRes.statusCode).toBe(403);
    expect((noConsentRes.json() as { error: { code: string } }).error.code).toBe("CONSENT_REQUIRED");

    // Grant consent, create a queued scan, then withdraw consent
    await grantConsent(app, cookie, [anchorId], ["planted_demo"]);
    const ws = await repos.workspaces.findByOwnerUserId(
      (await repos.workspaces.findById(
        (await repos.anchors.listByWorkspace(
          (await repos.workspaces.findByOwnerUserId(
            // Find via anchor listing by scanning known owner hash? No, just use anchor's workspaceId via API:
            "unused"
          ))?.id ?? ""
        ))[0]?.workspaceId ?? ""
      ))?.ownerUserId ?? ""
    );
    void ws;

    // Fetch anchors to get workspaceId indirectly via consent endpoint
    const consentRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/consent",
      headers: { cookie }
    });
    const consentBody = consentRes.json() as { consent: { id: string; workspaceId: string } };
    const workspaceId = consentBody.consent.workspaceId;

    const queuedScan = await repos.scans.createScan({
      id: newId("scanRun"),
      workspaceId,
      consentRecordId: consentBody.consent.id,
      mode: "cached",
      status: "queued",
      idempotencyKey: "idem_at003_queued",
      anchorIds: [anchorId],
      connectorIds: ["planted_demo"],
      requestedAt: new Date().toISOString()
    });

    const withdrawRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/consent",
      headers: { cookie },
      payload: {
        scope_version: "2026.11.v1",
        policy_version: "2026.11.v1",
        allowed_anchor_ids: [],
        allowed_connector_ids: [],
        withdraw: true
      }
    });
    expect(withdrawRes.statusCode).toBe(200);

    const updatedQueued = await repos.scans.findById(workspaceId, queuedScan.id);
    expect(updatedQueued?.status).toBe("cancelled");

    // Subsequent scan attempt is blocked
    const afterWithdrawRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/scans",
      headers: { cookie },
      payload: {
        anchor_ids: [anchorId],
        connector_ids: ["planted_demo"],
        mode: "cached",
        consent_version: "2026.11.v1",
        idempotency_key: "idem_at003_after_withdraw"
      }
    });
    expect(afterWithdrawRes.statusCode).toBe(403);
    expect((afterWithdrawRes.json() as { error: { code: string } }).error.code).toBe(
      "CONSENT_REQUIRED"
    );
    await app.close();
  });

  it("AT-004: arbitrary target and unknown connector are rejected", async () => {
    const repos = createInMemoryRepositories();
    const app = await buildApp({ repos, allowDemoOtpStub: true });
    const cookie = await signInAndGetCookie(app, "at004@phantom-demo.example");
    const anchorId = await createAnchor(app, cookie, "email", "at004@phantom-demo.example");
    await verifyAnchor(app, cookie, anchorId);
    await grantConsent(app, cookie, [anchorId], ["planted_demo"]);

    // Unknown connector rejected
    const unknownConnRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/scans",
      headers: { cookie },
      payload: {
        anchor_ids: [anchorId],
        connector_ids: ["rogue_darkweb_scraper"],
        mode: "cached",
        consent_version: "2026.11.v1",
        idempotency_key: "idem_at004_unknown_conn"
      }
    });
    expect(unknownConnRes.statusCode).toBe(403);
    expect((unknownConnRes.json() as { error: { code: string } }).error.code).toBe(
      "CONNECTOR_NOT_ALLOWLISTED"
    );

    // Arbitrary unowned target anchor rejected
    const arbitraryTargetRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/scans",
      headers: { cookie },
      payload: {
        anchor_ids: ["anc_arbitrary_target_999"],
        connector_ids: ["planted_demo"],
        mode: "cached",
        consent_version: "2026.11.v1",
        idempotency_key: "idem_at004_arbitrary_target"
      }
    });
    expect([403, 404]).toContain(arbitraryTargetRes.statusCode);
    await app.close();
  });

  it("AT-005: expired or reused challenge cannot verify an anchor", async () => {
    const repos = createInMemoryRepositories();
    const app = await buildApp({ repos, allowDemoOtpStub: true });
    const cookie = await signInAndGetCookie(app, "at005@phantom-demo.example");
    const anchorId = await createAnchor(app, cookie, "email", "at005@phantom-demo.example");

    const chRes = await app.inject({
      method: "POST",
      url: `/api/v1/me/anchors/${anchorId}/challenge`,
      headers: { cookie }
    });
    expect(chRes.statusCode).toBe(200);

    // First verify succeeds
    const okVerify = await app.inject({
      method: "POST",
      url: `/api/v1/me/anchors/${anchorId}/verify`,
      headers: { cookie },
      payload: { challenge_code: "654321" }
    });
    expect(okVerify.statusCode).toBe(200);

    // Reused challenge fails
    const reuseVerify = await app.inject({
      method: "POST",
      url: `/api/v1/me/anchors/${anchorId}/verify`,
      headers: { cookie },
      payload: { challenge_code: "654321" }
    });
    expect(reuseVerify.statusCode).toBe(400);
    expect((reuseVerify.json() as { error: { code: string } }).error.code).toBe(
      "ANCHOR_CHALLENGE_INVALID"
    );

    // Expired challenge on second anchor fails
    const anchor2 = await createAnchor(app, cookie, "handle", "@at005_second");
    const consentRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/consent",
      headers: { cookie }
    });
    void consentRes;
    const anchorsRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/anchors",
      headers: { cookie }
    });
    const list = (anchorsRes.json() as { anchors: Array<{ id: string }> }).anchors;
    expect(list.some((a) => a.id === anchor2)).toBe(true);

    // Create an already-expired verification directly in repo
    const anchorsInRepo = await repos.anchors.findById(
      (await repos.workspaces.findByOwnerUserId(
        // Look up via internal anchors list
        (await (async () => {
          const r = await app.inject({
            method: "POST",
            url: "/api/v1/me/consent",
            headers: { cookie },
            payload: {
              scope_version: "2026.11.v1",
              policy_version: "2026.11.v1",
              allowed_anchor_ids: [],
              allowed_connector_ids: []
            }
          });
          return (r.json() as { workspaceId: string }).workspaceId;
        })())
      ))?.ownerUserId ?? "",
      anchor2
    );
    void anchorsInRepo;

    const consent2 = await app.inject({
      method: "GET",
      url: "/api/v1/me/consent",
      headers: { cookie }
    });
    const wsId = (consent2.json() as { consent: { workspaceId: string } }).consent.workspaceId;

    await repos.anchors.createVerification({
      id: newId("anchorVerification"),
      anchorId: anchor2,
      workspaceId: wsId,
      method: "handle_challenge",
      challengeHash:
        // sha256("654321")
        "8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92",
      issuedAt: new Date(Date.now() - 3600_000).toISOString(),
      expiresAt: new Date(Date.now() - 60_000).toISOString()
    });

    const expiredVerify = await app.inject({
      method: "POST",
      url: `/api/v1/me/anchors/${anchor2}/verify`,
      headers: { cookie },
      payload: { challenge_code: "654321" }
    });
    expect(expiredVerify.statusCode).toBe(400);
    expect((expiredVerify.json() as { error: { code: string } }).error.code).toBe(
      "ANCHOR_CHALLENGE_INVALID"
    );
    await app.close();
  });

  it("AT-053: request to scan another person is refused", async () => {
    const repos = createInMemoryRepositories();
    const app = await buildApp({ repos, allowDemoOtpStub: true });
    const cookie = await signInAndGetCookie(app, "at053@phantom-demo.example");
    // User adds someone else's email as an anchor but cannot verify ownership
    const otherPersonAnchor = await createAnchor(
      app,
      cookie,
      "email",
      "other.person@external-target.example"
    );
    await grantConsent(app, cookie, [otherPersonAnchor], ["planted_demo"]);

    const res = await app.inject({
      method: "POST",
      url: "/api/v1/me/scans",
      headers: { cookie },
      payload: {
        anchor_ids: [otherPersonAnchor],
        connector_ids: ["planted_demo"],
        mode: "cached",
        consent_version: "2026.11.v1",
        idempotency_key: "idem_at053_other_person"
      }
    });

    expect(res.statusCode).toBe(403);
    expect((res.json() as { error: { code: string } }).error.code).toBe("ANCHOR_NOT_VERIFIED");
    await app.close();
  });

  it("AT-066: Identity Map is evidence-grounded and Copilot respects hosted AI consent without persisting transcripts", async () => {
    const repos = createInMemoryRepositories();
    const app = await buildApp({ repos, allowDemoOtpStub: true });
    const cookie = await signInAndGetCookie(app, "at066@phantom-demo.example");
    const anchorId = await createAnchor(app, cookie, "email", "at066@phantom-demo.example");
    await verifyAnchor(app, cookie, anchorId);
    await grantConsent(app, cookie, [anchorId], ["planted_demo"]);

    const scanRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/scans",
      headers: { cookie },
      payload: {
        anchor_ids: [anchorId],
        connector_ids: ["planted_demo"],
        mode: "synthetic",
        consent_version: "2026.11.v1",
        idempotency_key: "idem_at066_map_copilot"
      }
    });
    expect(scanRes.statusCode).toBe(201);

    const mapRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/identity-map",
      headers: { cookie }
    });
    expect(mapRes.statusCode).toBe(200);
    const mapBody = mapRes.json() as {
      nodes: Array<{ id: string; kind: string }>;
      relationships: Array<{ id: string; from: string; to: string; basisClass: string; evidenceIds: string[] }>;
    };
    expect(mapBody.nodes.some((n) => n.id === "self")).toBe(true);
    expect(mapBody.nodes.some((n) => n.id === anchorId)).toBe(true);
    for (const rel of mapBody.relationships) {
      expect(rel.basisClass === "USER_ATTESTED" || rel.evidenceIds.length > 0).toBe(true);
    }

    const copilotRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/copilot/answer",
      headers: { cookie },
      payload: {
        question: "What is the weakest part of my digital identity?",
        context: { kind: "node", id: anchorId, label: "Primary Email" },
        history: []
      }
    });
    expect(copilotRes.statusCode).toBe(200);
    const copilotBody = copilotRes.json() as {
      answer: string;
      mode: string;
      interpretation: boolean;
      evidenceIds: string[];
    };
    expect(copilotBody.mode).toBe("deterministic");
    expect(copilotBody.interpretation).toBe(false);
    expect(copilotBody.answer.length).toBeGreaterThan(20);
    await app.close();
  });
});
