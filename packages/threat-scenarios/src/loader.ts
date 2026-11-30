import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import {
  BasisClassSchema,
  ConfidenceBandSchema,
  ModelStatusSchema,
  SeverityLevelSchema,
  ThreatFamilySchema
} from "@phantom/domain";

export const SEED_SCENARIO_KEYS = [
  "IN-TEL-001",
  "IN-TEL-002",
  "IN-TEL-003",
  "IN-PAY-001",
  "IN-PAY-002",
  "IN-PAY-003",
  "IN-PAY-004",
  "IN-IDN-001",
  "IN-IDN-002",
  "IN-SOC-001",
  "IN-SOC-002",
  "IN-SOC-003",
  "IN-DEV-001",
  "IN-DEV-002",
  "IN-ACC-001",
  "IN-ACC-002",
  "IN-DAT-001",
  "IN-DAT-002",
  "IN-EMP-001",
  "IN-REL-001",
  "IN-BIZ-001",
  "IN-BIZ-002"
] as const;

export const P0_DEMO_SCENARIO_KEYS = [
  "IN-TEL-001",
  "IN-PAY-002",
  "IN-SOC-001",
  "IN-IDN-001",
  "IN-DEV-001",
  "IN-ACC-002"
] as const;

export const ModelledConditionSchema = z
  .object({
    condition_key: z.string().min(1),
    basis_required: BasisClassSchema
  })
  .strict();

export const ThreatScenarioDefinitionSchema = z
  .object({
    scenario_key: z.string().regex(/^IN-[A-Z]{3}-\d{3}$/),
    version: z.string().min(1),
    jurisdiction: z.literal("IN"),
    family: ThreatFamilySchema,
    name: z.string().min(1),
    status: ModelStatusSchema,
    coverage_mode: z.enum([
      "known_in_scope",
      "not_yet_modelled",
      "unsupported_by_product",
      "not_relevant_to_workspace"
    ]),
    p0_demo_slice: z.boolean(),
    summary: z.string().min(1),
    relevant_assets: z.array(z.string().min(1)),
    relevant_attribute_classes: z.array(z.string().min(1)),
    observable_signal_types: z.array(z.string().min(1)),
    correlated_signal_types: z.array(z.string().min(1)),
    user_attested_signal_types: z.array(z.string().min(1)),
    modelled_conditions: z.array(ModelledConditionSchema),
    applicability_policy: z.record(z.string(), z.boolean()),
    control_keys: z.array(z.string().min(1)).min(1),
    source_refs: z.array(z.string().url().startsWith("https://")).min(1),
    source_review_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    confidence: ConfidenceBandSchema,
    severity_default: SeverityLevelSchema,
    known_limitations: z.string().min(1),
    reviewer_role: z.string().min(1)
  })
  .strict();

export type ThreatScenarioDefinition = z.infer<typeof ThreatScenarioDefinitionSchema>;

export const ThreatScenarioCatalogueSchema = z
  .object({
    catalogue_version: z.string().min(1),
    jurisdiction: z.literal("IN"),
    reviewed_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reviewer_role: z.string().min(1),
    scenarios: z.array(ThreatScenarioDefinitionSchema).min(22)
  })
  .strict();

export type ThreatScenarioCatalogue = z.infer<typeof ThreatScenarioCatalogueSchema>;

const DEFAULT_SCENARIOS_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../catalogue/india-scenarios-v1.yaml"
);

/**
 * Loads and validates the India Threat Scenario Library (ITSL) YAML catalogue.
 * Verifies all 22 Appendix D.4 seed scenario keys are present without duplicates.
 */
export function loadThreatScenariosCatalogue(
  yamlPath: string = DEFAULT_SCENARIOS_PATH
): ThreatScenarioCatalogue {
  const raw = fs.readFileSync(yamlPath, "utf8");
  const parsed: unknown = parseYaml(raw);
  const catalogue = ThreatScenarioCatalogueSchema.parse(parsed);

  const seen = new Set<string>();
  for (const s of catalogue.scenarios) {
    if (seen.has(s.scenario_key)) {
      throw new Error(`Duplicate scenario_key in ITSL catalogue: ${s.scenario_key}`);
    }
    seen.add(s.scenario_key);
  }

  for (const requiredKey of SEED_SCENARIO_KEYS) {
    if (!seen.has(requiredKey)) {
      throw new Error(`Missing required Appendix D.4 seed scenario_key: ${requiredKey}`);
    }
  }

  return catalogue;
}

/**
 * Returns true if the scenario's source_review_date is older than maxAgeDays relative to asOfIso.
 */
export function isScenarioReviewStale(
  scenario: ThreatScenarioDefinition,
  asOfIso: string,
  maxAgeDays = 180
): boolean {
  const reviewedMs = Date.parse(`${scenario.source_review_date}T00:00:00Z`);
  const asOfMs = Date.parse(asOfIso);
  if (Number.isNaN(reviewedMs) || Number.isNaN(asOfMs)) {
    return true;
  }
  const ageDays = (asOfMs - reviewedMs) / (1000 * 60 * 60 * 24);
  return ageDays > maxAgeDays;
}
