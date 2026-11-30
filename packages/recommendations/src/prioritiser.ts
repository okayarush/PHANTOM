import type { ControlTemplate } from "@phantom/controls";
import type {
  AccountDeclarationRecord,
  EffortBand,
  VerificationLevel
} from "@phantom/domain";
import type { PredictiveCounterfactualResult } from "./predictive-counterfactuals.js";
import type { PostureDriftReport } from "./posture-drift.js";
import type { StaleDefenceAlert } from "./posture-evolution.js";

export type PreventiveStage =
  | "immediate_high_leverage"
  | "structural_decoupling"
  | "hygiene_and_reconfirmation";

export interface PreventivePriorityDimensions {
  eliminatesSpofOrCorrelatedCollapse: boolean;
  criticalResilienceLiftCount: number;
  transitiveBlastRadiusReduction: number;
  activeDriftSignalsAddressed: number;
  verificationLevelAvailable: VerificationLevel;
  effortBand: EffortBand;
  userInconvenience: ControlTemplate["user_inconvenience"];
}

export interface PrioritisedPreventiveAction {
  rank: number;
  stage: PreventiveStage;
  controlKeys: string[];
  isBundle: boolean;
  title: string;
  dimensions: PreventivePriorityDimensions;
  whyRankedHere: string;
  modelledCounterfactual?: PredictiveCounterfactualResult;
}

export interface PreventiveActionPlan {
  workspaceId: string;
  generatedAt: string;
  immediateHighLeverage: PrioritisedPreventiveAction[];
  structuralDecoupling: PrioritisedPreventiveAction[];
  hygieneAndReconfirmation: PrioritisedPreventiveAction[];
  methodologyNote: string;
}

export interface PrioritisePreventiveActionsInput {
  workspaceId: string;
  accounts: AccountDeclarationRecord[];
  controls: ControlTemplate[];
  counterfactuals: PredictiveCounterfactualResult[];
  driftReport?: PostureDriftReport;
  staleDefenceAlerts?: StaleDefenceAlert[];
  nowIso?: string;
}

const EFFORT_RANK: Record<EffortBand, number> = { low: 0, medium: 1, high: 2 };
const INCONVENIENCE_RANK: Record<ControlTemplate["user_inconvenience"], number> = {
  low: 0,
  medium: 1,
  high: 2
};
const VERIFICATION_RANK: Record<VerificationLevel, number> = { V0: 0, V1: 1, V2: 2, V3: 3 };

const CRITICAL_CLASSES = new Set(["primary_email_hub", "payments", "telecom_number"]);

/**
 * Risk-Adjusted Preventive Action Prioritisation Engine (J.4).
 * Ranks controls and bundles across transparent lexicographic dimensions (no 0-100 score, N9).
 */
export function prioritisePreventiveActions(
  input: PrioritisePreventiveActionsInput
): PreventiveActionPlan {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const criticalAccountIds = new Set(
    input.accounts
      .filter((a) => CRITICAL_CLASSES.has(a.criticalityClass))
      .map((a) => a.id)
  );
  const controlMap = new Map(input.controls.map((c) => [c.control_key, c]));
  const driftCount = input.driftReport?.driftSignals.length ?? 0;

  const candidates: PrioritisedPreventiveAction[] = [];

  for (const cf of input.counterfactuals) {
    const eliminatesSpofOrCollapse =
      cf.spofChokePointsEliminated > 0 || cf.correlatedCollapsesResolved > 0;
    const criticalLiftCount = cf.accountDeltas.filter(
      (d) => d.improved && criticalAccountIds.has(d.accountId)
    ).length;
    const blastReduction = Math.max(0, cf.maxBlastRadiusBefore - cf.maxBlastRadiusAfter);

    const primaryCtrl = controlMap.get(cf.controlKeys[0] ?? "");
    const userInconvenience = primaryCtrl?.user_inconvenience ?? "medium";
    const activeDriftSignalsAddressed =
      driftCount > 0 && (eliminatesSpofOrCollapse || cf.liftedAccountCount > 0) ? 1 : 0;

    const stage: PreventiveStage =
      eliminatesSpofOrCollapse && cf.isBundle
        ? "structural_decoupling"
        : criticalLiftCount > 0 || eliminatesSpofOrCollapse || cf.effortBand === "low"
          ? "immediate_high_leverage"
          : "structural_decoupling";

    candidates.push({
      rank: 0,
      stage,
      controlKeys: cf.controlKeys,
      isBundle: cf.isBundle,
      title: cf.title,
      dimensions: {
        eliminatesSpofOrCorrelatedCollapse: eliminatesSpofOrCollapse,
        criticalResilienceLiftCount: criticalLiftCount,
        transitiveBlastRadiusReduction: blastReduction,
        activeDriftSignalsAddressed,
        verificationLevelAvailable: cf.verificationLevelAvailable,
        effortBand: cf.effortBand,
        userInconvenience
      },
      whyRankedHere: `SPOF/collapse resolved: ${eliminatesSpofOrCollapse}; critical accounts lifted: ${criticalLiftCount}; blast reduction: ${blastReduction}; verification: ${cf.verificationLevelAvailable}; effort: ${cf.effortBand}.`,
      modelledCounterfactual: cf
    });
  }

  // Add stale defence reconfirmation items into hygiene_and_reconfirmation
  for (const alert of input.staleDefenceAlerts ?? []) {
    const ctrl = controlMap.get(alert.actionTemplateId);
    candidates.push({
      rank: 0,
      stage: "hygiene_and_reconfirmation",
      controlKeys: [alert.actionTemplateId],
      isBundle: false,
      title: `Reconfirm: ${ctrl?.title ?? alert.actionTemplateId}`,
      dimensions: {
        eliminatesSpofOrCorrelatedCollapse: false,
        criticalResilienceLiftCount: 0,
        transitiveBlastRadiusReduction: 0,
        activeDriftSignalsAddressed: 1,
        verificationLevelAvailable: ctrl?.verification_level_available ?? alert.verificationLevel,
        effortBand: ctrl?.effort_band ?? "low",
        userInconvenience: ctrl?.user_inconvenience ?? "low"
      },
      whyRankedHere: alert.message
    });
  }

  // Deterministic lexicographic sort across inspectable dimensions
  candidates.sort((a, b) => {
    if (
      a.dimensions.eliminatesSpofOrCorrelatedCollapse !==
      b.dimensions.eliminatesSpofOrCorrelatedCollapse
    ) {
      return a.dimensions.eliminatesSpofOrCorrelatedCollapse ? -1 : 1;
    }
    if (b.dimensions.criticalResilienceLiftCount !== a.dimensions.criticalResilienceLiftCount) {
      return b.dimensions.criticalResilienceLiftCount - a.dimensions.criticalResilienceLiftCount;
    }
    if (
      b.dimensions.transitiveBlastRadiusReduction !== a.dimensions.transitiveBlastRadiusReduction
    ) {
      return (
        b.dimensions.transitiveBlastRadiusReduction - a.dimensions.transitiveBlastRadiusReduction
      );
    }
    if (b.dimensions.activeDriftSignalsAddressed !== a.dimensions.activeDriftSignalsAddressed) {
      return b.dimensions.activeDriftSignalsAddressed - a.dimensions.activeDriftSignalsAddressed;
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
    if (
      INCONVENIENCE_RANK[a.dimensions.userInconvenience] !==
      INCONVENIENCE_RANK[b.dimensions.userInconvenience]
    ) {
      return (
        INCONVENIENCE_RANK[a.dimensions.userInconvenience] -
        INCONVENIENCE_RANK[b.dimensions.userInconvenience]
      );
    }
    return a.controlKeys.join("+").localeCompare(b.controlKeys.join("+"));
  });

  candidates.forEach((c, idx) => {
    c.rank = idx + 1;
  });

  return {
    workspaceId: input.workspaceId,
    generatedAt: nowIso,
    immediateHighLeverage: candidates.filter((c) => c.stage === "immediate_high_leverage"),
    structuralDecoupling: candidates.filter((c) => c.stage === "structural_decoupling"),
    hygieneAndReconfirmation: candidates.filter((c) => c.stage === "hygiene_and_reconfirmation"),
    methodologyNote:
      "Deterministic lexicographic prioritisation across structural leverage, critical account lift, blast-radius reduction, drift signals, verification level, and effort (no 0-100 score)."
  };
}
