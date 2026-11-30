import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const baseUrl = (process.argv[2] ?? "http://127.0.0.1:4000").replace(/\/+$/, "");

function extractSessionCookie(setCookieHeader: string | null): string {
  assert.ok(setCookieHeader, "Expected Set-Cookie header from POST /dev/demo-session");
  assert.match(setCookieHeader, /HttpOnly/i, "Set-Cookie must include HttpOnly");
  assert.match(setCookieHeader, /SameSite=Lax/i, "Set-Cookie must include SameSite=Lax");
  const firstPair = setCookieHeader.split(";")[0]?.trim();
  assert.ok(firstPair && firstPair.includes("="), "Expected valid cookie name=value pair");
  return firstPair;
}

async function requestJson(
  path: string,
  init: RequestInit = {}
): Promise<{ status: number; headers: Headers; body: unknown }> {
  const res = await fetch(`${baseUrl}${path}`, init);
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // Keep raw text when response is not JSON
  }
  return { status: res.status, headers: res.headers, body };
}

async function main(): Promise<void> {
  console.log(`[smoke-test] Target: ${baseUrl}`);

  const health = await requestJson("/health");
  assert.equal(health.status, 200, `GET /health failed with ${health.status}`);
  console.log("[smoke-test] PASS GET /health");

  const ready = await requestJson("/ready");
  assert.equal(ready.status, 200, `GET /ready failed with ${ready.status}`);
  console.log("[smoke-test] PASS GET /ready");

  const demoSession = await requestJson("/dev/demo-session", { method: "POST" });
  assert.equal(
    demoSession.status,
    200,
    `POST /dev/demo-session failed with ${demoSession.status}`
  );
  const cookie = extractSessionCookie(demoSession.headers.get("set-cookie"));
  console.log("[smoke-test] PASS POST /dev/demo-session (HttpOnly, SameSite=Lax)");

  const authHeaders = {
    Cookie: cookie,
    "Content-Type": "application/json"
  };

  const consent = await requestJson("/api/v1/me/consent", { headers: { Cookie: cookie } });
  assert.equal(consent.status, 200, `GET /api/v1/me/consent failed with ${consent.status}`);
  console.log("[smoke-test] PASS GET /api/v1/me/consent");

  const anchors = await requestJson("/api/v1/me/anchors", { headers: { Cookie: cookie } });
  assert.equal(anchors.status, 200, `GET /api/v1/me/anchors failed with ${anchors.status}`);
  console.log("[smoke-test] PASS GET /api/v1/me/anchors");

  const identityMap = await requestJson("/api/v1/me/identity-map", {
    headers: { Cookie: cookie }
  });
  assert.equal(
    identityMap.status,
    200,
    `GET /api/v1/me/identity-map failed with ${identityMap.status}`
  );
  console.log("[smoke-test] PASS GET /api/v1/me/identity-map");

  const correlation = await requestJson("/api/v1/me/correlation-intelligence", {
    headers: { Cookie: cookie }
  });
  assert.equal(
    correlation.status,
    200,
    `GET /api/v1/me/correlation-intelligence failed with ${correlation.status}`
  );
  console.log("[smoke-test] PASS GET /api/v1/me/correlation-intelligence");

  const copilot = await requestJson("/api/v1/me/copilot/answer", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "What are my highest-priority exposure risks?",
      context: { kind: "assessment" },
      history: []
    })
  });
  assert.equal(
    copilot.status,
    200,
    `POST /api/v1/me/copilot/answer failed with ${copilot.status}`
  );
  console.log("[smoke-test] PASS POST /api/v1/me/copilot/answer");

  const anchorList = (anchors.body as { anchors?: Array<{ id: string; status?: string }> })
    ?.anchors;
  const targetAnchorId =
    anchorList?.find((a) => a.status === "verified")?.id ?? anchorList?.[0]?.id ?? "anc_smoke_fallback";
  const consentVersion =
    (consent.body as { consent?: { policyVersion?: string } | null })?.consent?.policyVersion ??
    "v3.1";

  const scan = await requestJson("/api/v1/me/scans", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      anchor_ids: [targetAnchorId],
      connector_ids: ["planted_demo"],
      mode: "synthetic",
      consent_version: consentVersion,
      idempotency_key: `smoke-${randomUUID()}`
    })
  });
  assert.ok(
    scan.status >= 200 && scan.status < 300,
    `POST /api/v1/me/scans failed with ${scan.status}`
  );
  console.log("[smoke-test] PASS POST /api/v1/me/scans");

  const logout = await requestJson("/api/v1/auth/logout", {
    method: "POST",
    headers: { Cookie: cookie }
  });
  assert.equal(logout.status, 200, `POST /api/v1/auth/logout failed with ${logout.status}`);
  console.log("[smoke-test] PASS POST /api/v1/auth/logout");

  const afterRevoke = await requestJson("/api/v1/me/consent", {
    headers: { Cookie: cookie }
  });
  assert.equal(
    afterRevoke.status,
    401,
    `Expected 401 after logout, got ${afterRevoke.status}`
  );
  console.log("[smoke-test] PASS revoked session returns 401");

  console.log("[smoke-test] All checks passed.");
}

main().catch((err) => {
  console.error("[smoke-test] FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
