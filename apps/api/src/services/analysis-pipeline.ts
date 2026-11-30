import {
  newId,
  type AnchorRecord,
  type ClaimRecord,
  type FindingRecord,
  type ProvenanceClass,
  type RepositoryBundle,
  type ScanRunRecord
} from "@phantom/domain";
import {
  extractTypedClaimsFromEvidence,
  propagateProvenance
} from "@phantom/evidence";
import {
  buildWorkspaceRejectionsFromHypotheses,
  resolveClaims
} from "@phantom/resolution";
import {
  buildGraphEdges,
  buildTemporalGraph,
  computePossessionChainBlastRadius,
  reconcileExposureLifecycle
} from "@phantom/graph";
import { loadDefaultKfd, loadRfmDirectory } from "@phantom/rfm";
import {
  computeConfidence,
  computeFreshness,
  computeHeadlineSummary,
  computeSeverity,
  evaluateAla,
  type EvaluateAlaOutput
} from "@phantom/ala";
import { loadControlsCatalogue } from "@phantom/controls";
import {
  evaluateThreatScenarios,
  loadThreatScenariosCatalogue
} from "@phantom/threat-scenarios";
import {
  diffComparableScans,
  simulateCounterfactuals,
  type AlaRouteState
} from "@phantom/recommendations";

export interface AnalysisDependencies {
  repos: RepositoryBundle;
  rfmModels?: ReturnType<typeof loadRfmDirectory>;
  kfd?: ReturnType<typeof loadDefaultKfd>;
  controlsCatalogue?: ReturnType<typeof loadControlsCatalogue>;
  scenariosCatalogue?: ReturnType<typeof loadThreatScenariosCatalogue>;
}

export async function runWorkspaceAnalysisPipeline(
  deps: AnalysisDependencies,
  workspaceId: string,
  options?: { scanRun?: ScanRunRecord }
): Promise<{
  findingsCount: number;
  scenariosCount: number;
  recommendationsCount: number;
  headline: ReturnType<typeof computeHeadlineSummary>;
  blastRadiusCount: number;
}> {
  const { repos } = deps;
  const rfmModels = deps.rfmModels ?? loadRfmDirectory();
  const kfd = deps.kfd ?? loadDefaultKfd();
  const controlsCatalogue = deps.controlsCatalogue ?? loadControlsCatalogue();
  const scenariosCatalogue =
    deps.scenariosCatalogue ?? loadThreatScenariosCatalogue();

  const [
    anchors,
    accounts,
    evidenceItems,
    dossierProfile,
    signals,
    existingHypotheses,
    existingActions,
    existingLifecycle,
    priorScans,
    priorFindings,
    existingPostureEvents
  ] = await Promise.all([
    repos.anchors.listByWorkspace(workspaceId),
    repos.accounts.listByWorkspace(workspaceId),
    repos.evidence.listByWorkspace(workspaceId, 200, 0),
    repos.accounts.getDossierProfile(workspaceId),
    repos.scenarios.listSignals(workspaceId),
    repos.graph.listHypotheses(workspaceId),
    repos.defences.listActions(workspaceId),
    repos.lifecycle.listByWorkspace(workspaceId),
    repos.scans.listByWorkspace(workspaceId),
    repos.findings.listFindings(workspaceId),
    repos.defences.listPostureEvents(workspaceId)
  ]);

  const verifiedAnchors: AnchorRecord[] = anchors.filter(
    (a) => a.status === "verified"
  );
  const nowIso = new Date().toISOString();

  // 1. Extract safe candidate claims from accepted evidence if not yet claimed
  const existingClaims = await repos.graph.listClaims(workspaceId);
  const claimedEvidenceIds = new Set(existingClaims.flatMap((c) => c.evidenceIds));

  const newClaims: ClaimRecord[] = [];
  for (const ev of evidenceItems) {
    if (ev.redactionStatus === "rejected" || claimedEvidenceIds.has(ev.id)) {
      continue;
    }
    const extracted = extractTypedClaimsFromEvidence(ev, nowIso);
    for (const claim of extracted) {
      await repos.graph.createClaim(claim);
      newClaims.push(claim);
    }
  }

  const allClaims = [...existingClaims, ...newClaims];
  // Only explicit user rejections persist across scans; insufficient-evidence candidates are never permanently suppressed.
  const rejectedFingerprints = buildWorkspaceRejectionsFromHypotheses(
    workspaceId,
    existingHypotheses,
    allClaims
  );

  // 2. Deterministic T0-T4 Resolution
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

  for (const h of resolutionOutput.hypotheses) {
    if (h.evidenceIds.length > 0) {
      await repos.graph.createHypothesis(h);
    }
  }

  const allHypotheses = [...existingHypotheses, ...resolutionOutput.hypotheses];

  // 3. Bitemporal Graph + Possession Chain
  const existingEdges = await repos.graph.listEdges(workspaceId);
  const builtEdges = buildGraphEdges({
    workspaceId,
    anchors: verifiedAnchors,
    accounts,
    evidenceItems,
    claims: allClaims,
    hypotheses: allHypotheses,
    existingEdges,
    nowIso
  });

  const graphResult = buildTemporalGraph(
    workspaceId,
    verifiedAnchors,
    accounts,
    allClaims,
    allHypotheses,
    builtEdges
  );

  for (const edge of graphResult.edges) {
    if (edge.evidenceIds.length > 0) {
      await repos.graph.createEdge(edge);
    }
  }

  const blastRadius = computePossessionChainBlastRadius(verifiedAnchors, accounts);

  // 3b. Reconcile Historical Exposure Lifecycle (I.2)
  const latestScanForLifecycle =
    options?.scanRun ??
    [...priorScans].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0];
  const exposureLifecycle = reconcileExposureLifecycle({
    workspaceId,
    existingRecords: existingLifecycle,
    currentClaims: allClaims,
    evidenceItems: evidenceItems.filter((e) => e.redactionStatus !== "rejected"),
    latestScan: latestScanForLifecycle,
    nowIso
  });
  for (const lfc of exposureLifecycle.records) {
    await repos.lifecycle.upsert(lfc);
  }

  // 4. Deterministic ALA Evaluation per declared account
  const evidenceMap = new Map(evidenceItems.map((e) => [e.id, e]));
  const rfmByProvider = new Map(rfmModels.map((m) => [m.provider_class, m]));

  const alaResults: EvaluateAlaOutput[] = [];
  const alaSummaryInputs = [];
  const routeStates: AlaRouteState[] = [];
  const findingsCreated: FindingRecord[] = [];
  const isDemoWorkspace =
    options?.scanRun?.mode === "synthetic" ||
    evidenceItems.some((e) => e.provenanceClass !== "REAL");

  for (const account of accounts) {
    const rfm = rfmByProvider.get(account.providerClass);
    if (!rfm) continue;

    const linkedEvidenceIds = evidenceItems
      .filter((e) => e.redactionStatus !== "rejected")
      .slice(0, 5)
      .map((e) => e.id);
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
    alaSummaryInputs.push({
      accountId: account.id,
      label: account.label,
      criticalityClass: account.criticalityClass,
      resilienceClass: ala.resilienceClass,
      lastWall: ala.lastWall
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

    const conf = computeConfidence(
      allHypotheses.length > 0 ? 0.85 : 0.75,
      0.85,
      rfm.confidence
    );

    const freshness =
      linkedEvidenceIds.length > 0
        ? computeFreshness({
            observedAt: evidenceMap.get(linkedEvidenceIds[0]!)?.observedAt,
            sourceClass: "live_public_webpage",
            now: nowIso
          })
        : null;

    const severity = computeSeverity({
      criticalityClass: account.criticalityClass,
      resilienceClass: ala.resilienceClass,
      confidence: conf,
      rfmConfidence: rfm.confidence,
      staleModelCap: ala.staleSeverityCap,
      provenanceClass: isDemoWorkspace ? "SYNTHETIC" : provenance,
      hasContradiction: allHypotheses.some((h) => h.status === "contradicted")
    });

    const finding: FindingRecord = {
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
    };
    await repos.findings.createFinding(finding);
    findingsCreated.push(finding);
  }

  // 5. ITSL Threat Scenario Evaluation
  const scenarioEval = evaluateThreatScenarios({
    workspaceId,
    evaluatedAt: nowIso,
    scenarios: scenariosCatalogue.scenarios,
    anchors: verifiedAnchors,
    declaredAccounts: accounts,
    claims: allClaims,
    findings: findingsCreated,
    incidentSignals: signals,
    dossierProfile,
    reviewedControlKeys: new Set(controlsCatalogue.controls.map((c) => c.control_key))
  });

  for (const assessment of scenarioEval.assessments) {
    if (
      assessment.evidenceIds.length > 0 ||
      assessment.assumptionIds.length > 0 ||
      assessment.userSignalIds.length > 0
    ) {
      await repos.scenarios.saveAssessment(assessment);
    }
  }

  // 6. Counterfactual Recommendations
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

  for (const cf of counterfactuals) {
    await repos.findings.createRecommendation(cf.recommendation);
  }

  const headline = computeHeadlineSummary(alaSummaryInputs, existingActions);

  if (options?.scanRun) {
    const existingEventIds = new Set(existingPostureEvents.map((e) => e.id));

    const previousScan = priorScans
      .filter((s) => s.id !== options.scanRun!.id)
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0];

    if (previousScan) {
      const [prevConnectorRuns, currConnectorRuns] = await Promise.all([
        repos.scans.listConnectorRuns(workspaceId, previousScan.id),
        repos.scans.listConnectorRuns(workspaceId, options.scanRun.id)
      ]);
      const diffResult = diffComparableScans(
        {
          scanRun: previousScan,
          connectorRuns: prevConnectorRuns,
          findings: priorFindings
        },
        {
          scanRun: options.scanRun,
          connectorRuns: currConnectorRuns,
          findings: findingsCreated
        },
        nowIso
      );
      for (const ev of diffResult.events) {
        if (!existingEventIds.has(ev.id)) {
          await repos.defences.appendPostureEvent(ev);
          existingEventIds.add(ev.id);
        }
      }
    }

    const scanEventId = `pst_scan_${options.scanRun.id.replace(/^scn_/, "")}`;
    if (!existingEventIds.has(scanEventId)) {
      await repos.defences.appendPostureEvent({
        id: scanEventId,
        workspaceId,
        eventType: "scan_completed",
        occurredAt: nowIso,
        summary: `Scan ${options.scanRun.id} (${options.scanRun.mode}) evaluated ${accounts.length} accounts and ${scenarioEval.assessments.length} scenarios.`,
        findingIds: findingsCreated.map((f) => f.id),
        evidenceIds: evidenceItems.slice(0, 10).map((e) => e.id),
        modelVersions: {
          kfd: kfd.version,
          itsl: scenariosCatalogue.catalogue_version
        }
      });
    }
  }

  return {
    findingsCount: findingsCreated.length,
    scenariosCount: scenarioEval.assessments.length,
    recommendationsCount: counterfactuals.length,
    headline,
    blastRadiusCount: blastRadius.totalDependentAccountCount
  };
}
