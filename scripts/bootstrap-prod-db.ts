/**
 * Production PostgreSQL 16 bootstrap script for PHANTOM:
 * 1. Applies migrations 0001-0003 if not yet present.
 * 2. Seeds the synthetic "Aarav Demo" workspace (idempotent).
 * 3. Ensures active synthetic consent and re-sealed anchors using production keys.
 * 4. Runs one initial synthetic demo scan via the real API pipeline so judges
 *    immediately see a complete Identity Map, Correlation, Defence, and Assessment.
 *
 * Never prints secrets or connection strings.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPgPool, createPgRepositories } from "@phantom/db";
import { newId } from "@phantom/domain";
import {
  computeAnchorLookupHmac,
  EnvelopeCipher,
  hashToken,
  resolveKeyProviderFromEnv
} from "@phantom/privacy";
import { generateIntelligenceAssessment } from "@phantom/synthesis";
import { buildApp } from "../apps/api/src/app.js";
import { createSessionToken, SESSION_COOKIE_NAME } from "../apps/api/src/auth.js";
import { seedAaravDemo } from "./seed-demo.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");
const DEMO_CONNECTORS = ["planted_demo", "synthetic_dossier", "dns_security_posture"];

const MIGRATIONS: Array<
  { file: string } & ({ sentinelTable: string } | { sentinelFunction: string })
> = [
  { file: "0001_initial_schema.sql", sentinelTable: "public.workspaces" },
  { file: "0002_phase_i_j_intelligence_defence.sql", sentinelTable: "public.intelligence_assessments" },
  { file: "0003_worker_runtime.sql", sentinelTable: "public.scan_connector_jobs" },
  {
    file: "0004_session_rls_lookup.sql",
    sentinelFunction: "public.phantom_find_session_by_token_hash(text)"
  }
];

async function main(): Promise<void> {
  const databaseUrl = process.env["DATABASE_URL"]?.trim();
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required.");
  }
  const envelopeHex = process.env["PHANTOM_ENVELOPE_KEY_HEX"]?.trim();
  const hmacHex = process.env["PHANTOM_HMAC_KEY_HEX"]?.trim();
  if (!envelopeHex || !hmacHex) {
    throw new Error("PHANTOM_ENVELOPE_KEY_HEX and PHANTOM_HMAC_KEY_HEX are required.");
  }

  const pool = createPgPool(databaseUrl);
  try {
    for (const migration of MIGRATIONS) {
      const check =
        "sentinelTable" in migration
          ? await pool.query<{ reg: string | null }>("SELECT to_regclass($1) AS reg", [
              migration.sentinelTable
            ])
          : await pool.query<{ reg: string | null }>(
              "SELECT to_regprocedure($1)::text AS reg",
              [migration.sentinelFunction]
            );
      if (check.rows[0]?.reg) {
        console.log(`[bootstrap-db] Migration already applied (${migration.file}).`);
        continue;
      }
      const sqlPath = path.join(MIGRATIONS_DIR, migration.file);
      const sql = fs.readFileSync(sqlPath, "utf8");
      await pool.query(sql);
      console.log(`[bootstrap-db] Applied ${migration.file}.`);
    }

    const repos = createPgRepositories(pool);
    const seed = await seedAaravDemo(repos);
    console.log(
      `[bootstrap-db] Seeded workspace ${seed.workspaceId} (alreadySeeded=${seed.alreadySeeded}).`
    );

    const nowIso = new Date().toISOString();
    const anchors = await repos.anchors.listByWorkspace(seed.workspaceId);
    const activeConsent = await repos.consents.findLatestActive(seed.workspaceId);
    const hasDemoConnectors =
      activeConsent !== null &&
      DEMO_CONNECTORS.every((c) => activeConsent.scopeJson.allowedConnectorIds.includes(c));

    if (!hasDemoConnectors) {
      await repos.consents.withdrawAll(seed.workspaceId, nowIso);
      await repos.consents.create({
        id: newId("consent"),
        workspaceId: seed.workspaceId,
        scopeVersion: "2026.11.v1",
        policyVersion: "2026.11.v1",
        scopeJson: {
          allowedAnchorIds: anchors.map((a) => a.id),
          allowedConnectorIds: DEMO_CONNECTORS,
          allowSyntheticDemo: true
        },
        acceptedAt: nowIso
      });
      console.log("[bootstrap-db] Active synthetic demo consent configured.");
    }

    const keyProvider = resolveKeyProviderFromEnv(process.env);
    const cipher = new EnvelopeCipher(keyProvider);
    const hmacKey = (await keyProvider.getHmacKey()).key;

    let resealed = 0;
    for (const anchor of anchors) {
      let needsReseal = false;
      try {
        const parsed = JSON.parse(anchor.encryptedValue) as { ciphertext?: string; iv?: string };
        if (!parsed.ciphertext || !parsed.iv) {
          needsReseal = true;
        } else {
          await cipher.decryptUtf8(
            parsed as Parameters<EnvelopeCipher["decryptUtf8"]>[0],
            `${seed.workspaceId}:${anchor.anchorType}`
          );
        }
      } catch {
        needsReseal = true;
      }

      if (needsReseal) {
        const value = anchor.displayLabel.trim().toLowerCase();
        const envelope = await cipher.encrypt(value, `${seed.workspaceId}:${anchor.anchorType}`);
        await repos.anchors.delete(seed.workspaceId, anchor.id);
        await repos.anchors.create({
          ...anchor,
          encryptedValue: JSON.stringify(envelope),
          lookupHmac: computeAnchorLookupHmac(seed.workspaceId, anchor.anchorType, value, hmacKey)
        });
        resealed += 1;
      }
    }
    if (resealed > 0) {
      console.log(`[bootstrap-db] Re-sealed ${resealed} anchor(s) with production key provider.`);
    }

    const existingAsm = await repos.assessments.findLatest(seed.workspaceId);
    if (!existingAsm) {
      const app = await buildApp({
        repos,
        cipher,
        hmacKey,
        dbPool: pool,
        allowDemoOtpStub: true,
        mountDemoSessionRoute: false
      });
      const workspace = await repos.workspaces.findById(seed.workspaceId);
      const ownerId = workspace?.ownerUserId ?? "usr_aaravdemo000000000000001";
      const bootToken = createSessionToken();
      await repos.sessions.create({
        id: newId("session"),
        workspaceId: seed.workspaceId,
        userId: ownerId,
        tokenHash: hashToken(bootToken),
        createdAt: nowIso,
        lastReauthAt: nowIso,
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
          idempotency_key: "prod-demo-bootstrap-scan-v1"
        }
      });
      console.log(`[bootstrap-db] Initial synthetic scan status: ${scanRes.statusCode}`);
      if (!(await repos.assessments.findLatest(seed.workspaceId))) {
        await generateIntelligenceAssessment(repos, seed.workspaceId);
      }
      await app.close();
    } else {
      console.log("[bootstrap-db] Intelligence assessment already exists.");
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[bootstrap-db] Failed:", err instanceof Error ? err.message : "unknown");
  process.exit(1);
});
