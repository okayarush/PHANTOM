import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".sql"]);
const YAML_EXTENSIONS = new Set([".yaml", ".yml"]);

export interface ReleaseGateFailure {
  gate: "N1" | "N6" | "YAML_MODEL";
  file: string;
  line?: number;
  message: string;
}

function collectFiles(dir: string, extensions: Set<string>): string[] {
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
      results.push(...collectFiles(fullPath, extensions));
    } else if (extensions.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

// N1: No takedown/removal/de-index routes, DB columns, or action prompts in apps/ or packages/
const N1_PATTERNS: Array<{ pattern: RegExp; description: string }> = [
  {
    pattern: /["'`]\/(?:api\/)?(?:takedown|takedowns|removal|removals|deindex|de-index)(?:\/|["'`])/i,
    description: "Forbidden takedown/removal/de-index route (N1)"
  },
  {
    pattern: /\b(removal_status|takedown_status|deindex_status|removal_requested_at|takedown_requested_at|removalStatus|takedownStatus|deindexStatus)\b/,
    description: "Forbidden takedown/removal/de-index column or field (N1)"
  },
  {
    pattern: /\b(submitTakedown|requestTakedown|initiateRemoval|requestRemoval|verifyDeindex|submit_takedown|initiate_removal)\b/,
    description: "Forbidden takedown/removal/de-index action handler (N1)"
  }
];

// N6: No criminal/dark-web/Telegram bot URLs in packages/connectors
const N6_PATTERNS: Array<{ pattern: RegExp; description: string }> = [
  {
    pattern: /https?:\/\/(?:t\.me|telegram\.me|telegram\.dog)\//i,
    description: "Forbidden Telegram bot/channel URL in connectors (N6)"
  },
  {
    pattern: /[a-z2-7]{16,56}\.onion\b/i,
    description: "Forbidden dark-web .onion URL in connectors (N6)"
  },
  {
    pattern: /\b(breachforums|raidforums|exploit\.in|xss\.is)\b/i,
    description: "Forbidden criminal forum reference in connectors (N6)"
  }
];

function checkN1(rootDir: string): ReleaseGateFailure[] {
  const failures: ReleaseGateFailure[] = [];
  for (const dirName of ["apps", "packages"]) {
    const files = collectFiles(path.join(rootDir, dirName), CODE_EXTENSIONS);
    for (const fullPath of files) {
      const relPath = path.relative(rootDir, fullPath).replace(/\\/g, "/");
      if (relPath.includes(".test.ts")) {
        continue;
      }
      const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);
      lines.forEach((lineText, idx) => {
        const trimmed = lineText.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("--") || trimmed.startsWith("*")) {
          return;
        }
        for (const { pattern, description } of N1_PATTERNS) {
          if (pattern.test(lineText)) {
            failures.push({
              gate: "N1",
              file: relPath,
              line: idx + 1,
              message: description
            });
          }
        }
      });
    }
  }
  return failures;
}

function checkN6(rootDir: string): ReleaseGateFailure[] {
  const failures: ReleaseGateFailure[] = [];
  const files = collectFiles(path.join(rootDir, "packages/connectors"), CODE_EXTENSIONS);
  for (const fullPath of files) {
    const relPath = path.relative(rootDir, fullPath).replace(/\\/g, "/");
    if (relPath.includes(".test.ts")) {
      continue;
    }
    const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);
    lines.forEach((lineText, idx) => {
      const trimmed = lineText.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*")) {
        return;
      }
      for (const { pattern, description } of N6_PATTERNS) {
        if (pattern.test(lineText)) {
          failures.push({
            gate: "N6",
            file: relPath,
            line: idx + 1,
            message: description
          });
        }
      }
    });
  }
  return failures;
}

function containsExampleInvalid(value: unknown): boolean {
  if (typeof value === "string") {
    return value.toLowerCase().includes("example.invalid");
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsExampleInvalid(item));
  }
  if (value !== null && typeof value === "object") {
    return Object.values(value).some((entry) => containsExampleInvalid(entry));
  }
  return false;
}

function isPublishedModel(parsed: unknown): boolean {
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return false;
  }
  const record = parsed as Record<string, unknown>;
  const status = typeof record["status"] === "string" ? record["status"].toLowerCase() : "";
  const state = typeof record["state"] === "string" ? record["state"].toLowerCase() : "";
  return status === "published" || state === "published" || record["published"] === true;
}

function checkYamlModels(rootDir: string): ReleaseGateFailure[] {
  const failures: ReleaseGateFailure[] = [];
  for (const dirName of ["packages/rfm", "packages/threat-scenarios"]) {
    const files = collectFiles(path.join(rootDir, dirName), YAML_EXTENSIONS);
    for (const fullPath of files) {
      const relPath = path.relative(rootDir, fullPath).replace(/\\/g, "/");
      const raw = fs.readFileSync(fullPath, "utf8");
      let parsed: unknown;
      try {
        parsed = YAML.parse(raw);
      } catch (err) {
        failures.push({
          gate: "YAML_MODEL",
          file: relPath,
          message: `Invalid YAML syntax: ${err instanceof Error ? err.message : String(err)}`
        });
        continue;
      }

      if (isPublishedModel(parsed) && containsExampleInvalid(parsed)) {
        failures.push({
          gate: "YAML_MODEL",
          file: relPath,
          message: "Published YAML model must not contain 'example.invalid'"
        });
      }
    }
  }
  return failures;
}

export function runReleaseGates(rootDir = ROOT_DIR): ReleaseGateFailure[] {
  return [...checkN1(rootDir), ...checkN6(rootDir), ...checkYamlModels(rootDir)];
}

function main(): void {
  const failures = runReleaseGates();
  if (failures.length > 0) {
    console.error(`Release gate check FAILED (${failures.length} failure(s)):`);
    for (const f of failures) {
      const loc = f.line ? `${f.file}:${f.line}` : f.file;
      console.error(`  [${f.gate}] ${loc} — ${f.message}`);
    }
    process.exit(1);
  }
  console.log("Release gate check PASSED (N1, N6, and YAML model gates verified).");
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
