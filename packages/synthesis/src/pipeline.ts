import crypto from "node:crypto";
import {
  newId,
  type AnchorType,
  type ClaimRecord,
  type EvidenceItemRecord,
  type FindingRecord,
  type ProvenanceClass,
  type RepositoryBundle,
  type ResilienceClass
} from "@phantom/domain";
import {
  extractTypedClaimsFromEvidence,
  propagateProvenance
} from "@phantom/evidence";
import {
  buildWorkspaceRejectionsFromHypotheses,
  correlateCrossSourceClaims,
  resolveClaims
} from "@phantom/resolution";
import {
  buildGraphEdges,
  buildTemporalGraph,
  computeWeaknessModel,
  reconcileExposureLifecycle
} from "@phantom/graph";
import { loadDefaultKfd, loadRfmDirectory } from "@phantom/rfm";
import {
  computeConfidence,
  computeFreshness,
  computeSeverity,
  evaluateAla,
  getConfidenceBand,
  type EvaluateAlaOutput
} from "@phantom/ala";
import { loadControlsCatalogue } from "@phantom/controls";
import {
  evaluateThreatScenarios,
  loadThreatScenariosCatalogue,
  normaliseAdvisoriesFromEvidence
} from "@phantom/threat-scenarios";
import {
  computePostureEvolution,
  detectPostureDrift,
  evaluateInterventionOutcomes,
  prioritisePreventiveActions,
  simulateCounterfactuals,
  simulatePostureCounterfactuals,
  simulatePredictiveCounterfactuals,
  type AlaRouteState
} from "@phantom/recommendations";
import { CONNECTOR_REGISTRY } from "@phantom/connectors";
import { listIntegrationReadiness } from "@phantom/integrations";
import { createLlmAdapterFromEnv, DefensiveReasoningService } from "@phantom/safety";
import { analyzeCrossExposureRelationships, RELATIONSHIPS_MODEL_VERSION } from "./relationships.js";
import { discoverCrossSourcePatterns } from "./cross-source-discovery.js";
import { computeCompositeRiskBreakdown } from "./composite-risk.js";
import { synthesiseThreatScenarios } from "./scenario-synthesis.js";
import { buildAssessmentExplanations } from "./explainability.js";
import {
  SYNTHESIS_SCHEMA_VERSION,
  type AssessmentComparison,
  type AuthRecoveryWeaknessItem,
  type CoverageFindingState,
  type DefensiveGapItem,
  type ExposureSummaryItem,
  type IdentityCoverageSummary,
  type IntelligenceAssessmentReport
} from "./types.js";

const RESILIENCE_RANK: Record<ResilienceClass, number> = {
  R0: 0,
  R1: 1,
  R2: 2,
  R3: 3,
  R4: 4,
  UNMODELLABLE: 5
};

export interface UnifiedSynthesisOptions {
  nowIso?: string;
  reasoningService?: DefensiveReasoningService;
}

export async function runUnifiedIntelligencePipeline(
  repos: RepositoryBundle,
  workspaceId: string,
  options: UnifiedSynthesisOptions = {}
): Promise<IntelligenceAssessmentReport> {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const rfmModels = loadRfmDirectory();
  const kfd = loadDefaultKfd();
  const controlsCatalogue = loadControlsCatalogue();
  const scenariosCatalogue = loadThreatScenariosCatalogue();
  const reasoningService =
    options.reasoningService ?? new DefensiveReasoningService(createLlmAdapterFromEnv());

  // Stage 1: Load Identity Anchors, Accounts, Evidence, Scans, Signals, Defences
  const [
    anchors,
    accounts,
    evidenceItems,
    dossierProfile,
    signals,
    existingHypotheses,
    existingActions,
    scans,
    existingLifecycle,
    existingAdvisories,
    priorSnapshots,
    existingInterventions,
    postureEvents
  ] = await Promise.all([
    repos.anchors.listByWorkspace(workspaceId),
    repos.accounts.listByWorkspace(workspaceId),
    repos.evidence.listByWorkspace(workspaceId, 200, 0),
    repos.accounts.getDossierProfile(workspaceId),
    repos.scenarios.listSignals(workspaceId),
    repos.graph.listHypotheses(workspaceId),
    repos.defences.listActions(workspaceId),
    repos.scans.listByWorkspace(workspaceId),
    repos.lifecycle.listByWorkspace(workspaceId),
    repos.advisories.listActive(),
    repos.postureSnapshots.listByWorkspace(workspaceId),
    repos.interventions.listByWorkspace(workspaceId),
    repos.defences.listPostureEvents(workspaceId)
  ]);

  const verifiedAnchors = anchors.filter((a) => a.status === "verified");
  const acceptedEvidence = evidenceItems.filter((e) => e.redactionStatus !== "rejected");
  const evidenceMap = new Map(acceptedEvidence.map((e) => [e.id, e]));

  // Stage 2: Evidence Normalisation -> Candidate Claims (preserving N4 lineage)
  const existingClaims = await repos.graph.listClaims(workspaceId);
  const claimedEvidenceIds = new Set(existingClaims.flatMap((c) => c.evidenceIds));
  const newClaims: ClaimRecord[] = [];

  for (const ev of acceptedEvidence) {
    if (claimedEvidenceIds.has(ev.id)) continue;
    const extracted = extractTypedClaimsFromEvidence(ev, nowIso);
    for (const claim of extracted) {
      await repos.graph.createClaim(claim);
      newClaims.push(claim);
    }
  }
  const allClaims = [...existingClaims, ...newClaims];

  // Stage 3: Identity Attribution (T0-T4)
  // Only explicit user rejections persist across scans; insufficient-evidence candidates are never permanently suppressed.
  const rejectedFingerprints = buildWorkspaceRejectionsFromHypotheses(
    workspaceId,
    existingHypotheses,
    allClaims
  );

  const resolutionOutput = resolveClaims({
    workspaceId,
    subjectAnchors: verifiedAnchors.map((a) => ({
      id: a.id,
      type: a.anchorType,
      value: a.displayLabel,
      status: a.status
    })),
    claims: allClaims,
    rejectedFingerprints,
    now: nowIso
  });

  const crossSourceCorrelation =
    allClaims.length > 0
      ? correlateCrossSourceClaims({
          workspaceId,
          subjectAnchors: verifiedAnchors.map((a) => ({
            id: a.id,
            type: a.anchorType,
            value: a.displayLabel,
            status: a.status
          })),
          claims: allClaims,
          rejectedFingerprints,
          now: nowIso
        })
      : null;

  const allHypotheses = [...existingHypotheses, ...resolutionOutput.hypotheses];
  if (
    crossSourceCorrelation &&
    crossSourceCorrelation.distinctSourceClasses.length >= 2 &&
    crossSourceCorrelation.evidenceIds.length > 0
  ) {
    const corrId = `hyp_corr_${crypto
      .createHash("sha256")
      .update(`${workspaceId}|${crossSourceCorrelation.claimIds.join(",")}`)
      .digest("hex")
      .slice(0, 16)}`;
    if (!allHypotheses.some((h) => h.id === corrId)) {
      allHypotheses.push({
        id: corrId,
        workspaceId,
        entityKind: "cross_source_cluster",
        displayLabel: `Cross-source correlation (${crossSourceCorrelation.distinctSourceClasses.join(", ")})`,
        resolutionTier: crossSourceCorrelation.correlatedTier,
        confidence: crossSourceCorrelation.confidence,
        status: crossSourceCorrelation.status,
        rejectionReason: crossSourceCorrelation.temporalConsistent
          ? undefined
          : crossSourceCorrelation.temporalNotes.join(" "),
        evidenceIds: crossSourceCorrelation.evidenceIds,
        provenanceClass: crossSourceCorrelation.provenanceClass,
        basisClass: "CORRELATED",
        modelVersion: resolutionOutput.modelVersion,
        createdAt: nowIso
      });
    }
  }

  // Stage 4: Identity Graph Construction (bitemporal) & Exposure Lifecycle (I.2)
  const existingEdges = await repos.graph.listEdges(workspaceId);
  const builtEdges = buildGraphEdges({
    workspaceId,
    anchors: verifiedAnchors,
    accounts,
    evidenceItems: acceptedEvidence,
    claims: allClaims,
    hypotheses: allHypotheses,
    existingEdges,
    nowIso
  });

  const temporalGraph = buildTemporalGraph(
    workspaceId,
    verifiedAnchors,
    accounts,
    allClaims,
    allHypotheses,
    builtEdges
  );

  const latestScan = [...scans].sort((a, b) =>
    b.requestedAt.localeCompare(a.requestedAt)
  )[0];
  const exposureLifecycle = reconcileExposureLifecycle({
    workspaceId,
    existingRecords: existingLifecycle,
    currentClaims: allClaims,
    evidenceItems: acceptedEvidence,
    latestScan,
    nowIso
  });
  for (const lfc of exposureLifecycle.records) {
    await repos.lifecycle.upsert(lfc);
  }

  // Stage 5: ALA & RFM Evaluation
  const rfmByProvider = new Map(rfmModels.map((m) => [m.provider_class, m]));
  const alaResults: EvaluateAlaOutput[] = [];
  const routeStates: AlaRouteState[] = [];
  const authAndRecoveryWeaknesses: AuthRecoveryWeaknessItem[] = [];
  const findingRecords: FindingRecord[] = [];
  const isDemoWorkspace = acceptedEvidence.some((e) => e.provenanceClass !== "REAL");

  for (const account of accounts) {
    const rfm = rfmByProvider.get(account.providerClass);
    if (!rfm) continue;

    const linkedEvidenceIds = acceptedEvidence.slice(0, 5).map((e) => e.id);
    const provenance: ProvenanceClass =
      linkedEvidenceIds.length > 0
        ? propagateProvenance(
            linkedEvidenceIds
              .map((id) => evidenceMap.get(id)?.provenanceClass)
              .filter((p): p is ProvenanceClass => Boolean(p))
          )
        : "SYNTHETIC";

    const ala = evaluateAla({
      workspaceId,
      account,
      rfm,
      kfd,
      dossierProfile,
      evidenceBackedClaims: allClaims,
      activeDefenceActions: existingActions,
      hasContradiction: allHypotheses.some((h) => h.status === "contradicted"),
      provenanceClass: provenance,
      now: nowIso
    });
    alaResults.push(ala);

    const conf = computeConfidence(
      allHypotheses.length > 0 ? 0.85 : 0.75,
      0.85,
      rfm.confidence
    );
    const severity = computeSeverity({
      criticalityClass: account.criticalityClass,
      resilienceClass: ala.resilienceClass,
      confidence: conf,
      rfmConfidence: rfm.confidence,
      staleModelCap: ala.staleSeverityCap,
      provenanceClass: isDemoWorkspace ? "SYNTHETIC" : provenance,
      hasContradiction: allHypotheses.some((h) => h.status === "contradicted")
    });

    authAndRecoveryWeaknesses.push({
      accountId: account.id,
      accountLabel: account.label,
      providerClass: account.providerClass,
      criticalityClass: account.criticalityClass,
      resilienceClass: ala.resilienceClass,
      breakTier: ala.breakTier,
      oracleSensitive: ala.oracleSensitive,
      lastWall: ala.lastWall,
      severity,
      confidence: conf,
      assumptionsUsed: ala.assumptionsUsed,
      modelVersions: {
        rfm: `${rfm.model_id}@${rfm.version}`,
        kfd: kfd.version,
        ala: ala.modelVersions.alaEngine
      }
    });

    for (const r of ala.routes) {
      routeStates.push({
        routeId: r.routeId,
        accountId: account.id,
        accountLabel: account.label,
        providerClass: account.providerClass,
        dependencyTypes: account.dependencyTypes,
        resilienceClass: ala.resilienceClass,
        independentBarrierCount: r.independentPossessionBarriers,
        rfmVersion: rfm.version,
        rfmStale: ala.staleWarning,
        rfmConfidence: rfm.confidence
      });
    }

    const freshness =
      linkedEvidenceIds.length > 0
        ? computeFreshness({
            observedAt: evidenceMap.get(linkedEvidenceIds[0]!)?.observedAt,
            sourceClass: "live_public_webpage",
            now: nowIso
          })
        : null;

    findingRecords.push({
      id: newId("finding"),
      workspaceId,
      findingType: "ALA_RESILIENCE",
      accountId: account.id,
      title: `${account.label} (${account.providerClass}) — ${ala.resilienceClass}`,
      summary: `Modelled at K2 with Dossier Baseline Profile; remaining barrier: ${
        ala.lastWall.length > 0 ? ala.lastWall.join(", ") : "none modelled"
      }.`,
      severity,
      confidence: conf,
      freshness,
      resilienceClass: ala.resilienceClass,
      breakTier: ala.breakTier,
      lastWall: ala.lastWall,
      oracleSensitive: ala.oracleSensitive,
      evidenceIds: linkedEvidenceIds,
      provenanceClass: provenance,
      basisClass: "MODELLED",
      assumptionIds: ala.assumptionsUsed,
      modelVersions: {
        rfm: `${rfm.model_id}@${rfm.version}`,
        kfd: kfd.version,
        ala: ala.modelVersions.alaEngine
      },
      createdAt: nowIso
    });
  }

  // Stage 6: Cross-Exposure Relationship Analysis & Cross-Source Discovery (I.3)
  const structuralWeaknesses = computeWeaknessModel({
    workspaceId,
    anchors: verifiedAnchors,
    accounts,
    alaResults,
    nowIso
  });

  const crossExposureRelationships = analyzeCrossExposureRelationships({
    workspaceId,
    anchors: verifiedAnchors,
    accounts,
    evidenceItems: acceptedEvidence,
    claims: allClaims,
    hypotheses: allHypotheses,
    graphEdges: temporalGraph.edges,
    alaResults
  });

  const crossSourceDiscoveries = discoverCrossSourcePatterns({
    workspaceId,
    anchors: verifiedAnchors,
    accounts,
    evidenceItems: acceptedEvidence,
    claims: allClaims,
    alaResults
  });

  // Stage 7: Threat Scenario Evaluation & Synthesis (ITSL v2.1 + Advisories I.4)
  const newlyNormalisedAdvisories = normaliseAdvisoriesFromEvidence(
    acceptedEvidence,
    scenariosCatalogue.scenarios,
    nowIso
  );
  for (const adv of newlyNormalisedAdvisories) {
    await repos.advisories.upsert(adv);
  }
  const activeAdvisories =
    newlyNormalisedAdvisories.length > 0
      ? await repos.advisories.listActive()
      : existingAdvisories;

  const scenarioEval = evaluateThreatScenarios({
    workspaceId,
    evaluatedAt: nowIso,
    scenarios: scenariosCatalogue.scenarios,
    anchors: verifiedAnchors,
    declaredAccounts: accounts,
    claims: allClaims,
    findings: findingRecords,
    incidentSignals: signals,
    dossierProfile,
    advisories: activeAdvisories,
    reviewedControlKeys: new Set(controlsCatalogue.controls.map((c) => c.control_key))
  });

  const relevantThreatScenarios = synthesiseThreatScenarios({
    evaluationOutput: scenarioEval,
    scenarios: scenariosCatalogue.scenarios,
    controls: controlsCatalogue.controls
  });

  // Stage 8: Composite Risk Intelligence (deduplicated, multi-dimensional)
  const compositeRisk = computeCompositeRiskBreakdown({
    evidenceItems: acceptedEvidence,
    claims: allClaims,
    hypotheses: allHypotheses,
    alaResults,
    scenarioAssessments: scenarioEval.assessments,
    defenceActions: existingActions,
    relationships: crossExposureRelationships,
    now: nowIso
  });

  // Stage 9: Defensive Recommendations & Posture Counterfactuals
  const counterfactuals = simulateCounterfactuals({
    workspaceId,
    createdAt: nowIso,
    routes: routeStates,
    controls: controlsCatalogue.controls,
    assumptionIds: alaResults.flatMap((a) => a.assumptionsUsed),
    modelVersions: {
      kfd: kfd.version,
      itsl: scenariosCatalogue.catalogue_version
    }
  });

  const postureCounterfactuals = simulatePostureCounterfactuals({
    routes: routeStates,
    controls: controlsCatalogue.controls,
    exposedAccountIds: accounts
      .filter((a) =>
        authAndRecoveryWeaknesses.some(
          (w) => w.accountId === a.id && (w.resilienceClass === "R0" || w.resilienceClass === "R1" || w.resilienceClass === "R2")
        )
      )
      .map((a) => a.id),
    publicIdentifierCount: acceptedEvidence.length
  });

  const defensiveGaps: DefensiveGapItem[] = counterfactuals.slice(0, 6).map((cf, idx) => ({
    gapId: `gap_${idx + 1}_${cf.recommendation.actionTemplateId}`,
    title: cf.recommendation.title,
    affectedAccountClasses: cf.recommendation.affectedAccountClasses,
    currentBarrier: cf.recommendation.currentBarrier,
    recommendedControlKey: cf.recommendation.actionTemplateId,
    verificationLevelAvailable: cf.recommendation.verificationLevelAvailable
  }));

  // Stage 10: Categorise Exposure (Confirmed / Probable / Unresolved)
  // Deduplicate by hypothesis ID, preferring explicit user decisions if both persisted and newly resolved exist.
  const dedupedHypotheses = new Map<string, (typeof allHypotheses)[number]>();
  for (const h of allHypotheses) {
    const prev = dedupedHypotheses.get(h.id);
    if (!prev) {
      dedupedHypotheses.set(h.id, h);
    } else if (
      prev.status !== "rejected_by_user" &&
      prev.status !== "confirmed_by_user" &&
      (h.status === "rejected_by_user" || h.status === "confirmed_by_user")
    ) {
      dedupedHypotheses.set(h.id, h);
    }
  }

  const confirmedExposure: ExposureSummaryItem[] = [];
  const probableExposure: ExposureSummaryItem[] = [];
  const unresolvedHypotheses: ExposureSummaryItem[] = [];

  for (const h of dedupedHypotheses.values()) {
    const isRejectedOrContradicted =
      h.status === "rejected_by_user" ||
      h.status === "contradicted" ||
      h.status === "rejected_namesake";

    const item: ExposureSummaryItem = {
      id: h.id,
      title: h.displayLabel,
      summary: `Resolution tier ${h.resolutionTier} (${h.status}).`,
      severity: isRejectedOrContradicted
        ? "Low"
        : h.resolutionTier === "T0"
          ? "High"
          : h.resolutionTier === "T1" || h.resolutionTier === "T2"
            ? "Medium"
            : "Low",
      confidence: h.confidence,
      confidenceBand: getConfidenceBand(h.confidence),
      resolutionTier: h.resolutionTier,
      hypothesisStatus: h.status,
      provenanceClass: h.provenanceClass,
      basisClass: h.basisClass,
      evidenceIds: h.evidenceIds
    };

    if (isRejectedOrContradicted) {
      unresolvedHypotheses.push(item);
    } else if (h.resolutionTier === "T0" || h.status === "confirmed_by_user") {
      confirmedExposure.push(item);
    } else if (h.resolutionTier === "T1" || h.resolutionTier === "T2") {
      probableExposure.push(item);
    } else {
      unresolvedHypotheses.push(item);
    }
  }

  // Stage 11: Identity Coverage & Limitations
  const anchorTypes: AnchorType[] = ["email", "phone", "handle", "domain"];
  const coveredTypes = new Set(verifiedAnchors.map((a) => a.anchorType));
  const checkedConnectors = Array.from(
    new Set(scans.flatMap((s) => s.connectorIds))
  );
  const allConnectors = Object.values(CONNECTOR_REGISTRY).map((c) => c.id);
  const uncheckedConnectors = allConnectors.filter(
    (id) => !checkedConnectors.includes(id)
  );
  const unsupportedEcosystemIntegrations = listIntegrationReadiness().map(
    (i) => `${i.id} (${i.status})`
  );

  const stateByAnchorType = {} as Record<AnchorType, CoverageFindingState>;
  for (const t of anchorTypes) {
    if (!coveredTypes.has(t)) {
      stateByAnchorType[t] = "not_checked";
    } else if (confirmedExposure.length > 0) {
      stateByAnchorType[t] = "evidenced";
    } else if (probableExposure.length > 0 || unresolvedHypotheses.length > 0) {
      stateByAnchorType[t] = "inconclusive";
    } else {
      stateByAnchorType[t] = "no_findings";
    }
  }

  const identityCoverage: IdentityCoverageSummary = {
    verifiedAnchorsCount: verifiedAnchors.length,
    anchorTypesCovered: Array.from(coveredTypes),
    declaredAccountsCount: accounts.length,
    stateByAnchorType,
    checkedConnectors,
    uncheckedOrUnavailableSources: uncheckedConnectors,
    unsupportedEcosystemIntegrations
  };

  const assessmentId = `asm_${crypto
    .createHash("sha256")
    .update(`${workspaceId}|${nowIso}|${acceptedEvidence.length}|${accounts.length}`)
    .digest("hex")
    .slice(0, 20)}`;

  // Phase J: Predictive Counterfactuals (J.2), Posture Snapshot & Drift (J.3), Prioritiser (J.4), Effectiveness (J.5)
  const predictiveCounterfactuals = simulatePredictiveCounterfactuals({
    workspaceId,
    anchors: verifiedAnchors,
    accounts,
    rfmModels,
    kfd,
    dossierProfile,
    claims: allClaims,
    controls: controlsCatalogue.controls,
    bundleControlKeys: [
      [
        "decouple_sms_recovery_to_authenticator_or_passkey",
        "enable_sim_lock_and_operator_port_protection"
      ],
      [
        "rotate_compromised_credentials_and_enable_passkeys",
        "decouple_sms_recovery_to_authenticator_or_passkey"
      ]
    ],
    nowIso
  });

  const accountResilienceJson: Record<string, ResilienceClass> = {};
  for (const a of alaResults) {
    accountResilienceJson[a.accountId] = a.resilienceClass;
  }

  const evolution = computePostureEvolution(postureEvents, scans, existingActions, nowIso);

  // Persist assessment record before postureSnapshot so PostgreSQL FK (posture_snapshots.assessment_id) is satisfied.
  await repos.assessments.save({
    id: assessmentId,
    workspaceId,
    schemaVersion: SYNTHESIS_SCHEMA_VERSION,
    generatedAt: nowIso,
    exposureSeverity: compositeRisk.exposureSeverity,
    defensiveResilience: compositeRisk.defensiveResilience,
    confidenceBand: compositeRisk.confidenceBand,
    verifiedDefenceFraction: compositeRisk.verifiedDefenceFraction,
    reportJson: {},
    modelVersions: {
      synthesisSchema: SYNTHESIS_SCHEMA_VERSION,
      relationships: RELATIONSHIPS_MODEL_VERSION,
      kfd: kfd.version,
      itsl: scenariosCatalogue.catalogue_version,
      controls: controlsCatalogue.catalogue_version
    },
    createdAt: nowIso
  });

  const currentSnapshot = await repos.postureSnapshots.append({
    id: newId("postureSnapshot"),
    workspaceId,
    assessmentId,
    capturedAt: nowIso,
    weakestResilience: compositeRisk.defensiveResilience,
    accountResilienceJson,
    spofHubCount: structuralWeaknesses.spofHubCount,
    maxTransitiveBlastRadius: structuralWeaknesses.maxTransitiveBlastRadius,
    activeExposureCount: exposureLifecycle.activeCount,
    reappearedExposureCount: exposureLifecycle.reappearedCount,
    activeScenarioCount: relevantThreatScenarios.filter(
      (s) => s.applicabilityState === "INDICATED" || s.applicabilityState === "ELEVATED_CONDITIONS"
    ).length,
    attestedDefenceFraction: evolution.verifiedFractionTrend.attestedOrVerifiedFraction,
    verifiedDefenceFraction: compositeRisk.verifiedDefenceFraction,
    staleDefenceCount: evolution.staleDefenceAlerts.length,
    modelVersions: {
      kfd: kfd.version,
      itsl: scenariosCatalogue.catalogue_version
    },
    createdAt: nowIso
  });

  const allSnapshots = [currentSnapshot, ...priorSnapshots];
  const postureDrift = detectPostureDrift({
    workspaceId,
    snapshots: allSnapshots,
    lifecycleRecords: exposureLifecycle.records,
    defenceActions: existingActions,
    advisories: activeAdvisories,
    nowIso
  });

  const preventivePlan = prioritisePreventiveActions({
    workspaceId,
    accounts,
    controls: controlsCatalogue.controls,
    counterfactuals: predictiveCounterfactuals,
    driftReport: postureDrift,
    staleDefenceAlerts: evolution.staleDefenceAlerts,
    nowIso
  });

  const evaluatedOutcomes = evaluateInterventionOutcomes({
    workspaceId,
    outcomes: existingInterventions,
    defenceActions: existingActions,
    snapshots: allSnapshots,
    latestAssessmentId: assessmentId,
    nowIso
  });
  for (const outcome of evaluatedOutcomes) {
    await repos.interventions.update(outcome);
  }

  // Stage 12: 6-Question Intelligence Explanations
  const explanations = await buildAssessmentExplanations({
    assessmentId,
    compositeRisk,
    identityCoverage,
    relationships: crossExposureRelationships,
    scenarios: relevantThreatScenarios,
    weaknesses: authAndRecoveryWeaknesses,
    defensiveGaps,
    evidenceIds: acceptedEvidence.map((e) => e.id),
    reasoningService
  });

  const noFindingsCount = Object.values(stateByAnchorType).filter(
    (s) => s === "no_findings"
  ).length;
  const notCheckedCount = Object.values(stateByAnchorType).filter(
    (s) => s === "not_checked"
  ).length;
  const inconclusiveCount = Object.values(stateByAnchorType).filter(
    (s) => s === "inconclusive"
  ).length;

  const report: IntelligenceAssessmentReport = {
    schemaVersion: SYNTHESIS_SCHEMA_VERSION,
    assessmentId,
    workspaceId,
    generatedAt: nowIso,
    identityCoverage,
    confirmedExposure,
    probableExposure,
    unresolvedHypotheses,
    crossExposureRelationships,
    authAndRecoveryWeaknesses,
    compositeRisk,
    relevantThreatScenarios,
    defensiveGaps,
    prioritisedRecommendations: counterfactuals.map((cf) => ({
      actionTemplateId: cf.recommendation.actionTemplateId,
      title: cf.recommendation.title,
      whyNow: cf.recommendation.whyNow,
      affectedRouteCount: cf.recommendation.affectedRouteCount,
      effortBand: cf.recommendation.effortBand,
      verificationLevelAvailable: cf.recommendation.verificationLevelAvailable,
      officialSourceRefs: cf.recommendation.officialSourceRefs
    })),
    postureCounterfactuals,
    explanations,
    evidenceAndProvenanceIndex: acceptedEvidence.map((e) => ({
      evidenceId: e.id,
      sourceClass: e.sourceClass,
      canonicalSourceUri: e.canonicalSourceUri,
      provenanceClass: e.provenanceClass,
      observedAt: e.observedAt,
      retrievedAt: e.retrievedAt,
      safeExcerpt: e.safeExcerpt
    })),
    exposureLifecycle,
    crossSourceDiscoveries,
    structuralWeaknesses,
    predictiveCounterfactuals,
    postureDrift,
    preventivePlan,
    interventionOutcomes: evaluatedOutcomes,
    coverageLimitations: {
      noFindingsCount,
      notCheckedCount,
      unsupportedCount: unsupportedEcosystemIntegrations.length,
      inconclusiveCount,
      disclaimer:
        "No findings in checked sources does not prove absence of exposure. Unchecked sources and unsupported telecom/bank/device integrations remain outside observable scope."
    },
    modelVersions: {
      synthesisSchema: SYNTHESIS_SCHEMA_VERSION,
      relationships: RELATIONSHIPS_MODEL_VERSION,
      kfd: kfd.version,
      itsl: scenariosCatalogue.catalogue_version,
      controls: controlsCatalogue.catalogue_version
    }
  };

  await repos.assessments.save({
    id: assessmentId,
    workspaceId,
    schemaVersion: SYNTHESIS_SCHEMA_VERSION,
    generatedAt: nowIso,
    exposureSeverity: compositeRisk.exposureSeverity,
    defensiveResilience: compositeRisk.defensiveResilience,
    confidenceBand: compositeRisk.confidenceBand,
    verifiedDefenceFraction: compositeRisk.verifiedDefenceFraction,
    reportJson: report as unknown as Record<string, unknown>,
    modelVersions: report.modelVersions,
    createdAt: nowIso
  });

  return report;
}

export async function generateIntelligenceAssessment(
  repos: RepositoryBundle,
  workspaceId: string,
  options?: UnifiedSynthesisOptions
): Promise<IntelligenceAssessmentReport> {
  return runUnifiedIntelligencePipeline(repos, workspaceId, options);
}

export function compareAssessments(
  baseline: IntelligenceAssessmentReport,
  current: IntelligenceAssessmentReport
): AssessmentComparison {
  const baselineKeys = new Set(
    baseline.relevantThreatScenarios
      .filter(
        (s) =>
          s.applicabilityState === "INDICATED" ||
          s.applicabilityState === "ELEVATED_CONDITIONS"
      )
      .map((s) => s.scenarioKey)
  );
  const currentKeys = new Set(
    current.relevantThreatScenarios
      .filter(
        (s) =>
          s.applicabilityState === "INDICATED" ||
          s.applicabilityState === "ELEVATED_CONDITIONS"
      )
      .map((s) => s.scenarioKey)
  );

  const newlyAddedScenarioKeys = Array.from(currentKeys).filter(
    (k) => !baselineKeys.has(k)
  );
  const resolvedOrLoweredScenarioKeys = Array.from(baselineKeys).filter(
    (k) => !currentKeys.has(k)
  );

  const weakestBefore =
    baseline.authAndRecoveryWeaknesses
      .slice()
      .sort(
        (a, b) =>
          RESILIENCE_RANK[a.resilienceClass] - RESILIENCE_RANK[b.resilienceClass]
      )[0]?.resilienceClass ?? baseline.compositeRisk.defensiveResilience;

  const weakestAfter =
    current.authAndRecoveryWeaknesses
      .slice()
      .sort(
        (a, b) =>
          RESILIENCE_RANK[a.resilienceClass] - RESILIENCE_RANK[b.resilienceClass]
      )[0]?.resilienceClass ?? current.compositeRisk.defensiveResilience;

  return {
    baselineAssessmentId: baseline.assessmentId,
    currentAssessmentId: current.assessmentId,
    baselineGeneratedAt: baseline.generatedAt,
    currentGeneratedAt: current.generatedAt,
    confirmedExposureDelta:
      current.confirmedExposure.length - baseline.confirmedExposure.length,
    probableExposureDelta:
      current.probableExposure.length - baseline.probableExposure.length,
    relationshipsDelta:
      current.crossExposureRelationships.length -
      baseline.crossExposureRelationships.length,
    weakestResilienceBefore: weakestBefore,
    weakestResilienceAfter: weakestAfter,
    verifiedDefenceFractionBefore: baseline.compositeRisk.verifiedDefenceFraction,
    verifiedDefenceFractionAfter: current.compositeRisk.verifiedDefenceFraction,
    newlyAddedScenarioKeys,
    resolvedOrLoweredScenarioKeys
  };
}
