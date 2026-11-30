import { createPgPool, createPgRepositories, createInMemoryRepositories } from "@phantom/db";
import { PostgresJobQueue, PostgresRecurringScanScheduler } from "@phantom/workers";
import { buildApp } from "./app.js";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  const pool = databaseUrl ? createPgPool(databaseUrl) : undefined;
  const repos = pool ? createPgRepositories(pool) : createInMemoryRepositories();
  const jobQueue = pool ? new PostgresJobQueue(pool) : undefined;
  const recurringScanStore = pool ? new PostgresRecurringScanScheduler(pool) : undefined;
  if (jobQueue) await jobQueue.ensureTable();
  if (recurringScanStore) await recurringScanStore.ensureTable();

  const app = await buildApp({ repos, jobQueue, recurringScanStore, dbPool: pool });
  const port = Number(process.env.PORT ?? 4000);
  const host = process.env.HOST ?? "127.0.0.1";

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await app.close();
    } finally {
      await pool?.end();
    }
  };

  process.once("SIGINT", () => {
    void shutdown();
  });
  process.once("SIGTERM", () => {
    void shutdown();
  });

  await app.listen({ port, host });
  console.log(`PHANTOM API listening on http://${host}:${port}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error("Failed to start PHANTOM API:", err instanceof Error ? err.message : "unknown");
    process.exit(1);
  });
}
