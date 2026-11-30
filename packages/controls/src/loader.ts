import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import {
  ControlCategorySchema,
  DependencyTypeSchema,
  EffortBandSchema,
  ProviderClassSchema,
  VerificationLevelSchema
} from "@phantom/domain";

export const ControlModelEffectSchema = z
  .object({
    type: z.enum([
      "add_independent_barrier",
      "decouple_anchor_dependency",
      "harden_hub_protection",
      "mitigate_domain_posture_gap",
      "reduce_public_identifier_coupling",
      "strengthen_detective_posture"
    ]),
    target_dependency_type: DependencyTypeSchema.optional(),
    barrier_delta: z.number().int().min(0).max(3).default(0)
  })
  .strict();

export type ControlModelEffect = z.infer<typeof ControlModelEffectSchema>;

export const ControlTemplateSchema = z
  .object({
    control_key: z.string().regex(/^[a-z0-9_]+$/),
    version: z.string().min(1),
    title: z.string().min(1),
    category: ControlCategorySchema,
    objective: z.string().min(1),
    steps_summary: z.string().min(1),
    affected_account_classes: z.array(ProviderClassSchema).min(1),
    affected_dependency_types: z.array(DependencyTypeSchema).optional(),
    effort_band: EffortBandSchema,
    reversibility: z.enum(["reversible", "partially_reversible", "irreversible"]),
    user_inconvenience: z.enum(["low", "medium", "high"]),
    verification_level_available: VerificationLevelSchema,
    official_source_refs: z.array(z.string().url().startsWith("https://")).min(1),
    reviewed_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reviewer_role: z.string().min(1),
    uncertainty_note: z.string().min(1),
    model_effect: ControlModelEffectSchema.optional()
  })
  .strict();

export type ControlTemplate = z.infer<typeof ControlTemplateSchema>;

export const ControlCatalogueSchema = z
  .object({
    catalogue_version: z.string().min(1),
    jurisdiction: z.literal("IN"),
    reviewed_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reviewer_role: z.string().min(1),
    controls: z.array(ControlTemplateSchema).min(1)
  })
  .strict();

export type ControlCatalogue = z.infer<typeof ControlCatalogueSchema>;

const DEFAULT_CATALOGUE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../catalogue/controls-india-v1.yaml"
);

/**
 * Loads and validates the versioned India defensive control catalogue from YAML.
 */
export function loadControlsCatalogue(yamlPath: string = DEFAULT_CATALOGUE_PATH): ControlCatalogue {
  const raw = fs.readFileSync(yamlPath, "utf8");
  const parsed: unknown = parseYaml(raw);
  const catalogue = ControlCatalogueSchema.parse(parsed);

  const seenKeys = new Set<string>();
  for (const control of catalogue.controls) {
    if (seenKeys.has(control.control_key)) {
      throw new Error(`Duplicate control_key in catalogue: ${control.control_key}`);
    }
    seenKeys.add(control.control_key);
  }

  return catalogue;
}

export function getControlByKey(
  catalogue: ControlCatalogue,
  controlKey: string
): ControlTemplate | undefined {
  return catalogue.controls.find((c) => c.control_key === controlKey);
}

export function listControlsByCategory(
  catalogue: ControlCatalogue,
  category: ControlTemplate["category"]
): ControlTemplate[] {
  return catalogue.controls.filter((c) => c.category === category);
}

/**
 * Checks whether a control template's review date is within maxAgeDays of asOfDate.
 */
export function isControlReviewCurrent(
  control: ControlTemplate,
  asOfIso: string,
  maxAgeDays = 180
): boolean {
  const reviewedMs = Date.parse(`${control.reviewed_at}T00:00:00Z`);
  const asOfMs = Date.parse(asOfIso);
  if (Number.isNaN(reviewedMs) || Number.isNaN(asOfMs)) {
    return false;
  }
  const ageDays = (asOfMs - reviewedMs) / (1000 * 60 * 60 * 24);
  return ageDays <= maxAgeDays;
}
