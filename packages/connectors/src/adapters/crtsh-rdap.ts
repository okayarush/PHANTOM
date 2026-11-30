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

interface CrtShEntry {
  id?: number;
  common_name?: string;
  name_value?: string;
  issuer_name?: string;
  not_before?: string;
  not_after?: string;
}

interface RdapResponse {
  ldhName?: string;
  status?: string[];
  events?: Array<{ eventAction?: string; eventDate?: string }>;
}

interface CrtShRdapCassette {
  connectorId: string;
  recordedAt: string;
  certificates: Array<{
    domain: string;
    commonName: string;
    issuerName: string;
    notBefore: string;
    notAfter: string;
    crtShId: number;
    lookalikeCandidate: boolean;
  }>;
  rdap: Array<{
    domain: string;
    rdapUri: string;
    registrar: string;
    status: string[];
    registeredAt: string;
  }>;
}

const MAX_CERTS_PER_DOMAIN = 15;

export class CrtShRdapConnector implements Connector {
  public readonly id = "crtsh_rdap";
  public readonly version = CONNECTOR_REGISTRY.crtsh_rdap!.version;
  public readonly minIntervalSeconds = CONNECTOR_REGISTRY.crtsh_rdap!.minIntervalSeconds;
  public readonly supportedAnchorTypes: AnchorType[] = [
    ...CONNECTOR_REGISTRY.crtsh_rdap!.supportedAnchorTypes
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
    const allowedHosts = CONNECTOR_REGISTRY.crtsh_rdap!.allowedHosts;
    let hadPartialFailure = false;

    for (const anchor of anchors) {
      const domain = anchor.value.trim().toLowerCase();

      // 1. crt.sh lookup
      try {
        const crtUrl = `https://crt.sh/?q=${encodeURIComponent(`%.${domain}`)}&output=json`;
        const crtRes = await safeFetchJson<CrtShEntry[]>(crtUrl, { allowedHosts });
        const entries = Array.isArray(crtRes.data)
          ? crtRes.data.slice(0, MAX_CERTS_PER_DOMAIN)
          : [];
        for (const cert of entries) {
          const cn = (cert.common_name ?? cert.name_value ?? domain).toLowerCase();
          const isExactOrSubdomain = cn === domain || cn.endsWith(`.${domain}`);
          observations.push({
            connectorId: this.id,
            sourceClass: "certificate_transparency",
            sourceUri: cert.id ? `https://crt.sh/?id=${cert.id}` : `https://crt.sh/?q=${encodeURIComponent(domain)}`,
            observedAt: cert.not_before,
            temporalPrecision: cert.not_before ? "exact" : "unknown",
            retrievedAt,
            contentType: "application/json",
            safeToFetchAgain: true,
            rawText: `Certificate transparency record for ${cn} issued by ${cert.issuer_name ?? "unknown CA"}.`,
            metadata: {
              domain,
              commonName: cn,
              lookalikeCandidate: !isExactOrSubdomain,
              ownershipClaim: "unverified_candidate"
            },
            provenanceClass
          });
        }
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

      // 2. RDAP lookup
      try {
        const rdapUrl = `https://rdap.org/domain/${encodeURIComponent(domain)}`;
        const rdapRes = await safeFetchJson<RdapResponse>(rdapUrl, { allowedHosts });
        if (rdapRes.data) {
          const regEvent = rdapRes.data.events?.find((e) => e.eventAction === "registration");
          observations.push({
            connectorId: this.id,
            sourceClass: "rdap_registration",
            sourceUri: rdapUrl,
            observedAt: regEvent?.eventDate,
            temporalPrecision: regEvent?.eventDate ? "exact" : "unknown",
            retrievedAt,
            contentType: "application/rdap+json",
            safeToFetchAgain: true,
            rawText: `RDAP registration record for ${rdapRes.data.ldhName ?? domain} with status ${(rdapRes.data.status ?? []).join(", ") || "unknown"}.`,
            metadata: {
              domain,
              lookalikeCandidate: false,
              rdapStatus: (rdapRes.data.status ?? []).join(",")
            },
            provenanceClass
          });
        }
      } catch {
        hadPartialFailure = true;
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
    const cassette = loadJsonFixture<CrtShRdapCassette>(
      "connector-cassettes",
      "crtsh_rdap.json"
    );
    const observations: ConnectorObservation[] = [];

    for (const anchor of anchors) {
      const domain = anchor.value.trim().toLowerCase();

      for (const cert of cassette.certificates) {
        if (cert.domain.toLowerCase() === domain) {
          observations.push({
            connectorId: this.id,
            sourceClass: "certificate_transparency",
            sourceUri: `https://crt.sh/?id=${cert.crtShId}`,
            observedAt: cert.notBefore,
            temporalPrecision: "exact",
            retrievedAt,
            contentType: "application/json",
            safeToFetchAgain: true,
            rawText: `Certificate transparency record for ${cert.commonName} issued by ${cert.issuerName}. Lookalike candidate: ${cert.lookalikeCandidate}.`,
            metadata: {
              domain,
              commonName: cert.commonName,
              lookalikeCandidate: cert.lookalikeCandidate,
              ownershipClaim: "unverified_candidate"
            },
            provenanceClass
          });
        }
      }

      for (const rdap of cassette.rdap) {
        if (rdap.domain.toLowerCase() === domain) {
          observations.push({
            connectorId: this.id,
            sourceClass: "rdap_registration",
            sourceUri: rdap.rdapUri,
            observedAt: rdap.registeredAt,
            temporalPrecision: "exact",
            retrievedAt,
            contentType: "application/rdap+json",
            safeToFetchAgain: true,
            rawText: `RDAP registration record for ${rdap.domain} via ${rdap.registrar} (${rdap.status.join(", ")}).`,
            metadata: {
              domain,
              registrar: rdap.registrar,
              lookalikeCandidate: false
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
