import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const SCAN_DIRS = ["migrations", "packages", "apps", "fixtures"];
const TEXT_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".sql", ".json", ".yaml", ".yml"]);

export interface Violation {
  rule: "N2" | "N10" | "N16";
  file: string;
  line: number;
  message: string;
}

function collectFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath));
    } else if (TEXT_EXTENSIONS.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

function isRedactorOrPrivacyTestFile(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/");
  return (
    normalized.startsWith("tests/privacy/") ||
    normalized.endsWith("/redactor.ts") ||
    normalized.endsWith("/logger.ts") ||
    normalized.endsWith("/metrics.ts") ||
    normalized.includes(".test.ts")
  );
}

// N2: Aadhaar column names and hash/encrypt helpers
const N2_COLUMN_OR_HELPER_PATTERNS: Array<{ pattern: RegExp; description: string }> = [
  {
    pattern: /\b(aadhaar_number|aadhaar_hash|aadhaar_last4|aadhaar_masked|aadhaar_encrypted|aadhaar_suffix|aadhaar_fragment|aadhaarNumber|aadhaarHash|aadhaarLast4|aadhaarMasked|aadhaarEncrypted)\b/,
    description: "Forbidden Aadhaar persistence column or field (N2)"
  },
  {
    pattern: /\b(hashAadhaar|hash_aadhaar|encryptAadhaar|encrypt_aadhaar|storeAadhaar|store_aadhaar|persistAadhaar|persist_aadhaar)\b/,
    description: "Forbidden Aadhaar hash/encrypt/persist helper (N2)"
  }
];

// N2: 12-digit Aadhaar-like string literals (e.g. "2345 6789 0123" or "234567890123" or "2345-6789-0123")
const N2_AADHAAR_STRING_PATTERN = /(["'`])\d{4}[\s-]?\d{4}[\s-]?\d{4}\1/;

// N10: Password/cookie/card storage columns in schemas/migrations
const N10_STORAGE_COLUMN_PATTERNS: Array<{ pattern: RegExp; description: string }> = [
  {
    pattern: /\b(password_hash|stored_password|third_party_password|session_cookie|stored_cookie|third_party_cookie|long_lived_token|card_number|credit_card_number|debit_card_number|card_cvv)\b/,
    description: "Forbidden credential/cookie/card storage column (N10)"
  }
];

// N16: Sensitive incident upload fields/columns
const N16_INCIDENT_UPLOAD_PATTERNS: Array<{ pattern: RegExp; description: string }> = [
  {
    pattern: /\b(incident_otp|submitted_otp|upi_pin|bank_pin|recovery_codes_upload|full_identity_doc|raw_aadhaar|raw_pan)\b/,
    description: "Forbidden sensitive incident upload field/column (N16)"
  }
];

function scanFile(fullPath: string): Violation[] {
  const relPath = path.relative(ROOT_DIR, fullPath).replace(/\\/g, "/");
  const content = fs.readFileSync(fullPath, "utf8");
  const lines = content.split(/\r?\n/);
  const violations: Violation[] = [];
  const allowAadhaarTestLiterals = isRedactorOrPrivacyTestFile(relPath);

  lines.forEach((lineText, idx) => {
    const lineNum = idx + 1;
    const trimmed = lineText.trim();
    // Skip pure single-line comments describing prohibitions
    if (trimmed.startsWith("//") || trimmed.startsWith("--") || trimmed.startsWith("*")) {
      return;
    }

    for (const { pattern, description } of N2_COLUMN_OR_HELPER_PATTERNS) {
      if (pattern.test(lineText)) {
        violations.push({ rule: "N2", file: relPath, line: lineNum, message: description });
      }
    }

    if (!allowAadhaarTestLiterals && N2_AADHAAR_STRING_PATTERN.test(lineText)) {
      violations.push({
        rule: "N2",
        file: relPath,
        line: lineNum,
        message: "Unredacted 12-digit Aadhaar-like string literal outside tests/privacy or redactor (N2)"
      });
    }

    for (const { pattern, description } of N10_STORAGE_COLUMN_PATTERNS) {
      if (pattern.test(lineText)) {
        violations.push({ rule: "N10", file: relPath, line: lineNum, message: description });
      }
    }

    for (const { pattern, description } of N16_INCIDENT_UPLOAD_PATTERNS) {
      if (pattern.test(lineText)) {
        violations.push({ rule: "N16", file: relPath, line: lineNum, message: description });
      }
    }
  });

  return violations;
}

export function runPrivacyInvariantCheck(rootDir = ROOT_DIR): Violation[] {
  const allViolations: Violation[] = [];
  for (const dirName of SCAN_DIRS) {
    const files = collectFiles(path.join(rootDir, dirName));
    for (const file of files) {
      allViolations.push(...scanFile(file));
    }
  }
  return allViolations;
}

function main(): void {
  const violations = runPrivacyInvariantCheck();
  if (violations.length > 0) {
    console.error(`Privacy invariant check FAILED (${violations.length} violation(s)):`);
    for (const v of violations) {
      console.error(`  [${v.rule}] ${v.file}:${v.line} — ${v.message}`);
    }
    process.exit(1);
  }
  console.log("Privacy invariant check PASSED (N2, N10, N16 verified across migrations/, packages/, apps/, fixtures/).");
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
