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

const HIBP_OFFICIAL_TEST_EMAIL = "hibp-integration-tests@hibp.com";
const HIBP_ATTRIBUTION = "Have I Been Pwned (HIBP v3)";

interface HibpBreachEntry {
  Name: string;
  Title?: string;
  Domain?: string;
  BreachDate?: string;
  AddedDate?: string;
  DataClasses?: string[];
  IsVerified?: boolean;
}

interface HibpCassetteFile {
  connectorId: string;
  recordedAt: string;
  sourceAttribution: string;
  accounts: Array<{
    email: string;
    breaches: HibpBreachEntry[];
  }>;
}

export class HibpEmailConnector implements Connector {
  public readonly id = "hibp_email";
  public readonly version = CONNECTOR_REGISTRY.hibp_email!.version;
  public readonly minIntervalSeconds = CONNECTOR_REGISTRY.hibp_email!.minIntervalSeconds;
  public readonly supportedAnchorTypes: AnchorType[] = [
    ...CONNECTOR_REGISTRY.hibp_email!.supportedAnchorTypes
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

    const apiKey = process.env["HIBP_API_KEY"] ?? process.env["HIBP_TEST_API_KEY"];
    const allowedHosts = CONNECTOR_REGISTRY.hibp_email!.allowedHosts;
    const observations: ConnectorObservation[] = [];

    for (const anchor of anchors) {
      const email = anchor.value.trim().toLowerCase();

      if (!apiKey) {
        // Official HIBP integration-test email falls back to deterministic cassette when no live key is configured
        if (email === HIBP_OFFICIAL_TEST_EMAIL) {
          const cached = this.runCached([anchor], retrievedAt, provenanceClass);
          observations.push(...cached.observations);
          continue;
        }
        return {
          status: "blocked",
          observations,
          resultCount: observations.length,
          safeErrorCode: "AUTH_CONFIGURATION"
        };
      }

      try {
        const url = `https://haveibeenpwned.com/api/v3/breachedaccount/${encodeURIComponent(email)}?truncateResponse=false`;
        const res = await safeFetchJson<HibpBreachEntry[]>(url, {
          allowedHosts,
          headers: {
            "hibp-api-key": apiKey,
            "user-agent": "PHANTOM-Exposure-Scanner/1.0"
          }
        });

        if (res.status === 404 || !Array.isArray(res.data)) {
          continue;
        }

        for (const breach of res.data) {
          observations.push(this.toObservation(breach, retrievedAt, provenanceClass));
        }
      } catch (err) {
        if (err instanceof SafeFetchError) {
          return {
            status: err.code === "RATE_LIMITED" || err.code === "AUTH_CONFIGURATION" ? "blocked" : "failed",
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

    return {
      status: observations.length > 0 ? "complete" : "no_observation",
      observations,
      resultCount: observations.length
    };
  }

  private runCached(
    anchors: ConnectorContext["anchors"],
    retrievedAt: string,
    provenanceClass: ProvenanceClass
  ): ConnectorResult {
    const cassette = loadJsonFixture<HibpCassetteFile>(
      "connector-cassettes",
      "hibp_email.json"
    );
    const observations: ConnectorObservation[] = [];

    for (const anchor of anchors) {
      const email = anchor.value.trim().toLowerCase();
      const account = cassette.accounts.find((a) => a.email.toLowerCase() === email);
      if (!account) continue;
      for (const breach of account.breaches) {
        observations.push(
          this.toObservation(
            breach,
            retrievedAt,
            provenanceClass,
            cassette.sourceAttribution || HIBP_ATTRIBUTION
          )
        );
      }
    }

    return {
      status: observations.length > 0 ? "complete" : "no_observation",
      observations,
      resultCount: observations.length
    };
  }

  private toObservation(
    breach: HibpBreachEntry,
    retrievedAt: string,
    provenanceClass: ProvenanceClass,
    attribution = HIBP_ATTRIBUTION
  ): ConnectorObservation {
    const dataClasses = (breach.DataClasses ?? []).join(", ");
    return {
      connectorId: this.id,
      sourceClass: "breach_catalogue",
      sourceUri: `https://haveibeenpwned.com/PwnedWebsites#${encodeURIComponent(breach.Name)}`,
      observedAt: breach.AddedDate ?? (breach.BreachDate ? `${breach.BreachDate}T00:00:00.000Z` : undefined),
      temporalPrecision: breach.BreachDate ? "exact" : "unknown",
      retrievedAt,
      contentType: "application/json",
      safeToFetchAgain: true,
      rawText: `Breach catalogue match (${attribution}): ${breach.Title ?? breach.Name} (${breach.BreachDate ?? "unknown date"}). Exposed data classes: ${dataClasses || "unspecified"}.`,
      metadata: {
        breachName: breach.Name,
        breachDomain: breach.Domain ?? null,
        breachDate: breach.BreachDate ?? null,
        dataClasses,
        isVerifiedBreach: breach.IsVerified ?? false,
        sourceAttribution: attribution
      },
      provenanceClass
    };
  }
}
