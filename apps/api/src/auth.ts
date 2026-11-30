import crypto from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  SafeApiError,
  type RepositoryBundle,
  type SessionRecord
} from "@phantom/domain";
import { hashToken } from "@phantom/privacy";

export interface AuthenticatedContext {
  workspaceId: string;
  userId: string;
  sessionId: string;
  lastReauthAt: string;
}

declare module "fastify" {
  interface FastifyRequest {
    authContext?: AuthenticatedContext;
    requestId: string;
  }
}

export const SESSION_COOKIE_NAME = "phantom_session";
const REAUTH_WINDOW_MS = 15 * 60 * 1000;

export function createSessionToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function extractBearerOrCookieToken(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token.length > 0) return token;
  }
  const cookieToken = (request.cookies as Record<string, string | undefined> | undefined)?.[
    SESSION_COOKIE_NAME
  ];
  if (typeof cookieToken === "string" && cookieToken.length > 0) {
    return cookieToken;
  }
  return null;
}

export async function requireAuth(
  request: FastifyRequest,
  _reply: FastifyReply,
  repos: RepositoryBundle
): Promise<AuthenticatedContext> {
  const rawToken = extractBearerOrCookieToken(request);
  if (!rawToken) {
    throw new SafeApiError("UNAUTHORIZED", 401, "Authentication is required.");
  }
  const tokenHash = hashToken(rawToken);
  const session: SessionRecord | null = await repos.sessions.findByTokenHash(tokenHash);
  if (!session || session.revokedAt) {
    throw new SafeApiError("UNAUTHORIZED", 401, "Session is invalid or expired.");
  }
  if (Date.parse(session.expiresAt) <= Date.now()) {
    throw new SafeApiError("UNAUTHORIZED", 401, "Session is invalid or expired.");
  }
  if (await repos.workspaces.isDeleted(session.workspaceId)) {
    throw new SafeApiError("WORKSPACE_DELETED", 403, "Workspace has been deleted.");
  }
  const ctx: AuthenticatedContext = {
    workspaceId: session.workspaceId,
    userId: session.userId,
    sessionId: session.id,
    lastReauthAt: session.lastReauthAt
  };
  request.authContext = ctx;
  return ctx;
}

export function assertRecentReauth(ctx: AuthenticatedContext): void {
  const ageMs = Date.now() - Date.parse(ctx.lastReauthAt);
  if (Number.isNaN(ageMs) || ageMs > REAUTH_WINDOW_MS) {
    throw new SafeApiError(
      "REAUTH_REQUIRED",
      403,
      "Recent re-authentication is required for this sensitive action."
    );
  }
}

export function maskAnchorDisplay(type: string, value: string): string {
  const trimmed = value.trim();
  if (type === "email") {
    const atIdx = trimmed.indexOf("@");
    if (atIdx <= 1) return "***@***";
    return `${trimmed[0]}***${trimmed.slice(atIdx)}`;
  }
  if (type === "phone") {
    if (trimmed.length < 4) return "***";
    return `***${trimmed.slice(-4)}`;
  }
  if (type === "handle") {
    if (trimmed.length <= 2) return "@***";
    return `${trimmed.slice(0, 2)}***`;
  }
  return trimmed.toLowerCase();
}
