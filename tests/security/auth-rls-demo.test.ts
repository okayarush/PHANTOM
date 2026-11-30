import { afterEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { createInMemoryRepositories } from "@phantom/db";
import { newId } from "@phantom/domain";
import { hashToken } from "@phantom/privacy";
import { buildApp } from "@phantom/api";
import { seedAaravDemo } from "../../scripts/seed-demo.js";

const originalPhantomEnv = process.env.PHANTOM_ENV;
const originalDemoMode = process.env.PHANTOM_DEMO_MODE_ENABLED;

afterEach(() => {
  if (originalPhantomEnv === undefined) {
    delete process.env.PHANTOM_ENV;
  } else {
    process.env.PHANTOM_ENV = originalPhantomEnv;
  }
  if (originalDemoMode === undefined) {
    delete process.env.PHANTOM_DEMO_MODE_ENABLED;
  } else {
    process.env.PHANTOM_DEMO_MODE_ENABLED = originalDemoMode;
  }
});

async function signInAndGetCookie(
  app: Awaited<ReturnType<typeof buildApp>>,
  email: string
): Promise<{ cookie: string; workspaceId: string }> {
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
  const body = verifyRes.json() as { workspace_id: string };
  return {
    cookie: String(rawCookie).split(";")[0]!,
    workspaceId: body.workspace_id
  };
}

describe("Security: Sessions, RLS Isolation, Auth OTP Guard, Demo Session & Readiness", () => {
  it("handles valid, invalid, expired, and revoked sessions", async () => {
    const repos = createInMemoryRepositories();
    const app = await buildApp({ repos, allowDemoOtpStub: true });

    // Missing / invalid session
    const unauthRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/anchors"
    });
    expect(unauthRes.statusCode).toBe(401);

    const invalidTokenRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/anchors",
      headers: { authorization: "Bearer invalid_session_token_value" }
    });
    expect(invalidTokenRes.statusCode).toBe(401);

    // Valid session
    const { cookie, workspaceId } = await signInAndGetCookie(app, "session-test@phantom-demo.example");
    const validRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/anchors",
      headers: { cookie }
    });
    expect(validRes.statusCode).toBe(200);

    // Expired session
    const expiredRawToken = "expired_raw_token_0000000000000000000001";
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    await repos.sessions.create({
      id: newId("session"),
      workspaceId,
      userId: hashToken("session-test@phantom-demo.example"),
      tokenHash: hashToken(expiredRawToken),
      createdAt: pastIso,
      lastReauthAt: pastIso,
      expiresAt: pastIso
    });
    const expiredRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/anchors",
      headers: { authorization: `Bearer ${expiredRawToken}` }
    });
    expect(expiredRes.statusCode).toBe(401);

    // Revoked session via logout
    const logoutRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { cookie }
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogoutRes = await app.inject({
      method: "GET",
      url: "/api/v1/me/anchors",
      headers: { cookie }
    });
    expect(afterLogoutRes.statusCode).toBe(401);

    await app.close();
  });

  it("enforces cross-workspace isolation between user A and user B", async () => {
    const repos = createInMemoryRepositories();
    const app = await buildApp({ repos, allowDemoOtpStub: true });

    const userA = await signInAndGetCookie(app, "iso-a@phantom-demo.example");
    const userB = await signInAndGetCookie(app, "iso-b@phantom-demo.example");

    const createBRes = await app.inject({
      method: "POST",
      url: "/api/v1/me/anchors",
      headers: { cookie: userB.cookie },
      payload: { anchor_type: "email", value: "iso-b@phantom-demo.example" }
    });
    expect(createBRes.statusCode).toBe(201);
    const anchorB = createBRes.json() as { id: string };

    // User A cannot see User B's anchors
    const listARes = await app.inject({
      method: "GET",
      url: "/api/v1/me/anchors",
      headers: { cookie: userA.cookie }
    });
    expect(listARes.statusCode).toBe(200);
    const listA = listARes.json() as { anchors: Array<{ id: string }> };
    expect(listA.anchors.some((a) => a.id === anchorB.id)).toBe(false);

    // User A cannot challenge or mutate User B's anchor
    const challengeRes = await app.inject({
      method: "POST",
      url: `/api/v1/me/anchors/${anchorB.id}/challenge`,
      headers: { cookie: userA.cookie }
    });
    expect(challengeRes.statusCode).toBe(404);

    await app.close();
  });

  it("disables /dev/demo-session by default and enables it only when PHANTOM_ENV=demo and PHANTOM_DEMO_MODE_ENABLED=true", async () => {
    delete process.env.PHANTOM_ENV;
    delete process.env.PHANTOM_DEMO_MODE_ENABLED;

    const repos = createInMemoryRepositories();
    const defaultApp = await buildApp({ repos, allowDemoOtpStub: true });
    const disabledRes = await defaultApp.inject({
      method: "POST",
      url: "/dev/demo-session"
    });
    expect(disabledRes.statusCode).toBe(404);
    await defaultApp.close();

    // Only PHANTOM_ENV=demo without PHANTOM_DEMO_MODE_ENABLED=true -> 404
    process.env.PHANTOM_ENV = "demo";
    process.env.PHANTOM_DEMO_MODE_ENABLED = "false";
    const partialApp = await buildApp({ repos, allowDemoOtpStub: true });
    const partialRes = await partialApp.inject({
      method: "POST",
      url: "/dev/demo-session"
    });
    expect(partialRes.statusCode).toBe(404);
    await partialApp.close();

    // Both flags set -> 404 before seed, 200 after seed
    process.env.PHANTOM_ENV = "demo";
    process.env.PHANTOM_DEMO_MODE_ENABLED = "true";
    const demoApp = await buildApp({ repos, allowDemoOtpStub: true });

    const unseededRes = await demoApp.inject({
      method: "POST",
      url: "/dev/demo-session"
    });
    expect(unseededRes.statusCode).toBe(404);

    const seeded = await seedAaravDemo(repos);
    const demoRes = await demoApp.inject({
      method: "POST",
      url: "/dev/demo-session",
      payload: { workspace_id: "ws_attacker_impersonation_attempt" }
    });
    expect(demoRes.statusCode).toBe(200);
    const body = demoRes.json() as {
      workspace_id: string;
      banner: string;
      subject: string;
      expires_at: string;
    };
    expect(body.workspace_id).toBe(seeded.workspaceId);
    expect(body.banner).toBe("DEMO DATA — NOT A REAL PERSON OR LIVE EXPOSURE");
    expect(body.subject).toBe("Aarav Mehta");
    expect(body.expires_at).toBeTruthy();

    const setCookie = demoRes.headers["set-cookie"];
    const rawCookie = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    expect(rawCookie).toBeTruthy();
    const cookie = String(rawCookie).split(";")[0]!;

    const anchorsRes = await demoApp.inject({
      method: "GET",
      url: "/api/v1/me/anchors",
      headers: { cookie }
    });
    expect(anchorsRes.statusCode).toBe(200);
    const anchorsBody = anchorsRes.json() as { anchors: Array<{ id: string }> };
    expect(anchorsBody.anchors.length).toBe(4);

    await demoApp.close();
  });

  it("rejects /api/v1/auth/magic-link with 503 OTP_DELIVERY_NOT_CONFIGURED when stub is false and no delivery callback is provided", async () => {
    const repos = createInMemoryRepositories();
    const appNoDelivery = await buildApp({ repos, allowDemoOtpStub: false });

    const failRes = await appNoDelivery.inject({
      method: "POST",
      url: "/api/v1/auth/magic-link",
      payload: { email: "prod-user@phantom-demo.example" }
    });
    expect(failRes.statusCode).toBe(503);
    const failBody = failRes.json() as { error: { code: string } };
    expect(failBody.error.code).toBe("OTP_DELIVERY_NOT_CONFIGURED");
    await appNoDelivery.close();

    // With otpDelivery callback -> 200 email_ses
    let deliveredCode = "";
    const appWithDelivery = await buildApp({
      repos,
      allowDemoOtpStub: false,
      otpDelivery: ({ code }) => {
        deliveredCode = code;
      }
    });
    const okRes = await appWithDelivery.inject({
      method: "POST",
      url: "/api/v1/auth/magic-link",
      payload: { email: "prod-user@phantom-demo.example" }
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toEqual({
      status: "challenge_issued",
      delivery: "email_ses"
    });
    expect(deliveredCode.length).toBeGreaterThanOrEqual(6);
    await appWithDelivery.close();

    // With stub true -> 200 demo_stub
    const appStub = await buildApp({ repos, allowDemoOtpStub: true });
    const stubRes = await appStub.inject({
      method: "POST",
      url: "/api/v1/auth/magic-link",
      payload: { email: "stub-user@phantom-demo.example" }
    });
    expect(stubRes.statusCode).toBe(200);
    expect((stubRes.json() as { delivery: string }).delivery).toBe("demo_stub");
    await appStub.close();
  });

  it("reports /health and /ready for in-memory, healthy dbPool, and failing dbPool", async () => {
    const repos = createInMemoryRepositories();

    // In-memory
    const inMemApp = await buildApp({ repos });
    const healthRes = await inMemApp.inject({ method: "GET", url: "/health" });
    expect(healthRes.statusCode).toBe(200);
    expect((healthRes.json() as { status: string }).status).toBe("ok");

    const readyInMem = await inMemApp.inject({ method: "GET", url: "/ready" });
    expect(readyInMem.statusCode).toBe(200);
    expect(readyInMem.json()).toEqual({ status: "ready", database: "in_memory" });
    await inMemApp.close();

    // Healthy dbPool
    const healthyPool = {
      query: async () => ({ rows: [{ ok: 1 }] })
    } as unknown as pg.Pool;
    const healthyApp = await buildApp({ repos, dbPool: healthyPool });
    const readyOk = await healthyApp.inject({ method: "GET", url: "/ready" });
    expect(readyOk.statusCode).toBe(200);
    expect(readyOk.json()).toEqual({ status: "ready", database: "ok" });
    await healthyApp.close();

    // Failing dbPool
    const failingPool = {
      query: async () => {
        throw new Error("connection refused");
      }
    } as unknown as pg.Pool;
    const failingApp = await buildApp({ repos, dbPool: failingPool });
    const readyErr = await failingApp.inject({ method: "GET", url: "/ready" });
    expect(readyErr.statusCode).toBe(503);
    expect(readyErr.json()).toEqual({ status: "not_ready", database: "error" });
    await failingApp.close();
  });
});
