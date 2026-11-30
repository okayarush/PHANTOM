import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import {
  AdversaryTierSchema,
  CriticalityClassSchema,
  FactorTypeSchema,
  ModelStatusSchema,
  ProviderClassSchema
} from "@phantom/domain";

export const SUPPORTED_ATTRIBUTE_CLASSES = [
  "name_and_name_variants",
  "father_name",
  "dob_or_age_band",
  "gender",
  "current_or_previous_address",
  "alternate_contact",
  "telecom_metadata",
  "government_identifier",
  "payment_attribute",
  "email_address",
  "vehicle_no",
  "public_business_filing_metadata",
  "mobile_directory_exposure",
  "registered_mobile_control",
  "backup_email_control",
  "authenticator_or_passkey_control",
  "registered_device_binding",
  "alternate_contact_control",
  "biometric_or_in_person_kyc",
  "documented_cooling_or_review",
  "user_configured_pin_or_passphrase",
  "unknown_attribute"
] as const;

export const SupportedAttributeClassSchema = z.enum(SUPPORTED_ATTRIBUTE_CLASSES);
export type SupportedAttributeClass = z.infer<typeof SupportedAttributeClassSchema>;

const SourceRefSchema = z.object({
  source_id: z.string().min(1),
  url: z
    .string()
    .url()
    .refine((u) => u.startsWith("https://") || u.startsWith("http://"), {
      message: "Source URL must use http(s) scheme"
    }),
  accessed_at: z.string().min(1),
  notes: z.string().optional()
});

const RfmConditionSchema = z.object({
  condition_id: z.string().min(1),
  factor_type: FactorTypeSchema,
  attribute_class: SupportedAttributeClassSchema,
  required: z.boolean().default(true),
  independence_group: z.string().min(1).optional(),
  evidence_policy: z.string().min(1).optional(),
  confidence: z.number().min(0).max(1).optional(),
  source_refs: z.array(SourceRefSchema).optional(),
  notes: z.string().optional()
});

const RfmRouteSchema = z.object({
  route_id: z.string().min(1),
  description: z.string().min(1),
  conditions: z.array(RfmConditionSchema).min(1, "Route conditions cannot be empty")
});

export const RfmModelSchema = z
  .object({
    model_id: z.string().min(1),
    version: z
      .string()
      .min(1)
      .regex(/^\d+\.\d+\.\d+$/, "Model version must be semantic version x.y.z"),
    provider_class: ProviderClassSchema,
    status: ModelStatusSchema,
    jurisdiction: z.string().min(2),
    last_verified_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "last_verified_at must be YYYY-MM-DD"),
    review_owner: z.string().min(1),
    confidence: z.number().min(0).max(1),
    criticality_class: CriticalityClassSchema,
    source_refs: z.array(SourceRefSchema).min(1, "At least one source_ref is required"),
    routes: z.array(RfmRouteSchema).min(1, "At least one route is required")
  })
  .superRefine((model, ctx) => {
    if (model.status === "published") {
      for (let i = 0; i < model.source_refs.length; i += 1) {
        const ref = model.source_refs[i];
        if (ref && ref.url.toLowerCase().includes("example.invalid")) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["source_refs", i, "url"],
            message: "Published RFM models cannot contain example.invalid URLs"
          });
        }
      }
    }
  });

export type RfmModel = z.infer<typeof RfmModelSchema>;
export type RfmRoute = z.infer<typeof RfmRouteSchema>;
export type RfmCondition = z.infer<typeof RfmConditionSchema>;

export interface LoadedRfmModel extends RfmModel {
  ageDays: number;
  staleWarning: boolean;
  staleSeverityCap: boolean;
}

const KfdEntrySchema = z.object({
  attribute_class: SupportedAttributeClassSchema,
  tier: AdversaryTierSchema,
  prior_band: z.enum(["low", "medium", "high", "very_high"]),
  evidence_basis: z.string().min(1),
  jurisdiction: z.string().min(2),
  source_refs: z.array(z.string().url()).min(1),
  reviewed_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  confidence: z.number().min(0).max(1),
  version: z.string().min(1)
});

export const KfdTableSchema = z.object({
  version: z.string().min(1),
  jurisdiction: z.string().min(2),
  reviewed_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  entries: z.array(KfdEntrySchema).min(1)
});

export type KfdEntry = z.infer<typeof KfdEntrySchema>;
export type KfdTable = z.infer<typeof KfdTableSchema>;

/**
 * Computes age in days from YYYY-MM-DD date string to `now`.
 */
export function computeModelAgeDays(lastVerifiedAt: string, now: Date = new Date()): number {
  const verifiedMs = Date.parse(`${lastVerifiedAt}T00:00:00Z`);
  if (Number.isNaN(verifiedMs)) return 0;
  const diffMs = now.getTime() - verifiedMs;
  return Math.max(0, Math.floor(diffMs / 86_400_000));
}

/**
 * Strictly validates and loads a single RFM YAML document (§16.2, §16.7).
 */
export function loadRfmFromYaml(
  yamlContent: string,
  options: { now?: Date } = {}
): LoadedRfmModel {
  const parsed: unknown = parseYaml(yamlContent);
  const model = RfmModelSchema.parse(parsed);
  const ageDays = computeModelAgeDays(model.last_verified_at, options.now);

  return {
    ...model,
    ageDays,
    staleWarning: ageDays > 180,
    staleSeverityCap: ageDays > 365
  };
}

/**
 * Loads all `.yaml` / `.yml` RFM models from a directory (defaults to `packages/rfm/models`).
 */
export function loadRfmDirectory(
  dirPath?: string,
  options: { now?: Date } = {}
): LoadedRfmModel[] {
  const defaultDir = resolve(dirname(fileURLToPath(import.meta.url)), "../models");
  const targetDir = dirPath ?? defaultDir;
  const files = readdirSync(targetDir)
    .filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
    .sort((a, b) => a.localeCompare(b));

  return files.map((file) => {
    const content = readFileSync(join(targetDir, file), "utf8");
    return loadRfmFromYaml(content, options);
  });
}

/**
 * Strictly validates and loads a KFD YAML table (§16.5).
 */
export function loadKfdFromYaml(yamlContent: string): KfdTable {
  const parsed: unknown = parseYaml(yamlContent);
  return KfdTableSchema.parse(parsed);
}

/**
 * Loads the default versioned India KFD v1 table.
 */
export function loadDefaultKfd(filePath?: string): KfdTable {
  const defaultPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../kfd/kfd-india-v1.yaml"
  );
  const content = readFileSync(filePath ?? defaultPath, "utf8");
  return loadKfdFromYaml(content);
}
