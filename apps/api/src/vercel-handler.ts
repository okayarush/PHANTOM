import type { IncomingMessage, ServerResponse } from "node:http";
import type { FastifyInstance } from "fastify";
import {
  createInMemoryRepositories,
  createPgPool,
  createPgRepositories
} from "@phantom/db";
import { buildApp } from "./app.js";

let appPromise: Promise<FastifyInstance> | null = null;
let warnedInMemory = false;

async function initApp(): Promise<FastifyInstance> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const pool = databaseUrl ? createPgPool(databaseUrl) : undefined;
  const repos = pool ? createPgRepositories(pool) : createInMemoryRepositories();

  if (!pool && !warnedInMemory) {
    warnedInMemory = true;
    console.warn("[phantom-api] DATABASE_URL is not set; falling back to in-memory repositories.");
  }

  // Omit jobQueue so interactive scans run inline via InMemoryJobQueue while
  // persisting all scan/evidence/finding/assessment state to PostgreSQL.
  const app = await buildApp({
    repos,
    dbPool: pool,
    allowDemoOtpStub: process.env.PHANTOM_DEMO_OTP_STUB === "true",
    mountDemoSessionRoute: true
  });

  await app.ready();
  return app;
}

function getApp(): Promise<FastifyInstance> {
  if (!appPromise) {
    appPromise = initApp().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const app = await getApp();
  app.server.emit("request", req, res);
}
