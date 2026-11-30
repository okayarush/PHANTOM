import {
  DEFAULT_DOSSIER_BASELINE_PROFILE,
  type AccountDeclarationRecord,
  type AdversaryTier,
  type BasisClass,
  type ClaimRecord,
  type ConditionState,
  type DefenceActionRecord,
  type DossierBaselineProfile,
  type FactorType,
  type ProvenanceClass,
  type ResilienceClass,
  type SeverityLevel
} from "@phantom/domain";
import type { KfdTable, LoadedRfmModel, RfmCondition, SupportedAttributeClass } from "@phantom/rfm";
import { computeConfidence, computeSeverity } from "./scoring.js";

export const ALA_ENGINE_VERSION = "phantom-ala-v1.0.0";

export interface EvaluateAlaInput {
  workspaceId: string;
  account: AccountDeclarationRecord;
  rfm: LoadedRfmModel;
  kfd: KfdTable;
  dossierProfile?: DossierBaselineProfile;
  oracleEnabled?: boolean;
  evidenceBackedClaims?: ClaimRecord[];
  /**
   * Optional explicitly evidenced possession/inherence attribute classes
   * (e.g., from a verified device/control integration). Knowledge tiers never populate this.
   */
  evidencedPossessionClasses?: string[];
  /**
   * Active defence actions in the workspace (J.5).
   * Only non-stale V2/V3 actions count toward verified resilience; V1 actions only populate selfAttestedProjectedResilience.
   */
  activeDefenceActions?: DefenceActionRecord[];
  resolutionTierConfidence?: number;
  sourceReliability?: number;
  staleOnly?: boolean;
  hasContradiction?: boolean;
  provenanceClass?: ProvenanceClass;
  now?: string;
}

export interface EvaluatedConditionDetail {
  conditionId: string;
  factorType: FactorType;
  attributeClass: SupportedAttributeClass;
  required: boolean;
  independenceGroup?: string;
  statesByTier: Record<AdversaryTier, ConditionState>;
}

export interface EvaluatedRouteDetail {
  routeId: string;
  conditions: EvaluatedConditionDetail[];
  independentPossessionBarriers: number;
  barrierNames: string[];
  hasUnknownRequiredCondition: boolean;
  knowledgeCompleteAtTier: Record<AdversaryTier, boolean>;
  collapsesAtTier: AdversaryTier | null;
}

export interface EvaluateAlaOutput {
  workspaceId: string;
  accountId: string;
  providerClass: AccountDeclarationRecord["providerClass"];
  resilienceClass: ResilienceClass;
  verifiedEffectiveResilience: ResilienceClass;
  selfAttestedProjectedResilience?: ResilienceClass;
  breakTier?: AdversaryTier;
  oracleSensitive: boolean;
  lastWall: string[];
  severity: SeverityLevel;
  confidence: number;
  modelConfidence: "normal" | "low";
  severityCappedAtMedium: boolean;
  staleWarning: boolean;
  staleSeverityCap: boolean;
  assumptionsUsed: string[];
  basisClass: BasisClass;
  provenanceClass: ProvenanceClass;
  evidenceIds: string[];
  routes: EvaluatedRouteDetail[];
  modelVersions: {
    alaEngine: string;
    rfmModelId: string;
    rfmVersion: string;
    kfdVersion: string;
  };
  evaluatedAt: string;
}

const DOSSIER_TO_ATTRIBUTE_MAP: Array<{
  toggle: keyof DossierBaselineProfile;
  attributeClass: SupportedAttributeClass;
}> = [
  { toggle: "name_and_name_variants_assumed_known", attributeClass: "name_and_name_variants" },
  { toggle: "father_name_class_assumed_known", attributeClass: "father_name" },
  { toggle: "age_band_class_assumed_known", attributeClass: "dob_or_age_band" },
  { toggle: "gender_class_assumed_known", attributeClass: "gender" },
  {
    toggle: "current_or_previous_address_class_assumed_known",
    attributeClass: "current_or_previous_address"
  },
  { toggle: "alternate_contact_class_assumed_known", attributeClass: "alternate_contact" },
  { toggle: "telecom_metadata_class_assumed_known", attributeClass: "telecom_metadata" },
  { toggle: "government_identifier_class_assumed_known", attributeClass: "government_identifier" },
  { toggle: "payment_attribute_class_assumed_known", attributeClass: "payment_attribute" }
];

const ORACLE_ASSISTED_ATTRIBUTES: readonly SupportedAttributeClass[] = [
  "payment_attribute",
  "government_identifier",
  "dob_or_age_band",
  "current_or_previous_address"
];

function extractAttributeClassFromClaim(claim: ClaimRecord): SupportedAttributeClass | null {
  const attr = claim.metadata.attributeClass;
  if (typeof attr === "string" && attr.length > 0) {
    return attr as SupportedAttributeClass;
  }
  const ct = claim.claimType.toLowerCase();
  if (ct.includes("name")) return "name_and_name_variants";
  if (ct.includes("email")) return "email_address";
  if (ct.includes("address")) return "current_or_previous_address";
  if (ct.includes("telecom") || ct.includes("operator")) return "telecom_metadata";
  return null;
}

function isBreachClaim(claim: ClaimRecord): boolean {
  const sc = claim.metadata.sourceClass;
  if (typeof sc === "string" && sc.toLowerCase().includes("breach")) {
    return true;
  }
  return claim.claimType.toLowerCase().includes("breach");
}

function buildKnowledgeSets(
  claims: ClaimRecord[],
  profile: DossierBaselineProfile,
  oracleEnabled: boolean
): {
  k0: Set<SupportedAttributeClass>;
  k1: Set<SupportedAttributeClass>;
  k2: Set<SupportedAttributeClass>;
  k3: Set<SupportedAttributeClass>;
  assumptionsUsed: string[];
  evidenceIds: string[];
} {
  const k0 = new Set<SupportedAttributeClass>();
  const k1 = new Set<SupportedAttributeClass>();
  const evidenceIdSet = new Set<string>();

  for (const claim of claims) {
    // N4: Only evidence-backed claims contribute to K0/K1
    if (claim.evidenceIds.length === 0) continue;
    const attr = extractAttributeClassFromClaim(claim);
    if (!attr) continue;

    for (const eid of claim.evidenceIds) {
      evidenceIdSet.add(eid);
    }

    if (isBreachClaim(claim)) {
      k1.add(attr);
    } else if (claim.basisClass === "OBSERVED" || claim.basisClass === "CORRELATED") {
      k0.add(attr);
      k1.add(attr);
    }
  }

  const k2 = new Set<SupportedAttributeClass>(k1);
  const assumptionsUsed: string[] = [];

  for (const mapping of DOSSIER_TO_ATTRIBUTE_MAP) {
    if (profile[mapping.toggle]) {
      k2.add(mapping.attributeClass);
      assumptionsUsed.push(`K2:${mapping.toggle}`);
    }
  }

  const k3 = new Set<SupportedAttributeClass>(k2);
  if (oracleEnabled) {
    for (const attr of ORACLE_ASSISTED_ATTRIBUTES) {
      k3.add(attr);
    }
    assumptionsUsed.push("K3:verification_oracle_sensitivity");
  }

  return {
    k0,
    k1,
    k2,
    k3,
    assumptionsUsed: assumptionsUsed.sort(),
    evidenceIds: Array.from(evidenceIdSet).sort()
  };
}

function evaluateCondition(
  condition: RfmCondition,
  knowledgeSets: Record<AdversaryTier, Set<SupportedAttributeClass>>,
  evidencedPossessionSet: Set<string>
): EvaluatedConditionDetail {
  const tiers: readonly AdversaryTier[] = ["K0", "K1", "K2", "K3"];
  const statesByTier: Record<AdversaryTier, ConditionState> = {
    K0: "unmet",
    K1: "unmet",
    K2: "unmet",
    K3: "unmet"
  };

  // AT-033: Unknown conditions remain unknown and never count as met
  if (condition.attribute_class === "unknown_attribute") {
    for (const tier of tiers) {
      statesByTier[tier] = "unknown";
    }
    return {
      conditionId: condition.condition_id,
      factorType: condition.factor_type,
      attributeClass: condition.attribute_class,
      required: condition.required,
      independenceGroup: condition.independence_group,
      statesByTier
    };
  }

  if (condition.factor_type === "knowledge") {
    for (const tier of tiers) {
      if (knowledgeSets[tier].has(condition.attribute_class)) {
        statesByTier[tier] = tier === "K0" || tier === "K1" ? "met" : "plausibly_met";
      } else {
        statesByTier[tier] = "unmet";
      }
    }
  } else if (
    condition.factor_type === "possession" ||
    condition.factor_type === "inherence"
  ) {
    // AT-034: Knowledge tiers NEVER satisfy possession or inherence conditions
    const isEvidenced = evidencedPossessionSet.has(condition.attribute_class);
    const state: ConditionState = isEvidenced ? "met" : "unmet";
    for (const tier of tiers) {
      statesByTier[tier] = state;
    }
  } else {
    // Policy conditions represent friction, not a knowledge or possession bypass
    for (const tier of tiers) {
      statesByTier[tier] = "unmet";
    }
  }

  return {
    conditionId: condition.condition_id,
    factorType: condition.factor_type,
    attributeClass: condition.attribute_class,
    required: condition.required,
    independenceGroup: condition.independence_group,
    statesByTier
  };
}

function isSatisfied(state: ConditionState): boolean {
  return state === "met" || state === "plausibly_met";
}

function tierRank(tier: AdversaryTier): number {
  switch (tier) {
    case "K0":
      return 0;
    case "K1":
      return 1;
    case "K2":
      return 2;
    case "K3":
      return 3;
  }
}

/**
 * Deterministic Assume-Leak Analysis (ALA) evaluator (§8, §16.4).
 * Produces byte-equivalent outputs for identical inputs and model versions (AT-037).
 */
export function evaluateAla(input: EvaluateAlaInput): EvaluateAlaOutput {
  const profile = input.dossierProfile ?? DEFAULT_DOSSIER_BASELINE_PROFILE;
  const oracleEnabled = input.oracleEnabled ?? true;
  const claims = (input.evidenceBackedClaims ?? []).filter(
    (c) => c.workspaceId === input.workspaceId && c.evidenceIds.length > 0
  );
  const evidencedPossessionSet = new Set(input.evidencedPossessionClasses ?? []);
  const evaluatedAt = input.now ?? "1970-01-01T00:00:00.000Z";
  const evalMs = Date.parse(evaluatedAt);

  // J.5: Extract V2/V3 non-stale verified defences vs V1 self-attested defences
  let hasSelfAttestedV1 = false;
  for (const act of input.activeDefenceActions ?? []) {
    if (act.workspaceId !== input.workspaceId) continue;
    if (act.status === "invalidated" || act.status === "superseded") continue;
    const staleMs = act.staleAfterAt ? Date.parse(act.staleAfterAt) : Number.NaN;
    if (Number.isFinite(evalMs) && Number.isFinite(staleMs) && evalMs >= staleMs) continue;

    if (act.verificationLevel === "V2" || act.verificationLevel === "V3") {
      if (act.actionTemplateId.includes("passkey") || act.actionTemplateId.includes("authenticator")) {
        evidencedPossessionSet.add("authenticator_or_passkey_control");
      } else if (act.actionTemplateId.includes("sim")) {
        evidencedPossessionSet.add("registered_mobile_control");
      }
    } else if (act.verificationLevel === "V1") {
      hasSelfAttestedV1 = true;
    }
  }

  const { k0, k1, k2, k3, assumptionsUsed, evidenceIds } = buildKnowledgeSets(
    claims,
    profile,
    oracleEnabled
  );
  const knowledgeSets: Record<AdversaryTier, Set<SupportedAttributeClass>> = {
    K0: k0,
    K1: k1,
    K2: k2,
    K3: k3
  };

  const evaluatedRoutes: EvaluatedRouteDetail[] = [];

  for (const route of input.rfm.routes) {
    const evaluatedConditions = route.conditions.map((cond) =>
      evaluateCondition(cond, knowledgeSets, evidencedPossessionSet)
    );

    const requiredConditions = evaluatedConditions.filter((c) => c.required);
    const hasUnknownRequiredCondition = requiredConditions.some(
      (c) => c.statesByTier.K0 === "unknown"
    );

    // Count independent remaining possession/inherence barriers
    const barrierGroups = new Set<string>();
    const barrierNames = new Set<string>();
    for (const cond of requiredConditions) {
      if (cond.factorType === "possession" || cond.factorType === "inherence") {
        if (!isSatisfied(cond.statesByTier.K3)) {
          const groupKey = cond.independenceGroup ?? cond.conditionId;
          barrierGroups.add(groupKey);
          barrierNames.add(cond.attributeClass);
        }
      }
    }

    const independentPossessionBarriers = barrierGroups.size;
    const tiers: readonly AdversaryTier[] = ["K0", "K1", "K2", "K3"];
    const knowledgeCompleteAtTier: Record<AdversaryTier, boolean> = {
      K0: false,
      K1: false,
      K2: false,
      K3: false
    };

    let collapsesAtTier: AdversaryTier | null = null;
    if (!hasUnknownRequiredCondition && independentPossessionBarriers === 0) {
      for (const tier of tiers) {
        const allKnowledgeSatisfied = requiredConditions
          .filter((c) => c.factorType === "knowledge")
          .every((c) => isSatisfied(c.statesByTier[tier]));

        knowledgeCompleteAtTier[tier] = allKnowledgeSatisfied;
        if (allKnowledgeSatisfied && collapsesAtTier === null) {
          collapsesAtTier = tier;
        }
      }
    }

    evaluatedRoutes.push({
      routeId: route.route_id,
      conditions: evaluatedConditions,
      independentPossessionBarriers,
      barrierNames: Array.from(barrierNames).sort(),
      hasUnknownRequiredCondition,
      knowledgeCompleteAtTier,
      collapsesAtTier
    });
  }

  const viableRoutes = evaluatedRoutes.filter((r) => !r.hasUnknownRequiredCondition);

  let resilienceClass: ResilienceClass = "UNMODELLABLE";
  let breakTier: AdversaryTier | undefined;
  let oracleSensitive = false;
  let lastWall: string[] = [];

  if (viableRoutes.length > 0) {
    // Easiest viable route from adversary's perspective (never average)
    const collapsingRoutes = viableRoutes
      .filter((r) => r.collapsesAtTier !== null)
      .sort((a, b) => {
        const tierDiff =
          tierRank(a.collapsesAtTier ?? "K3") - tierRank(b.collapsesAtTier ?? "K3");
        if (tierDiff !== 0) return tierDiff;
        return a.routeId.localeCompare(b.routeId);
      });

    if (collapsingRoutes.length > 0 && collapsingRoutes[0]?.collapsesAtTier) {
      const earliestTier = collapsingRoutes[0].collapsesAtTier;
      if (earliestTier === "K0") {
        resilienceClass = "R0";
        breakTier = "K0";
      } else if (earliestTier === "K1") {
        resilienceClass = "R1";
        breakTier = "K1";
      } else if (earliestTier === "K2") {
        resilienceClass = "R2";
        breakTier = "K2";
      } else {
        // §16.4: Only oracle sensitivity flips the conclusion -> retain R2 with breakTier: K3 + oracleSensitive: true
        resilienceClass = "R2";
        breakTier = "K3";
        oracleSensitive = true;
      }
    } else {
      const easiestProtectedRoute = [...viableRoutes].sort((a, b) => {
        const diff = a.independentPossessionBarriers - b.independentPossessionBarriers;
        if (diff !== 0) return diff;
        return a.routeId.localeCompare(b.routeId);
      })[0];

      if (easiestProtectedRoute) {
        if (easiestProtectedRoute.independentPossessionBarriers <= 1) {
          resilienceClass = "R3";
        } else {
          resilienceClass = "R4";
        }
        lastWall = [...easiestProtectedRoute.barrierNames];
      }
    }
  }

  const hasUnknownAny = evaluatedRoutes.some((r) => r.hasUnknownRequiredCondition);
  const rawConfidence = computeConfidence(
    input.resolutionTierConfidence ?? 0.85,
    input.sourceReliability ?? 0.85,
    hasUnknownAny ? Math.min(input.rfm.confidence, 0.55) : input.rfm.confidence
  );

  const modelConfidence: "normal" | "low" =
    input.rfm.confidence < 0.5 ? "low" : "normal";
  const severityCappedAtMedium =
    input.rfm.confidence < 0.5 || input.rfm.staleSeverityCap;

  const provenanceClass: ProvenanceClass = input.provenanceClass ?? "REAL";
  const basisClass: BasisClass =
    breakTier === "K0" || breakTier === "K1"
      ? "OBSERVED"
      : breakTier === "K2" || breakTier === "K3"
        ? "ASSUMED"
        : "MODELLED";

  const severity = computeSeverity({
    criticalityClass: input.rfm.criticality_class,
    resilienceClass,
    confidence: rawConfidence,
    rfmConfidence: input.rfm.confidence,
    staleOnly: input.staleOnly,
    staleModelCap: input.rfm.staleSeverityCap,
    provenanceClass,
    hasContradiction: input.hasContradiction
  });

  const selfAttestedProjectedResilience: ResilienceClass | undefined =
    hasSelfAttestedV1 && resilienceClass !== "UNMODELLABLE" && resilienceClass !== "R4"
      ? ((resilienceClass === "R0"
          ? "R1"
          : resilienceClass === "R1"
            ? "R2"
            : resilienceClass === "R2"
              ? "R3"
              : "R4") as ResilienceClass)
      : undefined;

  return {
    workspaceId: input.workspaceId,
    accountId: input.account.id,
    providerClass: input.account.providerClass,
    resilienceClass,
    verifiedEffectiveResilience: resilienceClass,
    selfAttestedProjectedResilience,
    breakTier,
    oracleSensitive,
    lastWall,
    severity,
    confidence: rawConfidence,
    modelConfidence,
    severityCappedAtMedium,
    staleWarning: input.rfm.staleWarning,
    staleSeverityCap: input.rfm.staleSeverityCap,
    assumptionsUsed,
    basisClass,
    provenanceClass,
    evidenceIds,
    routes: evaluatedRoutes.sort((a, b) => a.routeId.localeCompare(b.routeId)),
    modelVersions: {
      alaEngine: ALA_ENGINE_VERSION,
      rfmModelId: input.rfm.model_id,
      rfmVersion: input.rfm.version,
      kfdVersion: input.kfd.version
    },
    evaluatedAt
  };
}
