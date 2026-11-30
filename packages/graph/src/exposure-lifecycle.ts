import crypto from "node:crypto";
import type {
  ClaimRecord,
  EvidenceItemRecord,
  ExposureLifecycleRecord,
  ExposureLifecycleState,
  ProvenanceClass,
  ScanRunRecord
} from "@phantom/domain";

export interface ReconcileExposureLifecycleInput {
  workspaceId: string;
  existingRecords: ExposureLifecycleRecord[];
  currentClaims: ClaimRecord[];
  evidenceItems: EvidenceItemRecord[];
  latestScan?: ScanRunRecord;
  nowIso: string;
}

export interface HistoricalExposureSummary {
  totalTrackedExposures: number;
  activeCount: number;
  dormantCount: number;
  disappearedCheckedCount: number;
  reappearedCount: number;
  longestPersistingDays: number;
  archiveToLiveContinuityCount: number;
  absenceCaveat: string;
  records: ExposureLifecycleRecord[];
}

const ABSENCE_CAVEAT =
  "Disappearance after comparable scans reflects checked sources only and does not prove erasure elsewhere.";

function lifecycleId(workspaceId: string, fingerprint: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${workspaceId}|${fingerprint}`)
    .digest("hex")
    .slice(0, 20);
  return `lfc_${hash}`;
}

function claimFingerprint(claim: ClaimRecord): string {
  return `${claim.claimType.trim().toLowerCase()}::${claim.normalisedValueRef.trim().toLowerCase()}`;
}

function taintProvenance(list: ProvenanceClass[]): ProvenanceClass {
  if (list.includes("SYNTHETIC")) return "SYNTHETIC";
  if (list.includes("PLANTED")) return "PLANTED";
  return "REAL";
}

function isHistoricalOnlySource(sourceClass: string): boolean {
  const lower = sourceClass.toLowerCase();
  return lower.includes("archive") || lower.includes("breach");
}

/**
 * Reconciles current claims against persisted ExposureLifecycleRecords (I.2):
 * tracks active, dormant, disappeared_checked, and reappeared states across scans.
 */
export function reconcileExposureLifecycle(
  input: ReconcileExposureLifecycleInput
): HistoricalExposureSummary {
  const evidenceMap = new Map<string, EvidenceItemRecord>();
  for (const ev of input.evidenceItems) {
    if (ev.workspaceId === input.workspaceId) {
      evidenceMap.set(ev.id, ev);
    }
  }

  const existingByFp = new Map<string, ExposureLifecycleRecord>();
  for (const rec of input.existingRecords) {
    if (rec.workspaceId === input.workspaceId) {
      existingByFp.set(rec.claimFingerprint, rec);
    }
  }

  const currentByFp = new Map<
    string,
    {
      claim: ClaimRecord;
      evidenceIds: Set<string>;
      sourceClasses: Set<string>;
      provenances: ProvenanceClass[];
      observedDates: string[];
    }
  >();

  for (const claim of input.currentClaims) {
    if (claim.workspaceId !== input.workspaceId || claim.evidenceIds.length === 0) continue;
    const fp = claimFingerprint(claim);
    const existingGroup = currentByFp.get(fp);
    const sourceClasses = claim.evidenceIds
      .map((id) => evidenceMap.get(id)?.sourceClass)
      .filter((s): s is string => Boolean(s));
    const observedDates = claim.evidenceIds
      .map((id) => evidenceMap.get(id)?.observedAt ?? evidenceMap.get(id)?.retrievedAt)
      .filter((d): d is string => Boolean(d));

    if (!existingGroup) {
      currentByFp.set(fp, {
        claim,
        evidenceIds: new Set(claim.evidenceIds),
        sourceClasses: new Set(sourceClasses),
        provenances: [claim.provenanceClass],
        observedDates
      });
    } else {
      for (const eid of claim.evidenceIds) existingGroup.evidenceIds.add(eid);
      for (const sc of sourceClasses) existingGroup.sourceClasses.add(sc);
      existingGroup.provenances.push(claim.provenanceClass);
      existingGroup.observedDates.push(...observedDates);
    }
  }

  const updatedMap = new Map<string, ExposureLifecycleRecord>();

  // 1. Update or create records for currently observed fingerprints
  for (const [fp, group] of currentByFp.entries()) {
    const prev = existingByFp.get(fp);
    const sortedDates = [...group.observedDates].sort();
    const earliestObserved = sortedDates[0] ?? input.nowIso;
    const latestObserved = sortedDates[sortedDates.length - 1] ?? input.nowIso;
    const sourceList = Array.from(group.sourceClasses).sort();
    const allHistoricalOnly =
      sourceList.length > 0 && sourceList.every((sc) => isHistoricalOnlySource(sc));

    let nextState: ExposureLifecycleState = allHistoricalOnly ? "dormant" : "active";
    let reappearanceCount = prev?.reappearanceCount ?? 0;
    let observationCount = prev ? prev.observationCount + 1 : 1;

    if (prev) {
      if (prev.lifecycleState === "disappeared_checked") {
        nextState = "reappeared";
        reappearanceCount += 1;
      } else if (prev.lastScanId === input.latestScan?.id && input.latestScan?.id) {
        // Same scan id: idempotent count
        observationCount = prev.observationCount;
      }
    }

    updatedMap.set(fp, {
      id: prev?.id ?? lifecycleId(input.workspaceId, fp),
      workspaceId: input.workspaceId,
      claimFingerprint: fp,
      claimType: group.claim.claimType,
      normalisedValueRef: group.claim.normalisedValueRef,
      lifecycleState: nextState,
      firstObservedAt:
        prev && prev.firstObservedAt < earliestObserved ? prev.firstObservedAt : earliestObserved,
      lastObservedAt:
        prev && prev.lastObservedAt > latestObserved ? prev.lastObservedAt : latestObserved,
      firstScanId: prev?.firstScanId ?? input.latestScan?.id,
      lastScanId: input.latestScan?.id ?? prev?.lastScanId,
      observationCount,
      reappearanceCount,
      distinctSourceClasses: Array.from(
        new Set([...(prev?.distinctSourceClasses ?? []), ...sourceList])
      ).sort(),
      evidenceIds: Array.from(
        new Set([...(prev?.evidenceIds ?? []), ...group.evidenceIds])
      ).sort(),
      provenanceClass: taintProvenance([
        ...(prev ? [prev.provenanceClass] : []),
        ...group.provenances
      ]),
      updatedAt: input.nowIso
    });
  }

  // 2. Mark previously active/reappeared records absent in comparable succeeded scan as disappeared_checked
  const scanIsComparable = input.latestScan?.status === "succeeded";
  for (const [fp, prev] of existingByFp.entries()) {
    if (updatedMap.has(fp)) continue;
    if (
      scanIsComparable &&
      (prev.lifecycleState === "active" || prev.lifecycleState === "reappeared")
    ) {
      updatedMap.set(fp, {
        ...prev,
        lifecycleState: "disappeared_checked",
        lastScanId: input.latestScan?.id ?? prev.lastScanId,
        updatedAt: input.nowIso
      });
    } else {
      updatedMap.set(fp, prev);
    }
  }

  const records = Array.from(updatedMap.values()).sort((a, b) =>
    b.lastObservedAt.localeCompare(a.lastObservedAt)
  );

  const nowMs = Date.parse(input.nowIso);
  let longestPersistingDays = 0;
  let archiveToLiveContinuityCount = 0;

  for (const rec of records) {
    const firstMs = Date.parse(rec.firstObservedAt);
    if (Number.isFinite(nowMs) && Number.isFinite(firstMs) && nowMs >= firstMs) {
      const days = Math.floor((nowMs - firstMs) / (24 * 60 * 60 * 1000));
      if (days > longestPersistingDays) longestPersistingDays = days;
    }
    const hasArchive = rec.distinctSourceClasses.some((s) => s.toLowerCase().includes("archive"));
    const hasLive = rec.distinctSourceClasses.some((s) => !isHistoricalOnlySource(s));
    if (hasArchive && hasLive) {
      archiveToLiveContinuityCount += 1;
    }
  }

  return {
    totalTrackedExposures: records.length,
    activeCount: records.filter((r) => r.lifecycleState === "active").length,
    dormantCount: records.filter((r) => r.lifecycleState === "dormant").length,
    disappearedCheckedCount: records.filter((r) => r.lifecycleState === "disappeared_checked")
      .length,
    reappearedCount: records.filter((r) => r.lifecycleState === "reappeared").length,
    longestPersistingDays,
    archiveToLiveContinuityCount,
    absenceCaveat: ABSENCE_CAVEAT,
    records
  };
}
