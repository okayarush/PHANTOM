import crypto from "node:crypto";
import type { ControlTemplate } from "@phantom/controls";
import type {
  DependencyType,
  EffortBand,
  ProviderClass,
  RecommendationRecord,
  ResilienceClass,
  VerificationLevel
} from "@phantom/domain";

export interface AlaRouteState {
  routeId: string;
  accountId: string;
  accountLabel: string;
  providerClass: ProviderClass;
  dependencyTypes: DependencyType[];
  resilienceClass: ResilienceClass;
  independentBarrierCount: number;
  rfmVersion: string;
  rfmStale: boolean;
  rfmConfidence: number;
}

export interface RouteCounterfactualDelta {
  routeId: string;
  accountLabel: string;
  providerClass: ProviderClass;
  beforeResilienceClass: ResilienceClass;
  afterResilienceClass: ResilienceClass;
  beforeBarrierCount: number;
  afterBarrierCount: number;
  improved: boolean;
  reason: string;
}

/**
 * Separate, inspectable ranking dimensions (§16.8). Never collapsed into an opaque single score.
 */
export interface RankDimensions {
  improvedRouteCount: number;
  affectedAccountClassCount: number;
  supportedByCurrentRfm: boolean;
  verificationLevelAvailable: VerificationLevel;
  effortBand: EffortBand;
  reversibility: ControlTemplate["reversibility"];
  userInconvenience: ControlTemplate["user_inconvenience"];
}

export interface CounterfactualRecommendation {
  recommendation: RecommendationRecord;
  dimensions: RankDimensions;
  routeDeltas: RouteCounterfactualDelta[];
  counterfactualSummary: string;
  predictionLabel: "modelled improvement";
  modelledGainSuppressed: boolean;
}

export interface SimulateCounterfactualsInput {
  workspaceId: string;
  createdAt: string;
  routes: AlaRouteState[];
  controls: ControlTemplate[];
  assumptionIds: string[];
  modelVersions: Record<string, string>;
}

const EFFORT_RANK: Record<EffortBand, number> = { low: 0, medium: 1, high: 2 };
const VERIFICATION_RANK: Record<VerificationLevel, number> = { V0: 0, V1: 1, V2: 2, V3: 3 };

function barrierCountToResilienceClass(
  current: ResilienceClass,
  barriers: number
): ResilienceClass {
  if (current === "UNMODELLABLE") return "UNMODELLABLE";
  if (barriers <= 0) return "R0";
  if (barriers === 1) return "R1";
  if (barriers === 2) return "R2";
  if (barriers === 3) return "R3";
  return "R4";
}

function deterministicRecId(workspaceId: string, controlKey: string, createdAt: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${workspaceId}|${controlKey}|${createdAt}`)
    .digest("hex")
    .slice(0, 24);
  return `rec_${hash}`;
}

function cloneRoutes(routes: AlaRouteState[]): AlaRouteState[] {
  return routes.map((r) => ({
    ...r,
    dependencyTypes: [...r.dependencyTypes]
  }));
}

/**
 * In-memory counterfactual ALA simulator (§17.4, §16.8, AT-043).
 * Clones route state, applies documented control effect, compares before/after, and discards the copy.
 */
export function simulateCounterfactuals(
  input: SimulateCounterfactualsInput
): CounterfactualRecommendation[] {
  const results: CounterfactualRecommendation[] = [];

  for (const control of input.controls) {
    // 1. Create an in-memory copy of the relevant route/RFM state
    const simulatedRoutes = cloneRoutes(input.routes);
    const routeDeltas: RouteCounterfactualDelta[] = [];

    const affectedClasses = new Set<ProviderClass>();
    let improvedCount = 0;
    let unchangedCount = 0;
    let anyCurrentRfm = false;
    let allAffectedStaleOrLowConf = true;

    for (const route of simulatedRoutes) {
      const classMatches = control.affected_account_classes.includes(route.providerClass);
      const effect = control.model_effect;
      const depMatches =
        effect && effect.target_dependency_type
          ? route.dependencyTypes.includes(effect.target_dependency_type)
          : false;

      if (!classMatches) {
        continue;
      }

      affectedClasses.add(route.providerClass);
      const isRfmUsable = !route.rfmStale && route.rfmConfidence >= 0.5;
      if (isRfmUsable) {
        anyCurrentRfm = true;
        allAffectedStaleOrLowConf = false;
      }

      const beforeClass = route.resilienceClass;
      const beforeBarriers = route.independentBarrierCount;

      if (
        effect &&
        effect.type === "add_independent_barrier" &&
        effect.barrier_delta > 0 &&
        depMatches &&
        isRfmUsable &&
        beforeClass !== "UNMODELLABLE"
      ) {
        route.independentBarrierCount = beforeBarriers + effect.barrier_delta;
        route.resilienceClass = barrierCountToResilienceClass(
          beforeClass,
          route.independentBarrierCount
        );
        improvedCount++;
        routeDeltas.push({
          routeId: route.routeId,
          accountLabel: route.accountLabel,
          providerClass: route.providerClass,
          beforeResilienceClass: beforeClass,
          afterResilienceClass: route.resilienceClass,
          beforeBarrierCount: beforeBarriers,
          afterBarrierCount: route.independentBarrierCount,
          improved: true,
          reason: `Modelled improvement: adding ${effect.barrier_delta} independent barrier(s) decouples ${effect.target_dependency_type} dependency.`
        });
      } else {
        unchangedCount++;
        const reason = !isRfmUsable
          ? "RFM is stale or low-confidence; no numeric route gain modelled."
          : !effect || effect.barrier_delta === 0
            ? "Control strengthens detective/responsive posture without altering modelled ALA barriers."
            : `Route does not use ${effect.target_dependency_type} dependency.`;
        routeDeltas.push({
          routeId: route.routeId,
          accountLabel: route.accountLabel,
          providerClass: route.providerClass,
          beforeResilienceClass: beforeClass,
          afterResilienceClass: beforeClass,
          beforeBarrierCount: beforeBarriers,
          afterBarrierCount: beforeBarriers,
          improved: false,
          reason
        });
      }
    }

    if (affectedClasses.size === 0) {
      continue;
    }

    const totalRelevantRoutes = routeDeltas.length;
    const modelledGainSuppressed = allAffectedStaleOrLowConf && improvedCount === 0;
    const counterfactualSummary = modelledGainSuppressed
      ? "Modelled improvement suppressed: relevant RFM is stale or low-confidence, so no numeric route gain is shown."
      : `Modelled improvement: this control adds an independent barrier to ${improvedCount} of ${totalRelevantRoutes} declared route(s); ${unchangedCount} route(s) remain unchanged.`;

    const weakestBefore = routeDeltas[0]?.beforeResilienceClass ?? "UNMODELLABLE";
    const predictedAfter =
      routeDeltas.find((d) => d.improved)?.afterResilienceClass ?? weakestBefore;

    const recommendation: RecommendationRecord = {
      id: deterministicRecId(input.workspaceId, control.control_key, input.createdAt),
      workspaceId: input.workspaceId,
      actionTemplateId: control.control_key,
      title: control.title,
      whyNow: `${control.objective} (${counterfactualSummary})`,
      affectedAccountClasses: Array.from(affectedClasses).sort(),
      affectedRouteCount: modelledGainSuppressed ? 0 : improvedCount,
      currentBarrier: `${weakestBefore} (${routeDeltas[0]?.beforeBarrierCount ?? 0} barrier(s))`,
      predictedBarrier: `${predictedAfter} (modelled improvement)`,
      confidence: anyCurrentRfm ? 0.75 : 0.35,
      effortBand: control.effort_band,
      verificationLevelAvailable: control.verification_level_available,
      officialSourceRefs: [...control.official_source_refs],
      assumptionIds: [...input.assumptionIds].sort(),
      modelVersions: {
        ...input.modelVersions,
        control_catalogue: control.version
      },
      createdAt: input.createdAt
    };

    results.push({
      recommendation,
      dimensions: {
        improvedRouteCount: modelledGainSuppressed ? 0 : improvedCount,
        affectedAccountClassCount: affectedClasses.size,
        supportedByCurrentRfm: anyCurrentRfm,
        verificationLevelAvailable: control.verification_level_available,
        effortBand: control.effort_band,
        reversibility: control.reversibility,
        userInconvenience: control.user_inconvenience
      },
      routeDeltas,
      counterfactualSummary,
      predictionLabel: "modelled improvement",
      modelledGainSuppressed
    });
  }

  // Deterministic lexicographic sort across inspectable dimensions (§16.8)
  results.sort((a, b) => {
    if (b.dimensions.improvedRouteCount !== a.dimensions.improvedRouteCount) {
      return b.dimensions.improvedRouteCount - a.dimensions.improvedRouteCount;
    }
    if (b.dimensions.affectedAccountClassCount !== a.dimensions.affectedAccountClassCount) {
      return b.dimensions.affectedAccountClassCount - a.dimensions.affectedAccountClassCount;
    }
    if (b.dimensions.supportedByCurrentRfm !== a.dimensions.supportedByCurrentRfm) {
      return b.dimensions.supportedByCurrentRfm ? 1 : -1;
    }
    if (
      VERIFICATION_RANK[b.dimensions.verificationLevelAvailable] !==
      VERIFICATION_RANK[a.dimensions.verificationLevelAvailable]
    ) {
      return (
        VERIFICATION_RANK[b.dimensions.verificationLevelAvailable] -
        VERIFICATION_RANK[a.dimensions.verificationLevelAvailable]
      );
    }
    if (EFFORT_RANK[a.dimensions.effortBand] !== EFFORT_RANK[b.dimensions.effortBand]) {
      return EFFORT_RANK[a.dimensions.effortBand] - EFFORT_RANK[b.dimensions.effortBand];
    }
    return a.recommendation.actionTemplateId.localeCompare(b.recommendation.actionTemplateId);
  });

  return results;
}
