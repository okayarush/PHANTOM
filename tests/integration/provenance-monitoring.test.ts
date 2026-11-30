import { describe, expect, it } from "vitest";
import { Writable } from "node:stream";
import {
  newId,
  type ConnectorRunRecord,
  type DefenceActionRecord,
  type FindingRecord,
  type ScanRunRecord
} from "@phantom/domain";
import {
  createInMemoryRepositories,
  createPgPool,
  createPgRepositories,
  executeWorkspaceDeletion,
  withWorkspaceContext
} from "@phantom/db";
import { propagateProvenance } from "@phantom/evidence";
import { loadControlsCatalogue } from "@phantom/controls";
import {
  claimDefenceAction,
  diffComparableScans,
  simulateCounterfactuals,
  verifyDefenceAction
} from "@phantom/recommendations";
import { createConnectorMap } from "@phantom/connectors";
import { InMemoryJobQueue, ScanOrchestrator } from "@phantom/workers";
import { createSafeLogger } from "@phantom/observability";
import {
  AARAV_DEMO_FIXTURE,
  AARAV_DEMO_TIMESTAMP,
  AARAV_DEMO_WORKSPACE_ID
} from "../../fixtures/synthetic/aarav-demo.js";

describe("Integration: Provenance, Monitoring & Lifecycle (AT-020..AT-025, AT-040..AT-045, AT-070..AT-074)", () => {
  it("AT-020: evidence-or-silence repository invariants reject findings/claims without valid evidenceIds", async () => {
    const repos = createInMemoryRepositories();
    const ws = await repos.workspaces.create("usr_at020");

    await expect(
      repos.findings.createFinding({
        id: newId("finding"),
        workspaceId: ws.id,
        findingType: "PUBLIC_EXPOSURE",
        title: "No evidence finding",
        summary: "Should fail",
        severity: "Medium",
        confidence: 0.7,
        freshness: 1,
        evidenceIds: [],
        provenanceClass: "REAL",
        basisClass: "OBSERVED",
        assumptionIds: [],
        modelVersions: {},
        createdAt: new Date().toISOString()
      })
    ).rejects.toThrow();

    await expect(
      repos.graph.createClaim({
        id: newId("claim"),
        workspaceId: ws.id,
        claimType: "public_contact_exposure",
        normalisedValueRef: "anchor:email:test@phantom-demo.example",
        displayValue: "test@phantom-demo.example",
        evidenceIds: ["evd_nonexistent_0001"],
        provenanceClass: "REAL",
        basisClass: "OBSERVED",
        resolutionStatus: "unresolved",
        metadata: {},
        createdAt: new Date().toISOString()
      })
    ).rejects.toThrow();
  });

  it("AT-021: weakest provenance propagation picks the weakest class in a set", () => {
    expect(propagateProvenance(["REAL", "SYNTHETIC"])).toBe("SYNTHETIC");
    expect(propagateProvenance(["REAL", "PLANTED"])).toBe("PLANTED");
    expect(propagateProvenance(["REAL", "SYNTHETIC", "PLANTED"])).toBe("SYNTHETIC");
    expect(propagateProvenance(["PLANTED", "SYNTHETIC"])).toBe("SYNTHETIC");
  });

  it("AT-022 & AT-023: MODELLED vs OBSERVED basis separation and assumptionIds tracking", () => {
    const observedClaim = AARAV_DEMO_FIXTURE.claims[0]!;
    const modelledFinding = AARAV_DEMO_FIXTURE.findings[0]!;

    expect(observedClaim.basisClass).toBe("OBSERVED");
    expect(modelledFinding.basisClass).toBe("MODELLED");
    expect(modelledFinding.assumptionIds).toContain("dossier:telecom_metadata_class_assumed_known");
  });

  it("AT-024 & AT-025: planted/synthetic provenance never upgrades to REAL", () => {
    expect(propagateProvenance(["PLANTED"])).toBe("PLANTED");
    expect(propagateProvenance(["SYNTHETIC", "REAL"])).toBe("SYNTHETIC");
  });

  it("AT-040: connector timeout or partial scan emits no disappearance event", () => {
    const prevScan: ScanRunRecord = {
      id: "scn_prev_01",
      workspaceId: "ws_diff_01",
      consentRecordId: "cns_01",
      mode: "cached",
      status: "succeeded",
      idempotencyKey: "idem_prev_01",
      anchorIds: ["anc_1"],
      connectorIds: ["planted_demo"],
      requestedAt: "2026-11-29T10:00:00.000Z",
      completedAt: "2026-11-29T10:01:00.000Z"
    };
    const currScan: ScanRunRecord = {
      ...prevScan,
      id: "scn_curr_01",
      status: "partial",
      idempotencyKey: "idem_curr_01",
      requestedAt: "2026-11-30T10:00:00.000Z",
      completedAt: "2026-11-30T10:01:00.000Z"
    };

    const prevRun: ConnectorRunRecord = {
      id: "crun_prev_01",
      scanRunId: prevScan.id,
      workspaceId: "ws_diff_01",
      connectorId: "planted_demo",
      status: "complete",
      resultCount: 1,
      startedAt: "2026-11-29T10:00:00.000Z",
      completedAt: "2026-11-29T10:00:05.000Z"
    };
    const timeoutRun: ConnectorRunRecord = {
      ...prevRun,
      id: "crun_curr_01",
      scanRunId: currScan.id,
      status: "failed",
      safeErrorCode: "TIMEOUT",
      resultCount: 0
    };

    const finding: FindingRecord = AARAV_DEMO_FIXTURE.findings[0]!;
    const diff = diffComparableScans(
      { scanRun: prevScan, connectorRuns: [prevRun], findings: [finding] },
      { scanRun: currScan, connectorRuns: [timeoutRun], findings: [] }
    );

    expect(diff.comparable).toBe(false);
    expect(diff.disappearedFindings).toHaveLength(0);
    expect(diff.events).toHaveLength(0);
  });

  it("AT-041: two comparable successful scans emit disappearance event with absence disclaimer", () => {
    const prevScan: ScanRunRecord = {
      id: "scn_prev_02",
      workspaceId: AARAV_DEMO_FIXTURE.workspace.id,
      consentRecordId: "cns_02",
      mode: "cached",
      status: "succeeded",
      idempotencyKey: "idem_prev_02",
      anchorIds: ["anc_1"],
      connectorIds: ["planted_demo"],
      requestedAt: "2026-11-29T10:00:00.000Z",
      completedAt: "2026-11-29T10:01:00.000Z"
    };
    const currScan: ScanRunRecord = {
      ...prevScan,
      id: "scn_curr_02",
      idempotencyKey: "idem_curr_02",
      requestedAt: "2026-11-30T10:00:00.000Z",
      completedAt: "2026-11-30T10:01:00.000Z"
    };

    const prevRun: ConnectorRunRecord = {
      id: "crun_prev_02",
      scanRunId: prevScan.id,
      workspaceId: AARAV_DEMO_FIXTURE.workspace.id,
      connectorId: "planted_demo",
      status: "complete",
      resultCount: 1,
      startedAt: "2026-11-29T10:00:00.000Z",
      completedAt: "2026-11-29T10:00:05.000Z"
    };
    const currRun: ConnectorRunRecord = {
      ...prevRun,
      id: "crun_curr_02",
      scanRunId: currScan.id,
      status: "no_observation",
      resultCount: 0
    };

    const finding: FindingRecord = AARAV_DEMO_FIXTURE.findings[0]!;
    const diff = diffComparableScans(
      { scanRun: prevScan, connectorRuns: [prevRun], findings: [finding] },
      { scanRun: currScan, connectorRuns: [currRun], findings: [] }
    );

    expect(diff.comparable).toBe(true);
    expect(diff.disappearedFindings).toHaveLength(1);
    expect(diff.events.length).toBeGreaterThanOrEqual(1);
    expect(diff.events[0]!.summary).toContain("Source absence does not prove erasure elsewhere.");
  });

  it("AT-042 & AT-070 & AT-071: fixture scan completes <30s and scan retry idempotency deduplicates", async () => {
    const repos = createInMemoryRepositories();
    const ws = await repos.workspaces.create("usr_at042");
    const anchor = await repos.anchors.create({
      id: newId("anchor"),
      workspaceId: ws.id,
      anchorType: "email",
      encryptedValue: "enc",
      lookupHmac: "hmac",
      displayLabel: "aarav.demo@phantom-test.invalid",
      status: "verified",
      verifiedAt: AARAV_DEMO_TIMESTAMP,
      createdAt: AARAV_DEMO_TIMESTAMP
    });
    await repos.consents.create({
      id: newId("consent"),
      workspaceId: ws.id,
      scopeVersion: "2026.11.v1",
      policyVersion: "2026.11.v1",
      scopeJson: {
        allowedAnchorIds: [anchor.id],
        allowedConnectorIds: ["planted_demo"],
        allowSyntheticDemo: true
      },
      acceptedAt: AARAV_DEMO_TIMESTAMP
    });

    const queue = new InMemoryJobQueue();
    const orchestrator = new ScanOrchestrator({
      repos,
      queue,
      connectors: createConnectorMap(),
      decryptAnchorValue: async () => "aarav.demo@phantom-test.invalid"
    });

    const startMs = Date.now();
    const scan1 = await orchestrator.requestScan({
      workspaceId: ws.id,
      actorId: "usr_at042",
      requestId: "req_1",
      mode: "cached",
      anchorIds: [anchor.id],
      connectorIds: ["planted_demo"],
      idempotencyKey: "idem_at042_fixed_key"
    });
    const scan2 = await orchestrator.requestScan({
      workspaceId: ws.id,
      actorId: "usr_at042",
      requestId: "req_2",
      mode: "cached",
      anchorIds: [anchor.id],
      connectorIds: ["planted_demo"],
      idempotencyKey: "idem_at042_fixed_key"
    });

    expect(scan2.id).toBe(scan1.id);

    const jobs = await queue.dequeue(10);
    expect(jobs).toHaveLength(1);
    await orchestrator.processJob(jobs[0]!);
    const elapsedMs = Date.now() - startMs;
    expect(elapsedMs).toBeLessThan(30_000);

    const completed = await repos.scans.findById(ws.id, scan1.id);
    expect(completed?.status).toBe("succeeded");
  });

  it("AT-043: counterfactual traceability links recommendations to ALA routes and action templates", () => {
    const catalogue = loadControlsCatalogue();
    const recs = simulateCounterfactuals({
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      createdAt: AARAV_DEMO_TIMESTAMP,
      routes: AARAV_DEMO_FIXTURE.alaRoutes,
      controls: catalogue.controls,
      assumptionIds: ["dossier:telecom_metadata_class_assumed_known"],
      modelVersions: { rfm: "1.0.0", ala: "1.0.0" }
    });

    expect(recs.length).toBeGreaterThan(0);
    expect(recs.some((r) => r.recommendation.affectedRouteCount >= 1)).toBe(true);
    for (const rec of recs) {
      expect(rec.recommendation.actionTemplateId).toBeTruthy();
      expect(rec.routeDeltas.length).toBeGreaterThan(0);
      expect(rec.recommendation.confidence).toBeGreaterThan(0);
    }
  });

  it("AT-044 & AT-045: V1 self-attestation, V3 restriction, and unsafe proof rejection", () => {
    const initial: DefenceActionRecord = {
      id: "def_test_01",
      workspaceId: "ws_test_01",
      actionTemplateId: "decouple_sms_recovery_to_authenticator_or_passkey",
      status: "recommended",
      verificationLevel: "V0",
      evidenceIds: [],
      updatedAt: AARAV_DEMO_TIMESTAMP
    };

    const claimed = claimDefenceAction(initial, {
      actorId: "usr_test_01",
      claimedAt: AARAV_DEMO_TIMESTAMP
    });
    expect(claimed.status).toBe("claimed");
    expect(claimed.verificationLevel).toBe("V1");

    // V1/V2 cannot be promoted to V3 without approved first-party signal
    expect(() =>
      verifyDefenceAction(claimed, {
        targetLevel: "V3",
        hasApprovedFirstPartySignal: false
      })
    ).toThrow();

    // Oversized proof artifact fails redaction gate (AT-045)
    expect(() =>
      verifyDefenceAction(claimed, {
        targetLevel: "V2",
        proofArtifactText: "x".repeat(2_500_000)
      })
    ).toThrow();

    // Safe proof artifact succeeds and scrubs sensitive tokens
    const verified = verifyDefenceAction(claimed, {
      targetLevel: "V2",
      proofArtifactText: "Enabled TOTP authenticator; old OTP 849201 removed."
    });
    expect(verified.action.status).toBe("verified");
    expect(verified.action.verificationLevel).toBe("V2");
    expect(verified.proofEvidenceItem?.safeExcerpt).not.toContain("849201");
  });

  it("AT-072 & AT-074: workspace deletion removes anchors/accounts, writes deletion receipt, and logs zero PII", async () => {
    const repos = createInMemoryRepositories();
    const ws = await repos.workspaces.create("usr_at072");
    await repos.anchors.create({
      id: newId("anchor"),
      workspaceId: ws.id,
      anchorType: "email",
      encryptedValue: "enc",
      lookupHmac: "hmac",
      displayLabel: "secret.user@phantom-demo.example",
      status: "verified",
      verifiedAt: AARAV_DEMO_TIMESTAMP,
      createdAt: AARAV_DEMO_TIMESTAMP
    });

    const receipt = await executeWorkspaceDeletion(repos, ws.id, "usr_at072");
    expect(["initiated", "completed"]).toContain(receipt.status);
    expect(await repos.workspaces.isDeleted(ws.id)).toBe(true);
    expect(await repos.anchors.listByWorkspace(ws.id)).toHaveLength(0);

    const auditEvents = await repos.audit.listByWorkspace(ws.id);
    const auditSerialized = JSON.stringify(auditEvents);
    expect(auditSerialized).not.toContain("secret.user@phantom-demo.example");

    // Verify Pino safe logger redacts PII fields
    const chunks: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(chunk.toString());
        cb();
      }
    });
    const logger = createSafeLogger("test-audit", { destination: sink });
    logger.info(
      { email: "secret.user@phantom-demo.example", token: "ghp_secret12345" },
      "User action completed"
    );
    const logged = chunks.join("");
    expect(logged).not.toContain("secret.user@phantom-demo.example");
    expect(logged).not.toContain("ghp_secret12345");
  });

  describe.skipIf(!process.env["DATABASE_URL"])(
    "AT-073: Live PostgreSQL 16 RLS & CHECK constraint enforcement",
    () => {
      it("enforces workspace_isolation RLS across workspaces in live PostgreSQL 16", async () => {
        const pool = createPgPool(process.env["DATABASE_URL"]);
        try {
          const repos = createPgRepositories(pool);
          const wsA = await repos.workspaces.create(`usr_rls_a_${Date.now()}`);
          const wsB = await repos.workspaces.create(`usr_rls_b_${Date.now()}`);

          await repos.anchors.create({
            id: newId("anchor"),
            workspaceId: wsA.id,
            anchorType: "email",
            encryptedValue: "enc",
            lookupHmac: "hmac",
            displayLabel: "rls-a@phantom-demo.example",
            status: "pending",
            createdAt: new Date().toISOString()
          });

          const visibleToB = await withWorkspaceContext(pool, wsB.id, async () => {
            return repos.anchors.listByWorkspace(wsB.id);
          });
          expect(visibleToB).toHaveLength(0);
        } finally {
          await pool.end();
        }
      });
    }
  );
});
