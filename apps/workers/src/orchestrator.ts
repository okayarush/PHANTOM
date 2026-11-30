import {
  assertConnectorAllowed,
  getConnectorRegistryEntry
} from "@phantom/connectors";
import {
  assertScanTransition,
  newId,
  SafeApiError,
  type AnchorRecord,
  type Connector,
  type ConnectorContext,
  type ConnectorRunRecord,
  type ConsentRecord as DomainConsentRecord,
  type EvidenceItemRecord,
  type JobQueue,
  type RepositoryBundle,
  type SanitisedConnectorResult,
  type ScanConnectorJob,
  type ScanMode,
  type ScanRunRecord,
  type VerifiedAnchor
} from "@phantom/domain";
import {
  buildSafeExcerpt,
  redactInMemory,
  sanitiseUri
} from "@phantom/evidence";
import { assertConsentAllowsScan } from "@phantom/privacy";
import { runConnectorWorker } from "./connector-worker.js";

export interface RequestScanInput {
  workspaceId: string;
  actorId: string;
  requestId: string;
  mode: ScanMode;
  anchorIds: string[];
  connectorIds: string[];
  idempotencyKey: string;
}

export interface ScanOrchestratorDeps {
  repos: Pick<
    RepositoryBundle,
    "scans" | "anchors" | "consents" | "evidence" | "audit"
  >;
  queue: JobQueue;
  connectors: ReadonlyMap<string, Connector>;
  decryptAnchorValue: (encryptedValue: string, anchor?: AnchorRecord) => Promise<string> | string;
  retentionDays?: number;
  scanDeadlineMs?: number;
}

export class ScanOrchestrator {
  private readonly deps: ScanOrchestratorDeps;
  private readonly retentionDays: number;
  private readonly scanDeadlineMs: number;

  constructor(deps: ScanOrchestratorDeps) {
    this.deps = deps;
    this.retentionDays = deps.retentionDays ?? 90;
    this.scanDeadlineMs = deps.scanDeadlineMs ?? 60_000;
  }

  public async requestScan(input: RequestScanInput): Promise<ScanRunRecord> {
    const existing = await this.deps.repos.scans.findByIdempotencyKey(
      input.workspaceId,
      input.idempotencyKey
    );
    if (existing) {
      // Repair the crash window between persisting a scan and enqueueing its jobs.
      // The deterministic queue idempotency key makes this safe on every API retry.
      if (["created", "queued", "running"].includes(existing.status)) {
        const activeConsent = await this.deps.repos.consents.findLatestActive(input.workspaceId);
        if (activeConsent?.id === existing.consentRecordId) {
          if (existing.status === "created") {
            assertScanTransition("created", "queued");
            await this.deps.repos.scans.updateScanStatus(input.workspaceId, existing.id, "queued");
          }
          const runs = await this.deps.repos.scans.listConnectorRuns(input.workspaceId, existing.id);
          const runsByConnector = new Map(runs.map((run) => [run.connectorId, run]));
          for (const connectorId of existing.connectorIds) {
            let run = runsByConnector.get(connectorId);
            if (!run) {
              run = await this.deps.repos.scans.upsertConnectorRun({
                id: newId("connectorRun"),
                scanRunId: existing.id,
                workspaceId: input.workspaceId,
                connectorId,
                status: "queued",
                resultCount: 0
              });
            }
            if (run.status !== "queued") continue;
            await this.deps.queue.enqueue({
              jobId: `${existing.id}:${run.connectorId}`,
              scanRunId: existing.id,
              workspaceId: input.workspaceId,
              connectorId: run.connectorId,
              consentVersion: activeConsent.scopeVersion,
              mode: existing.mode,
              anchorIds: existing.anchorIds,
              attempt: 1,
              idempotencyKey: `${existing.id}:${run.connectorId}:1`,
              enqueuedAt: existing.requestedAt
            });
          }
        }
      }
      return existing;
    }

    const uniqueConnectorIds = Array.from(new Set(input.connectorIds));
    const uniqueAnchorIds = Array.from(new Set(input.anchorIds));

    if (uniqueConnectorIds.length === 0 || uniqueAnchorIds.length === 0) {
      throw new SafeApiError(
        "VALIDATION_ERROR",
        400,
        "Both anchorIds and connectorIds must be non-empty."
      );
    }

    // 1. Validate compile-time allowlist & enabled status (N3, N11, §12.3)
    for (const connectorId of uniqueConnectorIds) {
      assertConnectorAllowed(connectorId);
      if (!this.deps.connectors.has(connectorId)) {
        throw new SafeApiError(
          "CONNECTOR_NOT_ALLOWLISTED",
          403,
          `Connector '${connectorId}' has no registered runtime adapter.`
        );
      }
    }

    // 2. Validate active consent covers requested anchors & connectors (N9, §13.6)
    const activeConsent = await this.deps.repos.consents.findLatestActive(
      input.workspaceId
    );
    assertConsentAllowsScan(
      activeConsent ? toPrivacyConsent(activeConsent) : null,
      uniqueAnchorIds,
      uniqueConnectorIds
    );

    // 3. Validate all requested anchors exist and are verified (N8)
    const anchorRecords: AnchorRecord[] = [];
    for (const anchorId of uniqueAnchorIds) {
      const anchor = await this.deps.repos.anchors.findById(
        input.workspaceId,
        anchorId
      );
      if (!anchor) {
        throw new SafeApiError("NOT_FOUND", 404, "Requested anchor not found.");
      }
      if (anchor.status !== "verified") {
        throw new SafeApiError(
          "ANCHOR_NOT_VERIFIED",
          403,
          "All scan anchors must be verified before scanning."
        );
      }
      anchorRecords.push(anchor);
    }

    // 4. Ensure each connector supports at least one requested anchor type
    const anchorTypes = new Set(anchorRecords.map((a) => a.anchorType));
    for (const connectorId of uniqueConnectorIds) {
      const entry = getConnectorRegistryEntry(connectorId)!;
      const supportsAny = entry.supportedAnchorTypes.some((t) =>
        anchorTypes.has(t)
      );
      if (!supportsAny) {
        throw new SafeApiError(
          "UNSUPPORTED_ANCHOR",
          400,
          `Connector '${connectorId}' does not support any of the selected anchor types.`
        );
      }
    }

    const now = new Date().toISOString();
    const scanId = newId("scanRun");

    // 5. Persist ScanRunRecord in 'created', then transition to 'queued'
    await this.deps.repos.scans.createScan({
      id: scanId,
      workspaceId: input.workspaceId,
      consentRecordId: activeConsent!.id,
      mode: input.mode,
      status: "created",
      idempotencyKey: input.idempotencyKey,
      anchorIds: uniqueAnchorIds,
      connectorIds: uniqueConnectorIds,
      requestedAt: now
    });

    assertScanTransition("created", "queued");
    const queuedScan = await this.deps.repos.scans.updateScanStatus(
      input.workspaceId,
      scanId,
      "queued"
    );

    // 6. Create ConnectorRunRecords and enqueue idempotent jobs
    for (const connectorId of uniqueConnectorIds) {
      await this.deps.repos.scans.upsertConnectorRun({
        id: newId("connectorRun"),
        scanRunId: scanId,
        workspaceId: input.workspaceId,
        connectorId,
        status: "queued",
        resultCount: 0
      });

      const job: ScanConnectorJob = {
        jobId: newId("request"),
        scanRunId: scanId,
        workspaceId: input.workspaceId,
        connectorId,
        consentVersion: activeConsent!.scopeVersion,
        mode: input.mode,
        anchorIds: uniqueAnchorIds,
        attempt: 1,
        idempotencyKey: `${scanId}:${connectorId}:1`,
        enqueuedAt: now
      };
      await this.deps.queue.enqueue(job);
    }

    await this.deps.repos.audit.append({
      id: newId("auditEvent"),
      workspaceId: input.workspaceId,
      actorId: input.actorId,
      action: "scan_requested",
      objectType: "scan_run",
      objectId: scanId,
      safeMetadata: {
        requestId: input.requestId,
        mode: input.mode,
        connectorCount: uniqueConnectorIds.length,
        anchorCount: uniqueAnchorIds.length
      },
      createdAt: now
    });

    return queuedScan;
  }

  public async processJob(
    job: ScanConnectorJob,
    options: { acknowledge?: boolean } = {}
  ): Promise<SanitisedConnectorResult> {
    const acknowledge = options.acknowledge ?? true;
    const scan = await this.deps.repos.scans.findById(
      job.workspaceId,
      job.scanRunId
    );
    if (!scan) {
      if (acknowledge) await this.deps.queue.ack?.(job.jobId);
      return {
        status: "failed",
        observations: [],
        rejectedCount: 0,
        resultCount: 0,
        safeErrorCode: "INTERNAL_ERROR"
      };
    }

    const runs = await this.deps.repos.scans.listConnectorRuns(
      job.workspaceId,
      job.scanRunId
    );
    const existingRun = runs.find((r) => r.connectorId === job.connectorId);

    // Idempotent skip if scan was cancelled or this connector run already reached a terminal state
    if (scan.status === "cancelled") {
      if (existingRun && (existingRun.status === "queued" || existingRun.status === "running")) {
        await this.deps.repos.scans.upsertConnectorRun({
          ...existingRun,
          status: "blocked",
          safeErrorCode: "POLICY_BLOCKED",
          completedAt: new Date().toISOString()
        });
      }
      if (acknowledge) await this.deps.queue.ack?.(job.jobId);
      return {
        status: "blocked",
        observations: [],
        rejectedCount: 0,
        resultCount: 0,
        safeErrorCode: "POLICY_BLOCKED"
      };
    }

    if (
      existingRun &&
      existingRun.status !== "queued" &&
      existingRun.status !== "running"
    ) {
      if (acknowledge) await this.deps.queue.ack?.(job.jobId);
      return {
        status: existingRun.status,
        observations: [],
        rejectedCount: 0,
        resultCount: existingRun.resultCount,
        safeErrorCode: existingRun.safeErrorCode
      };
    }

    const startedAt = new Date().toISOString();

    if (scan.status === "queued") {
      assertScanTransition("queued", "running");
      await this.deps.repos.scans.updateScanStatus(
        job.workspaceId,
        job.scanRunId,
        "running",
        { startedAt }
      );
    }

    const connectorEntry = getConnectorRegistryEntry(job.connectorId);
    const connector = this.deps.connectors.get(job.connectorId);
    if (!connectorEntry || !connectorEntry.enabled || !connector) {
      const completedAt = new Date().toISOString();
      await this.deps.repos.scans.upsertConnectorRun({
        id: existingRun?.id ?? newId("connectorRun"),
        scanRunId: job.scanRunId,
        workspaceId: job.workspaceId,
        connectorId: job.connectorId,
        status: "blocked",
        resultCount: 0,
        safeErrorCode: "POLICY_BLOCKED",
        startedAt,
        completedAt
      });
      await this.recomputeScanStatus(job.workspaceId, job.scanRunId);
      if (acknowledge) await this.deps.queue.ack?.(job.jobId);
      return {
        status: "blocked",
        observations: [],
        rejectedCount: 0,
        resultCount: 0,
        safeErrorCode: "POLICY_BLOCKED"
      };
    }

    const runningRun: ConnectorRunRecord = {
      id: existingRun?.id ?? newId("connectorRun"),
      scanRunId: job.scanRunId,
      workspaceId: job.workspaceId,
      connectorId: job.connectorId,
      status: "running",
      resultCount: 0,
      startedAt
    };
    await this.deps.repos.scans.upsertConnectorRun(runningRun);

    // Decrypt verified anchors only for the duration of the connector call (§12.2, §13.4)
    const verifiedAnchors: VerifiedAnchor[] = [];
    for (const anchorId of job.anchorIds) {
      const record = await this.deps.repos.anchors.findById(
        job.workspaceId,
        anchorId
      );
      if (record && record.status === "verified") {
        const plainValue = await this.deps.decryptAnchorValue(
          record.encryptedValue,
          record
        );
        verifiedAnchors.push({
          id: record.id,
          type: record.anchorType,
          value: plainValue,
          verifiedAt: record.verifiedAt ?? record.createdAt
        });
      }
    }

    const context: ConnectorContext = {
      scanRunId: job.scanRunId,
      workspaceId: job.workspaceId,
      consentVersion: job.consentVersion,
      anchors: verifiedAnchors,
      mode: job.mode,
      deadlineAt: new Date(Date.now() + this.scanDeadlineMs).toISOString(),
      requestId: job.jobId
    };

    const sanitisedResult = await runConnectorWorker(connector, context);

    // Persist sanitised observations as EvidenceItemRecords (post-redaction only)
    const now = new Date();
    const retentionExpiresAt = new Date(
      now.getTime() + this.retentionDays * 24 * 60 * 60 * 1000
    ).toISOString();

    for (const obs of sanitisedResult.observations) {
      const safeStructuredMetadata: Record<string, string | number | boolean | null> = {};
      for (const [k, v] of Object.entries(obs.metadata ?? {})) {
        if (typeof v === "string") {
          const red = redactInMemory(v);
          if (!red.rejected) {
            safeStructuredMetadata[k] = buildSafeExcerpt(red.redactedText, 200);
          }
        } else if (typeof v === "number" || typeof v === "boolean" || v === null) {
          safeStructuredMetadata[k] = v;
        }
      }

      const evidence: EvidenceItemRecord = {
        id: newId("evidence"),
        workspaceId: job.workspaceId,
        connectorRunId: runningRun.id,
        connectorId: obs.connectorId,
        sourceClass: obs.sourceClass,
        canonicalSourceUri: obs.canonicalSourceUri,
        contentHash: obs.contentHash,
        retrievedAt: obs.retrievedAt,
        observedAt: obs.observedAt,
        temporalPrecision: obs.temporalPrecision,
        provenanceClass: obs.provenanceClass,
        safeExcerpt: obs.safeExcerpt,
        redactionStatus: obs.redactionStatus,
        status: "accepted",
        structuredMetadata: safeStructuredMetadata,
        retentionExpiresAt,
        createdAt: now.toISOString()
      };
      await this.deps.repos.evidence.createEvidence(evidence);
    }

    await this.deps.repos.scans.upsertConnectorRun({
      ...runningRun,
      status: sanitisedResult.status,
      resultCount: sanitisedResult.resultCount,
      safeErrorCode: sanitisedResult.safeErrorCode,
      completedAt: new Date().toISOString()
    });

    await this.recomputeScanStatus(job.workspaceId, job.scanRunId);
    if (acknowledge) await this.deps.queue.ack?.(job.jobId);

    return sanitisedResult;
  }

  public async recordJobFailure(job: ScanConnectorJob, safeErrorCode: string): Promise<void> {
    const scan = await this.deps.repos.scans.findById(job.workspaceId, job.scanRunId);
    if (scan?.status === "created") {
      assertScanTransition("created", "queued");
      await this.deps.repos.scans.updateScanStatus(job.workspaceId, job.scanRunId, "queued");
      assertScanTransition("queued", "running");
      await this.deps.repos.scans.updateScanStatus(job.workspaceId, job.scanRunId, "running", {
        startedAt: new Date().toISOString()
      });
    } else if (scan?.status === "queued") {
      assertScanTransition("queued", "running");
      await this.deps.repos.scans.updateScanStatus(job.workspaceId, job.scanRunId, "running", {
        startedAt: new Date().toISOString()
      });
    }
    const runs = await this.deps.repos.scans.listConnectorRuns(job.workspaceId, job.scanRunId);
    const existing = runs.find((run) => run.connectorId === job.connectorId);
    await this.deps.repos.scans.upsertConnectorRun({
      id: existing?.id ?? newId("connectorRun"),
      scanRunId: job.scanRunId,
      workspaceId: job.workspaceId,
      connectorId: job.connectorId,
      status: "failed",
      resultCount: existing?.resultCount ?? 0,
      safeErrorCode: /^[A-Z0-9_]{1,64}$/.test(safeErrorCode) ? "INTERNAL_ERROR" : "INTERNAL_ERROR",
      startedAt: existing?.startedAt ?? new Date().toISOString(),
      completedAt: new Date().toISOString()
    });
    await this.recomputeScanStatus(job.workspaceId, job.scanRunId);
  }

  public async cancelScan(
    workspaceId: string,
    scanRunId: string
  ): Promise<ScanRunRecord> {
    const scan = await this.deps.repos.scans.findById(workspaceId, scanRunId);
    if (!scan) {
      throw new SafeApiError("NOT_FOUND", 404, "Scan run not found.");
    }
    assertScanTransition(scan.status, "cancelled");
    return this.deps.repos.scans.updateScanStatus(
      workspaceId,
      scanRunId,
      "cancelled",
      { completedAt: new Date().toISOString() }
    );
  }

  private async recomputeScanStatus(
    workspaceId: string,
    scanRunId: string
  ): Promise<void> {
    const scan = await this.deps.repos.scans.findById(workspaceId, scanRunId);
    if (!scan || scan.status !== "running") {
      return;
    }

    const runs = await this.deps.repos.scans.listConnectorRuns(
      workspaceId,
      scanRunId
    );
    if (runs.length === 0) return;

    const stillActive = runs.some(
      (r) => r.status === "queued" || r.status === "running"
    );
    if (stillActive) return;

    const allSuccess = runs.every(
      (r) => r.status === "complete" || r.status === "no_observation"
    );
    const allFailedOrBlocked = runs.every(
      (r) => r.status === "failed" || r.status === "blocked"
    );

    const nextStatus = allSuccess
      ? "succeeded"
      : allFailedOrBlocked
        ? "failed"
        : "partial";

    assertScanTransition("running", nextStatus);
    await this.deps.repos.scans.updateScanStatus(
      workspaceId,
      scanRunId,
      nextStatus,
      { completedAt: new Date().toISOString() }
    );
  }
}

function toPrivacyConsent(record: DomainConsentRecord) {
  return {
    consentId: record.id,
    workspaceId: record.workspaceId,
    policyVersion: record.policyVersion,
    status: record.withdrawnAt ? ("withdrawn" as const) : ("active" as const),
    allowedAnchorIds: record.scopeJson.allowedAnchorIds,
    allowedConnectorIds: record.scopeJson.allowedConnectorIds,
    grantedAt: record.acceptedAt,
    withdrawnAt: record.withdrawnAt
  };
}
