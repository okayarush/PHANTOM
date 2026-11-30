import type {
  AccountDeclarationRecord,
  AdvisoryIntelligenceRecord,
  AnchorRecord,
  ConsentRecord,
  EntityHypothesisRecord,
  EvidenceItemRecord,
  FindingRecord,
  GraphEdgeRecord,
  ProvenanceClass,
  RecommendationRecord,
  ScenarioAssessmentRecord
} from "@phantom/domain";
import type { StructuralWeaknessModel } from "@phantom/graph";
import type { CrossSourceDiscovery, IntelligenceAssessmentReport } from "@phantom/synthesis";
import type { DefensiveReasoningService } from "@phantom/safety";

export type IdentityMapCertainty = "confirmed" | "plausible" | "uncertain" | "contradicted";

export interface IdentityMapNode {
  id: string;
  kind: "self" | "anchor" | "account" | "exposure" | "hypothesis" | "source";
  subKind: string;
  label: string;
  subtitle: string;
  certainty: IdentityMapCertainty;
  status: string;
  provenanceClass: ProvenanceClass;
  basisClass: string;
  severity?: string;
  confidence?: number;
  resolutionTier?: string;
  resilienceClass?: string;
  isSpof?: boolean;
  whyItMatters: string;
  evidenceIds: string[];
  technicalMeta: Record<string, string | number | boolean | string[] | undefined>;
}

export interface IdentityMapRelationship {
  id: string;
  from: string;
  to: string;
  kind: string;
  label: string;
  certainty: IdentityMapCertainty;
  amplifiesRisk: boolean;
  whyItMatters: string;
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
  basisClass: string;
  confidence: number;
}

export interface IdentityMapCluster {
  id: string;
  title: string;
  summary: string;
  whyCombinedMatters: string;
  nodeIds: string[];
  evidenceIds: string[];
  severity: string;
  provenanceClass: ProvenanceClass;
}

export interface IdentityMapResponse {
  generatedAt: string;
  nodes: IdentityMapNode[];
  relationships: IdentityMapRelationship[];
  convergenceClusters: IdentityMapCluster[];
  coverageSummary: {
    verifiedAnchorsCount: number;
    declaredAccountsCount: number;
    exposuresCount: number;
    candidateHypothesesCount: number;
    checkedSources: string[];
    uncheckedCount: number;
    unsupportedCount: number;
    weakestProvenance: ProvenanceClass;
    disclaimer: string;
  };
}

const PROVENANCE_RANK: Record<ProvenanceClass, number> = {
  SYNTHETIC: 0,
  PLANTED: 1,
  SIMULATED: 2,
  REAL: 3
};

function weakestProv(items: Array<ProvenanceClass | undefined>): ProvenanceClass {
  let weakest: ProvenanceClass = "REAL";
  for (const p of items) {
    if (!p) continue;
    if (PROVENANCE_RANK[p] < PROVENANCE_RANK[weakest]) {
      weakest = p;
    }
  }
  return weakest;
}

function certaintyFromHypothesis(h: EntityHypothesisRecord): IdentityMapCertainty {
  if (h.status === "confirmed_by_user") return "confirmed";
  if (h.status === "rejected_by_user" || h.status === "rejected_namesake") return "contradicted";
  if (h.resolutionTier === "T0" || h.resolutionTier === "T1") return "plausible";
  return "uncertain";
}

function certaintyFromConfidence(conf: number, basis: string): IdentityMapCertainty {
  if (basis === "USER_ATTESTED" || conf >= 0.85) return "confirmed";
  if (conf >= 0.55) return "plausible";
  return "uncertain";
}

function plainAnchorKind(t: string): string {
  switch (t) {
    case "email":
      return "Email address";
    case "phone":
      return "Phone number";
    case "handle":
      return "Username / handle";
    case "domain":
      return "Domain / website";
    default:
      return "Identity anchor";
  }
}

export function buildIdentityMap(input: {
  anchors: AnchorRecord[];
  accounts: AccountDeclarationRecord[];
  hypotheses: EntityHypothesisRecord[];
  edges: GraphEdgeRecord[];
  findings: FindingRecord[];
  evidence: EvidenceItemRecord[];
  discoveries: CrossSourceDiscovery[];
  weaknesses: StructuralWeaknessModel;
  latestAssessment: IntelligenceAssessmentReport | null;
}): IdentityMapResponse {
  const nodes: IdentityMapNode[] = [];
  const nodeIds = new Set<string>();
  const relationships: IdentityMapRelationship[] = [];
  const relIds = new Set<string>();
  const convergenceClusters: IdentityMapCluster[] = [];

  const addNode = (n: IdentityMapNode) => {
    if (nodeIds.has(n.id)) return;
    nodeIds.add(n.id);
    nodes.push(n);
  };

  const addRel = (r: IdentityMapRelationship) => {
    if (relIds.has(r.id) || r.from === r.to) return;
    if (!nodeIds.has(r.from) || !nodeIds.has(r.to)) return;
    relIds.add(r.id);
    relationships.push(r);
  };

  const evById = new Map(input.evidence.map((e) => [e.id, e]));
  const spofById = new Map(
    input.weaknesses.hubs.filter((h) => h.isSinglePointOfFailure).map((h) => [h.hubId, h])
  );
  const weaknessByAccountId = new Map(
    (input.latestAssessment?.authAndRecoveryWeaknesses ?? []).map((w) => [w.accountId, w])
  );

  const allProvenances: ProvenanceClass[] = [
    ...input.findings.map((f) => f.provenanceClass),
    ...input.evidence.map((e) => e.provenanceClass),
    ...input.hypotheses.map((h) => h.provenanceClass)
  ];
  const weakest = allProvenances.length > 0 ? weakestProv(allProvenances) : "SYNTHETIC";

  // 1. Central self node
  addNode({
    id: "self",
    kind: "self",
    subKind: "identity_core",
    label: "Your Identity",
    subtitle: `${input.anchors.filter((a) => a.status === "verified").length} verified anchors · ${input.accounts.length} services`,
    certainty: "confirmed",
    status: "active",
    provenanceClass: weakest,
    basisClass: "USER_ATTESTED",
    whyItMatters:
      "Your verified anchors and declared services form the core of how PHANTOM maps what the internet knows about you.",
    evidenceIds: [],
    technicalMeta: {
      verifiedAnchors: input.anchors.filter((a) => a.status === "verified").length,
      declaredAccounts: input.accounts.length
    }
  });

  // 2. Anchor nodes
  for (const anchor of input.anchors) {
    const spof = spofById.get(anchor.id);
    addNode({
      id: anchor.id,
      kind: "anchor",
      subKind: anchor.anchorType,
      label: anchor.displayLabel,
      subtitle: plainAnchorKind(anchor.anchorType),
      certainty: anchor.status === "verified" ? "confirmed" : "uncertain",
      status: anchor.status,
      provenanceClass: "REAL",
      basisClass: "USER_ATTESTED",
      isSpof: Boolean(spof),
      whyItMatters: spof
        ? spof.spofReason ??
          `Multiple accounts depend on this ${plainAnchorKind(anchor.anchorType).toLowerCase()} for recovery or sign-in.`
        : anchor.status === "verified"
          ? `Verified ${plainAnchorKind(anchor.anchorType).toLowerCase()} used to check for linked exposures.`
          : `Pending verification — verify ownership before scanning with this anchor.`,
      evidenceIds: [],
      technicalMeta: {
        anchorType: anchor.anchorType,
        status: anchor.status,
        transitiveDependents: spof?.transitiveDependentCount
      }
    });

    addRel({
      id: `rel_self_${anchor.id}`,
      from: "self",
      to: anchor.id,
      kind: "verified_anchor",
      label: anchor.status === "verified" ? "Verified anchor" : "Pending anchor",
      certainty: anchor.status === "verified" ? "confirmed" : "uncertain",
      amplifiesRisk: Boolean(spof),
      whyItMatters: spof
        ? `This ${plainAnchorKind(anchor.anchorType).toLowerCase()} acts as a central recovery hub for ${spof.transitiveDependentCount} service(s).`
        : "Directly belongs to your workspace.",
      evidenceIds: [],
      provenanceClass: "REAL",
      basisClass: "USER_ATTESTED",
      confidence: anchor.status === "verified" ? 1 : 0.4
    });
  }

  // 3. Declared account nodes
  for (const acc of input.accounts) {
    const w = weaknessByAccountId.get(acc.id);
    const spof = spofById.get(acc.id);
    addNode({
      id: acc.id,
      kind: "account",
      subKind: acc.providerClass,
      label: acc.label,
      subtitle: acc.providerClass.replace(/_/g, " "),
      certainty: "confirmed",
      status: "declared",
      provenanceClass: "REAL",
      basisClass: "USER_ATTESTED",
      resilienceClass: w?.resilienceClass,
      isSpof: Boolean(spof),
      whyItMatters: w
        ? `Current protection level: ${w.resilienceClass}. ${w.lastWall.length ? `Remaining guard: ${w.lastWall.join(", ").replace(/_/g, " ")}.` : "No independent barrier modelled."}`
        : `Declared service with ${acc.dependencyTypes.join(", ") || "standard"} dependencies.`,
      evidenceIds: [],
      technicalMeta: {
        providerClass: acc.providerClass,
        criticalityClass: acc.criticalityClass,
        dependencyTypes: acc.dependencyTypes,
        resilienceClass: w?.resilienceClass,
        breakTier: w?.breakTier
      }
    });

    if (acc.dependsOnAnchorId && nodeIds.has(acc.dependsOnAnchorId)) {
      addRel({
        id: `rel_dep_${acc.dependsOnAnchorId}_${acc.id}`,
        from: acc.dependsOnAnchorId,
        to: acc.id,
        kind: "recovery_dependency",
        label: acc.dependencyTypes.includes("recovery-channel")
          ? "Recovery link"
          : "Sign-in / OTP link",
        certainty: "confirmed",
        amplifiesRisk: Boolean(spofById.get(acc.dependsOnAnchorId)),
        whyItMatters: `${acc.label} relies on this anchor for ${acc.dependencyTypes.join(" and ").replace(/-/g, " ") || "access"}. If the anchor is exposed or targeted, this service may be affected.`,
        evidenceIds: [],
        provenanceClass: "REAL",
        basisClass: "USER_ATTESTED",
        confidence: 1
      });
    } else {
      addRel({
        id: `rel_self_${acc.id}`,
        from: "self",
        to: acc.id,
        kind: "declared_service",
        label: "Declared service",
        certainty: "confirmed",
        amplifiesRisk: false,
        whyItMatters: `You declared ${acc.label} as one of your digital services.`,
        evidenceIds: [],
        provenanceClass: "REAL",
        basisClass: "USER_ATTESTED",
        confidence: 1
      });
    }
  }

  // 4. Checked source nodes (derived strictly from evidence items)
  const sourceByConnector = new Map<string, EvidenceItemRecord[]>();
  for (const ev of input.evidence) {
    const list = sourceByConnector.get(ev.connectorId) ?? [];
    list.push(ev);
    sourceByConnector.set(ev.connectorId, list);
  }
  for (const [connectorId, evList] of sourceByConnector.entries()) {
    const srcNodeId = `src_${connectorId}`;
    const srcProv = weakestProv(evList.map((e) => e.provenanceClass));
    addNode({
      id: srcNodeId,
      kind: "source",
      subKind: connectorId,
      label: connectorId.replace(/_/g, " "),
      subtitle: `${evList.length} evidence record${evList.length === 1 ? "" : "s"}`,
      certainty: "confirmed",
      status: "checked",
      provenanceClass: srcProv,
      basisClass: "OBSERVED",
      whyItMatters: `Source checked by PHANTOM during your scan (${evList.length} recorded observation${evList.length === 1 ? "" : "s"}).`,
      evidenceIds: evList.map((e) => e.id),
      technicalMeta: {
        connectorId,
        sourceClasses: Array.from(new Set(evList.map((e) => e.sourceClass)))
      }
    });
  }

  // 5. Exposure / finding nodes & evidence-backed links
  for (const f of input.findings) {
    const fEvidence = f.evidenceIds.map((id) => evById.get(id)).filter((e): e is EvidenceItemRecord => Boolean(e));
    const connectorIds = Array.from(new Set(fEvidence.map((e) => e.connectorId)));
    addNode({
      id: f.id,
      kind: "exposure",
      subKind: f.findingType,
      label: f.title,
      subtitle: `${f.severity} attention · ${connectorIds[0]?.replace(/_/g, " ") ?? "Checked source"}`,
      certainty: certaintyFromConfidence(f.confidence, f.basisClass),
      status: "observed",
      provenanceClass: f.provenanceClass,
      basisClass: f.basisClass,
      severity: f.severity,
      confidence: f.confidence,
      resilienceClass: f.resilienceClass,
      whyItMatters: f.summary,
      evidenceIds: f.evidenceIds,
      technicalMeta: {
        findingType: f.findingType,
        severity: f.severity,
        confidence: f.confidence,
        resilienceClass: f.resilienceClass,
        breakTier: f.breakTier,
        assumptionIds: f.assumptionIds
      }
    });

    if (f.accountId && nodeIds.has(f.accountId)) {
      addRel({
        id: `rel_finding_acc_${f.id}_${f.accountId}`,
        from: f.accountId,
        to: f.id,
        kind: "account_exposure",
        label: "Affects service",
        certainty: certaintyFromConfidence(f.confidence, f.basisClass),
        amplifiesRisk: f.severity === "Critical" || f.severity === "High",
        whyItMatters: f.summary,
        evidenceIds: f.evidenceIds,
        provenanceClass: f.provenanceClass,
        basisClass: f.basisClass,
        confidence: f.confidence
      });
    } else if (input.anchors[0] && f.evidenceIds.length > 0) {
      // Link finding to the source(s) that observed it, and to the first matching anchor only if evidence/graph supports it
      for (const cid of connectorIds) {
        addRel({
          id: `rel_src_finding_${cid}_${f.id}`,
          from: `src_${cid}`,
          to: f.id,
          kind: "observed_in_source",
          label: "Found in source",
          certainty: certaintyFromConfidence(f.confidence, f.basisClass),
          amplifiesRisk: f.severity === "Critical" || f.severity === "High",
          whyItMatters: `Observed in ${cid.replace(/_/g, " ")} with ${f.evidenceIds.length} evidence item(s).`,
          evidenceIds: f.evidenceIds,
          provenanceClass: f.provenanceClass,
          basisClass: f.basisClass,
          confidence: f.confidence
        });
      }
    }

    for (const cid of connectorIds) {
      addRel({
        id: `rel_finding_src_${f.id}_${cid}`,
        from: f.id,
        to: `src_${cid}`,
        kind: "observed_in_source",
        label: "Observed in",
        certainty: certaintyFromConfidence(f.confidence, f.basisClass),
        amplifiesRisk: false,
        whyItMatters: `Recorded by ${cid.replace(/_/g, " ")}.`,
        evidenceIds: f.evidenceIds,
        provenanceClass: f.provenanceClass,
        basisClass: f.basisClass,
        confidence: f.confidence
      });
    }
  }

  // 6. Candidate identity hypothesis nodes
  for (const h of input.hypotheses) {
    const cert = certaintyFromHypothesis(h);
    const hEv = h.evidenceIds.map((id) => evById.get(id)).filter((e): e is EvidenceItemRecord => Boolean(e));
    addNode({
      id: h.id,
      kind: "hypothesis",
      subKind: h.entityKind,
      label: h.displayLabel,
      subtitle:
        cert === "confirmed"
          ? "Confirmed by you"
          : cert === "contradicted"
            ? "Marked not you"
            : "Possible match · needs review",
      certainty: cert,
      status: h.status,
      provenanceClass: h.provenanceClass,
      basisClass: h.basisClass,
      confidence: h.confidence,
      resolutionTier: h.resolutionTier,
      whyItMatters:
        h.rejectionReason ??
        `PHANTOM found a ${h.entityKind.replace(/_/g, " ")} that may belong to you (${Math.round(h.confidence * 100)}% match). Confirm or reject it so your map stays accurate.`,
      evidenceIds: h.evidenceIds,
      technicalMeta: {
        entityKind: h.entityKind,
        resolutionTier: h.resolutionTier,
        status: h.status,
        modelVersion: h.modelVersion
      }
    });

    for (const ev of hEv) {
      addRel({
        id: `rel_hyp_src_${h.id}_${ev.connectorId}`,
        from: `src_${ev.connectorId}`,
        to: h.id,
        kind: "candidate_discovery",
        label: cert === "confirmed" ? "Confirmed match" : "Possible match",
        certainty: cert,
        amplifiesRisk: false,
        whyItMatters: `Candidate profile or reference found in ${ev.connectorId.replace(/_/g, " ")}.`,
        evidenceIds: h.evidenceIds,
        provenanceClass: h.provenanceClass,
        basisClass: h.basisClass,
        confidence: h.confidence
      });
    }
  }

  // 7. Persisted graph edges (strictly from repos.graph.listEdges)
  for (const edge of input.edges) {
    addRel({
      id: edge.id,
      from: edge.fromNodeId,
      to: edge.toNodeId,
      kind: edge.edgeType,
      label: edge.edgeType.replace(/_/g, " "),
      certainty: certaintyFromConfidence(edge.confidence, edge.basisClass),
      amplifiesRisk: edge.edgeType === "exposes" || edge.edgeType === "shares_recovery",
      whyItMatters: `Evidence-supported ${edge.edgeType.replace(/_/g, " ")} relationship.`,
      evidenceIds: edge.evidenceIds,
      provenanceClass: edge.provenanceClass,
      basisClass: edge.basisClass,
      confidence: edge.confidence
    });
  }

  // 8. Cross-exposure convergence clusters (from actual discoveries & assessment relationships)
  for (const d of input.discoveries) {
    const relatedNodes = nodes
      .filter(
        (n) =>
          n.kind === "exposure" ||
          n.kind === "anchor" ||
          (n.kind === "account" && n.isSpof)
      )
      .slice(0, 4);
    const evIds = d.evidenceIds ?? [];
    if (relatedNodes.length >= 2) {
      convergenceClusters.push({
        id: d.id,
        title: d.title,
        summary: d.summary,
        whyCombinedMatters:
          "When separate pieces of public or exposed information connect to the same anchor or service, they create a wider target for impersonation or account recovery abuse than any single item alone.",
        nodeIds: relatedNodes.map((n) => n.id),
        evidenceIds: evIds,
        severity: d.severity ?? "High",
        provenanceClass: d.provenanceClass ?? weakest
      });
    }
  }

  for (const cr of input.latestAssessment?.crossExposureRelationships ?? []) {
    const involvedIds = [cr.sourceNodeId, cr.targetNodeId].filter((id) => nodeIds.has(id));
    if (involvedIds.length >= 2) {
      for (let i = 0; i < involvedIds.length - 1; i++) {
        addRel({
          id: `rel_conv_${cr.relationshipId}_${i}`,
          from: involvedIds[i]!,
          to: involvedIds[i + 1]!,
          kind: cr.kind,
          label: "Combines exposure",
          certainty: cr.confidence >= 0.8 ? "confirmed" : "plausible",
          amplifiesRisk: true,
          whyItMatters: cr.summary,
          evidenceIds: cr.evidenceIds,
          provenanceClass: cr.provenanceClass,
          basisClass: cr.basisClass,
          confidence: cr.confidence
        });
      }
      convergenceClusters.push({
        id: cr.relationshipId,
        title: cr.kind.replace(/_/g, " "),
        summary: cr.summary,
        whyCombinedMatters: cr.summary,
        nodeIds: involvedIds,
        evidenceIds: cr.evidenceIds,
        severity: cr.confidence >= 0.8 ? "High" : "Moderate",
        provenanceClass: cr.provenanceClass
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    nodes,
    relationships,
    convergenceClusters,
    coverageSummary: {
      verifiedAnchorsCount: input.anchors.filter((a) => a.status === "verified").length,
      declaredAccountsCount: input.accounts.length,
      exposuresCount: input.findings.length,
      candidateHypothesesCount: input.hypotheses.length,
      checkedSources: Array.from(sourceByConnector.keys()),
      uncheckedCount:
        input.latestAssessment?.coverageLimitations.notCheckedCount ?? 0,
      unsupportedCount:
        input.latestAssessment?.coverageLimitations.unsupportedCount ?? 0,
      weakestProvenance: weakest,
      disclaimer:
        input.latestAssessment?.coverageLimitations.disclaimer ??
        "Absence in checked sources does not prove absence elsewhere."
    }
  };
}

export interface CopilotContextInput {
  kind: "assessment" | "node" | "relationship" | "scenario" | "recommendation" | "correlation" | "evidence";
  id?: string;
  label?: string;
}

export interface CopilotAnswerResult {
  answer: string;
  mode: "deterministic" | "hosted_ai";
  interpretation: boolean;
  evidenceIds: string[];
  relatedNodeIds: string[];
  confidenceNote: string;
  limitations: string[];
  followUpQuestions: string[];
}

export async function answerCopilotQuestion(input: {
  question: string;
  context: CopilotContextInput;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  consent: ConsentRecord | null;
  reasoningService: DefensiveReasoningService;
  map: IdentityMapResponse;
  assessment: IntelligenceAssessmentReport | null;
  findings: FindingRecord[];
  recommendations: RecommendationRecord[];
  scenarios: ScenarioAssessmentRecord[];
  weaknesses: StructuralWeaknessModel;
  advisories: AdvisoryIntelligenceRecord[];
  /** Evidence records, so answers can cite exactly where something was found. */
  evidence?: EvidenceItemRecord[];
}): Promise<CopilotAnswerResult> {
  const q = input.question.trim().toLowerCase();
  const hostedAllowed = input.consent?.scopeJson.allowHostedLlmReasoning === true;

  const selectedNode =
    input.context.kind === "node" && input.context.id
      ? input.map.nodes.find((n) => n.id === input.context.id)
      : undefined;
  const selectedRel =
    input.context.kind === "relationship" && input.context.id
      ? input.map.relationships.find((r) => r.id === input.context.id)
      : undefined;
  const selectedScenario =
    input.context.kind === "scenario" && input.context.id
      ? input.scenarios.find((s) => s.scenarioKey === input.context.id)
      : undefined;
  const selectedRec =
    input.context.kind === "recommendation" && input.context.id
      ? input.recommendations.find((r) => r.actionTemplateId === input.context.id || r.id === input.context.id)
      : undefined;

  const connectedRels = selectedNode
    ? input.map.relationships.filter((r) => r.from === selectedNode.id || r.to === selectedNode.id)
    : [];
  const connectedNodeIds = Array.from(
    new Set(
      selectedNode
        ? [selectedNode.id, ...connectedRels.flatMap((r) => [r.from, r.to])]
        : selectedRel
          ? [selectedRel.from, selectedRel.to]
          : []
    )
  );
  const connectedNodes = connectedNodeIds
    .map((id) => input.map.nodes.find((n) => n.id === id))
    .filter((n): n is IdentityMapNode => Boolean(n));

  const evidenceIds = Array.from(
    new Set([
      ...(selectedNode?.evidenceIds ?? []),
      ...(selectedRel?.evidenceIds ?? []),
      ...(selectedScenario?.evidenceIds ?? []),
      ...input.findings.slice(0, 4).flatMap((f) => f.evidenceIds)
    ])
  ).slice(0, 10);

  const spofHubs = input.weaknesses.hubs.filter((h) => h.isSinglePointOfFailure);
  const topRec = input.recommendations[0];
  const indicatedScenarios = input.scenarios.filter(
    (s) => s.applicabilityState === "INDICATED" || s.applicabilityState === "PARTIALLY_INDICATED"
  );

  // Build context-rich deterministic answer tailored to the user's question
  const parts: string[] = [];
  const limitations: string[] = [
    input.map.coverageSummary.disclaimer,
    "PHANTOM models potential exposure pathways and does not prove that an account has been accessed or compromised."
  ];

  if (selectedNode) {
    parts.push(
      `${selectedNode.label} (${selectedNode.subtitle}): ${selectedNode.whyItMatters}`
    );
    if (connectedRels.length > 0) {
      const peerNames = connectedNodes
        .filter((n) => n.id !== selectedNode.id && n.id !== "self")
        .map((n) => n.label)
        .slice(0, 4);
      if (peerNames.length > 0) {
        parts.push(
          `In your identity map, it connects directly to ${peerNames.join(", ")}. ${
            connectedRels.some((r) => r.amplifiesRisk)
              ? "At least one of these links amplifies combined exposure because multiple services or public references converge here."
              : "These links show how your verified anchors, services, and findings relate."
          }`
        );
      }
    }
  } else if (selectedRel) {
    const fromN = input.map.nodes.find((n) => n.id === selectedRel.from);
    const toN = input.map.nodes.find((n) => n.id === selectedRel.to);
    parts.push(
      `Connection between ${fromN?.label ?? selectedRel.from} and ${toN?.label ?? selectedRel.to} (${selectedRel.label}): ${selectedRel.whyItMatters}`
    );
    parts.push(
      selectedRel.certainty === "confirmed"
        ? "This connection is supported by direct workspace evidence or your own declared service setup."
        : "This connection is currently plausible or uncertain — treat it as a clue to verify rather than a proven link."
    );
  } else if (selectedScenario) {
    parts.push(
      `Potential scenario (${selectedScenario.scenarioKey.replace(/_/g, " ")}): ${selectedScenario.coverageNotes}`
    );
    if (selectedScenario.controlKeys.length > 0) {
      parts.push(
        `Protective steps that reduce relevance include: ${selectedScenario.controlKeys.map((k) => k.replace(/_/g, " ")).join(", ")}.`
      );
    }
  } else if (selectedRec) {
    parts.push(
      `Recommended action — ${selectedRec.title}: ${selectedRec.whyNow} (affects ${selectedRec.affectedRouteCount} modelled path${selectedRec.affectedRouteCount === 1 ? "" : "s"}, ${selectedRec.effortBand} effort).`
    );
  } else if (input.context.kind === "correlation") {
    const cluster =
      input.map.convergenceClusters.find((c) => c.id === input.context.id) ??
      input.map.convergenceClusters[0];
    if (cluster) {
      parts.push(
        `Correlation briefing (${cluster.title}): ${cluster.summary} ${cluster.whyCombinedMatters}`
      );
    }
  } else if (input.context.kind === "evidence" && input.context.id) {
    parts.push(
      `Evidence record ${input.context.id.slice(-7)}: PHANTOM uses this recorded observation to support linked findings and relationships without extrapolating beyond what the source shows.`
    );
  }

  // Investigation intents: grounded answers that cite records, relationships and the model.
  const investigation = answerInvestigationIntent(q, input, selectedNode);
  if (investigation) {
    parts.push(...investigation.parts);
    evidenceIds.unshift(...investigation.evidenceIds.filter((id) => !evidenceIds.includes(id)));
  }

  // Answer specific intent patterns across multiple findings & relationships
  if (investigation) {
    // already answered from the investigation record
  } else if (q.includes("weak") || q.includes("first") || q.includes("priority") || q.includes("fix")) {
    if (spofHubs.length > 0) {
      const hub = spofHubs[0]!;
      parts.push(
        `Your biggest structural bottleneck is ${hub.displayLabel}, which ${hub.transitiveDependentCount} service(s) depend on. ${hub.spofReason ?? ""}`
      );
    }
    if (topRec) {
      parts.push(
        `Start with "${topRec.title}": ${topRec.whyNow}`
      );
    }
  } else if (q.includes("combin") || q.includes("consequence") || q.includes("do with") || q.includes("mean")) {
    if (input.map.convergenceClusters.length > 0) {
      const c = input.map.convergenceClusters[0]!;
      parts.push(`Combined exposure: ${c.summary} ${c.whyCombinedMatters}`);
    }
    if (indicatedScenarios.length > 0) {
      const sc = indicatedScenarios[0]!;
      parts.push(
        `Under current findings, "${sc.scenarioKey.replace(/_/g, " ")}" is worth reviewing because ${sc.coverageNotes}`
      );
    }
  } else if (q.includes("uncertain") || q.includes("unknown") || q.includes("sure")) {
    const uncertainCount = input.map.nodes.filter((n) => n.certainty === "uncertain").length;
    parts.push(
      `PHANTOM separates verified facts from clues: ${uncertainCount} item(s) in your map are still uncertain candidates awaiting your confirmation, and ${input.map.coverageSummary.uncheckedCount} source classes were not checked.`
    );
  } else if (q.includes("scan") || q.includes("discover") || q.includes("change")) {
    parts.push(
      `Across ${input.map.coverageSummary.checkedSources.length} checked source(s), PHANTOM mapped ${input.findings.length} exposure finding(s), ${input.map.convergenceClusters.length} combined pattern(s), and ${input.recommendations.length} prioritised protection step(s).`
    );
  } else if (parts.length === 0) {
    if (input.findings.length > 0) {
      const topF = input.findings[0]!;
      parts.push(`Most notable discovery: ${topF.title}. ${topF.summary}`);
    }
    if (spofHubs.length > 0) {
      parts.push(
        `Recovery dependency highlight: ${spofHubs[0]!.displayLabel} supports ${spofHubs[0]!.transitiveDependentCount} service(s).`
      );
    }
    if (topRec) {
      parts.push(`Suggested next step: ${topRec.title} — ${topRec.whyNow}`);
    }
  }

  const deterministicAnswer =
    parts.join("\n\n") ||
    "Run a scan from your verified anchors so PHANTOM can map your discoveries, connections, and protection steps.";

  // Optional hosted LLM rewriting ONLY when user explicitly consented & adapter is enabled
  if (hostedAllowed) {
    const bundleText = [
      `User question: ${input.question}`,
      `Active context: ${input.context.kind} (${input.context.label ?? input.context.id ?? "workspace"})`,
      deterministicAnswer,
      ...input.findings.slice(0, 3).map((f) => `${f.title}: ${f.summary}`),
      ...indicatedScenarios.slice(0, 2).map((s) => `${s.scenarioKey}: ${s.coverageNotes}`),
      ...(topRec ? [`Recommended action: ${topRec.title} — ${topRec.whyNow}`] : [])
    ];
    const llmOut = await input.reasoningService.explain({
      title: input.context.label ?? "PHANTOM Identity Intelligence",
      summary: deterministicAnswer,
      evidenceIds,
      safeExcerpts: bundleText,
      assumptions: [],
      modelVersions: { copilot: "1.0.0" },
      recommendedControlTitles: topRec ? [topRec.title] : []
    });
    if (llmOut.mode === "llm_rewritten") {
      return {
        answer: llmOut.summary,
        mode: "hosted_ai",
        interpretation: true,
        evidenceIds,
        relatedNodeIds: connectedNodeIds,
        confidenceNote:
          "AI explanation grounded in PHANTOM's deterministic findings and evidence.",
        limitations,
        followUpQuestions: buildFollowUps(input.context.kind, topRec?.title)
      };
    }
  }

  return {
    answer: deterministicAnswer,
    mode: "deterministic",
    interpretation: false,
    evidenceIds,
    relatedNodeIds: connectedNodeIds,
    confidenceNote: hostedAllowed
      ? "Answered by PHANTOM's deterministic engine (hosted AI unavailable or declined ungrounded output)."
      : "Answered locally by PHANTOM's deterministic intelligence engine (no data sent to external AI).",
    limitations,
    followUpQuestions: buildFollowUps(input.context.kind, topRec?.title)
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Investigation intents (deterministic, evidence-cited)                                       */
/* ------------------------------------------------------------------------------------------ */

type CopilotInput = Parameters<typeof answerCopilotQuestion>[0];

function hostOf(uri: string): string {
  try {
    return new URL(uri).host.replace(/^www\./, "");
  } catch {
    return uri;
  }
}

function recordKind(ev: EvidenceItemRecord): string {
  if (ev.provenanceClass === "REAL") return "an observed record";
  if (ev.provenanceClass === "PLANTED") return "an illustrative demo record";
  return "a modelled record";
}

function shortDate(iso?: string): string {
  if (!iso) return "date not recorded";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "date not recorded" : d.toISOString().slice(0, 10);
}

function digits(s: string): string {
  return s.replace(/\D+/g, "");
}

function mentions(ev: EvidenceItemRecord, value: string, type: string): boolean {
  const text = ev.safeExcerpt.toLowerCase();
  if (type === "phone") {
    const d = digits(value);
    return d.length >= 8 && digits(ev.safeExcerpt).includes(d.slice(-10));
  }
  const v = value.trim().toLowerCase().replace(/^@/, "");
  if (v.length < 4) return false;
  if (type === "domain") {
    // A domain inside an email address is the email, not a separate mention of the website.
    return text.split(v).length - 1 > (text.match(new RegExp(`@${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "g")) ?? []).length;
  }
  return text.includes(v);
}

function describeRecord(ev: EvidenceItemRecord): string {
  const excerpt = ev.safeExcerpt
    .replace(/^(Illustrative|Modelled) record \((planted|synthetic)\):\s*/i, "")
    .replace(/^Illustrative record:\s*/i, "");
  return `${hostOf(ev.canonicalSourceUri)} (${recordKind(ev)}, ${shortDate(ev.observedAt ?? ev.retrievedAt)}): ${excerpt}`;
}

function describeLift(c?: {
  liftedAccountCount: number;
  spofChokePointsEliminated: number;
  correlatedCollapsesResolved: number;
  maxBlastRadiusBefore: number;
  maxBlastRadiusAfter: number;
}): string {
  if (!c) return "ranked for leverage and effort";
  const out: string[] = [];
  if (c.spofChokePointsEliminated > 0) out.push(`removes ${c.spofChokePointsEliminated} single point of failure`);
  if (c.correlatedCollapsesResolved > 0)
    out.push(`stops ${c.correlatedCollapsesResolved === 1 ? "one shared barrier" : `${c.correlatedCollapsesResolved} shared barriers`} from failing for several accounts at once`);
  if (c.liftedAccountCount > 0) out.push(`strengthens ${c.liftedAccountCount} account${c.liftedAccountCount === 1 ? "" : "s"}`);
  if (c.maxBlastRadiusAfter < c.maxBlastRadiusBefore)
    out.push(`shrinks what one compromise reaches from ${c.maxBlastRadiusBefore} accounts to ${c.maxBlastRadiusAfter}`);
  return out.length ? `in the model it ${out.join(", ")}` : "ranked for leverage and effort; no change to modelled protection on its own";
}

function answerInvestigationIntent(
  q: string,
  input: CopilotInput,
  selectedNode: IdentityMapNode | undefined
): { parts: string[]; evidenceIds: string[] } | null {
  const evidence = input.evidence ?? [];
  const anchors = input.map.nodes.filter((n) => n.kind === "anchor");
  const nodeById = new Map(input.map.nodes.map((n) => [n.id, n]));
  const parts: string[] = [];
  const cited: string[] = [];
  const cite = (ev: EvidenceItemRecord) => {
    if (!cited.includes(ev.id)) cited.push(ev.id);
    return describeRecord(ev);
  };
  const phone =
    (selectedNode?.kind === "anchor" && selectedNode.subKind === "phone" ? selectedNode : undefined) ??
    anchors.find((a) => a.subKind === "phone");
  const hubFor = (anchorId: string) => input.weaknesses.hubs.find((h) => h.hubId === anchorId);
  const labelOf = (id: string) => nodeById.get(id)?.label ?? id;
  const plan = input.assessment?.preventivePlan;
  const planItems = plan ? [...plan.immediateHighLeverage, ...plan.structuralDecoupling] : [];

  const recoveryLines = (anchorId: string) => {
    const rels = input.map.relationships.filter(
      (r) => r.from === anchorId && r.kind.toLowerCase() === "recovery_dependency"
    );
    const byTarget = new Map<string, string[]>();
    const how: Record<string, string> = { "Recovery link": "account recovery", "Sign-in / OTP link": "sign-in codes" };
    for (const r of rels) {
      const arr = byTarget.get(r.to) ?? [];
      const word = how[r.label];
      if (word && !arr.includes(word)) arr.push(word);
      byTarget.set(r.to, arr);
    }
    return [...byTarget.entries()].map(([to, labels]) => (labels.length ? `${labelOf(to)} (${labels.join(", ")})` : labelOf(to)));
  };

  // 1. "What happens if I lose access to this phone number?"
  if (phone && /(lose|lost|stolen|sim|swap|port|access to (this|my) (phone|number)|phone number)/.test(q)) {
    const hub = hubFor(phone.id);
    const direct = recoveryLines(phone.id);
    parts.push(
      `If someone else gained control of ${phone.label} (through a SIM swap, an unauthorised port-out or a stolen handset), the services that rely on it would follow. ` +
        (direct.length
          ? `You declared ${direct.length} services that send sign-in or recovery codes to this number: ${direct.join("; ")}.`
          : "No declared service currently relies on this number.")
    );
    if (hub && hub.transitiveDependentCount > direct.length) {
      const extra = hub.transitiveAccountIds.filter((id) => !direct.some((d) => d.startsWith(labelOf(id))));
      if (extra.length) {
        parts.push(
          `It reaches further than that: ${extra.map(labelOf).join(", ")} can be recovered through an account this number controls, so PHANTOM counts ${hub.transitiveDependentCount} accounts in total.`
        );
      }
    }
    const publicRecs = evidence.filter((ev) => mentions(ev, phone.label, "phone"));
    if (publicRecs.length) {
      parts.push(
        `This number is also tied to your name in public, which is what makes a targeted SIM-swap or OTP call more convincing:\n` +
          publicRecs.slice(0, 3).map((ev) => `• ${cite(ev)}`).join("\n")
      );
    }
    const fix = planItems.find((p) => /sim|port|authenticator|passkey|decouple/i.test(p.title));
    if (fix) {
      parts.push(`The step that most directly reduces this in PHANTOM's model: "${fix.title}". ${fix.whyRankedHere}`);
    }
    parts.push("This is a model of what control of the number would enable, not evidence that anyone has tried.");
    return { parts, evidenceIds: cited };
  }

  // 2. "What evidence supports this finding?"
  if (/(evidence|support|source|prove|proof|where (was|did|is)|found)/.test(q)) {
    const ids = selectedNode?.evidenceIds?.length
      ? selectedNode.evidenceIds
      : input.findings.flatMap((f) => f.evidenceIds);
    const recs = Array.from(new Set(ids))
      .map((id) => evidence.find((e) => e.id === id))
      .filter((e): e is EvidenceItemRecord => Boolean(e));
    if (recs.length) {
      parts.push(
        `${selectedNode ? `“${selectedNode.label}” rests on` : "Your findings rest on"} ${recs.length} record${recs.length === 1 ? "" : "s"}:\n` +
          recs.slice(0, 5).map((ev) => `• ${cite(ev)}`).join("\n")
      );
      parts.push(
        "Illustrative demo records imitate the named platform; they were not retrieved from it. Modelled records describe assumptions, not observations."
      );
    } else if (selectedNode) {
      parts.push(
        `“${selectedNode.label}” has no attached source record. It comes from what you declared or from PHANTOM's model (${selectedNode.basisClass.toLowerCase()}).`
      );
    }
    return parts.length ? { parts, evidenceIds: cited } : null;
  }

  // 3. "Which conclusions are verified and which are assumptions?"
  if (/(verif|assum|infer|fact|which (conclusions|parts) are)/.test(q)) {
    const declared = input.map.nodes.filter((n) => n.kind === "account").length;
    const exact = input.map.nodes.filter(
      (n) => n.kind === "hypothesis" && (n.resolutionTier === "T0" || n.resolutionTier === "T1")
    );
    const open = input.map.nodes.filter(
      (n) => n.kind === "hypothesis" && n.resolutionTier !== "T0" && n.resolutionTier !== "T1" && n.certainty !== "contradicted"
    );
    const modelled = input.findings.filter((f) => f.basisClass === "MODELLED");
    const modelRecs = evidence.filter((e) => e.provenanceClass === "SYNTHETIC" && e.sourceClass.startsWith("synthetic_"));
    parts.push(
      `Verified by you: ${anchors.length} identifiers (${anchors.map((a) => a.label).join(", ")}) and ${declared} services you declared, with how each one signs in or recovers.`
    );
    if (exact.length) {
      parts.push(
        `Matched to you by an exact identifier: ${exact.map((n) => n.label).join("; ")}. These records contain one of your verified identifiers word for word.`
      );
    }
    if (open.length) {
      parts.push(
        `Not yet confirmed: ${open.length} mention${open.length === 1 ? "" : "s"} that might be you, or a namesake. PHANTOM keeps them as possible matches until you review them.`
      );
    }
    if (modelled.length) {
      parts.push(
        `Modelled, not observed: ${modelled
          .map((f) => f.title.replace(/^(.+?) \([a-z_]+\) — R[0-4]$/, "how well $1 resists takeover"))
          .join("; ")}. These come from how each kind of provider typically handles recovery, assuming a password or code has leaked.`
      );
    }
    if (modelRecs.length) {
      parts.push(
        `Assumptions about the wider ecosystem: ${modelRecs.slice(0, 3).map((e) => cite(e)).join(" | ")}`
      );
    }
    return { parts, evidenceIds: cited };
  }

  // 4. "Show me exactly how these identifiers are connected."
  if (!selectedNode && /(connect|link|tied|related|relationship)/.test(q)) {
    const lines: string[] = [];
    for (const ev of evidence) {
      const hit = anchors.filter((a) => mentions(ev, a.label, a.subKind));
      if (hit.length >= 2 || (hit.length >= 1 && /aarav|name/i.test(ev.safeExcerpt) && ev.provenanceClass !== "SYNTHETIC")) {
        lines.push(`• ${hit.map((a) => a.label).join(" + ")}, through ${cite(ev)}`);
      }
    }
    for (const a of anchors) {
      const rec = recoveryLines(a.id);
      if (rec.length >= 2) lines.push(`• ${a.label} is the sign-in or recovery route for ${rec.length} of your services: ${rec.join("; ")}.`);
    }
    if (lines.length) {
      parts.push(`Here is how your identifiers connect, record by record:\n${lines.slice(0, 7).join("\n")}`);
      return { parts, evidenceIds: cited };
    }
    return null;
  }

  // 5. "Which of my exposures creates the greatest combined risk?"
  if (/(greatest|biggest|most (risk|danger|important)|worst|combined risk)/.test(q) && phone) {
    const hub = hubFor(phone.id);
    const publicRecs = evidence.filter((ev) => mentions(ev, phone.label, "phone"));
    parts.push(
      `The strongest combination is ${phone.label}: it is the recovery or sign-in route for ${hub?.transitiveDependentCount ?? recoveryLines(phone.id).length} of your accounts${
        publicRecs.length ? `, and it is publicly linked to your name (${publicRecs.map((e) => hostOf(e.canonicalSourceUri)).join(", ")})` : ""
      }. Either fact alone is common. Together, someone who knows your name and number can impersonate you to your mobile operator, and every code that follows lands with them.`
    );
    for (const ev of publicRecs.slice(0, 2)) parts.push(`• ${cite(ev)}`);
    const sim = input.scenarios.find((s) => s.scenarioKey === "IN-TEL-001");
    if (sim) parts.push(`This maps to the documented SIM-swap pattern (IN-TEL-001) in Indian advisories.`);
    return { parts, evidenceIds: cited };
  }

  // 6. "What can I do to break this dependency?"
  if (/(break|decouple|reduce|remove|cut).*(depend|link|connection|chain)|dependency/.test(q)) {
    const items = planItems
      .filter(
        (p) =>
          (p.modelledCounterfactual?.spofChokePointsEliminated ?? 0) > 0 ||
          (p.modelledCounterfactual?.correlatedCollapsesResolved ?? 0) > 0 ||
          /decouple|authenticator|passkey|sim|port/i.test(p.title)
      )
      .slice(0, 3);
    if (items.length) {
      parts.push(
        "In PHANTOM's model these steps loosen the dependency most:\n" +
          items
            .map(
              (p) =>
                `• ${p.title}: ${describeLift(p.modelledCounterfactual)} (${p.modelledCounterfactual?.effortBand ?? "unknown"} effort)`
            )
            .join("\n")
      );
      parts.push("These are modelled outcomes. Make each change with the provider, then record it in your Defence Centre.");
      return { parts, evidenceIds: cited };
    }
  }
  return null;
}

function buildFollowUps(
  kind: CopilotContextInput["kind"],
  topRecTitle?: string
): string[] {
  if (kind === "node") {
    return [
      "How could this combine with other exposures?",
      "What is still uncertain here?",
      topRecTitle ? `How does "${topRecTitle}" help?` : "What should I fix first?"
    ];
  }
  if (kind === "relationship") {
    return [
      "Why does this connection matter?",
      "What evidence supports this link?",
      "How can I reduce this dependency?"
    ];
  }
  return [
    "What is the weakest part of my digital identity?",
    "How could my discoveries be combined?",
    "Which issue should I address first?"
  ];
}
