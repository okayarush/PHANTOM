import type {
  AnchorType,
  Connector,
  ConnectorContext,
  ConnectorObservation,
  ConnectorResult,
  ProvenanceClass
} from "@phantom/domain";
import { loadJsonFixture } from "../cassettes.js";
import { CONNECTOR_REGISTRY } from "../registry.js";
import { SafeFetchError, safeFetchJson } from "../ssrf.js";

interface ArchiveCdxCassette {
  connectorId: string;
  recordedAt: string;
  captures: Array<{
    domain: string;
    timestamp: string;
    observedAt: string;
    original: string;
    statusCode: string;
    mimeType: string;
    archiveSource: string;
  }>;
}

function waybackTimestampToIso(ts: string): string | undefined {
  if (!/^\d{14}$/.test(ts)) return undefined;
  return `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}T${ts.slice(8, 10)}:${ts.slice(10, 12)}:${ts.slice(12, 14)}.000Z`;
}

export class ArchiveCdxConnector implements Connector {
  public readonly id = "archive_cdx";
  public readonly version = CONNECTOR_REGISTRY.archive_cdx!.version;
  public readonly minIntervalSeconds = CONNECTOR_REGISTRY.archive_cdx!.minIntervalSeconds;
  public readonly supportedAnchorTypes: AnchorType[] = [
    ...CONNECTOR_REGISTRY.archive_cdx!.supportedAnchorTypes
  ];

  public async run(context: ConnectorContext): Promise<ConnectorResult> {
    const anchors = context.anchors.filter((a) =>
      this.supportedAnchorTypes.includes(a.type)
    );
    if (anchors.length === 0) {
      return {
        status: "no_observation",
        observations: [],
        resultCount: 0,
        safeErrorCode: "UNSUPPORTED_ANCHOR"
      };
    }

    const retrievedAt = new Date().toISOString();
    const provenanceClass: ProvenanceClass =
      context.mode === "synthetic" ? "SYNTHETIC" : "REAL";

    if (context.mode !== "live") {
      return this.runCached(anchors, retrievedAt, provenanceClass);
    }

    const observations: ConnectorObservation[] = [];
    const allowedHosts = CONNECTOR_REGISTRY.archive_cdx!.allowedHosts;

    try {
      for (const anchor of anchors) {
        const domain = anchor.value.trim().toLowerCase();
        const url = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(`${domain}/*`)}&output=json&limit=20&fl=timestamp,original,statuscode,mimetype`;
        const res = await safeFetchJson<string[][]>(url, { allowedHosts });
        const rows = Array.isArray(res.data) ? res.data : [];
        // First row in Wayback CDX JSON output is the header row
        const dataRows = rows.length > 1 ? rows.slice(1) : [];
        const sortedCaptures = [...dataRows].sort((a, b) => (a[0] ?? "").localeCompare(b[0] ?? ""));
        const earliestIso = sortedCaptures[0]?.[0] ? waybackTimestampToIso(sortedCaptures[0][0]) : undefined;
        const latestIso = sortedCaptures[sortedCaptures.length - 1]?.[0]
          ? waybackTimestampToIso(sortedCaptures[sortedCaptures.length - 1]![0]!)
          : undefined;
        const firstStatus = sortedCaptures[0]?.[2] ?? "";
        const lastStatus = sortedCaptures[sortedCaptures.length - 1]?.[2] ?? "";
        const statusTransition =
          firstStatus && lastStatus && firstStatus !== lastStatus
            ? `${firstStatus}->${lastStatus}`
            : undefined;

        for (const row of dataRows) {
          const [ts = "", original = "", statusCode = "", mimeType = ""] = row;
          if (!original) continue;
          const observedAt = waybackTimestampToIso(ts);
          observations.push({
            connectorId: this.id,
            sourceClass: "web_archive",
            sourceUri: original,
            observedAt,
            temporalPrecision: "window",
            retrievedAt,
            contentType: mimeType || "text/html",
            safeToFetchAgain: true,
            rawText: `Archived web capture sample for ${domain} at ${observedAt ?? ts} (HTTP ${statusCode || "unknown"}, ${mimeType || "unknown"}).`,
            metadata: {
              domain,
              archiveSource: "wayback_cdx",
              statusCode,
              earliestCaptureAt: earliestIso ?? null,
              latestCaptureAt: latestIso ?? null,
              statusTransition: statusTransition ?? null,
              coverageDisclaimer: "sample_only"
            },
            provenanceClass
          });
        }
      }

      return {
        status: observations.length > 0 ? "complete" : "no_observation",
        observations,
        resultCount: observations.length
      };
    } catch (err) {
      if (err instanceof SafeFetchError) {
        return {
          status: err.code === "RATE_LIMITED" || err.code === "POLICY_BLOCKED" ? "blocked" : "failed",
          observations,
          resultCount: observations.length,
          retryAfterSeconds: err.retryAfterSeconds,
          safeErrorCode: err.code
        };
      }
      return {
        status: "failed",
        observations,
        resultCount: observations.length,
        safeErrorCode: "INTERNAL_ERROR"
      };
    }
  }

  private runCached(
    anchors: ConnectorContext["anchors"],
    retrievedAt: string,
    provenanceClass: ProvenanceClass
  ): ConnectorResult {
    const cassette = loadJsonFixture<ArchiveCdxCassette>(
      "connector-cassettes",
      "archive_cdx.json"
    );
    const observations: ConnectorObservation[] = [];

    for (const anchor of anchors) {
      const domain = anchor.value.trim().toLowerCase();
      for (const cap of cassette.captures) {
        if (cap.domain.toLowerCase() === domain) {
          observations.push({
            connectorId: this.id,
            sourceClass: "web_archive",
            sourceUri: cap.original,
            observedAt: cap.observedAt,
            temporalPrecision: "window",
            retrievedAt,
            contentType: cap.mimeType,
            safeToFetchAgain: true,
            rawText: `Archived web capture sample for ${domain} at ${cap.observedAt} (HTTP ${cap.statusCode}, ${cap.mimeType}).`,
            metadata: {
              domain,
              archiveSource: cap.archiveSource,
              statusCode: cap.statusCode,
              coverageDisclaimer: "sample_only"
            },
            provenanceClass
          });
        }
      }
    }

    return {
      status: observations.length > 0 ? "complete" : "no_observation",
      observations,
      resultCount: observations.length
    };
  }
}
