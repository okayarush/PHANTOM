import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve repository root from packages/connectors/src/cassettes.ts
const REPO_ROOT = path.resolve(__dirname, "../../..");

const SAFE_FIXTURE_FILENAME = /^[a-z0-9._-]+\.json$/i;

export function loadJsonFixture<T>(
  folder: "planted" | "connector-cassettes",
  filename: string
): T {
  if (!SAFE_FIXTURE_FILENAME.test(filename)) {
    throw new Error(`Invalid fixture filename: ${filename}`);
  }
  const fullPath = path.join(REPO_ROOT, "fixtures", folder, filename);
  const raw = fs.readFileSync(fullPath, "utf8");
  return JSON.parse(raw) as T;
}
