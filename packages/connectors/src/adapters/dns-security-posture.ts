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

interface DohAnswer {
  name?: string;
  type?: number;
  data?: string;
}

interface DohResponse {
  Status?: number;
  Answer?: DohAnswer[];
}

interface DnsPostureCassette {
  connectorId: string;
  recordedAt: string;
  domains: Array<{
    domain: string;
    dohSource: string;
    spfPresent: boolean;
    spfPolicy: string;
    dmarcPresent: boolean;
    dmarcPolicy: string;
    caaPresent: boolean;
    mxHosts: string[];
    lookalikeSubdomains: string[];
  }>;
}

export class DnsSecurityPostureConnector implements Connector {
  public readonly id = "dns_security_posture";
  public readonly version = CONNECTOR_REGISTRY.dns_security_posture!.version;
  public readonly minIntervalSeconds =
    CONNECTOR_REGISTRY.dns_security_posture!.minIntervalSeconds;
  public readonly supportedAnchorTypes: AnchorType[] = [
    ...CONNECTOR_REGISTRY.dns_security_posture!.supportedAnchorTypes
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
    const allowedHosts = CONNECTOR_REGISTRY.dns_security_posture!.allowedHosts;
    let hadPartialFailure = false;

    for (const anchor of anchors) {
      const domain = anchor.value.trim().toLowerCase();
      try {
        const txtUrl = `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=TXT`;
        const dmarcUrl = `https://dns.google/resolve?name=${encodeURIComponent(`_dmarc.${domain}`)}&type=TXT`;
        const caaUrl = `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=CAA`;

        const [txtRes, dmarcRes, caaRes] = await Promise.all([
          safeFetchJson<DohResponse>(txtUrl, { allowedHosts }),
          safeFetchJson<DohResponse>(dmarcUrl, { allowedHosts }),
          safeFetchJson<DohResponse>(caaUrl, { allowedHosts })
        ]);

        const txtRecords = (txtRes.data?.Answer ?? []).map((a) => a.data ?? "");
        const spfRecord = txtRecords.find((t) => t.toLowerCase().includes("v=spf1")) ?? null;
        const dmarcRecords = (dmarcRes.data?.Answer ?? []).map((a) => a.data ?? "");
        const dmarcRecord =
          dmarcRecords.find((t) => t.toLowerCase().includes("v=dmarc1")) ?? null;
        const caaPresent = (caaRes.data?.Answer ?? []).length > 0;

        observations.push({
          connectorId: this.id,
          sourceClass: "dns_security_posture",
          sourceUri: txtUrl,
          observedAt: retrievedAt,
          temporalPrecision: "exact",
          retrievedAt,
          contentType: "application/json",
          safeToFetchAgain: true,
          rawText: `DNS security posture for ${domain}: SPF=${spfRecord ? "present" : "missing"}, DMARC=${dmarcRecord ? "present" : "missing"}, CAA=${caaPresent ? "present" : "missing"}.`,
          metadata: {
            domain,
            spfPresent: Boolean(spfRecord),
            dmarcPresent: Boolean(dmarcRecord),
            caaPresent,
            dohProvider: "dns.google",
            spfMissing: !spfRecord,
            dmarcMissing: !dmarcRecord,
            caaMissing: !caaPresent
          },
          provenanceClass
        });
      } catch (err) {
        hadPartialFailure = true;
        if (err instanceof SafeFetchError && err.code === "RATE_LIMITED") {
          return {
            status: observations.length > 0 ? "partial" : "blocked",
            observations,
            resultCount: observations.length,
            retryAfterSeconds: err.retryAfterSeconds,
            safeErrorCode: err.code
          };
        }
      }
    }

    if (observations.length === 0 && hadPartialFailure) {
      return {
        status: "failed",
        observations: [],
        resultCount: 0,
        safeErrorCode: "SOURCE_UNAVAILABLE"
      };
    }

    return {
      status: hadPartialFailure
        ? "partial"
        : observations.length > 0
          ? "complete"
          : "no_observation",
      observations,
      resultCount: observations.length
    };
  }

  private runCached(
    anchors: ConnectorContext["anchors"],
    retrievedAt: string,
    provenanceClass: ProvenanceClass
  ): ConnectorResult {
    const cassette = loadJsonFixture<DnsPostureCassette>(
      "connector-cassettes",
      "dns_security_posture.json"
    );
    const observations: ConnectorObservation[] = [];

    for (const anchor of anchors) {
      const domain = anchor.value.trim().toLowerCase();
      for (const entry of cassette.domains) {
        if (entry.domain.toLowerCase() === domain) {
          observations.push({
            connectorId: this.id,
            sourceClass: "dns_security_posture",
            sourceUri: entry.dohSource,
            observedAt: cassette.recordedAt,
            temporalPrecision: "exact",
            retrievedAt,
            contentType: "application/json",
            safeToFetchAgain: true,
            rawText: `DNS security posture for ${domain}: SPF=${entry.spfPresent ? entry.spfPolicy : "missing"}, DMARC=${entry.dmarcPresent ? entry.dmarcPolicy : "missing"}, CAA=${entry.caaPresent ? "present" : "missing"}, lookalikeSubdomains=${entry.lookalikeSubdomains.join(",") || "none"}.`,
            metadata: {
              domain,
              spfPresent: entry.spfPresent,
              dmarcPresent: entry.dmarcPresent,
              caaPresent: entry.caaPresent,
              lookalikeSubdomainCount: entry.lookalikeSubdomains.length,
              mxHostCount: entry.mxHosts.length,
              // Keys the claim extractor reads (packages/evidence claim-extractor).
              spfMissing: !entry.spfPresent,
              dmarcMissing: !entry.dmarcPresent,
              caaMissing: !entry.caaPresent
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
