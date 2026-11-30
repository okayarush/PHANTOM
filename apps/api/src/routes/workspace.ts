import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  AnchorTypeSchema,
  CriticalityClassSchema,
  DependencyTypeSchema,
  DossierBaselineProfileSchema,
  newId,
  ProviderClassSchema,
  SafeApiError,
  type RepositoryBundle
} from "@phantom/domain";
import { executeWorkspaceDeletion } from "@phantom/db";
import {
  computeAnchorLookupHmac,
  EnvelopeCipher,
  hashToken
} from "@phantom/privacy";
import { assertRecentReauth, maskAnchorDisplay, requireAuth } from "../auth.js";
import type { RecurringScanStore } from "@phantom/workers";

const ConsentSchema = z
  .object({
    scope_version: z.string().min(1).max(64),
    policy_version: z.string().min(1).max(64),
    allowed_anchor_ids: z.array(z.string()).max(50),
    allowed_connector_ids: z.array(z.string()).max(30),
    allow_synthetic_demo: z.boolean().default(true),
    allow_hosted_llm_reasoning: z.boolean().default(false),
    withdraw: z.boolean().optional()
  })
  .strict();

const CreateAnchorSchema = z
  .object({
    anchor_type: AnchorTypeSchema,
    value: z.string().min(2).max(254)
  })
  .strict();

const ChallengeSchema = z
  .object({
    method: z.enum(["email_link", "phone_otp", "handle_challenge", "domain_txt"]).optional()
  })
  .strict()
  .optional();

const VerifyAnchorSchema = z
  .object({
    challenge_code: z.string().min(4).max(128)
  })
  .strict();

const CreateAccountSchema = z
  .object({
    provider_class: ProviderClassSchema,
    label: z.string().min(1).max(100),
    criticality_class: CriticalityClassSchema,
    depends_on_anchor_id: z.string().optional(),
    dependency_types: z.array(DependencyTypeSchema).max(5).default([])
  })
  .strict();

const DeleteWorkspaceSchema = z
  .object({
    confirm: z.literal("DELETE_MY_WORKSPACE")
  })
  .strict();

export function registerWorkspaceRoutes(
  app: FastifyInstance,
  repos: RepositoryBundle,
  cryptoOpts: { cipher: EnvelopeCipher; hmacKey: Buffer; allowDemoOtpStub?: boolean },
  recurringScanStore?: RecurringScanStore
): void {
  const allowDemoOtpStub =
    cryptoOpts.allowDemoOtpStub ?? process.env.PHANTOM_DEMO_OTP_STUB === "true";

  // Consent
  app.post("/api/v1/me/consent", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const body = ConsentSchema.parse(request.body);
    const nowIso = new Date().toISOString();

    if (body.withdraw) {
      await repos.consents.withdrawAll(ctx.workspaceId, nowIso);
      await repos.scans.cancelActiveScans(ctx.workspaceId);
      await recurringScanStore?.disableWorkspace(ctx.workspaceId);
      await repos.audit.append({
        id: newId("auditEvent"),
        workspaceId: ctx.workspaceId,
        actorId: ctx.userId,
        action: "consent_withdrawn",
        objectType: "consent",
        objectId: ctx.workspaceId,
        createdAt: nowIso,
        safeMetadata: {}
      });
      return reply.code(200).send({ status: "withdrawn", withdrawn_at: nowIso });
    }

    const record = await repos.consents.create({
      id: newId("consent"),
      workspaceId: ctx.workspaceId,
      scopeVersion: body.scope_version,
      policyVersion: body.policy_version,
      scopeJson: {
        allowedAnchorIds: body.allowed_anchor_ids,
        allowedConnectorIds: body.allowed_connector_ids,
        allowSyntheticDemo: body.allow_synthetic_demo,
        allowHostedLlmReasoning: body.allow_hosted_llm_reasoning
      },
      acceptedAt: nowIso
    });

    await repos.audit.append({
      id: newId("auditEvent"),
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      action: "consent_accepted",
      objectType: "consent",
      objectId: record.id,
      createdAt: nowIso,
      safeMetadata: {
        scopeVersion: record.scopeVersion,
        policyVersion: record.policyVersion
      }
    });

    return reply.code(201).send(record);
  });

  app.get("/api/v1/me/consent", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const consent = await repos.consents.findLatestActive(ctx.workspaceId);
    return reply.code(200).send({ consent });
  });

  // Anchors
  app.post("/api/v1/me/anchors", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const body = CreateAnchorSchema.parse(request.body);
    const normalised = body.value.trim().toLowerCase();

    // N2: Reject any 12-digit Aadhaar-like string submitted as an anchor
    if (/^\d{12}$/.test(normalised.replace(/[\s-]/g, "")) && body.anchor_type !== "phone") {
      throw new SafeApiError(
        "SENSITIVE_DATA_REJECTED",
        400,
        "Aadhaar-like identifiers cannot be submitted or stored."
      );
    }

    const encryptedEnvelope = await cryptoOpts.cipher.encrypt(
      normalised,
      `${ctx.workspaceId}:${body.anchor_type}`
    );
    const encryptedValue = JSON.stringify(encryptedEnvelope);
    const lookupHmac = computeAnchorLookupHmac(
      ctx.workspaceId,
      body.anchor_type,
      normalised,
      cryptoOpts.hmacKey
    );

    const anchor = await repos.anchors.create({
      id: newId("anchor"),
      workspaceId: ctx.workspaceId,
      anchorType: body.anchor_type,
      encryptedValue,
      lookupHmac,
      displayLabel: maskAnchorDisplay(body.anchor_type, normalised),
      status: "pending",
      createdAt: new Date().toISOString()
    });

    return reply.code(201).send({
      id: anchor.id,
      anchor_type: anchor.anchorType,
      display_label: anchor.displayLabel,
      status: anchor.status,
      created_at: anchor.createdAt
    });
  });

  app.get("/api/v1/me/anchors", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const anchors = await repos.anchors.listByWorkspace(ctx.workspaceId);
    return reply.code(200).send({
      anchors: anchors.map((a) => ({
        id: a.id,
        anchor_type: a.anchorType,
        display_label: a.displayLabel,
        status: a.status,
        verified_at: a.verifiedAt ?? null,
        created_at: a.createdAt
      }))
    });
  });

  app.post("/api/v1/me/anchors/:id/challenge", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { id } = request.params as { id: string };
    const body = ChallengeSchema.parse(request.body);

    const anchor = await repos.anchors.findById(ctx.workspaceId, id);
    if (!anchor) {
      throw new SafeApiError("NOT_FOUND", 404, "Anchor not found in workspace.");
    }

    const method =
      body?.method ??
      (anchor.anchorType === "email"
        ? "email_link"
        : anchor.anchorType === "phone"
          ? "phone_otp"
          : anchor.anchorType === "domain"
            ? "domain_txt"
            : "handle_challenge");

    const code = allowDemoOtpStub ? "654321" : newId("request").slice(-8);
    const now = Date.now();
    const verification = await repos.anchors.createVerification({
      id: newId("anchorVerification"),
      anchorId: anchor.id,
      workspaceId: ctx.workspaceId,
      method,
      challengeHash: hashToken(code),
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 15 * 60 * 1000).toISOString()
    });

    return reply.code(200).send({
      verification_id: verification.id,
      method,
      expires_at: verification.expiresAt,
      ...(allowDemoOtpStub ? { demo_stub_notice: "Local verification stub active." } : {})
    });
  });

  app.post("/api/v1/me/anchors/:id/verify", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { id } = request.params as { id: string };
    const body = VerifyAnchorSchema.parse(request.body);

    const anchor = await repos.anchors.findById(ctx.workspaceId, id);
    if (!anchor) {
      throw new SafeApiError("NOT_FOUND", 404, "Anchor not found in workspace.");
    }

    const latest = await repos.anchors.findLatestVerification(ctx.workspaceId, anchor.id);
    if (
      !latest ||
      latest.consumedAt ||
      Date.parse(latest.expiresAt) <= Date.now() ||
      latest.challengeHash !== hashToken(body.challenge_code)
    ) {
      throw new SafeApiError(
        "ANCHOR_CHALLENGE_INVALID",
        400,
        "Verification challenge is invalid, expired, or already used."
      );
    }

    const nowIso = new Date().toISOString();
    await repos.anchors.markVerificationConsumed(ctx.workspaceId, latest.id, nowIso);
    const updated = await repos.anchors.updateStatus(
      ctx.workspaceId,
      anchor.id,
      "verified",
      nowIso
    );

    return reply.code(200).send({
      id: updated.id,
      anchor_type: updated.anchorType,
      display_label: updated.displayLabel,
      status: updated.status,
      verified_at: updated.verifiedAt
    });
  });

  app.delete("/api/v1/me/anchors/:id", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    assertRecentReauth(ctx);
    const { id } = request.params as { id: string };
    const anchor = await repos.anchors.findById(ctx.workspaceId, id);
    if (!anchor) {
      throw new SafeApiError("NOT_FOUND", 404, "Anchor not found in workspace.");
    }
    await repos.anchors.delete(ctx.workspaceId, id);
    await recurringScanStore?.disableWorkspace(ctx.workspaceId);
    return reply.code(200).send({ status: "deleted", anchor_id: id });
  });

  // Accounts
  app.get("/api/v1/me/accounts", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const accounts = await repos.accounts.listByWorkspace(ctx.workspaceId);
    return reply.code(200).send({ accounts });
  });

  app.post("/api/v1/me/accounts", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const body = CreateAccountSchema.parse(request.body);
    if (body.depends_on_anchor_id) {
      const anchor = await repos.anchors.findById(
        ctx.workspaceId,
        body.depends_on_anchor_id
      );
      if (!anchor) {
        throw new SafeApiError("NOT_FOUND", 404, "Referenced anchor not found in workspace.");
      }
    }
    const account = await repos.accounts.create({
      id: newId("account"),
      workspaceId: ctx.workspaceId,
      providerClass: body.provider_class,
      label: body.label,
      criticalityClass: body.criticality_class,
      dependsOnAnchorId: body.depends_on_anchor_id,
      dependencyTypes: body.dependency_types,
      declaredAt: new Date().toISOString()
    });
    return reply.code(201).send(account);
  });

  app.delete("/api/v1/me/accounts/:id", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const { id } = request.params as { id: string };
    await repos.accounts.delete(ctx.workspaceId, id);
    return reply.code(200).send({ status: "deleted", account_id: id });
  });

  // Dossier Baseline Profile (K2/K3 toggles only)
  app.get("/api/v1/me/assumptions", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const profile = await repos.accounts.getDossierProfile(ctx.workspaceId);
    return reply.code(200).send({
      basis: "ASSUMED",
      note: "K2 scenario toggles only; PHANTOM stores no personal attribute values.",
      profile
    });
  });

  app.patch("/api/v1/me/assumptions", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    const current = await repos.accounts.getDossierProfile(ctx.workspaceId);
    const patch = DossierBaselineProfileSchema.partial().strict().parse(request.body);
    const updated = await repos.accounts.upsertDossierProfile(ctx.workspaceId, {
      ...current,
      ...patch
    });
    await repos.defences.appendPostureEvent({
      id: newId("postureEvent"),
      workspaceId: ctx.workspaceId,
      eventType: "assumption_profile_changed",
      occurredAt: new Date().toISOString(),
      summary: "Dossier Baseline Profile toggles updated.",
      findingIds: [],
      evidenceIds: [],
      modelVersions: { kfd: "1.0.0" }
    });
    return reply.code(200).send({ basis: "ASSUMED", profile: updated });
  });

  // Workspace deletion
  app.delete("/api/v1/me/workspace", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    assertRecentReauth(ctx);
    DeleteWorkspaceSchema.parse(request.body);
    await recurringScanStore?.deleteWorkspace(ctx.workspaceId);
    const receipt = await executeWorkspaceDeletion(
      repos,
      ctx.workspaceId,
      ctx.userId,
      request.requestId
    );
    return reply.code(200).send(receipt);
  });
}
