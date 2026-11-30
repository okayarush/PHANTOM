import type {
  ClaimRecord,
  ConfidenceBand,
  DefenceActionRecord,
  EntityHypothesisRecord,
  EvidenceItemRecord,
  ResilienceClass,
  ScenarioAssessmentRecord,
  SeverityLevel
} from "@phantom/domain";
import { computeFreshness, getConfidenceBand, type EvaluateAlaOutput, type FreshnessSourceClass } from "@phantom/ala";
import type {
  CompositeRiskBreakdown,
  CrossExposureRelationship,
  RiskFactorContribution
} from "./types.js";

export interface ComputeCompositeRiskInput {
  evidenceItems: EvidenceItemRecord[];
  claims: ClaimRecord[];
  hypotheses: EntityHypothesisRecord[];
  alaResults: EvaluateAlaOutput[];
  scenarioAssessments: ScenarioAssessmentRecord[];
  defenceActions: DefenceActionRecord[];
  relationships: CrossExposureRelationship[];
  now?: string;
}

const SEVERITY_RANK: Record<SeverityLevel, number> = {
  Low: 0,
  "Low-Medium": 1,
  Medium: 2,
  High: 3,
  Critical: 4
};

const RESILIENCE_RANK: Record<ResilienceClass, number> = {
  R0: 0,
  R1: 1,
  R2: 2,
  R3: 3,
  R4: 4,
  UNMODELLABLE: 5
};

function mapSourceClassToFreshness(sourceClass: string): FreshnessSourceClass {
  const lower = sourceClass.toLowerCase();
  if (lower.includes("archive") || lower.includes("wayback") || lower.includes("common_crawl")) {
    return "archive_capture";
  }
  if (lower.includes("breach") || lower.includes("hibp")) {
    return "breach_catalogue";
  }
  if (lower.includes("cert") || lower.includes("rdap") || lower.includes("dns")) {
    return "certificate_registration";
  }
  if (lower.includes("commit") || lower.includes("github")) {
    return "public_commit";
  }
  if (lower.includes("defence") || lower.includes("user")) {
    return "user_attested_defence";
  }
  return "live_public_webpage";
}

/**
 * Deduplicates correlated signals into connected clusters by shared evidence IDs
 * or target entity/account keys so correlated findings are never double-counted.
 */
function computeDeduplicatedClusters(input: ComputeCompositeRiskInput): {
  rawSignalCount: number;
  deduplicatedClusterCount: number;
} {
  type NodeItem = { id: string; keys: string[] };
  const items: NodeItem[] = [];

  for (const c of input.claims) {
    items.push({
      id: `claim:${c.id}`,
      keys: [
        ...c.evidenceIds.map((e) => `ev:${e}`),
        `val:${c.normalisedValueRef.toLowerCase()}`
      ]
    });
  }
  for (const h of input.hypotheses) {
    items.push({
      id: `hyp:${h.id}`,
      keys: [...h.evidenceIds.map((e) => `ev:${e}`)]
    });
  }
  for (const a of input.alaResults) {
    items.push({
      id: `ala:${a.accountId}`,
      keys: [...a.evidenceIds.map((e) => `ev:${e}`), `acc:${a.accountId}`]
    });
  }
  for (const s of input.scenarioAssessments) {
    items.push({
      id: `scen:${s.id}`,
      keys: [...s.evidenceIds.map((e) => `ev:${e}`), `scenKey:${s.scenarioKey}`]
    });
  }
  for (const r of input.relationships) {
    items.push({
      id: `rel:${r.relationshipId}`,
      keys: [
        ...r.evidenceIds.map((e) => `ev:${e}`),
        `node:${r.sourceNodeId}`,
        `node:${r.targetNodeId}`
      ]
    });
  }

  const rawSignalCount = items.length;
  if (rawSignalCount === 0) {
    return { rawSignalCount: 0, deduplicatedClusterCount: 0 };
  }

  const parent = items.map((_, idx) => idx);
  const find = (x: number): number => {
    let curr = x;
    while (parent[curr] !== curr) {
      curr = parent[curr] ?? curr;
    }
    return curr;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const keyToFirstIdx = new Map<string, number>();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item) continue;
    for (const k of item.keys) {
      const prev = keyToFirstIdx.get(k);
      if (prev !== undefined) {
        union(prev, i);
      } else {
        keyToFirstIdx.set(k, i);
      }
    }
  }

  const roots = new Set<number>();
  for (let i = 0; i < items.length; i += 1) {
    roots.add(find(i));
  }

  return {
    rawSignalCount,
    deduplicatedClusterCount: roots.size
  };
}

/**
 * Computes a multi-dimensional, non-0-to-100 composite risk breakdown across
 * all 9 required dimensions with cluster deduplication and capped corroboration.
 */
export function computeCompositeRiskBreakdown(
  input: ComputeCompositeRiskInput
): CompositeRiskBreakdown {
  const { rawSignalCount, deduplicatedClusterCount } =
    computeDeduplicatedClusters(input);

  // Distinct source classes for capped corroboration bonus
  const distinctSources = new Set(
    input.evidenceItems.map((e) => e.sourceClass.trim().toLowerCase())
  );
  const corroborationBonusCapped =
    Math.round(Math.min(0.15, Math.max(0, distinctSources.size - 1) * 0.05) * 10000) /
    10000;

  // Exposure severity (worst ALA or scenario severity)
  let exposureSeverity: SeverityLevel = "Low";
  for (const ala of input.alaResults) {
    if (SEVERITY_RANK[ala.severity] > SEVERITY_RANK[exposureSeverity]) {
      exposureSeverity = ala.severity;
    }
  }
  for (const scen of input.scenarioAssessments) {
    if (
      scen.severityBand !== "Unassessed" &&
      SEVERITY_RANK[scen.severityBand] > SEVERITY_RANK[exposureSeverity]
    ) {
      exposureSeverity = scen.severityBand;
    }
  }

  // Defensive resilience (weakest ALA resilience class)
  let defensiveResilience: ResilienceClass = "UNMODELLABLE";
  if (input.alaResults.length > 0) {
    const sortedAla = [...input.alaResults].sort(
      (a, b) => RESILIENCE_RANK[a.resilienceClass] - RESILIENCE_RANK[b.resilienceClass]
    );
    defensiveResilience = sortedAla[0]?.resilienceClass ?? "UNMODELLABLE";
  }

  // Exploitability derived from defensive resilience
  let exploitability: CompositeRiskBreakdown["exploitability"] = "Unmodellable";
  if (defensiveResilience === "R0" || defensiveResilience === "R1") {
    exploitability = "High";
  } else if (defensiveResilience === "R2" || defensiveResilience === "R3") {
    exploitability = "Medium";
  } else if (defensiveResilience === "R4") {
    exploitability = "Low";
  }

  // Weakest-link confidence
  const confidenceCandidates: number[] = [];
  for (const a of input.alaResults) confidenceCandidates.push(a.confidence);
  for (const h of input.hypotheses) {
    if (h.status !== "rejected_namesake" && h.status !== "rejected_by_user") {
      confidenceCandidates.push(h.confidence);
    }
  }
  for (const s of input.scenarioAssessments) {
    if (s.applicabilityState !== "UNASSESSED") {
      confidenceCandidates.push(s.confidence);
    }
  }
  for (const r of input.relationships) {
    if (r.confidenceClass !== "unsupported_hypothesis") {
      confidenceCandidates.push(r.confidence);
    }
  }

  const minConfidence =
    confidenceCandidates.length === 0 ? 0.5 : Math.min(...confidenceCandidates);
  const confidence = Math.round(Math.max(0, Math.min(1, minConfidence)) * 10000) / 10000;
  const confidenceBand: ConfidenceBand = getConfidenceBand(confidence);

  // Verified defence fraction
  const activeDefences = input.defenceActions.filter(
    (d) => d.status !== "invalidated" && d.status !== "superseded"
  );
  const verifiedDefences = activeDefences.filter((d) => d.status === "verified");
  const verifiedDefenceFraction =
    activeDefences.length === 0
      ? 0
      : Math.round((verifiedDefences.length / activeDefences.length) * 10000) / 10000;

  // Freshness summary across evidence
  const freshnessValues = input.evidenceItems
    .map((ev) =>
      computeFreshness({
        sourceClass: mapSourceClassToFreshness(ev.sourceClass),
        observedAt: ev.observedAt,
        now: input.now
      })
    )
    .filter((f): f is number => f !== null);
  const avgFreshness =
    freshnessValues.length === 0
      ? null
      : Math.round(
          (freshnessValues.reduce((sum, v) => sum + v, 0) / freshnessValues.length) *
            10000
        ) / 10000;

  const allEvidenceIds = Array.from(
    new Set(input.evidenceItems.map((e) => e.id))
  ).sort();
  const alaEvidenceIds = Array.from(
    new Set(input.alaResults.flatMap((a) => a.evidenceIds))
  ).sort();
  const scenEvidenceIds = Array.from(
    new Set(input.scenarioAssessments.flatMap((s) => s.evidenceIds))
  ).sort();
  const defenceEvidenceIds = Array.from(
    new Set(input.defenceActions.flatMap((d) => d.evidenceIds))
  ).sort();

  const applicableScenarios = input.scenarioAssessments.filter(
    (s) =>
      s.applicabilityState === "INDICATED" ||
      s.applicabilityState === "ELEVATED_CONDITIONS" ||
      s.applicabilityState === "USER_REPORTED"
  );

  const oracleSensitiveCount = input.alaResults.filter((a) => a.oracleSensitive).length;

  const factors: RiskFactorContribution[] = [
    {
      factorKey: "exposure_severity",
      category: "exposure_severity",
      level: exposureSeverity,
      weightNote: `Derived from worst ALA/scenario severity across ${deduplicatedClusterCount} deduplicated cluster(s).`,
      evidenceIds: allEvidenceIds
    },
    {
      factorKey: "evidence_reliability",
      category: "evidence_reliability",
      level: `${input.evidenceItems.length} item(s)`,
      weightNote: `Based on accepted evidence items across ${distinctSources.size} distinct source class(es).`,
      evidenceIds: allEvidenceIds
    },
    {
      factorKey: "attribution_confidence",
      category: "attribution_confidence",
      level: `${confidenceBand} (${confidence})`,
      weightNote: "Weakest-link minimum across resolution hypotheses, ALA, scenarios, and relationships.",
      evidenceIds: allEvidenceIds
    },
    {
      factorKey: "source_freshness",
      category: "source_freshness",
      level: avgFreshness === null ? "unknown" : `${avgFreshness}`,
      weightNote:
        avgFreshness === null
          ? "Observation timestamps missing; freshness remains unknown (§15.3)."
          : "Exponential half-life decay over observed timestamps.",
      evidenceIds: allEvidenceIds
    },
    {
      factorKey: "cross_source_corroboration",
      category: "cross_source_corroboration",
      level: `+${corroborationBonusCapped} (capped)`,
      weightNote: `${rawSignalCount} raw signal(s) deduplicated into ${deduplicatedClusterCount} cluster(s) to prevent double-counting.`,
      evidenceIds: allEvidenceIds
    },
    {
      factorKey: "authentication_equivalence",
      category: "authentication_equivalence",
      level: defensiveResilience,
      weightNote: `${input.alaResults.length} account(s) evaluated; ${oracleSensitiveCount} oracle-sensitive.`,
      evidenceIds: alaEvidenceIds
    },
    {
      factorKey: "recovery_feasibility",
      category: "recovery_feasibility",
      level: exploitability,
      weightNote: `Derived from weakest resilience class (${defensiveResilience}) without 0-100 scoring.`,
      evidenceIds: alaEvidenceIds
    },
    {
      factorKey: "threat_scenario_applicability",
      category: "threat_scenario_applicability",
      level: `${applicableScenarios.length} active`,
      weightNote: `${applicableScenarios.length} of ${input.scenarioAssessments.length} evaluated India threat scenarios indicated/elevated.`,
      evidenceIds: scenEvidenceIds
    },
    {
      factorKey: "defensive_controls",
      category: "defensive_controls",
      level: `${verifiedDefences.length}/${activeDefences.length} verified`,
      weightNote: `Verified defence fraction ${verifiedDefenceFraction}; unverified claims do not overstate resilience.`,
      evidenceIds: defenceEvidenceIds
    }
  ];

  return {
    exposureSeverity,
    exploitability,
    defensiveResilience,
    confidence,
    confidenceBand,
    deduplicatedClusterCount,
    rawSignalCount,
    corroborationBonusCapped,
    verifiedDefenceFraction,
    factors,
    methodologyNote:
      "Multi-dimensional risk breakdown with cluster deduplication, weakest-link confidence, and capped corroboration (no 0-100 composite score)."
  };
}
