import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  newId,
  SafeApiError,
  type ClaimRecord,
  type RepositoryBundle,
  CriticalityClassSchema,
  DossierBaselineProfileSchema,
  ProviderClassSchema,
  ScanModeSchema
} from "@phantom/domain";
import { loadControlsCatalogue } from "@phantom/controls";
import {
  buildIncidentTriageAndEnvelope,
  parseCreateIncidentSignal
} from "@phantom/incident-signals";
import { loadDefaultKfd, loadRfmDirectory } from "@phantom/rfm";
import { evaluateAla } from "@phantom/ala";
import { loadThreatScenariosCatalogue } from "@phantom/threat-scenarios";
import {
  claimDefenceAction,
  computePostureEvolution,
  createInterventionOutcome,
  detectPostureDrift,
  prioritisePreventiveActions,
  simulateCounterfactuals,
  simulatePredictiveCounterfactuals,
  verifyDefenceAction
} from "@phantom/recommendations";
import { computeWeaknessModel } from "@phantom/graph";
import { discoverCrossSourcePatterns } from "@phantom/synthesis";
import {
  analyzeSuspiciousMessage,
  analyzeSuspiciousUrl
} from "@phantom/incident-signals";
import {
  CONNECTOR_RELIABILITY_PROFILES,
  CONNECTOR_REGISTRY
} from "@phantom/connectors";
import { listIntegrationReadiness } from "@phantom/integrations";
import { computeNextScanSchedule } from "@phantom/workers";
import type { RecurringScanStore } from "@phantom/workers";
import {
  createLlmAdapterFromEnv,
  DefensiveReasoningService,
  validateDefensiveOutput
} from "@phantom/safety";
import { requireAuth } from "../auth.js";
import { BedrockLlmAdapter } from "../services/aws-services.js";
import {
  answerCopilotQuestion,
  buildIdentityMap
} from "../services/identity-map-copilot.js";
import { buildCorrelationIntelligence } from "../services/correlation-intelligence.js";

const ClaimDefenceSchema = z
  .object({
    action_template_id: z.string().min(1).max(120),
    proof_summary: z.string().max(400).optional()
  })
  .strict();

const SandboxEvaluateSchema = z
  .object({
    provider_class: ProviderClassSchema,
    criticality_class: CriticalityClassSchema,
    dossier_profile: DossierBaselineProfileSchema,
    k0_observed_attributes: z.array(z.string()).max(20).default([]),
    k1_breach_attributes: z.array(z.string()).max(20).default([])
  })
  .strict();

export function registerIntelligenceRoutes(
  app: FastifyInstance,
  repos: RepositoryBundle,
  recurringScanStore?: RecurringScanStore
): void {
  const controlsCatalogue = loadControlsCatalogue();
  const rfmModels = loadRfmDirectory();
  const kfd = loadDefaultKfd();
  const scenariosCatalogue = loadThreatScenariosCatalogue();
  const llmAdapter =
    process.env["PHANTOM_BEDROCK_ENABLED"] === "true"
      ? new BedrockLlmAdapter()
      : createLlmAdapterFromEnv();
  const reasoningService = new DefensiveReasoningService(llmAdapter);

  app.get("/api/v1/me/recommendations", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const recommendations = await repos.findings.listRecommendations(ctx.workspaceId);
    for (const rec of recommendations) {
      const check = validateDefensiveOutput(`${rec.title} ${rec.whyNow}`);
      if (!check.allowed) {
        throw new SafeApiError(
          "SAFETY_GUARDRAIL_BLOCKED",
          500,
          "Output blocked by defensive guardrail."
        );
      }
    }
    return reply.code(200).send({ recommendations });
  });

  app.post("/api/v1/me/defences", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const body = ClaimDefenceSchema.parse(request.body);
    const nowIso = new Date().toISOString();

    const existing = (await repos.defences.listActions(ctx.workspaceId)).find(
      (a) => a.actionTemplateId === body.action_template_id
    );

    const baseAction =
      existing ??
      ({
        id: newId("defenceAction"),
        workspaceId: ctx.workspaceId,
        actionTemplateId: body.action_template_id,
        status: "recommended",
        verificationLevel: "V0",
        evidenceIds: [],
        updatedAt: nowIso
      } as const);

    let updated = claimDefenceAction(baseAction, {
      actorId: ctx.userId,
      claimedAt: nowIso
    });

    if (body.proof_summary) {
      const verified = verifyDefenceAction(updated, {
        targetLevel: "V2",
        proofArtifactText: body.proof_summary,
        verifiedAt: nowIso,
        provenanceClass: "PLANTED"
      });
      if (verified.proofEvidenceItem) {
        await repos.evidence.createEvidence({
          ...verified.proofEvidenceItem,
          workspaceId: ctx.workspaceId
        });
      }
      updated = verified.action;
    }

    await repos.defences.upsertAction(updated);
    const existingOutcome = await repos.interventions.findByDefenceActionId(
      ctx.workspaceId,
      updated.id
    );
    if (!existingOutcome) {
      const latestAsm = await repos.assessments.findLatest(ctx.workspaceId);
      const outcome = createInterventionOutcome({
        workspaceId: ctx.workspaceId,
        defenceAction: updated,
        baselineAssessmentId: latestAsm?.id,
        predictedDelta: { actionTemplateId: body.action_template_id },
        nowIso
      });
      await repos.interventions.create(outcome);
    } else {
      await repos.interventions.update({
        ...existingOutcome,
        verificationLevel: updated.verificationLevel,
        lastEvaluatedAt: nowIso
      });
    }
    await repos.defences.appendPostureEvent({
      id: newId("postureEvent"),
      workspaceId: ctx.workspaceId,
      eventType:
        updated.verificationLevel === "V2"
          ? "defence_verification_upgraded"
          : "defence_claimed",
      occurredAt: nowIso,
      summary: `Defence ${body.action_template_id} marked ${updated.verificationLevel}.`,
      findingIds: [],
      evidenceIds: updated.evidenceIds,
      modelVersions: { rfm: "1.0.0" }
    });

    return reply.code(200).send(updated);
  });

  app.get("/api/v1/me/posture", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const [actions, events, findings] = await Promise.all([
      repos.defences.listActions(ctx.workspaceId),
      repos.defences.listPostureEvents(ctx.workspaceId),
      repos.findings.listFindings(ctx.workspaceId)
    ]);

    const verifiedCount = actions.filter(
      (a) =>
        a.verificationLevel === "V1" ||
        a.verificationLevel === "V2" ||
        a.verificationLevel === "V3"
    ).length;

    return reply.code(200).send({
      verified_count: verifiedCount,
      total_actions: actions.length,
      verified_fraction:
        actions.length > 0 ? Number((verifiedCount / actions.length).toFixed(2)) : 0,
      actions,
      timeline: events,
      findings_count: findings.length
    });
  });

  app.get("/api/v1/me/threat-scenarios", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const assessments = await repos.scenarios.listAssessments(ctx.workspaceId);
    const byFamily = new Map<string, number>();
    for (const a of assessments) {
      byFamily.set(a.family, (byFamily.get(a.family) ?? 0) + 1);
    }
    return reply.code(200).send({
      assessments,
      total_catalogue_scenarios: scenariosCatalogue.scenarios.length,
      family_counts: Object.fromEntries(byFamily),
      coverage_disclaimer:
        "NOT_EVIDENCED_IN_CHECKED_SOURCES or UNASSESSED never indicates absence of risk."
    });
  });

  app.get("/api/v1/me/threat-scenarios/:scenario_key", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { scenario_key } = request.params as { scenario_key: string };
    const query = request.query as { explain?: string };
    const assessment = await repos.scenarios.findAssessmentByKey(
      ctx.workspaceId,
      scenario_key
    );
    if (!assessment) {
      throw new SafeApiError("NOT_FOUND", 404, "Scenario assessment not found.");
    }

    if (query.explain === "true") {
      const scenarioDef = scenariosCatalogue.scenarios.find(
        (s) => s.scenario_key === scenario_key
      );
      const controlTitles = assessment.controlKeys.map(
        (key) =>
          controlsCatalogue.controls.find((c) => c.control_key === key)?.title ?? key
      );
      const explanation = await reasoningService.explain({
        title: scenarioDef?.name ?? scenario_key,
        summary: scenarioDef?.summary ?? assessment.coverageNotes,
        evidenceIds: assessment.evidenceIds,
        safeExcerpts: [assessment.coverageNotes],
        assumptions: assessment.assumptionIds,
        modelVersions: { itsl: scenariosCatalogue.catalogue_version },
        applicabilityState: assessment.applicabilityState,
        recommendedControlTitles: controlTitles
      });
      return reply.code(200).send({ assessment, explanation });
    }

    return reply.code(200).send({ assessment });
  });

  app.get("/api/v1/me/posture/evolution", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const [events, scans, actions] = await Promise.all([
      repos.defences.listPostureEvents(ctx.workspaceId),
      repos.scans.listByWorkspace(ctx.workspaceId),
      repos.defences.listActions(ctx.workspaceId)
    ]);
    const evolution = computePostureEvolution(events, scans, actions);
    return reply.code(200).send(evolution);
  });

  app.get("/api/v1/me/schedule", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const scans = await repos.scans.listByWorkspace(ctx.workspaceId);
    const lastCompleted = scans
      .filter((s) => s.completedAt)
      .sort((a, b) => Date.parse(b.completedAt!) - Date.parse(a.completedAt!))[0];
    const lastRunAt = lastCompleted?.completedAt ?? new Date().toISOString();

    const schedules = Object.values(CONNECTOR_REGISTRY)
      .filter((entry) => entry.enabled)
      .map((entry) =>
        computeNextScanSchedule({
          connectorId: entry.id,
          lastRunAt,
          priorChangeRate: 0.1,
          quotaRemainingRatio: 1.0
        })
      );
    const recurringSchedules = recurringScanStore
      ? await recurringScanStore.listWorkspace(ctx.workspaceId)
      : [];

    return reply.code(200).send({
      workspace_id: ctx.workspaceId,
      schedules,
      recurring_schedules: recurringSchedules
    });
  });

  app.post("/api/v1/me/schedule", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    if (!recurringScanStore) {
      throw new SafeApiError("INTERNAL_ERROR", 503, "Durable scheduling requires PostgreSQL mode.");
    }
    const body = z.object({
      anchor_ids: z.array(z.string().min(1)).min(1).max(20),
      connector_ids: z.array(z.string().min(1)).min(1).max(15),
      mode: ScanModeSchema
    }).strict().parse(request.body);
    const anchors = await Promise.all(body.anchor_ids.map((id) => repos.anchors.findById(ctx.workspaceId, id)));
    if (anchors.some((anchor) => !anchor || anchor.status !== "verified")) {
      throw new SafeApiError("ANCHOR_NOT_VERIFIED", 403, "Recurring scans require verified anchors in this workspace.");
    }
    const consent = await repos.consents.findLatestActive(ctx.workspaceId);
    if (!consent ||
        body.anchor_ids.some((id) => !consent.scopeJson.allowedAnchorIds.includes(id)) ||
        body.connector_ids.some((id) => !consent.scopeJson.allowedConnectorIds.includes(id))) {
      throw new SafeApiError("CONSENT_REQUIRED", 403, "Active consent must cover every scheduled anchor and connector.");
    }
    const now = new Date().toISOString();
    const intervalSeconds = Math.max(...body.connector_ids.map((connectorId) =>
      computeNextScanSchedule({ connectorId, lastRunAt: now }).intervalSeconds
    ));
    const scheduleId = newId("request");
    const firstRunAt = new Date(Date.now() + intervalSeconds * 1000).toISOString();
    await recurringScanStore.create({
      scheduleId,
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      anchorIds: body.anchor_ids,
      connectorIds: body.connector_ids,
      mode: body.mode,
      intervalSeconds,
      firstRunAt
    });
    return reply.code(201).send({
      schedule_id: scheduleId,
      enabled: true,
      interval_seconds: intervalSeconds,
      next_run_at: firstRunAt,
      note: "Every scheduled run rechecks current consent and verified anchors."
    });
  });

  app.delete("/api/v1/me/schedule/:id", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    if (!recurringScanStore) {
      throw new SafeApiError("INTERNAL_ERROR", 503, "Durable scheduling requires PostgreSQL mode.");
    }
    const { id } = request.params as { id: string };
    await recurringScanStore.disable(id, ctx.workspaceId);
    return reply.code(200).send({ schedule_id: id, enabled: false });
  });

  const AnalyzeArtifactSchema = z
    .object({
      kind: z.enum(["url", "message"]),
      value: z.string().min(1).max(2000),
      channel: z.enum(["sms", "whatsapp", "email", "other"]).optional()
    })
    .strict();

  app.post("/api/v1/me/incident-signals/analyze-artifact", async (request, reply) => {
    await requireAuth(request, reply, repos);
    const body = AnalyzeArtifactSchema.parse(request.body);
    if (body.kind === "url") {
      return reply.code(200).send(analyzeSuspiciousUrl(body.value));
    }
    return reply
      .code(200)
      .send(analyzeSuspiciousMessage({ text: body.value, channel: body.channel }));
  });

  app.get("/api/v1/integrations/readiness", async (_request, reply) => {
    return reply.code(200).send({
      integrations: listIntegrationReadiness(),
      note: "All ecosystem integrations are read-only contracts and currently unavailable until formally authorised."
    });
  });

  app.get("/api/v1/connectors/reliability", async (_request, reply) => {
    return reply.code(200).send({
      connectors: Object.values(CONNECTOR_REGISTRY).map((entry) => ({
        ...entry,
        reliability: CONNECTOR_RELIABILITY_PROFILES[entry.id] ?? null
      }))
    });
  });

  app.post("/api/v1/me/incident-signals", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const input = parseCreateIncidentSignal(request.body);
    const nowIso = new Date().toISOString();

    const result = buildIncidentTriageAndEnvelope(input, ctx.workspaceId, {
      nowIso
    });

    await repos.evidence.createEvidence(result.envelope.evidenceItem);
    await repos.scenarios.createSignal(result.envelope.signalRecord);
    await repos.defences.appendPostureEvent({
      id: newId("postureEvent"),
      workspaceId: ctx.workspaceId,
      eventType: "incident_signal_recorded",
      occurredAt: nowIso,
      summary: `User-attested incident signal recorded (${result.envelope.signalRecord.signalType}).`,
      findingIds: [],
      evidenceIds: [result.envelope.evidenceItem.id],
      modelVersions: { itsl: "1.0.0" }
    });

    return reply.code(201).send({
      signal: result.envelope.signalRecord,
      immediate_guidance: result.triage,
      disclaimer:
        "User-attested report recorded. PHANTOM has not independently verified this incident and does not submit reports on your behalf."
    });
  });

  app.get("/api/v1/me/incident-signals", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const signals = await repos.scenarios.listSignals(ctx.workspaceId);
    return reply.code(200).send({ signals });
  });

  app.get("/api/v1/defensive-controls", async (_request, reply) => {
    return reply.code(200).send({
      controls: controlsCatalogue.controls,
      catalogue_version: controlsCatalogue.catalogue_version,
      reviewed_at: controlsCatalogue.reviewed_at,
      note: "All defensive controls are user-performed and reference reviewed official Indian sources."
    });
  });

  // Stateless Policy Sandbox evaluation (§18.2 / §24.2)
  app.post("/api/v1/sandbox/evaluate", async (request, reply) => {
    const body = SandboxEvaluateSchema.parse(request.body);
    const rfm = rfmModels.find((m) => m.provider_class === body.provider_class);
    if (!rfm) {
      throw new SafeApiError("NOT_FOUND", 404, "RFM model not found for provider class.");
    }
    const nowIso = new Date().toISOString();

    const syntheticClaims: ClaimRecord[] = [
      ...body.k0_observed_attributes.map((attr) => ({
        id: newId("claim"),
        workspaceId: "sandbox",
        claimType: attr,
        normalisedValueRef: attr,
        displayValue: attr,
        evidenceIds: ["evd_sandbox_01"],
        provenanceClass: "SYNTHETIC" as const,
        basisClass: "MODELLED" as const,
        resolutionStatus: "resolved" as const,
        metadata: {},
        createdAt: nowIso
      })),
      ...body.k1_breach_attributes.map((attr) => ({
        id: newId("claim"),
        workspaceId: "sandbox",
        claimType: "breach_membership",
        normalisedValueRef: attr,
        displayValue: attr,
        evidenceIds: ["evd_sandbox_02"],
        provenanceClass: "SYNTHETIC" as const,
        basisClass: "MODELLED" as const,
        resolutionStatus: "resolved" as const,
        metadata: { attribute_class: attr },
        createdAt: nowIso
      }))
    ];

    const sandboxAccount = {
      id: "sandbox_account",
      workspaceId: "sandbox",
      providerClass: body.provider_class,
      label: "Illustrative Sandbox Account",
      criticalityClass: body.criticality_class,
      dependencyTypes: ["OTP" as const, "recovery-channel" as const],
      declaredAt: nowIso
    };

    const ala = evaluateAla({
      workspaceId: "sandbox",
      account: sandboxAccount,
      rfm,
      kfd,
      dossierProfile: body.dossier_profile,
      evidenceBackedClaims: syntheticClaims,
      provenanceClass: "SYNTHETIC",
      now: nowIso
    });

    const recommendations = simulateCounterfactuals({
      workspaceId: "sandbox",
      createdAt: nowIso,
      routes: [
        {
          routeId: ala.routes[0]?.routeId ?? "default_route",
          accountId: sandboxAccount.id,
          accountLabel: sandboxAccount.label,
          providerClass: body.provider_class,
          dependencyTypes: sandboxAccount.dependencyTypes,
          resilienceClass: ala.resilienceClass,
          independentBarrierCount: ala.lastWall.length,
          rfmVersion: rfm.version,
          rfmStale: ala.staleWarning,
          rfmConfidence: rfm.confidence
        }
      ],
      controls: controlsCatalogue.controls,
      assumptionIds: ala.assumptionsUsed,
      modelVersions: {
        rfm: `${rfm.model_id}@${rfm.version}`,
        kfd: kfd.version,
        ala: ala.modelVersions.alaEngine
      }
    });

    return reply.code(200).send({
      illustrative: true,
      banner:
        "POLICY SANDBOX — ILLUSTRATIVE PROVIDER-CLASS MODEL, NOT A REAL ACCOUNT TEST",
      ala,
      counterfactual_recommendations: recommendations
    });
  });

  // I.2: Historical exposure lifecycle ledger
  app.get("/api/v1/me/exposures/lifecycle", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const records = await repos.lifecycle.listByWorkspace(ctx.workspaceId);
    return reply.code(200).send({
      lifecycle: records,
      absenceCaveat:
        "Disappearance after comparable scans reflects checked sources only and does not prove erasure elsewhere."
    });
  });

  // I.3: Cross-source compound discoveries
  app.get("/api/v1/me/discoveries", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const nowIso = new Date().toISOString();
    const [anchors, accounts, evidenceItems, claims, dossierProfile, actions] =
      await Promise.all([
        repos.anchors.listByWorkspace(ctx.workspaceId),
        repos.accounts.listByWorkspace(ctx.workspaceId),
        repos.evidence.listByWorkspace(ctx.workspaceId, 200, 0),
        repos.graph.listClaims(ctx.workspaceId),
        repos.accounts.getDossierProfile(ctx.workspaceId),
        repos.defences.listActions(ctx.workspaceId)
      ]);
    const rfmByProvider = new Map(rfmModels.map((m) => [m.provider_class, m]));
    const alaResults = accounts
      .map((account) => {
        const rfm = rfmByProvider.get(account.providerClass);
        if (!rfm) return null;
        return evaluateAla({
          workspaceId: ctx.workspaceId,
          account,
          rfm,
          kfd,
          dossierProfile,
          evidenceBackedClaims: claims,
          activeDefenceActions: actions,
          now: nowIso
        });
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    const discoveries = discoverCrossSourcePatterns({
      workspaceId: ctx.workspaceId,
      anchors,
      accounts,
      evidenceItems,
      claims,
      alaResults
    });
    return reply.code(200).send({ discoveries });
  });

  // I.4: Official India threat advisories (non-PII, ADVISORY_CONTEXT only)
  app.get("/api/v1/advisories/india", async (request, reply) => {
    await requireAuth(request, reply, repos);
    const advisories = await repos.advisories.listActive();
    return reply.code(200).send({
      contextLabel: "ADVISORY_CONTEXT",
      advisories
    });
  });

  // J.1: Multi-hop dependency graph, SPOF choke points & correlated barrier collapse
  app.get("/api/v1/me/weaknesses", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const nowIso = new Date().toISOString();
    const [anchors, accounts, claims, dossierProfile, actions] = await Promise.all([
      repos.anchors.listByWorkspace(ctx.workspaceId),
      repos.accounts.listByWorkspace(ctx.workspaceId),
      repos.graph.listClaims(ctx.workspaceId),
      repos.accounts.getDossierProfile(ctx.workspaceId),
      repos.defences.listActions(ctx.workspaceId)
    ]);
    const rfmByProvider = new Map(rfmModels.map((m) => [m.provider_class, m]));
    const alaResults = accounts
      .map((account) => {
        const rfm = rfmByProvider.get(account.providerClass);
        if (!rfm) return null;
        return evaluateAla({
          workspaceId: ctx.workspaceId,
          account,
          rfm,
          kfd,
          dossierProfile,
          evidenceBackedClaims: claims,
          activeDefenceActions: actions,
          now: nowIso
        });
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    const weaknesses = computeWeaknessModel({
      workspaceId: ctx.workspaceId,
      anchors,
      accounts,
      alaResults,
      nowIso
    });
    return reply.code(200).send({ weaknesses });
  });

  // J.2: True ALA + multi-hop counterfactual simulation (single or bundle)
  app.post("/api/v1/me/counterfactuals/simulate", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const body = z
      .object({
        control_keys: z.array(z.string().min(1)).min(1).max(4)
      })
      .strict()
      .parse(request.body);
    const nowIso = new Date().toISOString();
    const [anchors, accounts, claims, dossierProfile] = await Promise.all([
      repos.anchors.listByWorkspace(ctx.workspaceId),
      repos.accounts.listByWorkspace(ctx.workspaceId),
      repos.graph.listClaims(ctx.workspaceId),
      repos.accounts.getDossierProfile(ctx.workspaceId)
    ]);
    const simulations = simulatePredictiveCounterfactuals({
      workspaceId: ctx.workspaceId,
      anchors,
      accounts,
      rfmModels,
      kfd,
      dossierProfile,
      claims,
      controls: controlsCatalogue.controls,
      bundleControlKeys: body.control_keys.length > 1 ? [body.control_keys] : undefined,
      nowIso
    });
    return reply.code(200).send({
      outcomeBasis: "MODELLED_OUTCOME",
      verifiedRealWorldChange: false,
      simulations
    });
  });

  // J.3: Posture deterioration & drift detection
  app.get("/api/v1/me/posture/drift", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const [snapshots, lifecycleRecords, defenceActions, advisories] = await Promise.all([
      repos.postureSnapshots.listByWorkspace(ctx.workspaceId),
      repos.lifecycle.listByWorkspace(ctx.workspaceId),
      repos.defences.listActions(ctx.workspaceId),
      repos.advisories.listActive()
    ]);
    const drift = detectPostureDrift({
      workspaceId: ctx.workspaceId,
      snapshots,
      lifecycleRecords,
      defenceActions,
      advisories
    });
    return reply.code(200).send({ drift });
  });

  // J.4: Risk-adjusted staged preventive action plan
  app.get("/api/v1/me/preventive-plan", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const nowIso = new Date().toISOString();
    const [anchors, accounts, claims, dossierProfile, snapshots, lifecycle, actions, advisories] =
      await Promise.all([
        repos.anchors.listByWorkspace(ctx.workspaceId),
        repos.accounts.listByWorkspace(ctx.workspaceId),
        repos.graph.listClaims(ctx.workspaceId),
        repos.accounts.getDossierProfile(ctx.workspaceId),
        repos.postureSnapshots.listByWorkspace(ctx.workspaceId),
        repos.lifecycle.listByWorkspace(ctx.workspaceId),
        repos.defences.listActions(ctx.workspaceId),
        repos.advisories.listActive()
      ]);
    const counterfactuals = simulatePredictiveCounterfactuals({
      workspaceId: ctx.workspaceId,
      anchors,
      accounts,
      rfmModels,
      kfd,
      dossierProfile,
      claims,
      controls: controlsCatalogue.controls,
      nowIso
    });
    const driftReport = detectPostureDrift({
      workspaceId: ctx.workspaceId,
      snapshots,
      lifecycleRecords: lifecycle,
      defenceActions: actions,
      advisories,
      nowIso
    });
    const plan = prioritisePreventiveActions({
      workspaceId: ctx.workspaceId,
      accounts,
      controls: controlsCatalogue.controls,
      counterfactuals,
      driftReport,
      nowIso
    });
    return reply.code(200).send({ preventivePlan: plan });
  });

  // J.5: Closed-loop intervention effectiveness tracking
  app.get("/api/v1/me/interventions/effectiveness", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const outcomes = await repos.interventions.listByWorkspace(ctx.workspaceId);
    return reply.code(200).send({ outcomes });
  });

  // Identity Map: evidence-grounded identity universe
  app.get("/api/v1/me/identity-map", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const query = request.query as { as_of?: string };
    const nowIso = new Date().toISOString();
    const [
      anchors,
      accounts,
      hypotheses,
      edges,
      findings,
      evidence,
      claims,
      dossierProfile,
      actions,
      latestAsm
    ] = await Promise.all([
      repos.anchors.listByWorkspace(ctx.workspaceId),
      repos.accounts.listByWorkspace(ctx.workspaceId),
      repos.graph.listHypotheses(ctx.workspaceId),
      repos.graph.listEdges(ctx.workspaceId, query.as_of),
      repos.findings.listFindings(ctx.workspaceId),
      repos.evidence.listByWorkspace(ctx.workspaceId, 200, 0),
      repos.graph.listClaims(ctx.workspaceId),
      repos.accounts.getDossierProfile(ctx.workspaceId),
      repos.defences.listActions(ctx.workspaceId),
      repos.assessments.findLatest(ctx.workspaceId)
    ]);

    const rfmByProvider = new Map(rfmModels.map((m) => [m.provider_class, m]));
    const alaResults = accounts
      .map((account) => {
        const rfm = rfmByProvider.get(account.providerClass);
        if (!rfm) return null;
        return evaluateAla({
          workspaceId: ctx.workspaceId,
          account,
          rfm,
          kfd,
          dossierProfile,
          evidenceBackedClaims: claims,
          activeDefenceActions: actions,
          now: nowIso
        });
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    const weaknesses = computeWeaknessModel({
      workspaceId: ctx.workspaceId,
      anchors,
      accounts,
      alaResults,
      nowIso
    });
    const discoveries = discoverCrossSourcePatterns({
      workspaceId: ctx.workspaceId,
      anchors,
      accounts,
      evidenceItems: evidence,
      claims,
      alaResults
    });

    const map = buildIdentityMap({
      anchors,
      accounts,
      hypotheses,
      edges,
      findings,
      evidence,
      discoveries,
      weaknesses,
      latestAssessment: latestAsm
        ? (latestAsm.reportJson as unknown as Parameters<typeof buildIdentityMap>[0]["latestAssessment"])
        : null
    });

    return reply.code(200).send(map);
  });

  // Correlation & Attack Intelligence: briefings + India-specific threat scenarios with verified sources
  app.get("/api/v1/me/correlation-intelligence", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const nowIso = new Date().toISOString();

    const [
      anchors,
      accounts,
      findings,
      evidence,
      claims,
      dossierProfile,
      actions,
      scenarios,
      latestAsm
    ] = await Promise.all([
      repos.anchors.listByWorkspace(ctx.workspaceId),
      repos.accounts.listByWorkspace(ctx.workspaceId),
      repos.findings.listFindings(ctx.workspaceId),
      repos.evidence.listByWorkspace(ctx.workspaceId, 200, 0),
      repos.graph.listClaims(ctx.workspaceId),
      repos.accounts.getDossierProfile(ctx.workspaceId),
      repos.defences.listActions(ctx.workspaceId),
      repos.scenarios.listAssessments(ctx.workspaceId),
      repos.assessments.findLatest(ctx.workspaceId)
    ]);

    const rfmByProvider = new Map(rfmModels.map((m) => [m.provider_class, m]));
    const alaResults = accounts
      .map((account) => {
        const rfm = rfmByProvider.get(account.providerClass);
        if (!rfm) return null;
        return evaluateAla({
          workspaceId: ctx.workspaceId,
          account,
          rfm,
          kfd,
          dossierProfile,
          evidenceBackedClaims: claims,
          activeDefenceActions: actions,
          now: nowIso
        });
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    const weaknesses = computeWeaknessModel({
      workspaceId: ctx.workspaceId,
      anchors,
      accounts,
      alaResults,
      nowIso
    });
    const discoveries = discoverCrossSourcePatterns({
      workspaceId: ctx.workspaceId,
      anchors,
      accounts,
      evidenceItems: evidence,
      claims,
      alaResults
    });

    const payload = buildCorrelationIntelligence({
      anchors,
      accounts,
      findings,
      evidence,
      discoveries,
      weaknesses,
      scenarios,
      scenariosCatalogue,
      controlsCatalogue,
      latestAssessment: latestAsm
        ? (latestAsm.reportJson as unknown as Parameters<typeof buildIdentityMap>[0]["latestAssessment"])
        : null
    });

    return reply.code(200).send(payload);
  });

  // Intelligence Copilot: session-scoped, consent-gated contextual reasoning
  const CopilotAnswerSchema = z
    .object({
      question: z.string().min(1).max(1200),
      context: z
        .object({
          kind: z.enum([
            "assessment",
            "node",
            "relationship",
            "scenario",
            "recommendation",
            "correlation",
            "evidence"
          ]),
          id: z.string().max(160).optional(),
          label: z.string().max(200).optional()
        })
        .strict(),
      history: z
        .array(
          z.object({
            role: z.enum(["user", "assistant"]),
            content: z.string().max(2000)
          })
        )
        .max(8)
        .default([])
    })
    .strict();

  app.post("/api/v1/me/copilot/answer", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const body = CopilotAnswerSchema.parse(request.body);
    const nowIso = new Date().toISOString();

    const [
      consent,
      anchors,
      accounts,
      hypotheses,
      edges,
      findings,
      evidence,
      claims,
      dossierProfile,
      actions,
      recommendations,
      scenarios,
      advisories,
      latestAsm
    ] = await Promise.all([
      repos.consents.findLatestActive(ctx.workspaceId),
      repos.anchors.listByWorkspace(ctx.workspaceId),
      repos.accounts.listByWorkspace(ctx.workspaceId),
      repos.graph.listHypotheses(ctx.workspaceId),
      repos.graph.listEdges(ctx.workspaceId),
      repos.findings.listFindings(ctx.workspaceId),
      repos.evidence.listByWorkspace(ctx.workspaceId, 200, 0),
      repos.graph.listClaims(ctx.workspaceId),
      repos.accounts.getDossierProfile(ctx.workspaceId),
      repos.defences.listActions(ctx.workspaceId),
      repos.findings.listRecommendations(ctx.workspaceId),
      repos.scenarios.listAssessments(ctx.workspaceId),
      repos.advisories.listActive(),
      repos.assessments.findLatest(ctx.workspaceId)
    ]);

    const rfmByProvider = new Map(rfmModels.map((m) => [m.provider_class, m]));
    const alaResults = accounts
      .map((account) => {
        const rfm = rfmByProvider.get(account.providerClass);
        if (!rfm) return null;
        return evaluateAla({
          workspaceId: ctx.workspaceId,
          account,
          rfm,
          kfd,
          dossierProfile,
          evidenceBackedClaims: claims,
          activeDefenceActions: actions,
          now: nowIso
        });
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    const weaknesses = computeWeaknessModel({
      workspaceId: ctx.workspaceId,
      anchors,
      accounts,
      alaResults,
      nowIso
    });
    const discoveries = discoverCrossSourcePatterns({
      workspaceId: ctx.workspaceId,
      anchors,
      accounts,
      evidenceItems: evidence,
      claims,
      alaResults
    });
    const assessmentReport = latestAsm
      ? (latestAsm.reportJson as unknown as Parameters<typeof buildIdentityMap>[0]["latestAssessment"])
      : null;

    const map = buildIdentityMap({
      anchors,
      accounts,
      hypotheses,
      edges,
      findings,
      evidence,
      discoveries,
      weaknesses,
      latestAssessment: assessmentReport
    });

    const result = await answerCopilotQuestion({
      question: body.question,
      context: body.context,
      history: body.history,
      consent,
      reasoningService,
      map,
      assessment: assessmentReport,
      findings,
      recommendations,
      scenarios,
      weaknesses,
      advisories,
      evidence
    });

    const safety = validateDefensiveOutput(result.answer);
    if (!safety.allowed) {
      throw new SafeApiError(
        "SAFETY_GUARDRAIL_BLOCKED",
        500,
        "Output blocked by defensive guardrail."
      );
    }

    return reply.code(200).send(result);
  });
}
