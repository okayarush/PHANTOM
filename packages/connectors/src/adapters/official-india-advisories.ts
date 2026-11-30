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

interface OfficialIndiaAdvisoryEntry {
  agency: string;
  advisoryId: string;
  title: string;
  sourceUri: string;
  publishedAt: string;
  threatFamily: string;
  summary: string;
}

interface OfficialIndiaAdvisoriesCassette {
  connectorId: string;
  recordedAt: string;
  advisories: OfficialIndiaAdvisoryEntry[];
}

export class OfficialIndiaAdvisoriesConnector implements Connector {
  public readonly id = "official_india_advisories";
  public readonly version = CONNECTOR_REGISTRY.official_india_advisories!.version;
  public readonly minIntervalSeconds =
    CONNECTOR_REGISTRY.official_india_advisories!.minIntervalSeconds;
  public readonly supportedAnchorTypes: AnchorType[] = [
    ...CONNECTOR_REGISTRY.official_india_advisories!.supportedAnchorTypes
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

    // Official advisory freshness metadata never performs person search.
    // In live mode, optionally checks allowlisted advisory feed URL if configured; otherwise returns cached freshness metadata.
    if (context.mode === "live" && process.env["INDIA_ADVISORIES_FEED_URL"]) {
      const feedUrl = process.env["INDIA_ADVISORIES_FEED_URL"];
      const allowedHosts =
        CONNECTOR_REGISTRY.official_india_advisories!.allowedHosts;
      try {
        const res = await safeFetchJson<{
          advisories?: OfficialIndiaAdvisoryEntry[];
        }>(feedUrl, { allowedHosts });
        const entries = Array.isArray(res.data?.advisories)
          ? res.data.advisories
          : [];
        const observations = entries.map((adv) =>
          this.toObservation(adv, retrievedAt, provenanceClass)
        );
        return {
          status: observations.length > 0 ? "complete" : "no_observation",
          observations,
          resultCount: observations.length
        };
      } catch (err) {
        if (err instanceof SafeFetchError) {
          return {
            status:
              err.code === "RATE_LIMITED" || err.code === "POLICY_BLOCKED"
                ? "blocked"
                : "failed",
            observations: [],
            resultCount: 0,
            retryAfterSeconds: err.retryAfterSeconds,
            safeErrorCode: err.code
          };
        }
        return {
          status: "failed",
          observations: [],
          resultCount: 0,
          safeErrorCode: "INTERNAL_ERROR"
        };
      }
    }

    const cassette = loadJsonFixture<OfficialIndiaAdvisoriesCassette>(
      "connector-cassettes",
      "official_india_advisories.json"
    );
    const observations = cassette.advisories.map((adv) =>
      this.toObservation(adv, retrievedAt, provenanceClass)
    );

    return {
      status: observations.length > 0 ? "complete" : "no_observation",
      observations,
      resultCount: observations.length
    };
  }

  private toObservation(
    adv: OfficialIndiaAdvisoryEntry,
    retrievedAt: string,
    provenanceClass: ProvenanceClass
  ): ConnectorObservation {
    return {
      connectorId: this.id,
      sourceClass: "official_india_advisory",
      sourceUri: adv.sourceUri,
      observedAt: adv.publishedAt,
      temporalPrecision: "exact",
      retrievedAt,
      contentType: "application/json",
      safeToFetchAgain: true,
      rawText: `[${adv.agency}] ${adv.advisoryId}: ${adv.title}. ${adv.summary}`,
      metadata: {
        agency: adv.agency,
        advisoryId: adv.advisoryId,
        threatFamily: adv.threatFamily,
        advisoryMetadataOnly: true
      },
      provenanceClass
    };
  }
}
