import crypto from "node:crypto";
import type {
  AccountDeclarationRecord,
  AnchorRecord,
  ClaimRecord,
  EdgeType,
  EntityHypothesisRecord,
  EvidenceItemRecord,
  GraphEdgeRecord,
  ProvenanceClass
} from "@phantom/domain";

export interface BuildGraphEdgesInput {
  workspaceId: string;
  anchors: AnchorRecord[];
  accounts: AccountDeclarationRecord[];
  evidenceItems: EvidenceItemRecord[];
  claims: ClaimRecord[];
  hypotheses: EntityHypothesisRecord[];
  existingEdges?: GraphEdgeRecord[];
  nowIso: string;
}

function deterministicEdgeId(
  workspaceId: string,
  edgeType: EdgeType,
  fromNodeId: string,
  toNodeId: string
): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${workspaceId}|${edgeType}|${fromNodeId}|${toNodeId}`)
    .digest("hex")
    .slice(0, 20);
  return `edg_${hash}`;
}

function taintProvenance(list: ProvenanceClass[]): ProvenanceClass {
  if (list.includes("SYNTHETIC")) return "SYNTHETIC";
  if (list.includes("PLANTED")) return "PLANTED";
  return "REAL";
}

/**
 * Deterministically synthesises bitemporal GraphEdgeRecords from evidence-backed claims,
 * hypotheses, anchors, and declared accounts (I.2).
 * Strictly enforces N4: never emits an edge with empty evidenceIds.
 */
export function buildGraphEdges(input: BuildGraphEdgesInput): GraphEdgeRecord[] {
  const evidenceById = new Map<string, EvidenceItemRecord>();
  for (const ev of input.evidenceItems) {
    if (ev.workspaceId === input.workspaceId && ev.redactionStatus !== "rejected") {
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

  const verifiedAnchors = input.anchors.filter(
    (a) => a.workspaceId === input.workspaceId && a.status === "verified"
  );

  const edgesById = new Map<string, GraphEdgeRecord>();

  const addEdge = (edge: GraphEdgeRecord): void => {
    if (edge.evidenceIds.length === 0) return; // N4
    const existing = edgesById.get(edge.id);
    if (!existing) {
      edgesById.set(edge.id, edge);
    } else {
      edgesById.set(edge.id, {
        ...existing,
        evidenceIds: Array.from(new Set([...existing.evidenceIds, ...edge.evidenceIds])).sort(),
        provenanceClass: taintProvenance([existing.provenanceClass, edge.provenanceClass])
      });
    }
  };

  // Claim-driven edges (MENTIONS_ANCHOR, PUBLISHED_ON, OBSERVED_ALIAS_SIGNAL, POSSIBLE_IMPERSONATION, CONTRADICTS)
  for (const claim of input.claims) {
    if (claim.workspaceId !== input.workspaceId || claim.evidenceIds.length === 0) continue;
    const hyp = hypothesisByClaimId.get(claim.id);
    const firstEv = claim.evidenceIds[0] ? evidenceById.get(claim.evidenceIds[0]) : undefined;
    const validFrom = firstEv?.observedAt ?? firstEv?.retrievedAt ?? claim.createdAt;
    const temporalPrecision = firstEv?.temporalPrecision ?? "unknown";
    const confidence = hyp?.confidence ?? 0.5;
    const ct = claim.claimType.toLowerCase();

    if (hyp?.status === "contradicted") {
      addEdge({
        id: deterministicEdgeId(input.workspaceId, "CONTRADICTS", claim.id, input.workspaceId),
        workspaceId: input.workspaceId,
        fromNodeId: claim.id,
        toNodeId: input.workspaceId,
        edgeType: "CONTRADICTS",
        validFrom,
        recordedAt: input.nowIso,
        temporalPrecision,
        confidence,
        evidenceIds: claim.evidenceIds,
        provenanceClass: claim.provenanceClass,
        basisClass: claim.basisClass
      });
      continue;
    }

    if (hyp?.status === "rejected_namesake" || hyp?.status === "rejected_by_user") {
      continue;
    }

    // PUBLISHED_ON edge to canonical source domain/class
    const sourceNode = firstEv?.sourceClass ?? "public_source";
    addEdge({
      id: deterministicEdgeId(input.workspaceId, "PUBLISHED_ON", claim.id, sourceNode),
      workspaceId: input.workspaceId,
      fromNodeId: claim.id,
      toNodeId: sourceNode,
      edgeType: "PUBLISHED_ON",
      validFrom,
      recordedAt: input.nowIso,
      temporalPrecision,
      confidence,
      evidenceIds: claim.evidenceIds,
      provenanceClass: claim.provenanceClass,
      basisClass: claim.basisClass
    });

    // Link to matched verified anchor if T0/T1 or exact value match
    const matchedAnchor = verifiedAnchors.find(
      (a) =>
        a.displayLabel.toLowerCase() === claim.normalisedValueRef.toLowerCase() ||
        claim.displayValue.toLowerCase().includes(a.displayLabel.toLowerCase())
    );
    if (matchedAnchor) {
      addEdge({
        id: deterministicEdgeId(
          input.workspaceId,
          "MENTIONS_ANCHOR",
          claim.id,
          matchedAnchor.id
        ),
        workspaceId: input.workspaceId,
        fromNodeId: claim.id,
        toNodeId: matchedAnchor.id,
        edgeType: "MENTIONS_ANCHOR",
        validFrom,
        recordedAt: input.nowIso,
        temporalPrecision,
        confidence,
        evidenceIds: claim.evidenceIds,
        provenanceClass: claim.provenanceClass,
        basisClass: claim.basisClass
      });
    }

    if (ct.includes("alias") || ct.includes("canary") || ct.includes("handle")) {
      addEdge({
        id: deterministicEdgeId(
          input.workspaceId,
          "OBSERVED_ALIAS_SIGNAL",
          claim.id,
          claim.normalisedValueRef
        ),
        workspaceId: input.workspaceId,
        fromNodeId: claim.id,
        toNodeId: claim.normalisedValueRef,
        edgeType: "OBSERVED_ALIAS_SIGNAL",
        validFrom,
        recordedAt: input.nowIso,
        temporalPrecision,
        confidence,
        evidenceIds: claim.evidenceIds,
        provenanceClass: claim.provenanceClass,
        basisClass: claim.basisClass
      });
    }

    // N7: Lookalike domain candidates use POSSIBLE_IMPERSONATION (never verified accusation)
    if (ct.includes("lookalike")) {
      addEdge({
        id: deterministicEdgeId(
          input.workspaceId,
          "POSSIBLE_IMPERSONATION",
          claim.id,
          claim.normalisedValueRef
        ),
        workspaceId: input.workspaceId,
        fromNodeId: claim.id,
        toNodeId: claim.normalisedValueRef,
        edgeType: "POSSIBLE_IMPERSONATION",
        validFrom,
        recordedAt: input.nowIso,
        temporalPrecision,
        confidence: Math.min(confidence, 0.5),
        evidenceIds: claim.evidenceIds,
        provenanceClass: claim.provenanceClass,
        basisClass: "CORRELATED"
      });
    }
  }

  // Anchor-linked recovery dependency edges (when workspace has accepted evidence for provenance)
  const fallbackEvIds = Array.from(evidenceById.keys()).slice(0, 1);
  if (fallbackEvIds.length > 0) {
    const fallbackProv = taintProvenance(
      fallbackEvIds
        .map((id) => evidenceById.get(id)?.provenanceClass)
        .filter((p): p is ProvenanceClass => Boolean(p))
    );
    for (const acc of input.accounts) {
      if (acc.workspaceId !== input.workspaceId || !acc.dependsOnAnchorId) continue;
      const anchor = verifiedAnchors.find((a) => a.id === acc.dependsOnAnchorId);
      if (!anchor) continue;
      addEdge({
        id: deterministicEdgeId(
          input.workspaceId,
          "RECOVERY_DEPENDENCY",
          anchor.id,
          acc.id
        ),
        workspaceId: input.workspaceId,
        fromNodeId: anchor.id,
        toNodeId: acc.id,
        edgeType: "RECOVERY_DEPENDENCY",
        validFrom: acc.declaredAt,
        recordedAt: input.nowIso,
        temporalPrecision: "exact",
        confidence: 0.95,
        evidenceIds: fallbackEvIds,
        provenanceClass: fallbackProv,
        basisClass: "USER_ATTESTED"
      });
    }
  }

  // Supersede prior active edges that are no longer observed in current set
  for (const prev of input.existingEdges ?? []) {
    if (prev.workspaceId !== input.workspaceId) continue;
    if (!edgesById.has(prev.id) && !prev.supersededAt) {
      edgesById.set(prev.id, {
        ...prev,
        supersededAt: input.nowIso,
        validTo: prev.validTo ?? input.nowIso
      });
    }
  }

  return Array.from(edgesById.values()).sort((a, b) => a.id.localeCompare(b.id));
}
