import crypto from "node:crypto";
import type {
  AdvisoryFreshnessStatus,
  AdvisoryIntelligenceRecord,
  EvidenceItemRecord,
  ProviderClass,
  ThreatFamily
} from "@phantom/domain";
import type { ThreatScenarioDefinition } from "./loader.js";

export interface ScenarioAdvisoryMatch {
  advisoryId: string;
  agency: string;
  title: string;
  publishedAt: string;
  sourceUri: string;
  freshnessStatus: AdvisoryFreshnessStatus;
  contextLabel: "ADVISORY_CONTEXT";
}

export interface ScenarioAdvisoryAnnotation {
  scenarioKey: string;
  relevantAdvisories: ScenarioAdvisoryMatch[];
  advisoryReviewRecommended: boolean;
}

const FAMILY_TO_PROVIDERS: Record<ThreatFamily, ProviderClass[]> = {
  telecom_number_control: ["telecom_mobile", "primary_email", "payments_upi", "banking_access"],
  digital_payment_manipulation: ["payments_upi", "banking_access", "ecommerce_account"],
  identity_kyc_misuse: ["banking_access", "telecom_mobile", "cloud_appstore"],
  social_engineering_coercion: ["messaging_app", "telecom_mobile", "payments_upi"],
  device_app_compromise: ["cloud_appstore", "payments_upi", "banking_access"],
  messaging_social_identity: ["messaging_app", "social_professional", "primary_email"],
  public_data_reputation: ["social_professional", "primary_email"],
  employment_marketplace_relationship: ["messaging_app", "payments_upi", "social_professional"],
  business_professional_identity: ["primary_email", "social_professional", "banking_access"]
};

export function computeAdvisoryFreshness(
  publishedAtIso: string,
  nowIso: string
): AdvisoryFreshnessStatus {
  const pubMs = Date.parse(publishedAtIso);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(pubMs) || !Number.isFinite(nowMs)) return "aging";
  const ageDays = (nowMs - pubMs) / (24 * 60 * 60 * 1000);
  if (ageDays <= 45) return "current";
  if (ageDays <= 180) return "aging";
  return "stale";
}

/**
 * Normalises official_india_advisories EvidenceItemRecords into AdvisoryIntelligenceRecords (I.4).
 * Never stores personal data or implies live attack detection (N13).
 */
export function normaliseAdvisoriesFromEvidence(
  evidenceItems: EvidenceItemRecord[],
  scenarios: ThreatScenarioDefinition[],
  nowIso: string
): AdvisoryIntelligenceRecord[] {
  const results: AdvisoryIntelligenceRecord[] = [];
  const seen = new Set<string>();

  for (const ev of evidenceItems) {
    if (ev.connectorId !== "official_india_advisories" && ev.sourceClass !== "official_india_advisory") {
      continue;
    }
    const meta = ev.structuredMetadata ?? {};
    const agency = typeof meta["agency"] === "string" ? meta["agency"] : "CERT-In";
    const advisoryId =
      typeof meta["advisoryId"] === "string" ? meta["advisoryId"] : ev.contentHash.slice(0, 12);
    const key = `${agency}::${advisoryId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const familyRaw =
      typeof meta["threatFamily"] === "string" ? meta["threatFamily"] : "social_engineering_coercion";
    const matchingScenarios = scenarios.filter((s) => s.family === familyRaw);
    const threatFamilies: ThreatFamily[] = matchingScenarios.length > 0
      ? [matchingScenarios[0]!.family]
      : ["social_engineering_coercion"];

    const mappedProviderClasses = Array.from(
      new Set(threatFamilies.flatMap((f) => FAMILY_TO_PROVIDERS[f] ?? []))
    );

    const publishedAt = ev.observedAt ?? ev.retrievedAt;
    const idHash = crypto.createHash("sha256").update(key).digest("hex").slice(0, 20);

    results.push({
      id: `adv_${idHash}`,
      agency,
      advisoryId,
      title: ev.safeExcerpt.slice(0, 140),
      sourceUri: ev.canonicalSourceUri,
      publishedAt,
      threatFamilies,
      mappedScenarioKeys: matchingScenarios.map((s) => s.scenario_key),
      mappedProviderClasses,
      summary: ev.safeExcerpt,
      freshnessStatus: computeAdvisoryFreshness(publishedAt, nowIso),
      ingestedAt: nowIso
    });
  }

  return results;
}

/**
 * Matches active official India advisories to ITSL scenarios (I.4).
 * Labels every match strictly as ADVISORY_CONTEXT (N13).
 */
export function matchAdvisoriesToScenarios(
  scenarios: ThreatScenarioDefinition[],
  advisories: AdvisoryIntelligenceRecord[]
): Map<string, ScenarioAdvisoryAnnotation> {
  const map = new Map<string, ScenarioAdvisoryAnnotation>();

  for (const scenario of scenarios) {
    const matched = advisories.filter(
      (adv) =>
        adv.mappedScenarioKeys.includes(scenario.scenario_key) ||
        adv.threatFamilies.includes(scenario.family)
    );

    const relevantAdvisories: ScenarioAdvisoryMatch[] = matched.map((adv) => ({
      advisoryId: adv.advisoryId,
      agency: adv.agency,
      title: adv.title,
      publishedAt: adv.publishedAt,
      sourceUri: adv.sourceUri,
      freshnessStatus: adv.freshnessStatus,
      contextLabel: "ADVISORY_CONTEXT"
    }));

    const reviewMs = Date.parse(scenario.source_review_date);
    const advisoryReviewRecommended = matched.some((adv) => {
      const pubMs = Date.parse(adv.publishedAt);
      return Number.isFinite(reviewMs) && Number.isFinite(pubMs) && pubMs > reviewMs;
    });

    map.set(scenario.scenario_key, {
      scenarioKey: scenario.scenario_key,
      relevantAdvisories,
      advisoryReviewRecommended
    });
  }

  return map;
}
