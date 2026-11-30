import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { SafeApiError, type RepositoryBundle } from "@phantom/domain";
import {
  compareAssessments,
  generateIntelligenceAssessment,
  type IntelligenceAssessmentReport
} from "@phantom/synthesis";
import { requireAuth } from "../auth.js";

const CounterfactualQuerySchema = z
  .object({
    scenario_kinds: z
      .array(
        z.enum([
          "secure_exposed_account",
          "strengthen_recovery_dependency",
          "decouple_public_identifier"
        ])
      )
      .optional()
  })
  .strict()
  .optional();

export function registerAssessmentRoutes(
  app: FastifyInstance,
  repos: RepositoryBundle
): void {
  async function findAssessment(
    workspaceId: string,
    assessmentId: string
  ): Promise<IntelligenceAssessmentReport> {
    const persisted = await repos.assessments.findById(workspaceId, assessmentId);
    if (!persisted) {
      throw new SafeApiError("NOT_FOUND", 404, "Assessment not found in workspace.");
    }
    return persisted.reportJson as unknown as IntelligenceAssessmentReport;
  }

  // Generate a new unified Digital Identity Intelligence Assessment
  app.post("/api/v1/me/assessments", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const report = await generateIntelligenceAssessment(repos, ctx.workspaceId);
    return reply.code(201).send({ assessment: report });
  });

  // List assessment history for workspace
  app.get("/api/v1/me/assessments", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const history = await repos.assessments.listByWorkspace(ctx.workspaceId);
    return reply.code(200).send({
      assessments: history.map((a) => ({
        assessmentId: a.id,
        schemaVersion: a.schemaVersion,
        generatedAt: a.generatedAt,
        exposureSeverity: a.exposureSeverity,
        defensiveResilience: a.defensiveResilience,
        confidenceBand: a.confidenceBand,
        verifiedDefenceFraction: a.verifiedDefenceFraction
      }))
    });
  });

  // Retrieve latest assessment
  app.get("/api/v1/me/assessments/latest", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const latest = await repos.assessments.findLatest(ctx.workspaceId);
    if (!latest) {
      throw new SafeApiError("NOT_FOUND", 404, "No assessments generated yet.");
    }
    return reply.code(200).send({
      assessment: latest.reportJson as unknown as IntelligenceAssessmentReport
    });
  });

  // Compare two assessments (?baseline=...&current=...)
  app.get("/api/v1/me/assessments/compare", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const query = request.query as { baseline?: string; current?: string };
    const history = await repos.assessments.listByWorkspace(ctx.workspaceId);
    if (history.length < 2 && (!query.baseline || !query.current)) {
      throw new SafeApiError(
        "NOT_FOUND",
        404,
        "At least two assessments are required for comparison."
      );
    }

    const baseline = query.baseline
      ? await findAssessment(ctx.workspaceId, query.baseline)
      : (history[1]!.reportJson as unknown as IntelligenceAssessmentReport);
    const current = query.current
      ? await findAssessment(ctx.workspaceId, query.current)
      : (history[0]!.reportJson as unknown as IntelligenceAssessmentReport);

    return reply.code(200).send({
      comparison: compareAssessments(baseline, current)
    });
  });

  // Retrieve one assessment
  app.get("/api/v1/me/assessments/:id", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { id } = request.params as { id: string };
    const assessment = await findAssessment(ctx.workspaceId, id);
    return reply.code(200).send({ assessment });
  });

  // Finding relationship explanations
  app.get("/api/v1/me/assessments/:id/relationships", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { id } = request.params as { id: string };
    const assessment = await findAssessment(ctx.workspaceId, id);
    const explanations = assessment.explanations.filter(
      (e) => e.subjectKind === "relationship"
    );
    return reply.code(200).send({
      assessmentId: assessment.assessmentId,
      relationships: assessment.crossExposureRelationships,
      explanations
    });
  });

  // Scenario relevance explanations
  app.get("/api/v1/me/assessments/:id/scenarios", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { id } = request.params as { id: string };
    const assessment = await findAssessment(ctx.workspaceId, id);
    const explanations = assessment.explanations.filter(
      (e) => e.subjectKind === "scenario"
    );
    return reply.code(200).send({
      assessmentId: assessment.assessmentId,
      scenarios: assessment.relevantThreatScenarios,
      explanations
    });
  });

  // Composite risk factor breakdown
  app.get("/api/v1/me/assessments/:id/risk-breakdown", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { id } = request.params as { id: string };
    const assessment = await findAssessment(ctx.workspaceId, id);
    return reply.code(200).send({
      assessmentId: assessment.assessmentId,
      compositeRisk: assessment.compositeRisk,
      authAndRecoveryWeaknesses: assessment.authAndRecoveryWeaknesses
    });
  });

  // Defensive counterfactuals for an assessment
  app.post("/api/v1/me/assessments/:id/counterfactuals", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { id } = request.params as { id: string };
    const body = CounterfactualQuerySchema.parse(request.body);
    const assessment = await findAssessment(ctx.workspaceId, id);

    const counterfactuals = body?.scenario_kinds?.length
      ? assessment.postureCounterfactuals.filter((c) =>
          body.scenario_kinds!.includes(c.scenarioKind)
        )
      : assessment.postureCounterfactuals;

    return reply.code(200).send({
      assessmentId: assessment.assessmentId,
      outcomeBasis: "MODELLED_OUTCOME",
      verifiedRealWorldChange: false,
      counterfactuals
    });
  });
}
