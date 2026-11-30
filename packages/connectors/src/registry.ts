import { SafeApiError, type AnchorType } from "@phantom/domain";

export interface RateLimitPolicy {
  readonly requestsPerMinute: number;
  readonly burst: number;
}

export interface RetentionPolicy {
  readonly defaultDays: number;
  readonly maxExcerptChars: number;
}

export interface ConnectorRegistryEntry {
  readonly id: string;
  readonly version: string;
  readonly sourceClass: string;
  readonly supportedAnchorTypes: readonly AnchorType[];
  readonly minIntervalSeconds: number;
  readonly termsReviewedAt: string;
  readonly rateLimitPolicy: RateLimitPolicy;
  readonly retentionPolicy: RetentionPolicy;
  readonly dataRegions: readonly string[];
  readonly enabled: boolean;
  readonly fixtureId: string | null;
  readonly allowedHosts: readonly string[];
}

function freezeEntry(entry: ConnectorRegistryEntry): ConnectorRegistryEntry {
  return Object.freeze({
    ...entry,
    supportedAnchorTypes: Object.freeze([...entry.supportedAnchorTypes]),
    rateLimitPolicy: Object.freeze({ ...entry.rateLimitPolicy }),
    retentionPolicy: Object.freeze({ ...entry.retentionPolicy }),
    dataRegions: Object.freeze([...entry.dataRegions]),
    allowedHosts: Object.freeze([...entry.allowedHosts])
  });
}

/**
 * Compile-time allowlist of P0 connectors (§12.3, N3, N11).
 * Frozen at module load so connectors cannot self-register or escalate permissions at runtime.
 */
export const CONNECTOR_REGISTRY: Readonly<Record<string, ConnectorRegistryEntry>> = Object.freeze({
  planted_demo: freezeEntry({
    id: "planted_demo",
    version: "1.0.0",
    sourceClass: "planted_fixture",
    supportedAnchorTypes: ["email", "phone", "handle", "domain"],
    minIntervalSeconds: 0,
    termsReviewedAt: "2026-11-01",
    rateLimitPolicy: { requestsPerMinute: 120, burst: 20 },
    retentionPolicy: { defaultDays: 30, maxExcerptChars: 500 },
    dataRegions: ["IN", "LOCAL"],
    enabled: true,
    fixtureId: "aarav_demo_v1",
    allowedHosts: []
  }),
  synthetic_dossier: freezeEntry({
    id: "synthetic_dossier",
    version: "1.0.0",
    sourceClass: "synthetic_dossier",
    supportedAnchorTypes: ["email", "phone", "handle", "domain"],
    minIntervalSeconds: 0,
    termsReviewedAt: "2026-11-01",
    rateLimitPolicy: { requestsPerMinute: 120, burst: 20 },
    retentionPolicy: { defaultDays: 30, maxExcerptChars: 500 },
    dataRegions: ["IN", "LOCAL"],
    enabled: true,
    fixtureId: "synthetic_dossier_v1",
    allowedHosts: []
  }),
  github_public: freezeEntry({
    id: "github_public",
    version: "1.0.0",
    sourceClass: "code_repository",
    supportedAnchorTypes: ["email", "handle"],
    minIntervalSeconds: 300,
    termsReviewedAt: "2026-11-01",
    rateLimitPolicy: { requestsPerMinute: 10, burst: 3 },
    retentionPolicy: { defaultDays: 90, maxExcerptChars: 500 },
    dataRegions: ["US", "GLOBAL"],
    enabled: true,
    fixtureId: "github_public",
    allowedHosts: ["api.github.com"]
  }),
  crtsh_rdap: freezeEntry({
    id: "crtsh_rdap",
    version: "1.0.0",
    sourceClass: "certificate_and_rdap",
    supportedAnchorTypes: ["domain"],
    minIntervalSeconds: 300,
    termsReviewedAt: "2026-11-01",
    rateLimitPolicy: { requestsPerMinute: 12, burst: 4 },
    retentionPolicy: { defaultDays: 90, maxExcerptChars: 500 },
    dataRegions: ["GLOBAL"],
    enabled: true,
    fixtureId: "crtsh_rdap",
    allowedHosts: ["crt.sh", "rdap.org"]
  }),
  archive_cdx: freezeEntry({
    id: "archive_cdx",
    version: "1.0.0",
    sourceClass: "web_archive",
    supportedAnchorTypes: ["domain"],
    minIntervalSeconds: 300,
    termsReviewedAt: "2026-11-01",
    rateLimitPolicy: { requestsPerMinute: 10, burst: 2 },
    retentionPolicy: { defaultDays: 90, maxExcerptChars: 500 },
    dataRegions: ["US", "GLOBAL"],
    enabled: true,
    fixtureId: "archive_cdx",
    allowedHosts: ["web.archive.org", "index.commoncrawl.org"]
  }),
  hibp_email: freezeEntry({
    id: "hibp_email",
    version: "1.0.0",
    sourceClass: "breach_catalogue",
    supportedAnchorTypes: ["email"],
    minIntervalSeconds: 300,
    termsReviewedAt: "2026-11-01",
    rateLimitPolicy: { requestsPerMinute: 30, burst: 5 },
    retentionPolicy: { defaultDays: 90, maxExcerptChars: 500 },
    dataRegions: ["GLOBAL"],
    enabled: true,
    fixtureId: "hibp_email",
    allowedHosts: ["haveibeenpwned.com"]
  }),
  dns_security_posture: freezeEntry({
    id: "dns_security_posture",
    version: "1.0.0",
    sourceClass: "dns_security_posture",
    supportedAnchorTypes: ["domain"],
    minIntervalSeconds: 300,
    termsReviewedAt: "2026-11-20",
    rateLimitPolicy: { requestsPerMinute: 20, burst: 5 },
    retentionPolicy: { defaultDays: 90, maxExcerptChars: 500 },
    dataRegions: ["GLOBAL"],
    enabled: true,
    fixtureId: "dns_security_posture",
    allowedHosts: ["dns.google", "cloudflare-dns.com"]
  }),
  public_document_index: freezeEntry({
    id: "public_document_index",
    version: "1.0.0",
    sourceClass: "public_document_index",
    supportedAnchorTypes: ["email", "domain", "handle"],
    minIntervalSeconds: 600,
    termsReviewedAt: "2026-11-20",
    rateLimitPolicy: { requestsPerMinute: 10, burst: 2 },
    retentionPolicy: { defaultDays: 90, maxExcerptChars: 500 },
    dataRegions: ["IN", "GLOBAL"],
    enabled: true,
    fixtureId: "public_document_index",
    allowedHosts: ["data.gov.in", "egazette.gov.in"]
  }),
  official_india_advisories: freezeEntry({
    id: "official_india_advisories",
    version: "1.0.0",
    sourceClass: "official_india_advisory",
    supportedAnchorTypes: ["email", "phone", "handle", "domain"],
    minIntervalSeconds: 3600,
    termsReviewedAt: "2026-11-20",
    rateLimitPolicy: { requestsPerMinute: 6, burst: 2 },
    retentionPolicy: { defaultDays: 90, maxExcerptChars: 500 },
    dataRegions: ["IN"],
    enabled: true,
    fixtureId: "official_india_advisories",
    allowedHosts: [
      "www.cert-in.org.in",
      "cybercrime.gov.in",
      "www.rbi.org.in",
      "www.npci.org.in",
      "uidai.gov.in",
      "sancharsaathi.gov.in"
    ]
  })
});

export function getConnectorRegistryEntry(
  connectorId: string
): ConnectorRegistryEntry | undefined {
  if (!Object.prototype.hasOwnProperty.call(CONNECTOR_REGISTRY, connectorId)) {
    return undefined;
  }
  return CONNECTOR_REGISTRY[connectorId];
}

export function isConnectorAllowlisted(connectorId: string): boolean {
  return getConnectorRegistryEntry(connectorId) !== undefined;
}

/**
 * Enforces compile-time allowlist and enabled status (§12.3).
 */
export function assertConnectorAllowed(connectorId: string): ConnectorRegistryEntry {
  const entry = getConnectorRegistryEntry(connectorId);
  if (!entry) {
    throw new SafeApiError(
      "CONNECTOR_NOT_ALLOWLISTED",
      403,
      `Connector '${connectorId}' is not on the compile-time allowlist.`
    );
  }
  if (!entry.enabled) {
    throw new SafeApiError(
      "CONNECTOR_DISABLED",
      403,
      `Connector '${connectorId}' is currently disabled.`
    );
  }
  return entry;
}

export function listEnabledConnectors(): readonly ConnectorRegistryEntry[] {
  return Object.values(CONNECTOR_REGISTRY).filter((entry) => entry.enabled);
}
