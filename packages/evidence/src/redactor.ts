export type RedactionCategory =
  | "aadhaar_like"
  | "pan"
  | "payment_card"
  | "otp"
  | "credential_or_token";

export type RedactionCountBucket = "0" | "1-5" | "6+";

export interface RedactOptions {
  maxBytes?: number;
  ruleVersion?: string;
}

export type RedactionResult =
  | {
      rejected: false;
      redactedText: string;
      redactionApplied: boolean;
      ruleVersion: string;
      countBucket: RedactionCountBucket;
      categories: RedactionCategory[];
    }
  | {
      rejected: true;
      reasonCode: "REDACTION_FAILED";
      ruleVersion: string;
    };

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const DEFAULT_RULE_VERSION = "2026.11.v1";

const AADHAAR_PLACEHOLDER = "[AADHAAR-LIKE VALUE REDACTED]";
const PAN_PLACEHOLDER = "[PAN REDACTED]";
const CARD_PLACEHOLDER = "[CARD REDACTED]";
const OTP_PLACEHOLDER = "[OTP REDACTED]";
const SECRET_PLACEHOLDER = "[CREDENTIAL REDACTED]";

function toCountBucket(count: number): RedactionCountBucket {
  if (count <= 0) return "0";
  if (count <= 5) return "1-5";
  return "6+";
}

function countActualDigits(text: string): number {
  let digits = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      digits++;
    }
  }
  return digits;
}

function applyPattern(
  text: string,
  regex: RegExp,
  replacement: string | ((match: string, ...args: string[]) => string | null),
  category: RedactionCategory,
  categories: Set<RedactionCategory>
): { text: string; hits: number } {
  let hits = 0;
  const updated = text.replace(regex, (match, ...args) => {
    if (typeof replacement === "string") {
      hits++;
      categories.add(category);
      return replacement;
    }
    const res = replacement(match, ...args);
    if (res === null) {
      return match;
    }
    hits++;
    categories.add(category);
    return res;
  });
  return { text: updated, hits };
}

/**
 * In-memory PII / secret redaction gate (N2, N10).
 * Fail-closed: rejects oversized or unprocessable inputs without returning raw text.
 * Never returns matched values, substrings, suffixes, or hashes.
 */
export function redactInMemory(
  input: string | Buffer,
  options: RedactOptions = {}
): RedactionResult {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const ruleVersion = options.ruleVersion ?? DEFAULT_RULE_VERSION;

  try {
    if (input === null || input === undefined) {
      return { rejected: true, reasonCode: "REDACTION_FAILED", ruleVersion };
    }

    const byteLength = typeof input === "string" ? Buffer.byteLength(input, "utf8") : input.byteLength;
    if (byteLength > maxBytes) {
      return { rejected: true, reasonCode: "REDACTION_FAILED", ruleVersion };
    }

    let current = typeof input === "string" ? input : input.toString("utf8");
    const categories = new Set<RedactionCategory>();
    let totalHits = 0;

    const run = (
      regex: RegExp,
      replacement: string | ((match: string, ...args: string[]) => string | null),
      category: RedactionCategory
    ): void => {
      const res = applyPattern(current, regex, replacement, category, categories);
      current = res.text;
      totalHits += res.hits;
    };

    // 1. Credentials, JWTs, Bearer tokens, API keys, passwords (before digit-based rules)
    run(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, `Bearer ${SECRET_PLACEHOLDER}`, "credential_or_token");
    run(
      /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
      SECRET_PLACEHOLDER,
      "credential_or_token"
    );
    run(
      /\b(?:sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g,
      SECRET_PLACEHOLDER,
      "credential_or_token"
    );
    run(
      /\b(password|passwd|pwd|secret|api_key|apikey|access_token|refresh_token|client_secret)\s*([:=])\s*[^\s,;'"`]{4,}/gi,
      (_m, key: string, sep: string) => `${key}${sep}${SECRET_PLACEHOLDER}`,
      "credential_or_token"
    );

    // 2. Conservative Aadhaar-like detector:
    // 2a. Explicit Aadhaar / UIDAI / VID context with 12-char OCR-digit or masked forms (including line breaks)
    run(
      /\b((?:aadhaar|aadhar|uidai|vid|enrol+ment)(?:\s*(?:no|number|num|id|#))?\s*[:=\-]?\s*)(?:[xX*#•0-9OIlSB]{4}[\s\r\n.\-]*[xX*#•0-9OIlSB]{4}[\s\r\n.\-]*[0-9OIlSB]{4}|[0-9OIlSB]{12})\b/gi,
      (_m, prefix: string) => `${prefix}${AADHAAR_PLACEHOLDER}`,
      "aadhaar_like"
    );

    // 2b. Masked Aadhaar forms anywhere: XXXX-XXXX-1234, **** **** 1234, ********1234
    run(
      /(?<![A-Za-z0-9])(?:[xX*#•]{4}[\s\r\n.\-]+[xX*#•]{4}[\s\r\n.\-]+\d{4}|[xX*#•]{8}\d{4})(?!\d)/g,
      AADHAAR_PLACEHOLDER,
      "aadhaar_like"
    );

    // 2c. 4-4-4 Aadhaar-like groups (digits or OCR substitutions O/I/l/S/B, including line-break splits)
    run(
      /(?<![A-Za-z0-9])([0-9OIlSB]{4}[\s\r\n.\-]+[0-9OIlSB]{4}[\s\r\n.\-]+[0-9OIlSB]{4})(?![A-Za-z0-9])/g,
      (match: string) => {
        // Require at least 8 real digits to avoid false positives on ordinary 4-letter English words
        return countActualDigits(match) >= 8 ? AADHAAR_PLACEHOLDER : null;
      },
      "aadhaar_like"
    );

    // 2d. Contiguous 12-digit numbers
    run(/(?<!\d)\d{12}(?!\d)/g, AADHAAR_PLACEHOLDER, "aadhaar_like");

    // 2e. Prevent fragment reconstruction: redact dangling 4-digit fragments immediately adjacent to Aadhaar labels
    run(
      /\b((?:aadhaar|aadhar|uidai|vid)\s*(?:last\s*4|suffix|digits?)?\s*[:=\-]?\s*)\d{4}\b/gi,
      (_m, prefix: string) => `${prefix}${AADHAAR_PLACEHOLDER}`,
      "aadhaar_like"
    );

    // 3. PAN (Indian Permanent Account Number): 5 letters, 4 digits, 1 letter
    run(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, PAN_PLACEHOLDER, "pan");

    // 4. Payment card numbers (13-19 digits, contiguous or grouped by spaces/hyphens)
    run(
      /(?<!\d)(?:\d{4}[\s\-]){3}\d{1,7}(?!\d)|(?<!\d)\d{13,19}(?!\d)/g,
      CARD_PLACEHOLDER,
      "payment_card"
    );

    // 5. OTPs / PINs / verification codes (4-8 digits near OTP/PIN/code keywords)
    run(
      /\b(otp|one[- ]time[- ]password|pin|passcode|verification\s+code|auth\s+code)(\s*(?:is|:|=|-)?\s*)\d{4,8}\b/gi,
      (_m, label: string, sep: string) => `${label}${sep}${OTP_PLACEHOLDER}`,
      "otp"
    );
    run(
      /\b\d{4,8}(\s+(?:is\s+your\s+)?(?:otp|verification\s+code|pin))\b/gi,
      (_m, suffix: string) => `${OTP_PLACEHOLDER}${suffix}`,
      "otp"
    );

    return {
      rejected: false,
      redactedText: current,
      redactionApplied: totalHits > 0,
      ruleVersion,
      countBucket: toCountBucket(totalHits),
      categories: Array.from(categories)
    };
  } catch {
    return {
      rejected: true,
      reasonCode: "REDACTION_FAILED",
      ruleVersion
    };
  }
}
