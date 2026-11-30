import pino, { type DestinationStream, type Logger, type LoggerOptions } from "pino";

/**
 * Strict Pino redaction paths per PHANTOM PRD §20.3 and N2/N10/N16.
 * Covers both top-level fields and nested object fields.
 */
export const SAFE_LOGGER_REDACT_PATHS: readonly string[] = [
  "rawText",
  "encryptedValue",
  "token",
  "otp",
  "challenge",
  "safeExcerpt",
  "authorization",
  "cookie",
  "email",
  "phone",
  "*.rawText",
  "*.encryptedValue",
  "*.token",
  "*.otp",
  "*.challenge",
  "*.safeExcerpt",
  "*.authorization",
  "*.cookie",
  "*.email",
  "*.phone",
  "*.*.rawText",
  "*.*.encryptedValue",
  "*.*.token",
  "*.*.otp",
  "*.*.challenge",
  "*.*.safeExcerpt",
  "*.*.authorization",
  "*.*.cookie",
  "*.*.email",
  "*.*.phone"
];

// Matches 12-digit Aadhaar-like numbers (contiguous or space/hyphen separated 4-4-4)
const AADHAAR_LIKE_PATTERN = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
// Matches Indian PAN-like identifiers (5 letters, 4 digits, 1 letter)
const PAN_LIKE_PATTERN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;

const SENSITIVE_KEY_SET = new Set([
  "rawtext",
  "encryptedvalue",
  "token",
  "otp",
  "challenge",
  "safeexcerpt",
  "authorization",
  "cookie",
  "email",
  "phone",
  "password",
  "secret",
  "aadhaar",
  "pan"
]);

/**
 * Strips any accidental 12-digit Aadhaar-like or PAN-like strings from text.
 */
export function sanitizeLogString(input: string): string {
  return input
    .replace(AADHAAR_LIKE_PATTERN, "[REDACTED_AADHAAR]")
    .replace(PAN_LIKE_PATTERN, "[REDACTED_PAN]");
}

/**
 * Recursively sanitizes log payloads before emission, stripping Aadhaar-like
 * and PAN-like strings as well as sensitive keys.
 */
export function sanitizeLogValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") {
    return sanitizeLogString(value);
  }
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (seen.has(value)) {
    return "[CIRCULAR]";
  }
  seen.add(value);

  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeLogString(value.message),
      stack: value.stack ? sanitizeLogString(value.stack) : undefined
    };
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogValue(item, seen));
  }

  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (SENSITIVE_KEY_SET.has(key.toLowerCase())) {
      result[key] = "[REDACTED]";
    } else {
      result[key] = sanitizeLogValue(entry, seen);
    }
  }
  return result;
}

export interface SafeLoggerOptions {
  level?: LoggerOptions["level"];
  destination?: DestinationStream;
}

/**
 * Creates a PII-free Pino logger for a PHANTOM service.
 * Enforces strict redact paths AND a recursive sanitizer hook so that
 * Aadhaar-like / PAN-like strings are never emitted in logs (§20.3, N2).
 */
export function createSafeLogger(
  serviceName: string,
  options: SafeLoggerOptions = {}
): Logger {
  const pinoOptions: LoggerOptions = {
    name: serviceName,
    level: options.level ?? process.env["LOG_LEVEL"] ?? "info",
    redact: {
      paths: [...SAFE_LOGGER_REDACT_PATHS],
      censor: "[REDACTED]"
    },
    hooks: {
      logMethod(inputArgs, method) {
        const sanitizedArgs = inputArgs.map((arg) => sanitizeLogValue(arg)) as Parameters<
          typeof method
        >;
        return method.apply(this, sanitizedArgs);
      }
    }
  };

  if (options.destination) {
    return pino(pinoOptions, options.destination);
  }
  return pino(pinoOptions);
}
