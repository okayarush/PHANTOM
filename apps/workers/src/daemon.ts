import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createConnectorMap } from "@phantom/connectors";
import { createPgPool, createPgRepositories } from "@phantom/db";
import type { ScanConnectorJob } from "@phantom/domain";
import { EnvelopeCipher, resolveKeyProviderFromEnv, type EncryptedEnvelope } from "@phantom/privacy";
import { PostgresJobQueue } from "./queue.js";
import { ScanOrchestrator } from "./orchestrator.js";
import { PostgresRecurringScanScheduler } from "./recurring.js";
import { runWorkspaceAnalysisPipeline } from "../../api/src/services/analysis-pipeline.js";

function boundedInteger(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, Math.floor(parsed))) : fallback;
}

const POLL_MS = boundedInteger(process.env.PHANTOM_WORKER_POLL_MS, 1000, 250, 60_000);
const BATCH_SIZE = boundedInteger(process.env.PHANTOM_WORKER_BATCH_SIZE, 10, 1, 100);
const MAX_ATTEMPTS = 5;

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for the PHANTOM worker.");
  const keyProvider = resolveKeyProviderFromEnv();
  await keyProvider.getEncryptionKey();
  await keyProvider.getHmacKey();
  const cipher = new EnvelopeCipher(keyProvider);

  const pool = createPgPool();
  const repos = createPgRepositories(pool);
  const queue = new PostgresJobQueue(pool);
  const scheduler = new PostgresRecurringScanScheduler(pool);
  await queue.ensureTable();
  await scheduler.ensureTable();
  const orchestrator = new ScanOrchestrator({
    repos,
    queue,
    connectors: createConnectorMap(),
    decryptAnchorValue: async (encryptedValue, anchor) => {
      const parsed = JSON.parse(encryptedValue) as EncryptedEnvelope;
      const aad = anchor ? `${anchor.workspaceId}:${anchor.anchorType}` : undefined;
      return cipher.decryptUtf8(parsed, aad);
    }
  });

  let stopping = false;
  process.once("SIGINT", () => { stopping = true; });
  process.once("SIGTERM", () => { stopping = true; });
  console.log("PHANTOM worker started; PostgreSQL queue and recurring scheduler are active.");
  try {
    while (!stopping) {
      let didWork = false;
      try {
        const scheduled = await scheduler.dispatchDue(orchestrator, repos);
        const jobs = await queue.dequeue(BATCH_SIZE);
        didWork = scheduled > 0 || jobs.length > 0;
        for (const job of jobs) {
          await processOne(job, orchestrator, queue, repos);
        }
      } catch {
        // Keep logs free of exception text, which may contain provider or personal data.
        console.error("PHANTOM worker iteration failed (INTERNAL_ERROR).");
      }
      if (!didWork && !stopping) await new Promise((resolveDelay) => setTimeout(resolveDelay, POLL_MS));
    }
  } finally {
    await pool.end();
  }
  console.log("PHANTOM worker stopped.");
}

async function processOne(
  job: ScanConnectorJob,
  orchestrator: ScanOrchestrator,
  queue: PostgresJobQueue,
  repos: ReturnType<typeof createPgRepositories>
): Promise<void> {
  try {
    await orchestrator.processJob(job, { acknowledge: false });
  } catch {
    if (job.attempt >= MAX_ATTEMPTS) {
      await orchestrator.recordJobFailure(job, "INTERNAL_ERROR");
    }
    await queue.nack(job.jobId, "INTERNAL_ERROR", MAX_ATTEMPTS);
    return;
  }

  try {
    const scan = await repos.scans.findById(job.workspaceId, job.scanRunId);
    if (scan && ["succeeded", "partial", "failed"].includes(scan.status)) {
      await runWorkspaceAnalysisPipeline({ repos }, job.workspaceId, { scanRun: scan });
    }
    await queue.ack(job.jobId);
  } catch {
    // The scan can be retried for post-processing without rewriting its connector result.
    await queue.nack(job.jobId, "INTERNAL_ERROR", MAX_ATTEMPTS);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    console.error("PHANTOM worker failed to start (CONFIGURATION_ERROR).");
    process.exitCode = 1;
  });
}
