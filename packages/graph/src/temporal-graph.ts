import type {
  AccountDeclarationRecord,
  AnchorRecord,
  BasisClass,
  ClaimRecord,
  EdgeType,
  EntityHypothesisRecord,
  GraphEdgeRecord,
  HypothesisStatus,
  ProvenanceClass,
  ResolutionTier,
  TemporalPrecision
} from "@phantom/domain";

export type GraphNodeKind = "anchor" | "account" | "claim" | "hypothesis";

export interface TemporalGraphNode {
  id: string;
  workspaceId: string;
  kind: GraphNodeKind;
  label: string;
  verified: boolean;
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
  resolutionTier?: ResolutionTier;
  hypothesisStatus?: HypothesisStatus;
  metadata: Record<string, string | number | boolean | null>;
}

export interface TemporalGraphEdge extends GraphEdgeRecord {
  /** §14.5: Verified ownership is solid; unverified/candidate edges are dashed. */
  lineStyle: "solid" | "dashed";
  isHistorical: boolean;
  isSourceFact: boolean;
}

export interface TemporalGraph {
  workspaceId: string;
  nodes: TemporalGraphNode[];
  edges: TemporalGraphEdge[];
  edgeCountsByType: Record<EdgeType, number>;
  skippedEdgesWithoutEvidence: number;
}

export interface GraphAsOfQuery {
  validAt: string;
  recordedAt?: string;
}

const ALL_EDGE_TYPES: readonly EdgeType[] = [
  "OWNED_ANCHOR",
  "MENTIONS_ANCHOR",
  "PUBLISHED_ON",
  "ASSOCIATED_WITH",
  "RECOVERY_DEPENDENCY",
  "OBSERVED_ALIAS_SIGNAL",
  "POSSIBLE_IMPERSONATION",
  "CONTRADICTS"
];

function emptyEdgeCounts(): Record<EdgeType, number> {
  return {
    OWNED_ANCHOR: 0,
    MENTIONS_ANCHOR: 0,
    PUBLISHED_ON: 0,
    ASSOCIATED_WITH: 0,
    RECOVERY_DEPENDENCY: 0,
    OBSERVED_ALIAS_SIGNAL: 0,
    POSSIBLE_IMPERSONATION: 0,
    CONTRADICTS: 0
  };
}

/**
 * Builds a bitemporal, provenance-labelled relational graph (§14.5).
 * Enforces N4 (edges without evidenceIds are excluded) and distinguishes
 * verified ownership from candidate associations.
 */
export function buildTemporalGraph(
  workspaceId: string,
  anchors: AnchorRecord[],
  accounts: AccountDeclarationRecord[],
  claims: ClaimRecord[],
  hypotheses: EntityHypothesisRecord[],
  edges: GraphEdgeRecord[]
): TemporalGraph {
  const nodes: TemporalGraphNode[] = [];
  const verifiedAnchorIds = new Set<string>();

  for (const anchor of anchors) {
    if (anchor.workspaceId !== workspaceId) continue;
    const isVerified = anchor.status === "verified";
    if (isVerified) {
      verifiedAnchorIds.add(anchor.id);
    }
    nodes.push({
      id: anchor.id,
      workspaceId,
      kind: "anchor",
      label: anchor.displayLabel,
      verified: isVerified,
      provenanceClass: "REAL",
      basisClass: isVerified ? "OBSERVED" : "USER_ATTESTED",
      metadata: {
        anchorType: anchor.anchorType,
        status: anchor.status
      }
    });
  }

  for (const account of accounts) {
    if (account.workspaceId !== workspaceId) continue;
    nodes.push({
      id: account.id,
      workspaceId,
      kind: "account",
      label: account.label,
      verified: true,
      provenanceClass: "REAL",
      basisClass: "USER_ATTESTED",
      metadata: {
        providerClass: account.providerClass,
        criticalityClass: account.criticalityClass,
        dependsOnAnchorId: account.dependsOnAnchorId ?? null
      }
    });
  }

  for (const claim of claims) {
    if (claim.workspaceId !== workspaceId) continue;
    if (claim.evidenceIds.length === 0) continue; // N4
    nodes.push({
      id: claim.id,
      workspaceId,
      kind: "claim",
      label: claim.displayValue,
      verified: claim.resolutionStatus === "resolved",
      provenanceClass: claim.provenanceClass,
      basisClass: claim.basisClass,
      metadata: {
        claimType: claim.claimType,
        resolutionStatus: claim.resolutionStatus
      }
    });
  }

  for (const hyp of hypotheses) {
    if (hyp.workspaceId !== workspaceId) continue;
    if (hyp.evidenceIds.length === 0) continue; // N4
    nodes.push({
      id: hyp.id,
      workspaceId,
      kind: "hypothesis",
      label: hyp.displayLabel,
      verified: hyp.status === "confirmed_by_user",
      provenanceClass: hyp.provenanceClass,
      basisClass: hyp.basisClass,
      resolutionTier: hyp.resolutionTier,
      hypothesisStatus: hyp.status,
      metadata: {
        entityKind: hyp.entityKind,
        modelVersion: hyp.modelVersion,
        confidence: hyp.confidence
      }
    });
  }

  const edgeCountsByType = emptyEdgeCounts();
  const graphEdges: TemporalGraphEdge[] = [];
  let skippedEdgesWithoutEvidence = 0;

  for (const edge of edges) {
    if (edge.workspaceId !== workspaceId) continue;
    if (edge.evidenceIds.length === 0) {
      skippedEdgesWithoutEvidence += 1;
      continue;
    }

    if (!ALL_EDGE_TYPES.includes(edge.edgeType)) continue;

    const isVerifiedOwnership =
      edge.edgeType === "OWNED_ANCHOR" &&
      (verifiedAnchorIds.has(edge.toNodeId) || verifiedAnchorIds.has(edge.fromNodeId));

    const lineStyle: "solid" | "dashed" =
      isVerifiedOwnership || edge.edgeType === "RECOVERY_DEPENDENCY"
        ? "solid"
        : "dashed";

    const isHistorical = Boolean(edge.validTo || edge.supersededAt);
    const isSourceFact = edge.basisClass === "OBSERVED";

    edgeCountsByType[edge.edgeType] += 1;

    graphEdges.push({
      ...edge,
      lineStyle,
      isHistorical,
      isSourceFact
    });
  }

  // Deterministic ordering
  nodes.sort((a, b) => a.id.localeCompare(b.id));
  graphEdges.sort((a, b) => a.id.localeCompare(b.id));

  return {
    workspaceId,
    nodes,
    edges: graphEdges,
    edgeCountsByType,
    skippedEdgesWithoutEvidence
  };
}

/**
 * Bitemporal point-in-time query over graph edges (§14.5).
 * Evaluates both valid time (validFrom/validTo) and transaction/record time (recordedAt/supersededAt).
 */
export function queryGraphAsOf<T extends GraphEdgeRecord>(
  edges: T[],
  asOf: string | GraphAsOfQuery
): T[] {
  const validAt = typeof asOf === "string" ? asOf : asOf.validAt;
  const recordedAt = typeof asOf === "string" ? asOf : (asOf.recordedAt ?? asOf.validAt);

  return edges.filter((edge) => {
    if (edge.recordedAt > recordedAt) return false;
    if (edge.supersededAt !== undefined && edge.supersededAt <= recordedAt) {
      return false;
    }
    if (edge.validFrom !== undefined && edge.validFrom > validAt) {
      return false;
    }
    if (edge.validTo !== undefined && edge.validTo <= validAt) {
      return false;
    }
    return true;
  });
}

export interface ExposurePropagationWindow {
  edgeId: string;
  edgeType: EdgeType;
  fromNodeId: string;
  toNodeId: string;
  observedAt?: string;
  validFrom?: string;
  validTo?: string;
  recordedAt: string;
  supersededAt?: string;
  temporalPrecision: TemporalPrecision;
  provenanceClass: ProvenanceClass;
  basisClass: BasisClass;
  evidenceIds: string[];
  windowKind: "exact_observation" | "bounded_window" | "recorded_only";
  isActive: boolean;
}

export interface ExposurePropagationTimelineOptions {
  /** Optional map of evidenceId -> observedAt ISO timestamp from EvidenceItemRecord. */
  evidenceObservedAtById?: Record<string, string>;
}

/**
 * Builds an ordered exposure propagation timeline (§6.3, §14.5) from bitemporal graph edges.
 * Capture/valid dates bound observation windows without conflating retrieval time with first appearance.
 */
export function buildExposurePropagationTimeline(
  edges: GraphEdgeRecord[],
  options: ExposurePropagationTimelineOptions = {}
): ExposurePropagationWindow[] {
  const observedMap = options.evidenceObservedAtById ?? {};
  const windows: ExposurePropagationWindow[] = [];

  for (const edge of edges) {
    if (edge.evidenceIds.length === 0) continue; // N4

    // Pick earliest evidenced observedAt if supplied
    const observedDates = edge.evidenceIds
      .map((id) => observedMap[id])
      .filter((d): d is string => typeof d === "string" && d.length > 0)
      .sort((a, b) => a.localeCompare(b));
    const observedAt = observedDates[0];

    const windowKind: ExposurePropagationWindow["windowKind"] =
      observedAt !== undefined && edge.temporalPrecision === "exact"
        ? "exact_observation"
        : edge.validFrom !== undefined || observedAt !== undefined
          ? "bounded_window"
          : "recorded_only";

    windows.push({
      edgeId: edge.id,
      edgeType: edge.edgeType,
      fromNodeId: edge.fromNodeId,
      toNodeId: edge.toNodeId,
      observedAt,
      validFrom: edge.validFrom,
      validTo: edge.validTo,
      recordedAt: edge.recordedAt,
      supersededAt: edge.supersededAt,
      temporalPrecision: edge.temporalPrecision,
      provenanceClass: edge.provenanceClass,
      basisClass: edge.basisClass,
      evidenceIds: [...edge.evidenceIds].sort(),
      windowKind,
      isActive: edge.validTo === undefined && edge.supersededAt === undefined
    });
  }

  return windows.sort((a, b) => {
    const keyA = a.observedAt ?? a.validFrom ?? a.recordedAt;
    const keyB = b.observedAt ?? b.validFrom ?? b.recordedAt;
    const cmp = keyA.localeCompare(keyB);
    if (cmp !== 0) return cmp;
    return a.edgeId.localeCompare(b.edgeId);
  });
}

export type { TemporalPrecision };
