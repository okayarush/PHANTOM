import type { ControlTemplate } from "@phantom/controls";
import type {
  AccountDeclarationRecord,
  AnchorRecord,
  ClaimRecord,
  DossierBaselineProfile,
  EffortBand,
  ResilienceClass,
  VerificationLevel
} from "@phantom/domain";
import { evaluateAla, type EvaluateAlaOutput } from "@phantom/ala";
import { computeWeaknessModel, type StructuralWeaknessModel } from "@phantom/graph";
import type { KfdTable, LoadedRfmModel } from "@phantom/rfm";

export interface PredictiveCounterfactualInput {
  workspaceId: string;
  anchors: AnchorRecord[];
  accounts: AccountDeclarationRecord[];
  rfmModels: LoadedRfmModel[];
  kfd: KfdTable;
  dossierProfile: DossierBaselineProfile;
  claims: ClaimRecord[];
  controls: ControlTemplate[];
  bundleControlKeys?: string[][];
  nowIso?: string;
}

export interface PredictiveAccountDelta {
  accountId: string;
  accountLabel: string;
  beforeResilience: ResilienceClass;
  afterResilience: ResilienceClass;
  beforeEffectiveBarriers: number;
  afterEffectiveBarriers: number;
  improved: boolean;
}

export interface PredictiveCounterfactualResult {
  simulationId: string;
  controlKeys: string[];
  isBundle: boolean;
  title: string;
  outcomeBasis: "MODELLED_OUTCOME";
  verifiedRealWorldChange: false;
  beforeWeakestResilience: ResilienceClass;
  afterWeakestResilience: ResilienceClass;
  liftedAccountCount: number;
  spofChokePointsEliminated: number;
  correlatedCollapsesResolved: number;
  maxBlastRadiusBefore: number;
  maxBlastRadiusAfter: number;
  bundleSynergy: boolean;
  modelledGainSuppressed: boolean;
  effortBand: EffortBand;
  verificationLevelAvailable: VerificationLevel;
  accountDeltas: PredictiveAccountDelta[];
  summary: string;
}

const RESILIENCE_RANK: Record<ResilienceClass, number> = {
  R0: 0,
  R1: 1,
  R2: 2,
  R3: 3,
  R4: 4,
  UNMODELLABLE: 5
};

const EFFORT_RANK: Record<EffortBand, number> = { low: 0, medium: 1, high: 2 };
const VERIFICATION_RANK: Record<VerificationLevel, number> = { V0: 0, V1: 1, V2: 2, V3: 3 };

function weakestClass(results: EvaluateAlaOutput[]): ResilienceClass {
  const modellable = results.filter((r) => r.resilienceClass !== "UNMODELLABLE");
  if (modellable.length === 0) return results.length > 0 ? "UNMODELLABLE" : "R0";
  return [...modellable].sort(
    (a, b) => RESILIENCE_RANK[a.resilienceClass] - RESILIENCE_RANK[b.resilienceClass]
  )[0]!.resilienceClass;
}

function effectiveBarrierCount(
  ala: EvaluateAlaOutput,
  weakness: StructuralWeaknessModel
): number {
  const cb = weakness.correlatedBarriers.find((c) => c.accountId === ala.accountId);
  if (cb) return cb.effectiveBarrierCount;
  if (ala.routes.length === 0) return 0;
  return Math.min(...ala.routes.map((r) => r.independentPossessionBarriers));
}

function runInMemoryEvaluation(
  input: PredictiveCounterfactualInput,
  clonedAccounts: AccountDeclarationRecord[],
  evidencedPossessionClasses: string[],
  nowIso: string
): { alaResults: EvaluateAlaOutput[]; weakness: StructuralWeaknessModel } {
  const rfmByProvider = new Map(input.rfmModels.map((m) => [m.provider_class, m]));
  const alaResults: EvaluateAlaOutput[] = [];

  for (const account of clonedAccounts) {
    const rfm = rfmByProvider.get(account.providerClass);
    if (!rfm) continue;
    alaResults.push(
      evaluateAla({
        workspaceId: input.workspaceId,
        account,
        rfm,
        kfd: input.kfd,
        dossierProfile: input.dossierProfile,
        evidenceBackedClaims: input.claims,
        evidencedPossessionClasses,
        now: nowIso
      })
    );
  }

  const weakness = computeWeaknessModel({
    workspaceId: input.workspaceId,
    anchors: input.anchors,
    accounts: clonedAccounts,
    alaResults,
    nowIso
  });

  return { alaResults, weakness };
}

function applyControlsToClone(
  accounts: AccountDeclarationRecord[],
  selectedControls: ControlTemplate[]
): { clonedAccounts: AccountDeclarationRecord[]; possessionClasses: string[] } {
  const clonedAccounts = accounts.map((a) => ({
    ...a,
    dependencyTypes: [...a.dependencyTypes]
  }));
  const possessionSet = new Set<string>();

  for (const ctrl of selectedControls) {
    const effect = ctrl.model_effect;
    if (!effect) continue;

    if (effect.type === "add_independent_barrier" && effect.barrier_delta > 0) {
      // Simulate adding an independent possession factor (authenticator/passkey) on matching accounts
      if (ctrl.control_key.includes("passkey") || ctrl.control_key.includes("authenticator")) {
        possessionSet.add("authenticator_or_passkey_control");
      } else if (ctrl.control_key.includes("sim")) {
        possessionSet.add("registered_mobile_control");
      } else {
        possessionSet.add("registered_device_binding");
      }
    }

    if (effect.type === "decouple_anchor_dependency") {
      for (const acc of clonedAccounts) {
        if (ctrl.affected_account_classes.includes(acc.providerClass)) {
          acc.dependencyTypes = acc.dependencyTypes.filter(
            (d) => d !== (effect.target_dependency_type ?? "OTP")
          );
          if (acc.dependencyTypes.length === 0) {
            acc.dependsOnAnchorId = undefined;
          }
        }
      }
    }

    if (effect.type === "harden_hub_protection") {
      possessionSet.add("registered_mobile_control");
    }
  }

  return {
    clonedAccounts,
    possessionClasses: Array.from(possessionSet)
  };
}

/**
 * True ALA + Multi-Hop Weakness Counterfactual Simulator (J.2).
 * Clones state in memory, applies single or bundled control effects, re-runs evaluateAla + computeWeaknessModel,
 * computes exact before/after deltas, and discards the clone.
 */
export function simulatePredictiveCounterfactuals(
  input: PredictiveCounterfactualInput
): PredictiveCounterfactualResult[] {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const baseline = runInMemoryEvaluation(input, input.accounts, [], nowIso);
  const beforeWeakest = weakestClass(baseline.alaResults);
  const baselineByAcc = new Map(baseline.alaResults.map((a) => [a.accountId, a]));

  const controlMap = new Map(input.controls.map((c) => [c.control_key, c]));
  const combinations: ControlTemplate[][] = [];

  for (const ctrl of input.controls) {
    if (ctrl.model_effect && ctrl.model_effect.barrier_delta > 0) {
      combinations.push([ctrl]);
    } else if (
      ctrl.model_effect &&
      (ctrl.model_effect.type === "decouple_anchor_dependency" ||
        ctrl.model_effect.type === "harden_hub_protection")
    ) {
      combinations.push([ctrl]);
    }
  }

  for (const bundleKeys of input.bundleControlKeys ?? []) {
    const bundle = bundleKeys
      .map((k) => controlMap.get(k))
      .filter((c): c is ControlTemplate => Boolean(c));
    if (bundle.length >= 2) {
      combinations.push(bundle);
    }
  }

  const results: PredictiveCounterfactualResult[] = [];

  for (const combo of combinations) {
    const { clonedAccounts, possessionClasses } = applyControlsToClone(input.accounts, combo);
    const simulated = runInMemoryEvaluation(input, clonedAccounts, possessionClasses, nowIso);
    const afterWeakest = weakestClass(simulated.alaResults);

    const anyUsableRfm = simulated.alaResults.some(
      (a) => !a.staleWarning && a.modelConfidence === "normal"
    );
    const modelledGainSuppressed = !anyUsableRfm && simulated.alaResults.length > 0;

    const accountDeltas: PredictiveAccountDelta[] = [];
    let liftedAccountCount = 0;

    for (const afterAla of simulated.alaResults) {
      const beforeAla = baselineByAcc.get(afterAla.accountId);
      if (!beforeAla) continue;
      const beforeBarriers = effectiveBarrierCount(beforeAla, baseline.weakness);
      const afterBarriers = effectiveBarrierCount(afterAla, simulated.weakness);
      const improved =
        !modelledGainSuppressed &&
        (RESILIENCE_RANK[afterAla.resilienceClass] > RESILIENCE_RANK[beforeAla.resilienceClass] ||
          afterBarriers > beforeBarriers);
      if (improved) liftedAccountCount++;

      const accLabel =
        input.accounts.find((a) => a.id === afterAla.accountId)?.label ?? afterAla.accountId;

      accountDeltas.push({
        accountId: afterAla.accountId,
        accountLabel: accLabel,
        beforeResilience: beforeAla.resilienceClass,
        afterResilience: modelledGainSuppressed
          ? beforeAla.resilienceClass
          : afterAla.resilienceClass,
        beforeEffectiveBarriers: beforeBarriers,
        afterEffectiveBarriers: modelledGainSuppressed ? beforeBarriers : afterBarriers,
        improved
      });
    }

    const spofEliminated = Math.max(
      0,
      baseline.weakness.spofHubCount - simulated.weakness.spofHubCount
    );
    const collapseResolved = Math.max(
      0,
      baseline.weakness.correlatedCollapseCount - simulated.weakness.correlatedCollapseCount
    );

    const maxEffort = combo.reduce<EffortBand>(
      (acc, c) => (EFFORT_RANK[c.effort_band] > EFFORT_RANK[acc] ? c.effort_band : acc),
      "low"
    );
    const bestVerif = combo.reduce<VerificationLevel>(
      (acc, c) =>
        VERIFICATION_RANK[c.verification_level_available] > VERIFICATION_RANK[acc]
          ? c.verification_level_available
          : acc,
      "V0"
    );

    const keys = combo.map((c) => c.control_key);
    results.push({
      simulationId: `sim_${keys.join("+")}`,
      controlKeys: keys,
      isBundle: combo.length > 1,
      title: combo.map((c) => c.title).join(" + "),
      outcomeBasis: "MODELLED_OUTCOME",
      verifiedRealWorldChange: false,
      beforeWeakestResilience: beforeWeakest,
      afterWeakestResilience: modelledGainSuppressed ? beforeWeakest : afterWeakest,
      liftedAccountCount,
      spofChokePointsEliminated: spofEliminated,
      correlatedCollapsesResolved: collapseResolved,
      maxBlastRadiusBefore: baseline.weakness.maxTransitiveBlastRadius,
      maxBlastRadiusAfter: simulated.weakness.maxTransitiveBlastRadius,
      bundleSynergy: combo.length > 1 && (spofEliminated > 0 || collapseResolved > 0),
      modelledGainSuppressed,
      effortBand: maxEffort,
      verificationLevelAvailable: bestVerif,
      accountDeltas,
      summary: modelledGainSuppressed
        ? "Modelled improvement suppressed: underlying RFM is stale or low-confidence."
        : `Modelled outcome: ${liftedAccountCount} account(s) lifted, ${spofEliminated} SPOF choke point(s) eliminated, ${collapseResolved} correlated barrier collapse(s) resolved. Not a verified real-world change.`
    });
  }

  return results.sort((a, b) => {
    if (b.spofChokePointsEliminated !== a.spofChokePointsEliminated) {
      return b.spofChokePointsEliminated - a.spofChokePointsEliminated;
    }
    if (b.liftedAccountCount !== a.liftedAccountCount) {
      return b.liftedAccountCount - a.liftedAccountCount;
    }
    return a.simulationId.localeCompare(b.simulationId);
  });
}
