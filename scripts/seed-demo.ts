import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  newId,
  type RepositoryBundle
} from "@phantom/domain";
import {
  createInMemoryRepositories,
  createPgPool,
  createPgRepositories
} from "@phantom/db";
import {
  computeAnchorLookupHmac,
  EnvelopeCipher,
  resolveKeyProviderFromEnv
} from "@phantom/privacy";
import {
  AARAV_DEMO_BANNER,
  AARAV_DEMO_FIXTURE
} from "../fixtures/synthetic/aarav-demo.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLANTED_FIXTURE_PATH = path.resolve(__dirname, "../fixtures/planted/aarav-demo.json");

export interface SeedDemoResult {
  banner: string;
  subjectName: string;
  workspaceId: string;
  alreadySeeded: boolean;
  counts: {
    anchors: number;
    declaredAccounts: number;
    evidenceItems: number;
    claims: number;
    findings: number;
    incidentSignals: number;
    defenceActions: number;
  };
  plantedFixtureId: string | null;
}

function readPlantedFixtureId(): string | null {
  if (!fs.existsSync(PLANTED_FIXTURE_PATH)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(PLANTED_FIXTURE_PATH, "utf8")) as {
      fixtureId?: string;
    };
    return parsed.fixtureId ?? null;
  } catch {
    return null;
  }
}

/**
 * Deterministic "Aarav Demo" workspace seed (§21.2, §22).
 * Every seeded record carries PLANTED or SYNTHETIC provenance and is labelled
 * with AARAV_DEMO_BANNER ("DEMO DATA — NOT A REAL PERSON OR LIVE EXPOSURE").
 */
export async function seedAaravDemo(repos: RepositoryBundle): Promise<SeedDemoResult> {
  const plantedFixtureId = readPlantedFixtureId();
  const existing = await repos.workspaces.findByOwnerUserId(
    AARAV_DEMO_FIXTURE.workspace.ownerUserId
  );

  if (existing && existing.status === "deleting") {
    throw new Error(
      `Demo workspace ${existing.id} is in 'deleting' state. Purge or use a fresh database before re-seeding.`
    );
  }

  const workspace =
    existing ?? (await repos.workspaces.create(AARAV_DEMO_FIXTURE.workspace.ownerUserId));
  const workspaceId = workspace.id;

  const existingAnchors = await repos.anchors.listByWorkspace(workspaceId);
  if (existingAnchors.length > 0) {
    const [accounts, evidence, claims, findings, signals, actions] = await Promise.all([
      repos.accounts.listByWorkspace(workspaceId),
      repos.evidence.listByWorkspace(workspaceId, 100, 0),
      repos.graph.listClaims(workspaceId),
      repos.findings.listFindings(workspaceId),
      repos.scenarios.listSignals(workspaceId),
      repos.defences.listActions(workspaceId)
    ]);

    return {
      banner: AARAV_DEMO_BANNER,
      subjectName: AARAV_DEMO_FIXTURE.subjectName,
      workspaceId,
      alreadySeeded: true,
      counts: {
        anchors: existingAnchors.length,
        declaredAccounts: accounts.length,
        evidenceItems: evidence.length,
        claims: claims.length,
        findings: findings.length,
        incidentSignals: signals.length,
        defenceActions: actions.length
      },
      plantedFixtureId
    };
  }

  await repos.consents.create({
    ...AARAV_DEMO_FIXTURE.consent,
    workspaceId,
    scopeJson: {
      ...AARAV_DEMO_FIXTURE.consent.scopeJson,
      allowedConnectorIds: ["planted_demo", "synthetic_dossier", "dns_security_posture"]
    }
  });

  const keyProvider = resolveKeyProviderFromEnv();
  const cipher = new EnvelopeCipher(keyProvider);
  const hmacKey = (await keyProvider.getHmacKey()).key;

  for (const anchor of AARAV_DEMO_FIXTURE.anchors) {
    const normalised = anchor.displayLabel.trim().toLowerCase();
    const encryptedEnvelope = await cipher.encrypt(
      normalised,
      `${workspaceId}:${anchor.anchorType}`
    );
    await repos.anchors.create({
      ...anchor,
      workspaceId,
      encryptedValue: JSON.stringify(encryptedEnvelope),
      lookupHmac: computeAnchorLookupHmac(workspaceId, anchor.anchorType, normalised, hmacKey)
    });
  }

  for (const account of AARAV_DEMO_FIXTURE.declaredAccounts) {
    await repos.accounts.create({
      ...account,
      workspaceId
    });
  }

  await repos.accounts.upsertDossierProfile(workspaceId, AARAV_DEMO_FIXTURE.dossierProfile);

  for (const item of AARAV_DEMO_FIXTURE.evidenceItems) {
    await repos.evidence.createEvidence({
      ...item,
      workspaceId
    });
  }

  for (const claim of AARAV_DEMO_FIXTURE.claims) {
    await repos.graph.createClaim({
      ...claim,
      workspaceId
    });
  }

  for (const finding of AARAV_DEMO_FIXTURE.findings) {
    await repos.findings.createFinding({
      ...finding,
      workspaceId
    });
  }

  for (const signal of AARAV_DEMO_FIXTURE.incidentSignals) {
    await repos.scenarios.createSignal({
      ...signal,
      workspaceId
    });
  }

  for (const action of AARAV_DEMO_FIXTURE.defenceActions) {
    await repos.defences.upsertAction({
      ...action,
      workspaceId
    });
  }

  await repos.audit.append({
    id: newId("auditEvent"),
    workspaceId,
    actorId: "seed-demo",
    action: "demo.seeded",
    objectType: "workspace",
    objectId: workspaceId,
    createdAt: new Date().toISOString(),
    safeMetadata: {
      banner: AARAV_DEMO_BANNER,
      planted_fixture_id: plantedFixtureId ?? "none",
      anchor_count: AARAV_DEMO_FIXTURE.anchors.length,
      evidence_count: AARAV_DEMO_FIXTURE.evidenceItems.length
    }
  });

  return {
    banner: AARAV_DEMO_BANNER,
    subjectName: AARAV_DEMO_FIXTURE.subjectName,
    workspaceId,
    alreadySeeded: false,
    counts: {
      anchors: AARAV_DEMO_FIXTURE.anchors.length,
      declaredAccounts: AARAV_DEMO_FIXTURE.declaredAccounts.length,
      evidenceItems: AARAV_DEMO_FIXTURE.evidenceItems.length,
      claims: AARAV_DEMO_FIXTURE.claims.length,
      findings: AARAV_DEMO_FIXTURE.findings.length,
      incidentSignals: AARAV_DEMO_FIXTURE.incidentSignals.length,
      defenceActions: AARAV_DEMO_FIXTURE.defenceActions.length
    },
    plantedFixtureId
  };
}

async function main(): Promise<void> {
  const databaseUrl = process.env["DATABASE_URL"];
  if (databaseUrl) {
    const pool = createPgPool(databaseUrl);
    try {
      const repos = createPgRepositories(pool);
      const result = await seedAaravDemo(repos);
      console.log(`[PHANTOM] ${result.banner}`);
      console.log(JSON.stringify({ mode: "postgresql", ...result }, null, 2));
    } finally {
      await pool.end();
    }
    return;
  }

  const repos = createInMemoryRepositories();
  const result = await seedAaravDemo(repos);
  console.log(`[PHANTOM] ${result.banner}`);
  console.log(
    JSON.stringify(
      {
        mode: "in-memory (DATABASE_URL not set; dry-run validation only)",
        ...result
      },
      null,
      2
    )
  );
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err) => {
    console.error("[PHANTOM] Failed to seed demo workspace:", err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
