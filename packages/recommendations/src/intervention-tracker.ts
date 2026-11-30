import {
  newId,
  type DefenceActionRecord,
  type EffectivenessStatus,
  type InterventionOutcomeRecord,
  type PostureSnapshotRecord,
  type ResilienceClass
} from "@phantom/domain";
import { isDefenceStale } from "./defence-ledger.js";

export interface CreateInterventionOutcomeInput {
  workspaceId: string;
  defenceAction: DefenceActionRecord;
  baselineAssessmentId?: string;
  predictedDelta: Record<string, unknown>;
  nowIso?: string;
}

export interface EvaluateInterventionsInput {
  workspaceId: string;
  outcomes: InterventionOutcomeRecord[];
  defenceActions: DefenceActionRecord[];
  snapshots: PostureSnapshotRecord[];
  latestAssessmentId?: string;
  nowIso?: string;
}

const RESILIENCE_RANK: Record<ResilienceClass, number> = {
  R0: 0,
  R1: 1,
  R2: 2,
  R3: 3,
  R4: 4,
  UNMODELLABLE: 5
};

/**
 * Creates an initial InterventionOutcomeRecord when a user claims (V1) or verifies (V2/V3) a defence (J.5).
 */
export function createInterventionOutcome(
  input: CreateInterventionOutcomeInput
): InterventionOutcomeRecord {
  const nowIso = input.nowIso ?? new Date().toISOString();
  return {
    id: newId("intervention"),
    workspaceId: input.workspaceId,
    defenceActionId: input.defenceAction.id,
    actionTemplateId: input.defenceAction.actionTemplateId,
    baselineAssessmentId: input.baselineAssessmentId,
    latestAssessmentId: undefined,
    predictedDeltaJson: input.predictedDelta,
    measuredDeltaJson: {},
    verificationLevel: input.defenceAction.verificationLevel,
    effectivenessStatus: "pending_reassessment",
    durabilityChecksPassed: 0,
    createdAt: nowIso,
    lastEvaluatedAt: nowIso
  };
}

/**
 * Evaluates closed-loop intervention effectiveness by comparing baseline vs latest snapshots
 * and enforcing strict V1 (self-attested) vs V2/V3 (verified) honesty (J.5, N13/N14).
 */
export function evaluateInterventionOutcomes(
  input: EvaluateInterventionsInput
): InterventionOutcomeRecord[] {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const actionMap = new Map(input.defenceActions.map((a) => [a.id, a]));
  const sortedSnapshots = [...input.snapshots]
    .filter((s) => s.workspaceId === input.workspaceId)
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));

  const latestSnap = sortedSnapshots[0];
  const snapshotByAssessment = new Map(
    sortedSnapshots
      .filter((s) => s.assessmentId)
      .map((s) => [s.assessmentId!, s])
  );

  return input.outcomes.map((outcome) => {
    const action = actionMap.get(outcome.defenceActionId);
    if (!action) return outcome;

    if (action.status === "invalidated" || isDefenceStale(action, nowIso)) {
      return {
        ...outcome,
        verificationLevel: action.verificationLevel,
        latestAssessmentId: input.latestAssessmentId ?? outcome.latestAssessmentId,
        effectivenessStatus: "regressed_or_invalidated",
        measuredDeltaJson: {
          ...outcome.measuredDeltaJson,
          reason: action.status === "invalidated" ? "defence_invalidated" : "defence_stale_90d"
        },
        lastEvaluatedAt: nowIso
      };
    }

    if (!latestSnap) {
      return {
        ...outcome,
        verificationLevel: action.verificationLevel,
        effectivenessStatus: "pending_reassessment",
        lastEvaluatedAt: nowIso
      };
    }

    const baselineSnap = outcome.baselineAssessmentId
      ? snapshotByAssessment.get(outcome.baselineAssessmentId)
      : sortedSnapshots[sortedSnapshots.length - 1];

    if (!baselineSnap || baselineSnap.id === latestSnap.id) {
      return {
        ...outcome,
        verificationLevel: action.verificationLevel,
        effectivenessStatus: "pending_reassessment",
        lastEvaluatedAt: nowIso
      };
    }

    const resilienceImproved =
      latestSnap.weakestResilience !== "UNMODELLABLE" &&
      baselineSnap.weakestResilience !== "UNMODELLABLE" &&
      RESILIENCE_RANK[latestSnap.weakestResilience] >
        RESILIENCE_RANK[baselineSnap.weakestResilience];
    const blastReduced =
      latestSnap.maxTransitiveBlastRadius < baselineSnap.maxTransitiveBlastRadius ||
      latestSnap.spofHubCount < baselineSnap.spofHubCount;

    let status: EffectivenessStatus = "no_measurable_change";
    let durability = outcome.durabilityChecksPassed;

    if (action.verificationLevel === "V1") {
      status =
        resilienceImproved || blastReduced
          ? "effective_self_attested_only"
          : "no_measurable_change";
    } else if (action.verificationLevel === "V2" || action.verificationLevel === "V3") {
      if (resilienceImproved && blastReduced) {
        status = "effective_verified";
        durability += 1;
      } else if (resilienceImproved || blastReduced) {
        status = "partially_effective";
        durability += 1;
      } else {
        status = "no_measurable_change";
      }
    }

    return {
      ...outcome,
      latestAssessmentId: input.latestAssessmentId ?? latestSnap.assessmentId,
      verificationLevel: action.verificationLevel,
      effectivenessStatus: status,
      durabilityChecksPassed: durability,
      measuredDeltaJson: {
        baselineWeakestResilience: baselineSnap.weakestResilience,
        latestWeakestResilience: latestSnap.weakestResilience,
        blastRadiusDelta:
          latestSnap.maxTransitiveBlastRadius - baselineSnap.maxTransitiveBlastRadius,
        spofHubDelta: latestSnap.spofHubCount - baselineSnap.spofHubCount
      },
      lastEvaluatedAt: nowIso
    };
  });
}
