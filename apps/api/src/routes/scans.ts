import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  newId,
  SafeApiError,
  ScanModeSchema,
  type JobQueue,
  type RepositoryBundle
} from "@phantom/domain";
import { EnvelopeCipher, type EncryptedEnvelope } from "@phantom/privacy";
import { assertConnectorAllowed, createConnectorMap } from "@phantom/connectors";
import { InMemoryJobQueue, ScanOrchestrator } from "@phantom/workers";
import { requireAuth } from "../auth.js";
import { runWorkspaceAnalysisPipeline } from "../services/analysis-pipeline.js";

const CreateScanSchema = z
  .object({
    anchor_ids: z.array(z.string().min(1)).min(1).max(20),
    connector_ids: z.array(z.string().min(1)).min(1).max(15),
    mode: ScanModeSchema,
    consent_version: z.string().min(1).max(64),
    idempotency_key: z.string().min(8).max(128)
  })
  .strict();

const HypothesisFeedbackSchema = z
  .object({
    decision: z.enum(["confirm", "reject_not_me", "uncertain"]),
    reason: z.string().max(200).optional()
  })
  .strict();

export function registerScanRoutes(
  app: FastifyInstance,
  repos: RepositoryBundle,
  cipher: EnvelopeCipher,
  jobQueue?: JobQueue
): void {
  const queue = jobQueue ?? new InMemoryJobQueue();
  const inlineProcessing = queue instanceof InMemoryJobQueue;
  const connectorMap = createConnectorMap();
  const orchestrator = new ScanOrchestrator({
    repos,
    queue,
    connectors: connectorMap,
    decryptAnchorValue: async (encryptedValue: string, anchor) => {
      const parsed = JSON.parse(encryptedValue) as EncryptedEnvelope;
      const aad = anchor ? `${anchor.workspaceId}:${anchor.anchorType}` : undefined;
      return cipher.decryptUtf8(parsed, aad);
    }
  });

  app.post("/api/v1/me/scans", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const body = CreateScanSchema.parse(request.body);

    for (const cid of body.connector_ids) {
      assertConnectorAllowed(cid);
    }

    const existing = await repos.scans.findByIdempotencyKey(
      ctx.workspaceId,
      body.idempotency_key
    );

    const scanRun = await orchestrator.requestScan({
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      requestId: request.requestId,
      mode: body.mode,
      anchorIds: body.anchor_ids,
      connectorIds: body.connector_ids,
      idempotencyKey: body.idempotency_key
    });

    const deduplicated = Boolean(existing);

    if (!deduplicated && inlineProcessing) {
      const jobs = (await queue.dequeue?.(50)) ?? [];
      for (const job of jobs) {
        await orchestrator.processJob(job);
      }

      const updated = await repos.scans.findById(ctx.workspaceId, scanRun.id);
      await runWorkspaceAnalysisPipeline({ repos }, ctx.workspaceId, {
        scanRun: updated ?? scanRun
      });
    }

    const updatedScan = await repos.scans.findById(ctx.workspaceId, scanRun.id);
    const connectorRuns = await repos.scans.listConnectorRuns(ctx.workspaceId, scanRun.id);

    return reply.code(deduplicated ? 200 : 201).send({
      scan: updatedScan,
      deduplicated,
      connector_runs: connectorRuns
    });
  });

  app.get("/api/v1/me/scans/:id", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { id } = request.params as { id: string };
    const scan = await repos.scans.findById(ctx.workspaceId, id);
    if (!scan) {
      throw new SafeApiError("NOT_FOUND", 404, "Scan run not found.");
    }
    const connectorRuns = await repos.scans.listConnectorRuns(ctx.workspaceId, id);
    return reply.code(200).send({
      scan,
      connector_runs: connectorRuns,
      coverage_note:
        "No observation in checked sources does not prove absence of exposure."
    });
  });

  app.get("/api/v1/me/evidence", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const query = request.query as { limit?: string; offset?: string };
    const limit = Math.min(Math.max(Number(query.limit ?? 50) || 50, 1), 100);
    const offset = Math.max(Number(query.offset ?? 0) || 0, 0);
    const items = await repos.evidence.listByWorkspace(ctx.workspaceId, limit, offset);
    return reply.code(200).send({ items, limit, offset });
  });

  app.get("/api/v1/me/findings", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const findings = await repos.findings.listFindings(ctx.workspaceId);
    return reply.code(200).send({ findings });
  });

  app.get("/api/v1/me/graph", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const query = request.query as { as_of?: string };
    const [anchors, accounts, hypotheses, edges] = await Promise.all([
      repos.anchors.listByWorkspace(ctx.workspaceId),
      repos.accounts.listByWorkspace(ctx.workspaceId),
      repos.graph.listHypotheses(ctx.workspaceId),
      repos.graph.listEdges(ctx.workspaceId, query.as_of)
    ]);
    return reply.code(200).send({
      nodes: {
        anchors: anchors.map((a) => ({
          id: a.id,
          type: a.anchorType,
          display_label: a.displayLabel,
          status: a.status
        })),
        accounts,
        hypotheses
      },
      edges
    });
  });

  app.post("/api/v1/me/hypotheses/:id/feedback", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { id } = request.params as { id: string };
    const body = HypothesisFeedbackSchema.parse(request.body);
    const status =
      body.decision === "confirm"
        ? "confirmed_by_user"
        : body.decision === "reject_not_me"
          ? "rejected_by_user"
          : "candidate";
    const updated = await repos.graph.updateHypothesisStatus(
      ctx.workspaceId,
      id,
      status,
      body.reason
    );
    await repos.audit.append({
      id: newId("auditEvent"),
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      action: "hypothesis_feedback",
      objectType: "entity_hypothesis",
      objectId: id,
      createdAt: new Date().toISOString(),
      safeMetadata: { decision: body.decision }
    });
    return reply.code(200).send(updated);
  });
}
