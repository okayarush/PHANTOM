import crypto from "node:crypto";
import type {
  ConnectorRunRecord,
  FindingRecord,
  PostureEventRecord,
  ScanRunRecord
} from "@phantom/domain";

export interface ComparableScanSnapshot {
  scanRun: ScanRunRecord;
  connectorRuns: ConnectorRunRecord[];
  findings: FindingRecord[];
}

export interface ScanDiffResult {
  comparable: boolean;
  nonComparableReason?: string;
  comparableConnectorIds: string[];
  newFindings: FindingRecord[];
  disappearedFindings: FindingRecord[];
  events: PostureEventRecord[];
}

const ABSENCE_WARNING = "Source absence does not prove erasure elsewhere.";

function findingIdentityKey(finding: FindingRecord): string {
  return `${finding.findingType}|${finding.accountId ?? ""}|${finding.title}`;
}

function deterministicPostureEventId(
  workspaceId: string,
  eventType: string,
  scanId: string,
  suffix: string
): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${workspaceId}|${eventType}|${scanId}|${suffix}`)
    .digest("hex")
    .slice(0, 24);
  return `pst_${hash}`;
}

function isConnectorComparableSuccess(run: ConnectorRunRecord | undefined): boolean {
  if (!run) return false;
  return run.status === "complete" || run.status === "no_observation";
}

/**
 * Diffs two scan snapshots to emit posture timeline events (§17.6, AT-040, AT-041).
 * A disappearance event is created ONLY after two comparable successful scans;
 * timeout, failed, blocked, or partial scans never create a disappearance event.
 */
export function diffComparableScans(
  previous: ComparableScanSnapshot,
  current: ComparableScanSnapshot,
  occurredAt: string = current.scanRun.completedAt ?? current.scanRun.requestedAt
): ScanDiffResult {
  const workspaceId = current.scanRun.workspaceId;

  const prevByKey = new Map<string, FindingRecord>();
  for (const f of previous.findings) {
    prevByKey.set(findingIdentityKey(f), f);
  }
  const currByKey = new Map<string, FindingRecord>();
  for (const f of current.findings) {
    currByKey.set(findingIdentityKey(f), f);
  }

  const newFindings: FindingRecord[] = [];
  for (const [key, f] of currByKey) {
    if (!prevByKey.has(key)) {
      newFindings.push(f);
    }
  }

  const events: PostureEventRecord[] = [];
  if (newFindings.length > 0) {
    events.push({
      id: deterministicPostureEventId(
        workspaceId,
        "finding_new",
        current.scanRun.id,
        newFindings.map((f) => f.id).sort().join(",")
      ),
      workspaceId,
      eventType: "finding_new",
      occurredAt,
      summary: `${newFindings.length} new finding(s) observed in scan ${current.scanRun.id}.`,
      findingIds: newFindings.map((f) => f.id).sort(),
      evidenceIds: Array.from(new Set(newFindings.flatMap((f) => f.evidenceIds))).sort(),
      modelVersions: newFindings[0]?.modelVersions ?? {}
    });
  }

  // Gate: Both scans must have succeeded in the same mode (AT-040, AT-041)
  if (previous.scanRun.status !== "succeeded" || current.scanRun.status !== "succeeded") {
    return {
      comparable: false,
      nonComparableReason: `Scans are not comparable (previous=${previous.scanRun.status}, current=${current.scanRun.status}); no disappearance event created.`,
      comparableConnectorIds: [],
      newFindings,
      disappearedFindings: [],
      events
    };
  }

  if (previous.scanRun.mode !== current.scanRun.mode) {
    return {
      comparable: false,
      nonComparableReason: `Scan modes differ (${previous.scanRun.mode} vs ${current.scanRun.mode}); no disappearance event created.`,
      comparableConnectorIds: [],
      newFindings,
      disappearedFindings: [],
      events
    };
  }

  const prevRunByConnector = new Map<string, ConnectorRunRecord>();
  for (const cr of previous.connectorRuns) {
    prevRunByConnector.set(cr.connectorId, cr);
  }

  const comparableConnectorIds: string[] = [];
  for (const cr of current.connectorRuns) {
    const prevCr = prevRunByConnector.get(cr.connectorId);
    if (isConnectorComparableSuccess(prevCr) && isConnectorComparableSuccess(cr)) {
      comparableConnectorIds.push(cr.connectorId);
    }
  }
  comparableConnectorIds.sort();

  if (comparableConnectorIds.length === 0) {
    return {
      comparable: false,
      nonComparableReason:
        "No overlapping connectors completed cleanly in both scans (timeout/failure/partial excluded); no disappearance event created.",
      comparableConnectorIds: [],
      newFindings,
      disappearedFindings: [],
      events
    };
  }

  const disappearedFindings: FindingRecord[] = [];
  for (const [key, f] of prevByKey) {
    if (!currByKey.has(key)) {
      disappearedFindings.push(f);
    }
  }

  if (disappearedFindings.length > 0) {
    events.push({
      id: deterministicPostureEventId(
        workspaceId,
        "finding_disappeared_after_comparable_scans",
        current.scanRun.id,
        disappearedFindings.map((f) => f.id).sort().join(",")
      ),
      workspaceId,
      eventType: "finding_disappeared_after_comparable_scans",
      occurredAt,
      summary: `${disappearedFindings.length} finding(s) absent between comparable successful scans (${previous.scanRun.id} -> ${current.scanRun.id}). ${ABSENCE_WARNING}`,
      findingIds: disappearedFindings.map((f) => f.id).sort(),
      evidenceIds: Array.from(new Set(disappearedFindings.flatMap((f) => f.evidenceIds))).sort(),
      modelVersions: disappearedFindings[0]?.modelVersions ?? {}
    });
  }

  return {
    comparable: true,
    comparableConnectorIds,
    newFindings,
    disappearedFindings,
    events
  };
}
