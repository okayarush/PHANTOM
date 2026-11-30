import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type pg from "pg";
import { ZodError } from "zod";
import {
  newId,
  SafeApiError,
  type RepositoryBundle
} from "@phantom/domain";
import type { JobQueue } from "@phantom/domain";
import type { RecurringScanStore } from "@phantom/workers";
import { createInMemoryRepositories } from "@phantom/db";
import { EnvelopeCipher, hashToken, resolveKeyProviderFromEnv } from "@phantom/privacy";
import { createSafeLogger } from "@phantom/observability";
import { createSessionToken, SESSION_COOKIE_NAME } from "./auth.js";
import { registerAuthRoutes, type OtpDeliveryCallback } from "./routes/auth.js";
import { registerWorkspaceRoutes } from "./routes/workspace.js";
import { registerScanRoutes } from "./routes/scans.js";
import { registerIntelligenceRoutes } from "./routes/intelligence.js";
import { registerAssessmentRoutes } from "./routes/assessments.js";
import { registerAwsRoutes } from "./routes/aws.js";

const DEMO_OWNER_USER_ID = "usr_aaravdemo000000000000001";
const DEMO_BANNER = "DEMO DATA — NOT A REAL PERSON OR LIVE EXPOSURE";
const DEMO_SUBJECT = "Aarav Mehta";

export interface BuildAppOptions {
  repos?: RepositoryBundle;
  cipher?: EnvelopeCipher;
  hmacKey?: Buffer;
  allowDemoOtpStub?: boolean;
  otpDelivery?: OtpDeliveryCallback;
  rateLimitMax?: number;
  jobQueue?: JobQueue;
  recurringScanStore?: RecurringScanStore;
  dbPool?: pg.Pool;
  mountDemoSessionRoute?: boolean;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const repos = options.repos ?? createInMemoryRepositories();
  const keyProvider =
    options.cipher && options.hmacKey ? undefined : resolveKeyProviderFromEnv();
  const cipher = options.cipher ?? new EnvelopeCipher(keyProvider!);
  const hmacKey = options.hmacKey ?? (await keyProvider!.getHmacKey()).key;

  const safeLogger = createSafeLogger("phantom-api");

  const app = Fastify({
    logger: false,
    disableRequestLogging: true
  });

  await app.register(cookie, {
    secret: process.env.PHANTOM_COOKIE_SECRET ?? "phantom-local-dev-cookie-secret-32b"
  });
  await app.register(cors, { origin: false });
  await app.register(helmet);
  await app.register(rateLimit, {
    max: options.rateLimitMax ?? 200,
    timeWindow: "1 minute"
  });

  app.addHook("onRequest", async (request) => {
    request.requestId = newId("request");
  });

  app.setErrorHandler((error, request, reply) => {
    const requestId = request.requestId ?? newId("request");

    if (error instanceof SafeApiError) {
      safeLogger.warn({ requestId, code: error.code }, error.message);
      return reply.code(error.httpStatus).send({
        error: {
          code: error.code,
          message: error.message,
          request_id: requestId
        }
      });
    }

    if (error instanceof ZodError) {
      safeLogger.warn({ requestId, code: "VALIDATION_ERROR" }, "Schema validation failed");
      return reply.code(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed.",
          request_id: requestId
        }
      });
    }

    // Classify without logging the message (which may carry user data): error class
    // name plus a Postgres SQLSTATE / Node error code when it is a bare code token.
    const rawCode = (error as { code?: unknown }).code;
    const errorCode =
      typeof rawCode === "string" && /^[A-Z0-9_]{2,40}$/.test(rawCode) ? rawCode : undefined;
    safeLogger.error(
      { requestId, code: "INTERNAL_ERROR", errorName: error instanceof Error ? error.name : typeof error, errorCode },
      "Unhandled internal error"
    );
    return reply.code(500).send({
      error: {
        code: "INTERNAL_ERROR",
        message: "An internal error occurred.",
        request_id: requestId
      }
    });
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "phantom-api",
    llm_enabled: process.env.PHANTOM_LLM_ENABLED === "true"
  }));

  app.get("/ready", async (_request, reply) => {
    if (!options.dbPool) {
      return reply.code(200).send({ status: "ready", database: "in_memory" });
    }
    try {
      await options.dbPool.query("SELECT 1");
      return reply.code(200).send({ status: "ready", database: "ok" });
    } catch {
      return reply.code(503).send({ status: "not_ready", database: "error" });
    }
  });

  if (
    options.mountDemoSessionRoute !== false &&
    process.env.PHANTOM_ENV === "demo" &&
    process.env.PHANTOM_DEMO_MODE_ENABLED === "true"
  ) {
    app.post("/dev/demo-session", async (_request, reply) => {
      const workspace = await repos.workspaces.findByOwnerUserId(DEMO_OWNER_USER_ID);
      if (!workspace || (await repos.workspaces.isDeleted(workspace.id))) {
        throw new SafeApiError(
          "NOT_FOUND",
          404,
          "Demo workspace is not available."
        );
      }

      const rawToken = createSessionToken();
      const nowIso = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

      const session = await repos.sessions.create({
        id: newId("session"),
        workspaceId: workspace.id,
        userId: workspace.ownerUserId,
        tokenHash: hashToken(rawToken),
        createdAt: nowIso,
        lastReauthAt: nowIso,
        expiresAt
      });

      await repos.audit.append({
        id: newId("auditEvent"),
        workspaceId: workspace.id,
        actorId: workspace.ownerUserId,
        action: "demo_session_created",
        objectType: "session",
        objectId: session.id,
        createdAt: nowIso,
        safeMetadata: {}
      });

      reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/"
      });

      return reply.code(200).send({
        workspace_id: workspace.id,
        banner: DEMO_BANNER,
        subject: DEMO_SUBJECT,
        expires_at: expiresAt
      });
    });
  }

  registerAuthRoutes(app, repos, {
    allowDemoOtpStub: options.allowDemoOtpStub,
    otpDelivery: options.otpDelivery
  });
  registerWorkspaceRoutes(app, repos, {
    cipher,
    hmacKey,
    allowDemoOtpStub: options.allowDemoOtpStub
  }, options.recurringScanStore);
  registerScanRoutes(app, repos, cipher, options.jobQueue);
  registerIntelligenceRoutes(app, repos, options.recurringScanStore);
  registerAssessmentRoutes(app, repos);
  registerAwsRoutes(app, repos);

  return app;
}
