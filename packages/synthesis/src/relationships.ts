import type {
  AccountDeclarationRecord,
  AnchorRecord,
  BasisClass,
  ClaimRecord,
  EntityHypothesisRecord,
  EvidenceItemRecord,
  GraphEdgeRecord,
  ProvenanceClass,
  ResolutionTier
} from "@phantom/domain";
import type { EvaluateAlaOutput } from "@phantom/ala";
import type {
  CrossExposureRelationship,
  CrossExposureRelationshipKind,
  RelationshipConfidenceClass
} from "./types.js";

export const RELATIONSHIPS_MODEL_VERSION = "phantom-synthesis-relationships-v1.0.0";

export interface AnalyzeCrossExposureRelationshipsInput {
  workspaceId: string;
  anchors: AnchorRecord[];
  accounts: AccountDeclarationRecord[];
  evidenceItems: EvidenceItemRecord[];
  claims: ClaimRecord[];
  hypotheses: EntityHypothesisRecord[];
  graphEdges: GraphEdgeRecord[];
  alaResults: EvaluateAlaOutput[];
}

function taintProvenance(list: ProvenanceClass[]): ProvenanceClass {
  if (list.includes("SYNTHETIC")) return "SYNTHETIC";
  if (list.includes("PLANTED")) return "PLANTED";
  return "REAL";
}

function classifyFromTier(tier: ResolutionTier): {
  confidenceClass: RelationshipConfidenceClass;
  confidence: number;
} {
  switch (tier) {
    case "T0":
      return { confidenceClass: "confirmed", confidence: 0.95 };
    case "T1":
      return { confidenceClass: "plausible", confidence: 0.82 };
    case "T2":
      return { confidenceClass: "plausible", confidence: 0.65 };
    case "T3":
      return { confidenceClass: "unsupported_hypothesis", confidence: 0.35 };
    case "T4":
      return { confidenceClass: "unsupported_hypothesis", confidence: 0.1 };
  }
}

function makeRelationship(params: {
  id: string;
  kind: CrossExposureRelationshipKind;
  confidenceClass: RelationshipConfidenceClass;
  confidence: number;
  basisClass: BasisClass;
  provenanceClass: ProvenanceClass;
  sourceNodeId: string;
  targetNodeId: string;
  summary: string;
  evidenceIds: string[];
  modelVersions: Record<string, string>;
}): CrossExposureRelationship | null {
  const uniqueEvidence = Array.from(new Set(params.evidenceIds)).sort();
  const hasModelVersions = Object.keys(params.modelVersions).length > 0;

  // Enforce non-empty evidenceIds or modelVersions; confirmed requires evidence or verified declaration
  if (uniqueEvidence.length === 0 && !hasModelVersions) {
    return null;
  }

  return {
    relationshipId: params.id,
    kind: params.kind,
    confidenceClass: params.confidenceClass,
    confidence: Math.round(Math.max(0, Math.min(1, params.confidence)) * 10000) / 10000,
    basisClass: params.basisClass,
    provenanceClass: params.provenanceClass,
    sourceNodeId: params.sourceNodeId,
    targetNodeId: params.targetNodeId,
    summary: params.summary,
    evidenceIds: uniqueEvidence,
    modelVersions: {
      relationships: RELATIONSHIPS_MODEL_VERSION,
      ...params.modelVersions
    },
    cannotBePromotedToVerifiedFact: params.confidenceClass !== "confirmed"
  };
}

/**
 * Analyses cross-exposure relationships across anchors, declared accounts, evidence,
 * claims, hypotheses, temporal graph edges, and ALA outputs.
 * Never promotes inferred relationships to verified facts.
 */
export function analyzeCrossExposureRelationships(
  input: AnalyzeCrossExposureRelationshipsInput
): CrossExposureRelationship[] {
  const relationships: CrossExposureRelationship[] = [];
  const verifiedAnchors = new Map<string, AnchorRecord>();
  for (const a of input.anchors) {
    if (a.workspaceId === input.workspaceId && a.status === "verified") {
      verifiedAnchors.set(a.id, a);
    }
  }

  const evidenceById = new Map<string, EvidenceItemRecord>();
  for (const ev of input.evidenceItems) {
    if (ev.workspaceId === input.workspaceId) {
      evidenceById.set(ev.id, ev);
    }
  }

  const hypothesisByClaimId = new Map<string, EntityHypothesisRecord>();
  for (const hyp of input.hypotheses) {
    if (hyp.workspaceId !== input.workspaceId) continue;
    if (hyp.id.startsWith("hyp_")) {
      hypothesisByClaimId.set(hyp.id.slice(4), hyp);
    }
  }

  // 1 & 2. Account-to-anchor dependencies (email_account_dependency & phone_identity_relationship)
  for (const acc of input.accounts) {
    if (acc.workspaceId !== input.workspaceId || !acc.dependsOnAnchorId) continue;
    const anchor = verifiedAnchors.get(acc.dependsOnAnchorId);
    if (!anchor) continue;

    if (anchor.anchorType === "email") {
      const rel = makeRelationship({
        id: `rel_email_dep_${anchor.id}_${acc.id}`,
        kind: "email_account_dependency",
        confidenceClass: "confirmed",
        confidence: 0.92,
        basisClass: "USER_ATTESTED",
        provenanceClass: "REAL",
        sourceNodeId: anchor.id,
        targetNodeId: acc.id,
        summary: `Declared account "${acc.label}" (${acc.providerClass}) depends on verified email anchor "${anchor.displayLabel}".`,
        evidenceIds: [],
        modelVersions: {
          declaration: "user-account-declaration-v1"
        }
      });
      if (rel) relationships.push(rel);
    } else if (anchor.anchorType === "phone") {
      const rel = makeRelationship({
        id: `rel_phone_id_${anchor.id}_${acc.id}`,
        kind: "phone_identity_relationship",
        confidenceClass: "confirmed",
        confidence: 0.92,
        basisClass: "USER_ATTESTED",
        provenanceClass: "REAL",
        sourceNodeId: anchor.id,
        targetNodeId: acc.id,
        summary: `Declared account "${acc.label}" (${acc.providerClass}) depends on verified mobile hub "${anchor.displayLabel}" (${acc.dependencyTypes.join(", ")}).`,
        evidenceIds: [],
        modelVersions: {
          declaration: "user-account-declaration-v1"
        }
      });
      if (rel) relationships.push(rel);
    }
  }

  // 3, 4, 5. Claims & hypotheses mapped to public_document_attribute, domain_public_infrastructure, username_verified_alias, phone_identity_relationship
  for (const claim of input.claims) {
    if (claim.workspaceId !== input.workspaceId || claim.evidenceIds.length === 0) {
      continue;
    }

    const hyp = hypothesisByClaimId.get(claim.id);
    if (hyp && (hyp.status === "rejected_namesake" || hyp.status === "rejected_by_user" || hyp.status === "contradicted")) {
      continue;
    }

    const tier: ResolutionTier = hyp?.resolutionTier ?? "T3";
    const { confidenceClass, confidence } = classifyFromTier(tier);
    const ct = claim.claimType.toLowerCase();
    const firstEv = claim.evidenceIds[0] ? evidenceById.get(claim.evidenceIds[0]) : undefined;
    const sc = (firstEv?.sourceClass ?? "").toLowerCase();

    if (ct.includes("domain") || ct.includes("cert") || ct.includes("dns") || sc.includes("rdap") || sc.includes("crt")) {
      const rel = makeRelationship({
        id: `rel_domain_${claim.id}`,
        kind: "domain_public_infrastructure",
        confidenceClass,
        confidence,
        basisClass: claim.basisClass,
        provenanceClass: claim.provenanceClass,
        sourceNodeId: claim.id,
        targetNodeId: claim.normalisedValueRef,
        summary: `Public infrastructure signal (${claim.displayValue}) classified at ${tier}.`,
        evidenceIds: claim.evidenceIds,
        modelVersions: hyp ? { resolver: hyp.modelVersion } : {}
      });
      if (rel) relationships.push(rel);
    } else if (ct.includes("handle") || ct.includes("username") || ct.includes("alias") || ct.includes("canary")) {
      const rel = makeRelationship({
        id: `rel_alias_${claim.id}`,
        kind: "username_verified_alias",
        confidenceClass,
        confidence,
        basisClass: claim.basisClass,
        provenanceClass: claim.provenanceClass,
        sourceNodeId: claim.id,
        targetNodeId: claim.normalisedValueRef,
        summary: `Handle/alias signal (${claim.displayValue}) associated at ${tier}.`,
        evidenceIds: claim.evidenceIds,
        modelVersions: hyp ? { resolver: hyp.modelVersion } : {}
      });
      if (rel) relationships.push(rel);
    } else if (ct.includes("phone") || ct.includes("mobile")) {
      const rel = makeRelationship({
        id: `rel_phone_claim_${claim.id}`,
        kind: "phone_identity_relationship",
        confidenceClass,
        confidence,
        basisClass: claim.basisClass,
        provenanceClass: claim.provenanceClass,
        sourceNodeId: claim.id,
        targetNodeId: claim.normalisedValueRef,
        summary: `Phone-linked identity signal (${claim.displayValue}) resolved at ${tier}.`,
        evidenceIds: claim.evidenceIds,
        modelVersions: hyp ? { resolver: hyp.modelVersion } : {}
      });
      if (rel) relationships.push(rel);
    } else if (ct.includes("email")) {
      const rel = makeRelationship({
        id: `rel_email_claim_${claim.id}`,
        kind: "email_account_dependency",
        confidenceClass,
        confidence,
        basisClass: claim.basisClass,
        provenanceClass: claim.provenanceClass,
        sourceNodeId: claim.id,
        targetNodeId: claim.normalisedValueRef,
        summary: `Email exposure signal (${claim.displayValue}) resolved at ${tier}.`,
        evidenceIds: claim.evidenceIds,
        modelVersions: hyp ? { resolver: hyp.modelVersion } : {}
      });
      if (rel) relationships.push(rel);
    } else {
      const rel = makeRelationship({
        id: `rel_doc_${claim.id}`,
        kind: "public_document_attribute",
        confidenceClass,
        confidence,
        basisClass: claim.basisClass,
        provenanceClass: claim.provenanceClass,
        sourceNodeId: claim.id,
        targetNodeId: claim.normalisedValueRef,
        summary: `Public document or attribute signal (${claim.displayValue}) resolved at ${tier}.`,
        evidenceIds: claim.evidenceIds,
        modelVersions: hyp ? { resolver: hyp.modelVersion } : {}
      });
      if (rel) relationships.push(rel);
    }
  }

  // 6. Historical-current continuity from bitemporal graph edges
  const historicalEdges = input.graphEdges.filter(
    (e) =>
      e.workspaceId === input.workspaceId &&
      e.evidenceIds.length > 0 &&
      (e.validTo !== undefined || e.supersededAt !== undefined)
  );
  const activeEdges = input.graphEdges.filter(
    (e) =>
      e.workspaceId === input.workspaceId &&
      e.evidenceIds.length > 0 &&
      e.validTo === undefined &&
      e.supersededAt === undefined
  );

  for (const hist of historicalEdges) {
    const matchingActive = activeEdges.find(
      (act) =>
        act.fromNodeId === hist.fromNodeId ||
        act.toNodeId === hist.toNodeId ||
        act.toNodeId === hist.fromNodeId
    );
    if (!matchingActive) continue;

    const isVerifiedRoot =
      verifiedAnchors.has(hist.fromNodeId) || verifiedAnchors.has(matchingActive.fromNodeId);
    const confidenceClass: RelationshipConfidenceClass = isVerifiedRoot
      ? "confirmed"
      : hist.confidence >= 0.6
        ? "plausible"
        : "unsupported_hypothesis";

    const rel = makeRelationship({
      id: `rel_continuity_${hist.id}_${matchingActive.id}`,
      kind: "historical_current_continuity",
      confidenceClass,
      confidence: Math.min(hist.confidence, matchingActive.confidence),
      basisClass: hist.basisClass === "OBSERVED" && matchingActive.basisClass === "OBSERVED" ? "OBSERVED" : "CORRELATED",
      provenanceClass: taintProvenance([hist.provenanceClass, matchingActive.provenanceClass]),
      sourceNodeId: hist.id,
      targetNodeId: matchingActive.id,
      summary: `Historical record (${hist.edgeType}) links to active observation (${matchingActive.edgeType}).`,
      evidenceIds: [...hist.evidenceIds, ...matchingActive.evidenceIds],
      modelVersions: {}
    });
    if (rel) relationships.push(rel);
  }

  // 7. Auth / recovery weaknesses from ALA results
  for (const ala of input.alaResults) {
    if (ala.workspaceId !== input.workspaceId) continue;

    const confidenceClass: RelationshipConfidenceClass =
      ala.resilienceClass === "UNMODELLABLE"
        ? "unsupported_hypothesis"
        : "plausible";

    const rel = makeRelationship({
      id: `rel_auth_weak_${ala.accountId}`,
      kind: "auth_recovery_weakness",
      confidenceClass,
      confidence: ala.confidence,
      basisClass: ala.basisClass,
      provenanceClass: ala.provenanceClass,
      sourceNodeId: ala.accountId,
      targetNodeId: ala.modelVersions.rfmModelId,
      summary: `Account ${ala.accountId} (${ala.providerClass}) evaluated at ${ala.resilienceClass}${ala.breakTier ? ` (break tier ${ala.breakTier})` : ""}; modelled from public RFM conditions.`,
      evidenceIds: ala.evidenceIds,
      modelVersions: {
        alaEngine: ala.modelVersions.alaEngine,
        rfmModelId: ala.modelVersions.rfmModelId,
        rfmVersion: ala.modelVersions.rfmVersion,
        kfdVersion: ala.modelVersions.kfdVersion
      }
    });
    if (rel) relationships.push(rel);
  }

  return relationships.sort((a, b) => a.relationshipId.localeCompare(b.relationshipId));
}
