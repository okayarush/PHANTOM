/**
 * DEV-ONLY demo launcher for the PHANTOM web frontend.
 *
 * - Builds the real Fastify app (apps/api/src/app.ts) with in-memory repositories.
 * - Seeds the synthetic "Aarav" workspace (every record is PLANTED/SYNTHETIC).
 * - Enables the local OTP stub and mounts POST /dev/demo-session, which signs the
 *   browser into the seeded demo workspace.
 *
 * It does not modify apps/api or any API contract. It refuses to run in production.
 */
import { createInMemoryRepositories } from "@phantom/db";
import { newId } from "@phantom/domain";
import {
  computeAnchorLookupHmac,
  EnvelopeCipher,
  hashToken,
  LocalDevKeyProvider
} from "@phantom/privacy";
import { buildApp } from "../apps/api/src/app.js";
import { createSessionToken, SESSION_COOKIE_NAME } from "../apps/api/src/auth.js";
import { generateIntelligenceAssessment } from "@phantom/synthesis";
import { seedAaravDemo } from "./seed-demo.js";

const DEMO_CONNECTORS = ["planted_demo", "synthetic_dossier", "dns_security_posture"];

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("dev-demo-server must not run in production.");
  }
  process.env.PHANTOM_DEMO_OTP_STUB = "true";

  const repos = createInMemoryRepositories();
  const seed = await seedAaravDemo(repos);

  // The seeded consent references synthetic connector ids that are not in the compile-time
  // connector allowlist and carries a fixed future timestamp. For the dev demo we replace it
  // with a fresh consent covering the offline demo connectors, via the normal repository API.
  const nowIso = new Date().toISOString();
  await repos.consents.withdrawAll(seed.workspaceId, nowIso);
  const anchors = await repos.anchors.listByWorkspace(seed.workspaceId);
  await repos.consents.create({
    id: newId("consent"),
    workspaceId: seed.workspaceId,
    scopeVersion: "2026.11.v1",
    policyVersion: "2026.11.v1",
    scopeJson: {
      allowedAnchorIds: anchors.map((a) => a.id),
      // Offline demo investigation: planted public-footprint records, modelled dossier records and
      // the DNS-posture cassette. All run in "synthetic" mode, so every record is stamped SYNTHETIC
      // or PLANTED, never REAL (N1: no network calls; N8: honest provenance).
      allowedConnectorIds: DEMO_CONNECTORS,
      allowSyntheticDemo: true
    },
    acceptedAt: nowIso
  });


  // Seeded anchors carry placeholder ciphertext, which the scan worker cannot decrypt.
  // Re-seal each anchor (same id/status) with a real envelope of its synthetic display value,
  // exactly as POST /api/v1/me/anchors would, so scans run end-to-end in the dev demo.
  const encryptionKey = process.env.PHANTOM_ENVELOPE_KEY_HEX ??
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const hmacHex = process.env.PHANTOM_HMAC_KEY_HEX ??
    "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
  const cipher = new EnvelopeCipher(
    new LocalDevKeyProvider({ encryptionKey, hmacKey: hmacHex })
  );
  const hmacKey = Buffer.from(hmacHex, "hex");
  for (const anchor of anchors) {
    const value = anchor.displayLabel.trim().toLowerCase();
    const envelope = await cipher.encrypt(value, `${seed.workspaceId}:${anchor.anchorType}`);
    await repos.anchors.delete(seed.workspaceId, anchor.id);
    await repos.anchors.create({
      ...anchor,
      encryptedValue: JSON.stringify(envelope),
      lookupHmac: computeAnchorLookupHmac(seed.workspaceId, anchor.anchorType, value, hmacKey)
    });
  }

  const app = await buildApp({
    repos,
    cipher,
    hmacKey,
    allowDemoOtpStub: true,
    rateLimitMax: 2000,
    mountDemoSessionRoute: false
  });


  app.post("/dev/demo-session", async (_request, reply) => {
    const workspace = await repos.workspaces.findById(seed.workspaceId);
    const ownerUserId = workspace?.ownerUserId ?? "usr_aaravdemo000000000000001";
    const rawToken = createSessionToken();
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await repos.sessions.create({
      id: newId("session"),
      workspaceId: seed.workspaceId,
      userId: ownerUserId,
      tokenHash: hashToken(rawToken),
      createdAt: nowIso,
      lastReauthAt: nowIso,
      expiresAt
    });
    reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/"
    });
    return reply.code(200).send({
      workspace_id: seed.workspaceId,
      banner: seed.banner,
      subject: seed.subjectName,
      expires_at: expiresAt
    });
  });

  // Run the demo investigation once, through the real scan route, so evidence, claims, identity
  // resolution, the graph and the assessment are all produced by the engine itself.
  const ownerForScan = (await repos.workspaces.findById(seed.workspaceId))?.ownerUserId ?? "usr_aaravdemo000000000000001";
  const bootToken = createSessionToken();
  const bootNow = new Date().toISOString();
  await repos.sessions.create({
    id: newId("session"),
    workspaceId: seed.workspaceId,
    userId: ownerForScan,
    tokenHash: hashToken(bootToken),
    createdAt: bootNow,
    lastReauthAt: bootNow,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString()
  });
  const scanRes = await app.inject({
    method: "POST",
    url: "/api/v1/me/scans",
    cookies: { [SESSION_COOKIE_NAME]: bootToken },
    payload: {
      anchor_ids: anchors.map((a) => a.id),
      connector_ids: DEMO_CONNECTORS,
      mode: "synthetic",
      consent_version: "2026.11.v1",
      idempotency_key: "demo-investigation-boot-scan"
    }
  });
  if (scanRes.statusCode >= 300) {
    console.warn(`[PHANTOM dev] demo investigation scan returned ${scanRes.statusCode}`);
  }
  const existingAsm = await repos.assessments.findLatest(seed.workspaceId);
  if (!existingAsm) {
    await generateIntelligenceAssessment(repos, seed.workspaceId);
  }

  const port = Number(process.env.PORT ?? 4000);
  await app.listen({ port, host: "127.0.0.1" });
  console.log(`[PHANTOM dev] ${seed.banner}`);
  console.log(`[PHANTOM dev] API + demo workspace on http://127.0.0.1:${port}`);
}

main().catch((err) => {
  console.error("dev-demo-server failed:", err instanceof Error ? err.message : "unknown");
  process.exit(1);
});
