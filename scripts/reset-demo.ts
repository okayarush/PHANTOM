import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DeletionReceipt, RepositoryBundle } from "@phantom/domain";
import {
  createInMemoryRepositories,
  createPgPool,
  createPgRepositories,
  executeWorkspaceDeletion
} from "@phantom/db";
import {
  AARAV_DEMO_BANNER,
  AARAV_DEMO_FIXTURE
} from "../fixtures/synthetic/aarav-demo.js";

export interface ResetDemoResult {
  banner: string;
  workspaceFound: boolean;
  receipt: DeletionReceipt | null;
}

/**
 * Resets the "Aarav Demo" workspace via executeWorkspaceDeletion (§13.5, N9),
 * revoking sessions, withdrawing consents, cancelling scans, deleting anchors/accounts,
 * and writing a deletion ledger receipt.
 */
export async function resetAaravDemo(repos: RepositoryBundle): Promise<ResetDemoResult> {
  const existing = await repos.workspaces.findByOwnerUserId(
    AARAV_DEMO_FIXTURE.workspace.ownerUserId
  );

  if (!existing) {
    return {
      banner: AARAV_DEMO_BANNER,
      workspaceFound: false,
      receipt: null
    };
  }

  const receipt = await executeWorkspaceDeletion(repos, existing.id, "demo-reset");
  return {
    banner: AARAV_DEMO_BANNER,
    workspaceFound: true,
    receipt
  };
}

async function main(): Promise<void> {
  const databaseUrl = process.env["DATABASE_URL"];
  if (databaseUrl) {
    const pool = createPgPool(databaseUrl);
    try {
      const repos = createPgRepositories(pool);
      const result = await resetAaravDemo(repos);
      console.log(`[PHANTOM] ${result.banner}`);
      console.log(JSON.stringify({ mode: "postgresql", ...result }, null, 2));
    } finally {
      await pool.end();
    }
    return;
  }

  const repos = createInMemoryRepositories();
  const result = await resetAaravDemo(repos);
  console.log(`[PHANTOM] ${result.banner}`);
  console.log(
    JSON.stringify(
      {
        mode: "in-memory (DATABASE_URL not set; no live database modified)",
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
    console.error("[PHANTOM] Failed to reset demo workspace:", err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
