import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { newId, SafeApiError, type RepositoryBundle } from "@phantom/domain";
import { hashToken } from "@phantom/privacy";
import {
  createSessionToken,
  requireAuth,
  SESSION_COOKIE_NAME
} from "../auth.js";

const MagicLinkRequestSchema = z
  .object({
    email: z.string().email().max(254)
  })
  .strict();

const VerifyMagicLinkSchema = z
  .object({
    email: z.string().email().max(254),
    code: z.string().min(6).max(64)
  })
  .strict();

interface PendingAuthChallenge {
  emailHash: string;
  codeHash: string;
  expiresAtMs: number;
  consumed: boolean;
}

export type OtpDeliveryCallback = (params: {
  email: string;
  code: string;
}) => Promise<void> | void;

export function registerAuthRoutes(
  app: FastifyInstance,
  repos: RepositoryBundle,
  options?: { allowDemoOtpStub?: boolean; otpDelivery?: OtpDeliveryCallback }
): void {
  const pendingChallenges = new Map<string, PendingAuthChallenge>();
  const allowDemoOtpStub =
    options?.allowDemoOtpStub ?? process.env.PHANTOM_DEMO_OTP_STUB === "true";

  app.post("/api/v1/auth/magic-link", async (request, reply) => {
    const body = MagicLinkRequestSchema.parse(request.body);
    const normalisedEmail = body.email.trim().toLowerCase();
    const emailHash = hashToken(normalisedEmail);
    const code = allowDemoOtpStub ? "123456" : newId("request").slice(-8);

    if (!allowDemoOtpStub) {
      if (!options?.otpDelivery) {
        throw new SafeApiError(
          "OTP_DELIVERY_NOT_CONFIGURED",
          503,
          "Email OTP delivery is not configured in this environment."
        );
      }
      await options.otpDelivery({ email: normalisedEmail, code });
    }

    pendingChallenges.set(emailHash, {
      emailHash,
      codeHash: hashToken(code),
      expiresAtMs: Date.now() + 10 * 60 * 1000,
      consumed: false
    });

    return reply.code(200).send({
      status: "challenge_issued",
      delivery: allowDemoOtpStub ? "demo_stub" : "email_ses",
      ...(allowDemoOtpStub ? { demo_stub_notice: "Local demo OTP stub active." } : {})
    });
  });

  app.post("/api/v1/auth/verify", async (request, reply) => {
    const body = VerifyMagicLinkSchema.parse(request.body);
    const normalisedEmail = body.email.trim().toLowerCase();
    const emailHash = hashToken(normalisedEmail);
    const challenge = pendingChallenges.get(emailHash);

    if (
      !challenge ||
      challenge.consumed ||
      challenge.expiresAtMs <= Date.now() ||
      challenge.codeHash !== hashToken(body.code)
    ) {
      throw new SafeApiError(
        "ANCHOR_CHALLENGE_INVALID",
        401,
        "Invalid or expired sign-in verification code."
      );
    }

    challenge.consumed = true;

    let workspace = await repos.workspaces.findByOwnerUserId(emailHash);
    if (!workspace) {
      workspace = await repos.workspaces.create(emailHash);
    }
    if (await repos.workspaces.isDeleted(workspace.id)) {
      throw new SafeApiError("WORKSPACE_DELETED", 403, "Workspace has been deleted.");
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
      action: "session_created",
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
      session_token: rawToken,
      expires_at: expiresAt
    });
  });

  app.post("/api/v1/auth/logout", async (request, reply) => {
    const ctx = await requireAuth(request, reply, repos);
    await repos.sessions.revoke(ctx.sessionId);
    reply.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
    return reply.code(200).send({ status: "logged_out" });
  });
}
