import type { ProvenanceClass } from "@phantom/domain";
import { sanitiseUri } from "@phantom/evidence";

export type SourceVolatility = "low" | "medium" | "high";

export interface ConnectorReliabilityProfile {
  readonly connectorId: string;
  readonly reliabilityWeight: number; // 0..1
  readonly halfLifeDays: number;
  readonly volatility: SourceVolatility;
  readonly provenanceNotes: string;
}

function freezeProfile(
  profile: ConnectorReliabilityProfile
): ConnectorReliabilityProfile {
  return Object.freeze({ ...profile });
}

export const CONNECTOR_RELIABILITY_PROFILES: Readonly<
  Record<string, ConnectorReliabilityProfile>
> = Object.freeze({
  planted_demo: freezeProfile({
    connectorId: "planted_demo",
    reliabilityWeight: 1.0,
    halfLifeDays: 365,
    volatility: "low",
    provenanceNotes:
      "Deterministic PLANTED demo fixture for Aarav Demo; isolated from REAL evidence."
  }),
  synthetic_dossier: freezeProfile({
    connectorId: "synthetic_dossier",
    reliabilityWeight: 0.75,
    halfLifeDays: 180,
    volatility: "low",
    provenanceNotes:
      "Explicit SYNTHETIC simulation listing; never mixed invisibly with REAL evidence."
  }),
  github_public: freezeProfile({
    connectorId: "github_public",
    reliabilityWeight: 0.9,
    halfLifeDays: 60,
    volatility: "high",
    provenanceNotes:
      "High-signal public GitHub commit/profile metadata; secret-like strings flagged and stripped."
  }),
  crtsh_rdap: freezeProfile({
    connectorId: "crtsh_rdap",
    reliabilityWeight: 0.92,
    halfLifeDays: 90,
    volatility: "medium",
    provenanceNotes:
      "Authoritative Certificate Transparency & RDAP metadata; lookalike domains are candidates only."
  }),
  archive_cdx: freezeProfile({
    connectorId: "archive_cdx",
    reliabilityWeight: 0.7,
    halfLifeDays: 180,
    volatility: "low",
    provenanceNotes:
      "Historical web-archive capture samples (temporalPrecision: window); incomplete coverage."
  }),
  hibp_email: freezeProfile({
    connectorId: "hibp_email",
    reliabilityWeight: 0.95,
    halfLifeDays: 120,
    volatility: "medium",
    provenanceNotes:
      "Verified breach catalogue membership via HIBP v3 with attribution preserved."
  }),
  dns_security_posture: freezeProfile({
    connectorId: "dns_security_posture",
    reliabilityWeight: 0.96,
    halfLifeDays: 30,
    volatility: "high",
    provenanceNotes:
      "Direct DNS-over-HTTPS SPF/DMARC/CAA posture observations from allowlisted DoH resolvers."
  }),
  public_document_index: freezeProfile({
    connectorId: "public_document_index",
    reliabilityWeight: 0.8,
    halfLifeDays: 120,
    volatility: "medium",
    provenanceNotes:
      "Lawful public PDF/HTML metadata & directory listings; memory-only redaction gate applied."
  }),
  official_india_advisories: freezeProfile({
    connectorId: "official_india_advisories",
    reliabilityWeight: 0.98,
    halfLifeDays: 45,
    volatility: "medium",
    provenanceNotes:
      "Official CERT-In, I4C/NCRP, RBI, NPCI, UIDAI, DoT/Sanchar Saathi advisory metadata only."
  })
});

export function getConnectorReliabilityProfile(
  connectorId: string
): ConnectorReliabilityProfile | undefined {
  if (
    !Object.prototype.hasOwnProperty.call(
      CONNECTOR_RELIABILITY_PROFILES,
      connectorId
    )
  ) {
    return undefined;
  }
  return CONNECTOR_RELIABILITY_PROFILES[connectorId];
}

export interface CorrelatableObservation {
  connectorId: string;
  provenanceClass: ProvenanceClass;
  canonicalSourceUri?: string;
  sourceUri?: string;
  contentHash?: string;
  observedAt?: string;
  retrievedAt: string;
}

export interface CorrelatedObservationGroup<T extends CorrelatableObservation> {
  correlationKey: string;
  provenanceClass: ProvenanceClass;
  canonicalSourceUri: string;
  contentHash?: string;
  connectorIds: string[];
  observationCount: number;
  earliestObservedAt?: string;
  latestObservedAt?: string;
  representative: T;
}

const TEMPORAL_WINDOW_MS = 24 * 60 * 60 * 1000; // 24h overlap bucket

function resolveUri(obs: CorrelatableObservation): string {
  if (obs.canonicalSourceUri) return obs.canonicalSourceUri;
  if (obs.sourceUri) return sanitiseUri(obs.sourceUri) || obs.sourceUri;
  return "";
}

function temporalBucket(iso?: string): string {
  if (!iso) return "unknown";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "unknown";
  return String(Math.floor(ms / TEMPORAL_WINDOW_MS));
}

/**
 * Cross-source observation deduplication and correlation helper.
 * Strictly partitions by provenanceClass so REAL, PLANTED, and SYNTHETIC are never merged.
 */
export function correlateObservations<T extends CorrelatableObservation>(
  observations: readonly T[]
): {
  deduplicated: T[];
  groups: CorrelatedObservationGroup<T>[];
} {
  const groupMap = new Map<string, T[]>();

  for (const obs of observations) {
    const uri = resolveUri(obs);
    const timeKey = temporalBucket(obs.observedAt ?? obs.retrievedAt);
    const identityKey = obs.contentHash
      ? `hash:${obs.contentHash}`
      : `uri:${uri}|t:${timeKey}`;
    const correlationKey = `${obs.provenanceClass}|${identityKey}`;

    const list = groupMap.get(correlationKey);
    if (list) {
      list.push(obs);
    } else {
      groupMap.set(correlationKey, [obs]);
    }
  }

  const groups: CorrelatedObservationGroup<T>[] = [];
  const deduplicated: T[] = [];

  for (const [correlationKey, items] of groupMap.entries()) {
    const sorted = [...items].sort((a, b) => {
      const wA =
        getConnectorReliabilityProfile(a.connectorId)?.reliabilityWeight ?? 0.5;
      const wB =
        getConnectorReliabilityProfile(b.connectorId)?.reliabilityWeight ?? 0.5;
      if (wB !== wA) return wB - wA;
      return a.connectorId.localeCompare(b.connectorId);
    });

    const representative = sorted[0]!;
    deduplicated.push(representative);

    const observedDates = sorted
      .map((i) => i.observedAt)
      .filter((d): d is string => Boolean(d))
      .sort();

    groups.push({
      correlationKey,
      provenanceClass: representative.provenanceClass,
      canonicalSourceUri: resolveUri(representative),
      contentHash: representative.contentHash,
      connectorIds: Array.from(new Set(sorted.map((i) => i.connectorId))),
      observationCount: sorted.length,
      earliestObservedAt: observedDates[0],
      latestObservedAt: observedDates[observedDates.length - 1],
      representative
    });
  }

  return { deduplicated, groups };
}
