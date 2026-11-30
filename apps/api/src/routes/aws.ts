import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { newId, SafeApiError, type RepositoryBundle } from "@phantom/domain";
import { requireAuth } from "../auth.js";
import {
  getAwsConfig,
  getAwsIntegrationStatus,
  PhantomCloudWatchTelemetry,
  PhantomS3ReportArchive
} from "../services/aws-services.js";

const EmitTelemetrySchema = z
  .object({
    event_type: z.string().min(1).max(64).default("manual_verification_ping"),
    note: z.string().max(160).optional()
  })
  .strict();

export function registerAwsRoutes(
  app: FastifyInstance,
  repos: RepositoryBundle,
  deps: {
    s3Archive?: PhantomS3ReportArchive;
    telemetry?: PhantomCloudWatchTelemetry;
  } = {}
): void {
  const s3Archive = deps.s3Archive ?? new PhantomS3ReportArchive();
  const telemetry = deps.telemetry ?? new PhantomCloudWatchTelemetry();

  app.get("/api/v1/me/aws/status", async (request, reply) => {
    await requireAuth(request, reply, repos);
    const query = request.query as { probe?: string };
    const probeLive = query.probe === "true";
    const status = await getAwsIntegrationStatus(probeLive);
    return reply.code(200).send({ status });
  });

  app.post("/api/v1/me/aws/reports/archive", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const latest = await repos.assessments.findLatest(ctx.workspaceId);
    if (!latest) {
      throw new SafeApiError(
        "NOT_FOUND",
        404,
        "No intelligence assessment exists yet to archive to S3."
      );
    }

    const cfg = getAwsConfig();
    const archived = await s3Archive.archiveReport(
      ctx.workspaceId,
      latest.id,
      latest.reportJson,
      { isDemo: process.env["PHANTOM_ENV"] === "demo" }
    );

    await repos.audit.append({
      id: newId("auditEvent"),
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      action: "aws.s3_report_archived",
      objectType: "assessment",
      objectId: latest.id,
      createdAt: new Date().toISOString(),
      safeMetadata: {
        region: cfg.region,
        bucket: archived.bucket,
        key: archived.key,
        sse: archived.serverSideEncryption
      }
    });

    if (telemetry.isConfigured) {
      await telemetry
        .emitEvent("aws.s3_report_archived", {
          workspaceId: ctx.workspaceId,
          assessmentId: latest.id,
          key: archived.key,
          sizeBytes: archived.sizeBytes
        })
        .catch(() => {
          // Non-fatal: S3 upload succeeded even if CloudWatch emit fails
        });
    }

    return reply.code(201).send({ archived });
  });

  app.get("/api/v1/me/aws/reports", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const reports = await s3Archive.listReports(ctx.workspaceId);
    return reply.code(200).send({ reports });
  });

  app.get("/api/v1/me/aws/reports/retrieve", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const query = request.query as { key?: string };
    const key = query.key?.trim();
    if (!key) {
      throw new SafeApiError("VALIDATION_ERROR", 400, "Query parameter 'key' is required.");
    }
    const report = await s3Archive.getReport(ctx.workspaceId, key);
    return reply.code(200).send({ report });
  });

  app.post("/api/v1/me/aws/telemetry/emit", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const body = EmitTelemetrySchema.parse(request.body ?? {});
    const result = await telemetry.emitEvent(body.event_type, {
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      note: body.note ?? "Operator verification event"
    });
    return reply.code(201).send({ emitted: result });
  });

  app.get("/api/v1/me/aws/telemetry/logs", async (request, reply) => {
    await requireAuth(request, reply, repos);
    const query = request.query as { limit?: string };
    const limit = Number(query.limit ?? 15) || 15;
    const events = await telemetry.getRecentEvents(limit);
    return reply.code(200).send({ events });
  });
}
