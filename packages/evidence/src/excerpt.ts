import crypto from "node:crypto";

const ALLOWED_SCHEMES = new Set(["http:", "https:"]);

/**
 * Strips query strings, fragments, tracking parameters, and embedded user:pass@ credentials.
 * Returns empty string if URI is malformed or uses a disallowed scheme.
 */
export function sanitiseUri(uri: string): string {
  const trimmed = uri.trim();
  if (!trimmed) {
    return "";
  }
  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_SCHEMES.has(parsed.protocol)) {
      return "";
    }
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return "";
  }
}

/**
 * Builds a bounded safe excerpt (<= maxChars, default 500) from already-redacted text.
 */
export function buildSafeExcerpt(redactedText: string, maxChars = 500): string {
  if (maxChars <= 0) {
    return "";
  }
  const normalized = redactedText.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) {
    return normalized;
  }
  if (maxChars <= 3) {
    return normalized.slice(0, maxChars);
  }
  return `${normalized.slice(0, maxChars - 3).trimEnd()}...`;
}

/**
 * Computes SHA-256 content hash strictly on post-redaction text (N2).
 */
export function hashSanitisedContent(redactedText: string): string {
  return crypto.createHash("sha256").update(redactedText, "utf8").digest("hex");
}
