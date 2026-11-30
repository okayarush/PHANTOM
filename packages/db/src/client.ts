import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

const { Pool } = pg;

export type PhantomDatabase = NodePgDatabase<typeof schema>;

export function createPgPool(connectionString?: string): pg.Pool {
  const url = connectionString ?? process.env["DATABASE_URL"];
  if (!url) {
    throw new Error("DATABASE_URL is required to create a PostgreSQL pool.");
  }
  const useSsl =
    process.env["DATABASE_SSL"] === "true" ||
    process.env["PGSSLMODE"] === "require" ||
    url.includes("sslmode=require");
  const maxConnections = Number(process.env["PG_POOL_MAX"] ?? 5);
  return new Pool({
    connectionString: url,
    max: Number.isFinite(maxConnections) && maxConnections > 0 ? maxConnections : 5,
    ...(useSsl
      ? {
          ssl: {
            rejectUnauthorized: process.env["DATABASE_SSL_REJECT_UNAUTHORIZED"] !== "false"
          }
        }
      : {})
  });
}

/**
 * Executes `fn` inside a transaction with PostgreSQL RLS workspace context
 * bound via `set_config('app.workspace_id', workspaceId, true)` (local to tx).
 */
export async function withWorkspaceContext<T>(
  pool: pg.Pool,
  workspaceId: string,
  fn: (db: PhantomDatabase) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.workspace_id', $1, true)", [workspaceId]);
    const db = drizzle(client, { schema });
    const result = await fn(db);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
