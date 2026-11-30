import crypto from "node:crypto";
import type {
  AdvisoryIntelligenceRecord,
  DefenceActionRecord,
  DriftSignalKind,
  ExposureLifecycleRecord,
  PostureSnapshotRecord,
  PostureTrajectory,
  ResilienceClass,
  SeverityLevel
} from "@phantom/domain";
import { isDefenceStale } from "./defence-ledger.js";

export interface DriftSignal {
  signalId: string;
  kind: DriftSignalKind;
  severity: SeverityLevel;
  summary: string;
  evidenceIds: string[];
  affectedIds: string[];
}

export interface PostureDriftReport {
  workspaceId: string;
  computedAt: string;
  trajectory: PostureTrajectory;
  snapshotCount: number;
  driftSignals: DriftSignal[];
  summary: string;
}

export interface DetectPostureDriftInput {
  workspaceId: string;
  snapshots: PostureSnapshotRecord[];
  lifecycleRecords: ExposureLifecycleRecord[];
  defenceActions: DefenceActionRecord[];
  advisories?: AdvisoryIntelligenceRecord[];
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

function driftId(workspaceId: string, kind: DriftSignalKind, suffix: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${workspaceId}|${kind}|${suffix}`)
    .digest("hex")
    .slice(0, 16);
  return `drf_${hash}`;
}

/**
 * Deterministic Posture Deterioration & Drift Detection Engine (J.3).
 * Compares the latest PostureSnapshotRecord against prior comparable snapshots,
 * lifecycle reappearances, defence staleness, and advisory updates.
 */
export function detectPostureDrift(input: DetectPostureDriftInput): PostureDriftReport {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const sorted = [...input.snapshots]
    .filter((s) => s.workspaceId === input.workspaceId)
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));

  if (sorted.length < 2) {
    return {
      workspaceId: input.workspaceId,
      computedAt: nowIso,
      trajectory: "insufficient_history",
      snapshotCount: sorted.length,
      driftSignals: [],
      summary: "At least two posture snapshots are required to evaluate longitudinal posture drift."
    };
  }

  const latest = sorted[0]!;
  const previous = sorted[1]!;
  const driftSignals: DriftSignal[] = [];

  // 1. resilience_regression
  const regressedAccounts: string[] = [];
  for (const [accId, currRes] of Object.entries(latest.accountResilienceJson)) {
    const prevRes = previous.accountResilienceJson[accId];
    if (
      prevRes &&
      currRes !== "UNMODELLABLE" &&
      prevRes !== "UNMODELLABLE" &&
      RESILIENCE_RANK[currRes] < RESILIENCE_RANK[prevRes]
    ) {
      regressedAccounts.push(accId);
    }
  }
  if (
    regressedAccounts.length > 0 ||
    (latest.weakestResilience !== "UNMODELLABLE" &&
      previous.weakestResilience !== "UNMODELLABLE" &&
      RESILIENCE_RANK[latest.weakestResilience] < RESILIENCE_RANK[previous.weakestResilience])
  ) {
    driftSignals.push({
      signalId: driftId(input.workspaceId, "resilience_regression", latest.id),
      kind: "resilience_regression",
      severity: "High",
      summary: `Modelled resilience regressed on ${Math.max(1, regressedAccounts.length)} account(s) (${previous.weakestResilience} -> ${latest.weakestResilience}).`,
      evidenceIds: [],
      affectedIds: regressedAccounts
    });
  }

  // 2. exposure_velocity_spike
  const reappeared = input.lifecycleRecords.filter((l) => l.lifecycleState === "reappeared");
  if (
    latest.activeExposureCount > previous.activeExposureCount + 1 ||
    reappeared.length > previous.reappearedExposureCount
  ) {
    driftSignals.push({
      signalId: driftId(input.workspaceId, "exposure_velocity_spike", latest.id),
      kind: "exposure_velocity_spike",
      severity: reappeared.length > 0 ? "High" : "Medium",
      summary: `Exposure count increased (${previous.activeExposureCount} -> ${latest.activeExposureCount}) with ${reappeared.length} reappeared exposure(s) across comparable scans.`,
      evidenceIds: Array.from(new Set(reappeared.flatMap((r) => r.evidenceIds))).sort(),
      affectedIds: reappeared.map((r) => r.id)
    });
  }

  // 3. choke_point_concentration_increase
  if (
    latest.spofHubCount > previous.spofHubCount ||
    latest.maxTransitiveBlastRadius > previous.maxTransitiveBlastRadius
  ) {
    driftSignals.push({
      signalId: driftId(input.workspaceId, "choke_point_concentration_increase", latest.id),
      kind: "choke_point_concentration_increase",
      severity: "Medium",
      summary: `Hub concentration increased (SPOF hubs: ${previous.spofHubCount} -> ${latest.spofHubCount}; max transitive blast radius: ${previous.maxTransitiveBlastRadius} -> ${latest.maxTransitiveBlastRadius}).`,
      evidenceIds: [],
      affectedIds: [latest.id]
    });
  }

  // 4. defence_verification_decay
  const staleDefences = input.defenceActions.filter(
    (d) => d.workspaceId === input.workspaceId && isDefenceStale(d, nowIso)
  );
  const invalidatedDefences = input.defenceActions.filter(
    (d) => d.workspaceId === input.workspaceId && d.status === "invalidated"
  );
  if (
    staleDefences.length > 0 ||
    invalidatedDefences.length > 0 ||
    latest.verifiedDefenceFraction < previous.verifiedDefenceFraction
  ) {
    driftSignals.push({
      signalId: driftId(input.workspaceId, "defence_verification_decay", latest.id),
      kind: "defence_verification_decay",
      severity: invalidatedDefences.length > 0 ? "High" : "Medium",
      summary: `${staleDefences.length} defence(s) require 90-day reconfirmation and ${invalidatedDefences.length} were invalidated (verified fraction: ${previous.verifiedDefenceFraction} -> ${latest.verifiedDefenceFraction}).`,
      evidenceIds: Array.from(
        new Set([...staleDefences, ...invalidatedDefences].flatMap((d) => d.evidenceIds))
      ).sort(),
      affectedIds: [...staleDefences, ...invalidatedDefences].map((d) => d.id)
    });
  }

  // 5. advisory_or_model_downgrade
  const currentAdvisories = (input.advisories ?? []).filter(
    (a) => a.freshnessStatus === "current"
  );
  if (
    latest.activeScenarioCount > previous.activeScenarioCount &&
    currentAdvisories.length > 0
  ) {
    driftSignals.push({
      signalId: driftId(input.workspaceId, "advisory_or_model_downgrade", latest.id),
      kind: "advisory_or_model_downgrade",
      severity: "Medium",
      summary: `Active India threat scenarios increased (${previous.activeScenarioCount} -> ${latest.activeScenarioCount}) alongside ${currentAdvisories.length} current official advisory/advisories.`,
      evidenceIds: [],
      affectedIds: currentAdvisories.map((a) => a.advisoryId)
    });
  }

  // 6. unmitigated_critical_persistence
  const weakLatest = Object.entries(latest.accountResilienceJson)
    .filter(([, r]) => r === "R0" || r === "R1" || r === "R2")
    .map(([id]) => id);
  const weakPrev = new Set(
    Object.entries(previous.accountResilienceJson)
      .filter(([, r]) => r === "R0" || r === "R1" || r === "R2")
      .map(([id]) => id)
  );
  const persistentWeak = weakLatest.filter((id) => weakPrev.has(id));
  if (persistentWeak.length > 0 && latest.verifiedDefenceFraction === 0) {
    driftSignals.push({
      signalId: driftId(input.workspaceId, "unmitigated_critical_persistence", latest.id),
      kind: "unmitigated_critical_persistence",
      severity: "High",
      summary: `${persistentWeak.length} account(s) remained at R0–R2 across consecutive assessments without verified defensive controls.`,
      evidenceIds: [],
      affectedIds: persistentWeak
    });
  }

  // Determine ordinal PostureTrajectory
  const highCount = driftSignals.filter((s) => s.severity === "High" || s.severity === "Critical").length;
  let trajectory: PostureTrajectory = "stable";

  if (highCount > 0 || driftSignals.length >= 2) {
    trajectory = "deteriorating";
  } else if (driftSignals.length === 1) {
    trajectory = "watch";
  } else if (
    (latest.weakestResilience !== "UNMODELLABLE" &&
      previous.weakestResilience !== "UNMODELLABLE" &&
      RESILIENCE_RANK[latest.weakestResilience] > RESILIENCE_RANK[previous.weakestResilience]) ||
    latest.verifiedDefenceFraction > previous.verifiedDefenceFraction
  ) {
    trajectory = "improving";
  }

  return {
    workspaceId: input.workspaceId,
    computedAt: nowIso,
    trajectory,
    snapshotCount: sorted.length,
    driftSignals,
    summary:
      driftSignals.length === 0
        ? `Posture trajectory is '${trajectory}' across ${sorted.length} comparable snapshot(s).`
        : `Posture trajectory is '${trajectory}' with ${driftSignals.length} active drift signal(s).`
  };
}
