import type {
  DefenceActionRecord,
  PostureEventRecord,
  ScanRunRecord,
  VerificationLevel
} from "@phantom/domain";
import { isDefenceStale } from "./defence-ledger.js";

export interface StaleDefenceAlert {
  actionId: string;
  actionTemplateId: string;
  verificationLevel: VerificationLevel;
  staleAfterAt: string;
  status: "reconfirm";
  message: string;
}

export interface ExposureDeltaSummary {
  totalScans: number;
  succeededScans: number;
  nonComparableScans: number;
  newFindingsCount: number;
  changedFindingsCount: number;
  disappearedAfterComparableScansCount: number;
  netComparableExposureDelta: number;
  absenceCaveat: string;
}

export interface VerifiedFractionTrend {
  totalActions: number;
  v0RecommendedCount: number;
  v1SelfAttestedCount: number;
  v2EvidenceSupportedCount: number;
  v3IndependentlyVerifiedCount: number;
  attestedOrVerifiedFraction: number;
  independentlyVerifiedFraction: number;
  upgradeEventCount: number;
}

export interface ResilienceLoweringChange {
  source: "posture_event" | "defence_action";
  id: string;
  eventType: string;
  occurredAt: string;
  summary: string;
}

export interface PostureEvolutionReport {
  computedAt: string;
  exposureDeltas: ExposureDeltaSummary;
  verifiedFractionTrend: VerifiedFractionTrend;
  staleDefenceAlerts: StaleDefenceAlert[];
  resilienceLoweringChanges: ResilienceLoweringChange[];
}

const ABSENCE_CAVEAT =
  "Disappearance after comparable scans reflects checked sources only and does not prove erasure elsewhere.";

/**
 * Computes historical posture evolution across exposure deltas, defence verification fraction,
 * 90-day stale-defence reconfirm alerts, and resilience-lowering changes (§17.5, §17.6).
 */
export function computePostureEvolution(
  events: readonly PostureEventRecord[],
  scans: readonly ScanRunRecord[],
  actions: readonly DefenceActionRecord[],
  nowIso: string = new Date().toISOString()
): PostureEvolutionReport {
  const sortedEvents = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  let newFindingsCount = 0;
  let changedFindingsCount = 0;
  let disappearedAfterComparableScansCount = 0;
  let upgradeEventCount = 0;
  const resilienceLoweringChanges: ResilienceLoweringChange[] = [];

  for (const ev of sortedEvents) {
    switch (ev.eventType) {
      case "finding_new":
        newFindingsCount += Math.max(1, ev.findingIds.length);
        resilienceLoweringChanges.push({
          source: "posture_event",
          id: ev.id,
          eventType: ev.eventType,
          occurredAt: ev.occurredAt,
          summary: ev.summary
        });
        break;
      case "finding_changed":
        changedFindingsCount += Math.max(1, ev.findingIds.length);
        resilienceLoweringChanges.push({
          source: "posture_event",
          id: ev.id,
          eventType: ev.eventType,
          occurredAt: ev.occurredAt,
          summary: ev.summary
        });
        break;
      case "finding_disappeared_after_comparable_scans":
        disappearedAfterComparableScansCount += Math.max(1, ev.findingIds.length);
        break;
      case "defence_verification_upgraded":
        upgradeEventCount++;
        break;
      case "defence_stale":
      case "rfm_model_updated":
      case "assumption_profile_changed":
        resilienceLoweringChanges.push({
          source: "posture_event",
          id: ev.id,
          eventType: ev.eventType,
          occurredAt: ev.occurredAt,
          summary: ev.summary
        });
        break;
      default:
        break;
    }
  }

  const succeededScans = scans.filter((s) => s.status === "succeeded").length;
  const nonComparableScans = scans.filter(
    (s) => s.status === "failed" || s.status === "partial" || s.status === "cancelled"
  ).length;

  let v0RecommendedCount = 0;
  let v1SelfAttestedCount = 0;
  let v2EvidenceSupportedCount = 0;
  let v3IndependentlyVerifiedCount = 0;
  const staleDefenceAlerts: StaleDefenceAlert[] = [];

  for (const action of actions) {
    if (action.verificationLevel === "V0") v0RecommendedCount++;
    else if (action.verificationLevel === "V1") v1SelfAttestedCount++;
    else if (action.verificationLevel === "V2") v2EvidenceSupportedCount++;
    else if (action.verificationLevel === "V3") v3IndependentlyVerifiedCount++;

    if (action.status === "invalidated") {
      resilienceLoweringChanges.push({
        source: "defence_action",
        id: action.id,
        eventType: "defence_invalidated",
        occurredAt: action.updatedAt,
        summary: `Defence action ${action.actionTemplateId} was invalidated.`
      });
    }

    if (isDefenceStale(action, nowIso) && action.staleAfterAt) {
      staleDefenceAlerts.push({
        actionId: action.id,
        actionTemplateId: action.actionTemplateId,
        verificationLevel: action.verificationLevel,
        staleAfterAt: action.staleAfterAt,
        status: "reconfirm",
        message: `Defence action ${action.actionTemplateId} (${action.verificationLevel}) passed its review date (${action.staleAfterAt}); reconfirmation recommended.`
      });
    }
  }

  const totalActions = actions.length;
  const attestedOrVerified = v1SelfAttestedCount + v2EvidenceSupportedCount + v3IndependentlyVerifiedCount;
  const attestedOrVerifiedFraction =
    totalActions === 0 ? 0 : Number((attestedOrVerified / totalActions).toFixed(4));
  const independentlyVerifiedFraction =
    totalActions === 0 ? 0 : Number((v3IndependentlyVerifiedCount / totalActions).toFixed(4));

  return {
    computedAt: nowIso,
    exposureDeltas: {
      totalScans: scans.length,
      succeededScans,
      nonComparableScans,
      newFindingsCount,
      changedFindingsCount,
      disappearedAfterComparableScansCount,
      netComparableExposureDelta: newFindingsCount - disappearedAfterComparableScansCount,
      absenceCaveat: ABSENCE_CAVEAT
    },
    verifiedFractionTrend: {
      totalActions,
      v0RecommendedCount,
      v1SelfAttestedCount,
      v2EvidenceSupportedCount,
      v3IndependentlyVerifiedCount,
      attestedOrVerifiedFraction,
      independentlyVerifiedFraction,
      upgradeEventCount
    },
    staleDefenceAlerts,
    resilienceLoweringChanges
  };
}
