import crypto from "node:crypto";
import type {
  AccountDeclarationRecord,
  AnchorRecord,
  BasisClass,
  ClaimRecord,
  CrossSourceDiscoveryKind,
  EvidenceItemRecord,
  ProvenanceClass
} from "@phantom/domain";
import type { EvaluateAlaOutput } from "@phantom/ala";

export const CROSS_SOURCE_DISCOVERY_MODEL_VERSION = "phantom-discovery-v1.0.0";

export interface CrossSourceDiscovery {
  discoveryId: string;
  kind: CrossSourceDiscoveryKind;
  title: string;
  summary: string;
  contributingSourceClasses: string[];
  contributingClaimIds: string[];
  evidenceIds: string[];
  weakestConfidence: number;
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
  cannotBePromotedToVerifiedFact: boolean;
  modelVersion: string;
}

export interface DiscoverCrossSourceInput {
  workspaceId: string;
  anchors: AnchorRecord[];
  accounts: AccountDeclarationRecord[];
  evidenceItems: EvidenceItemRecord[];
  claims: ClaimRecord[];
  alaResults: EvaluateAlaOutput[];
}

function deterministicDiscoveryId(workspaceId: string, kind: CrossSourceDiscoveryKind, key: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${workspaceId}|${kind}|${key}`)
    .digest("hex")
    .slice(0, 20);
  return `dsc_${hash}`;
}

function taintProvenance(list: ProvenanceClass[]): ProvenanceClass {
  if (list.includes("SYNTHETIC")) return "SYNTHETIC";
  if (list.includes("PLANTED")) return "PLANTED";
  return "REAL";
}

/**
 * Synthesises compound multi-source discoveries (I.3) that no single connector can see alone.
 * Preserves N4/N8 lineage and PRD §6.2 cautious attribution wording.
 */
export function discoverCrossSourcePatterns(
  input: DiscoverCrossSourceInput
): CrossSourceDiscovery[] {
  const discoveries: CrossSourceDiscovery[] = [];
  const evidenceById = new Map(
    input.evidenceItems
      .filter((e) => e.workspaceId === input.workspaceId && e.redactionStatus !== "rejected")
      .map((e) => [e.id, e])
  );
  const validClaims = input.claims.filter(
    (c) => c.workspaceId === input.workspaceId && c.evidenceIds.length > 0
  );
  const verifiedPhones = input.anchors.filter(
    (a) => a.workspaceId === input.workspaceId && a.anchorType === "phone" && a.status === "verified"
  );

  // 1. breach_meets_active_recovery: breach attribute exposure + declared account at R0/R1/R2
  const breachClaims = validClaims.filter(
    (c) => c.claimType === "breach_membership" || c.claimType === "breach_attribute_class"
  );
  const vulnerableAccounts = input.alaResults.filter(
    (a) => a.resilienceClass === "R0" || a.resilienceClass === "R1" || a.resilienceClass === "R2"
  );
  if (breachClaims.length > 0 && vulnerableAccounts.length > 0) {
    const evIds = Array.from(new Set(breachClaims.flatMap((c) => c.evidenceIds))).sort();
    discoveries.push({
      discoveryId: deterministicDiscoveryId(
        input.workspaceId,
        "breach_meets_active_recovery",
        vulnerableAccounts.map((a) => a.accountId).sort().join(",")
      ),
      kind: "breach_meets_active_recovery",
      title: "Historical breach exposure overlaps with active account recovery assumptions",
      summary: `${breachClaims.length} breach-derived claim(s) intersect with ${vulnerableAccounts.length} declared account(s) modelled at ${vulnerableAccounts[0]!.resilienceClass}.`,
      contributingSourceClasses: ["breach_catalogue", "user_account_declaration"],
      contributingClaimIds: breachClaims.map((c) => c.id).sort(),
      evidenceIds: evIds,
      weakestConfidence: 0.78,
      provenanceClass: taintProvenance(breachClaims.map((c) => c.provenanceClass)),
      basisClass: "CORRELATED",
      cannotBePromotedToVerifiedFact: true,
      modelVersion: CROSS_SOURCE_DISCOVERY_MODEL_VERSION
    });
  }

  // 2. public_doc_meets_mobile_hub: public document role/contact + concentrated mobile hub
  const docClaims = validClaims.filter((c) => c.claimType === "public_document_role");
  const phoneDepAccounts = input.accounts.filter((a) =>
    verifiedPhones.some((p) => p.id === a.dependsOnAnchorId)
  );
  if (docClaims.length > 0 && phoneDepAccounts.length >= 2) {
    const evIds = Array.from(new Set(docClaims.flatMap((c) => c.evidenceIds))).sort();
    discoveries.push({
      discoveryId: deterministicDiscoveryId(
        input.workspaceId,
        "public_doc_meets_mobile_hub",
        phoneDepAccounts.map((a) => a.id).sort().join(",")
      ),
      kind: "public_doc_meets_mobile_hub",
      title: "Public directory/filing role co-occurs with concentrated mobile number dependencies",
      summary: `${docClaims.length} public document record(s) provide role/context alongside ${phoneDepAccounts.length} declared accounts anchored to a verified mobile hub.`,
      contributingSourceClasses: ["public_document_index", "user_account_declaration"],
      contributingClaimIds: docClaims.map((c) => c.id).sort(),
      evidenceIds: evIds,
      weakestConfidence: 0.72,
      provenanceClass: taintProvenance(docClaims.map((c) => c.provenanceClass)),
      basisClass: "CORRELATED",
      cannotBePromotedToVerifiedFact: true,
      modelVersion: CROSS_SOURCE_DISCOVERY_MODEL_VERSION
    });
  }

  // 3. dev_metadata_meets_domain_posture: GitHub exposure + DNS/cert posture gap
  const devClaims = validClaims.filter(
    (c) =>
      c.metadata["connectorId"] === "github_public" ||
      c.claimType === "email_exposure" ||
      c.claimType === "handle_profile_signal"
  );
  const domainPostureClaims = validClaims.filter(
    (c) =>
      c.claimType === "domain_spf_gap" ||
      c.claimType === "domain_dmarc_gap" ||
      c.claimType === "lookalike_domain_candidate"
  );
  if (devClaims.length > 0 && domainPostureClaims.length > 0) {
    const allContributing = [...devClaims, ...domainPostureClaims];
    const evIds = Array.from(new Set(allContributing.flatMap((c) => c.evidenceIds))).sort();
    discoveries.push({
      discoveryId: deterministicDiscoveryId(
        input.workspaceId,
        "dev_metadata_meets_domain_posture",
        domainPostureClaims.map((c) => c.normalisedValueRef).sort().join(",")
      ),
      kind: "dev_metadata_meets_domain_posture",
      title: "Public developer metadata co-occurs with domain email/certificate posture gaps",
      summary: `${devClaims.length} public developer metadata signal(s) co-occur with ${domainPostureClaims.length} domain SPF/DMARC or lookalike-certificate observation(s).`,
      contributingSourceClasses: ["code_repository", "dns_security_posture"],
      contributingClaimIds: allContributing.map((c) => c.id).sort(),
      evidenceIds: evIds,
      weakestConfidence: 0.75,
      provenanceClass: taintProvenance(allContributing.map((c) => c.provenanceClass)),
      basisClass: "CORRELATED",
      cannotBePromotedToVerifiedFact: true,
      modelVersion: CROSS_SOURCE_DISCOVERY_MODEL_VERSION
    });
  }

  // 4. archive_continuity_exposure: archive snapshot + live non-archive observation
  const archiveClaims = validClaims.filter(
    (c) => c.claimType === "archive_historical_snapshot"
  );
  const liveClaims = validClaims.filter((c) => {
    const ev = c.evidenceIds[0] ? evidenceById.get(c.evidenceIds[0]) : undefined;
    return ev && !ev.sourceClass.includes("archive") && !ev.sourceClass.includes("breach");
  });
  if (archiveClaims.length > 0 && liveClaims.length > 0) {
    const allContributing = [...archiveClaims, ...liveClaims.slice(0, 3)];
    const evIds = Array.from(new Set(allContributing.flatMap((c) => c.evidenceIds))).sort();
    discoveries.push({
      discoveryId: deterministicDiscoveryId(
        input.workspaceId,
        "archive_continuity_exposure",
        archiveClaims.map((c) => c.normalisedValueRef).sort().join(",")
      ),
      kind: "archive_continuity_exposure",
      title: "Historical web archive snapshots link to active public-source observations",
      summary: `${archiveClaims.length} historical archive snapshot(s) demonstrate longitudinal continuity alongside ${liveClaims.length} active observation(s).`,
      contributingSourceClasses: ["web_archive", "live_public_source"],
      contributingClaimIds: allContributing.map((c) => c.id).sort(),
      evidenceIds: evIds,
      weakestConfidence: 0.7,
      provenanceClass: taintProvenance(allContributing.map((c) => c.provenanceClass)),
      basisClass: "CORRELATED",
      cannotBePromotedToVerifiedFact: true,
      modelVersion: CROSS_SOURCE_DISCOVERY_MODEL_VERSION
    });
  }

  // 5. canary_or_alias_propagation: alias/canary claims across >=2 source classes (PRD §6.2)
  const aliasClaims = validClaims.filter(
    (c) => c.claimType.includes("alias") || c.claimType.includes("canary")
  );
  const aliasSources = new Set(
    aliasClaims
      .map((c) => c.evidenceIds[0] && evidenceById.get(c.evidenceIds[0])?.sourceClass)
      .filter((s): s is string => Boolean(s))
  );
  if (aliasClaims.length >= 2 || aliasSources.size >= 2) {
    const evIds = Array.from(new Set(aliasClaims.flatMap((c) => c.evidenceIds))).sort();
    discoveries.push({
      discoveryId: deterministicDiscoveryId(
        input.workspaceId,
        "canary_or_alias_propagation",
        aliasClaims.map((c) => c.id).sort().join(",")
      ),
      kind: "canary_or_alias_propagation",
      title: "Alias or canary attribution signal observed across sources",
      summary:
        "A tagged alias or canary signal appeared in checked sources; this indicates plausible downstream sharing without proving how or by whom it was disclosed.",
      contributingSourceClasses: Array.from(aliasSources).sort(),
      contributingClaimIds: aliasClaims.map((c) => c.id).sort(),
      evidenceIds: evIds,
      weakestConfidence: 0.65,
      provenanceClass: taintProvenance(aliasClaims.map((c) => c.provenanceClass)),
      basisClass: "CORRELATED",
      cannotBePromotedToVerifiedFact: true,
      modelVersion: CROSS_SOURCE_DISCOVERY_MODEL_VERSION
    });
  }

  return discoveries.sort((a, b) => a.discoveryId.localeCompare(b.discoveryId));
}
