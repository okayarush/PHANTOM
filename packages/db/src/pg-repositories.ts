import { and, desc, eq, inArray, isNull, lte, or, gt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type pg from "pg";
import {
  DEFAULT_DOSSIER_BASELINE_PROFILE,
  SafeApiError,
  newId,
  type AccountDeclarationRecord,
  type AccountRepository,
  type AdvisoryIntelligenceRecord,
  type AdvisoryRepository,
  type AnchorRecord,
  type AnchorRepository,
  type AnchorVerificationRecord,
  type AssessmentRepository,
  type AuditEventRecord,
  type AuditRepository,
  type ClaimRecord,
  type ConnectorRunRecord,
  type ConsentRecord,
  type ConsentRepository,
  type DefenceActionRecord,
  type DefenceRepository,
  type DeletionReceipt,
  type DossierBaselineProfile,
  type EntityHypothesisRecord,
  type EvidenceItemRecord,
  type EvidenceRepository,
  type ExposureLifecycleRecord,
  type FindingRecord,
  type FindingRepository,
  type GraphEdgeRecord,
  type GraphRepository,
  type InterventionOutcomeRecord,
  type InterventionRepository,
  type LifecycleRepository,
  type PersistedIntelligenceAssessmentRecord,
  type PostureEventRecord,
  type PostureSnapshotRecord,
  type PostureSnapshotRepository,
  type RecommendationRecord,
  type RepositoryBundle,
  type ScanRepository,
  type ScanRunRecord,
  type ScenarioAssessmentRecord,
  type ScenarioRepository,
  type ScenarioSignalRecord,
  type SessionRecord,
  type SessionRepository,
  type WorkspaceRecord,
  type WorkspaceRepository
} from "@phantom/domain";
import { withWorkspaceContext, type PhantomDatabase } from "./client.js";
import * as schema from "./schema.js";

function toUndefined<T>(value: T | null | undefined): T | undefined {
  return value === null || value === undefined ? undefined : value;
}

async function assertPgEvidenceExists(
  db: PhantomDatabase,
  workspaceId: string,
  evidenceIds: string[]
): Promise<void> {
  if (evidenceIds.length === 0) return;
  const uniqueIds = Array.from(new Set(evidenceIds));
  const rows = await db
    .select({ id: schema.evidenceItems.id })
    .from(schema.evidenceItems)
    .where(
      and(
        eq(schema.evidenceItems.workspaceId, workspaceId),
        inArray(schema.evidenceItems.id, uniqueIds)
      )
    );
  if (rows.length !== uniqueIds.length) {
    throw new SafeApiError(
      "LINEAGE_INVARIANT_VIOLATION",
      400,
      "One or more referenced evidence items do not exist in workspace."
    );
  }
}

export function createPgRepositories(pool: pg.Pool): RepositoryBundle {
  const rootDb = drizzle(pool, { schema });

  const workspaces: WorkspaceRepository = {
    async create(ownerUserId: string): Promise<WorkspaceRecord> {
      const id = newId("workspace");
      const [row] = await rootDb
        .insert(schema.workspaces)
        .values({
          id,
          ownerUserId,
          status: "active"
        })
        .returning();
      if (!row) {
        throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create workspace.");
      }
      return {
        id: row.id,
        ownerUserId: row.ownerUserId,
        status: row.status,
        createdAt: row.createdAt
      };
    },
    async findById(workspaceId: string): Promise<WorkspaceRecord | null> {
      const [row] = await rootDb
        .select()
        .from(schema.workspaces)
        .where(eq(schema.workspaces.id, workspaceId))
        .limit(1);
      return row ?? null;
    },
    async findByOwnerUserId(ownerUserId: string): Promise<WorkspaceRecord | null> {
      const [row] = await rootDb
        .select()
        .from(schema.workspaces)
        .where(eq(schema.workspaces.ownerUserId, ownerUserId))
        .limit(1);
      return row ?? null;
    },
    async markDeleting(workspaceId: string, requestId: string): Promise<DeletionReceipt> {
      const requestedAt = new Date().toISOString();
      const backupExpiryNote = "Encrypted backups expire within 30 days.";
      await withWorkspaceContext(pool, workspaceId, async (db) => {
        await db
          .update(schema.workspaces)
          .set({ status: "deleting" })
          .where(eq(schema.workspaces.id, workspaceId));

        await db.insert(schema.workspaceDeletionLedger).values({
          id: newId("deletion"),
          workspaceId,
          requestId,
          status: "initiated",
          requestedAt,
          backupExpiryNote
        });
      });

      return {
        workspaceId,
        requestId,
        status: "initiated",
        requestedAt,
        backupExpiryNote
      };
    },
    async isDeleted(workspaceId: string): Promise<boolean> {
      const [row] = await rootDb
        .select({ status: schema.workspaces.status })
        .from(schema.workspaces)
        .where(eq(schema.workspaces.id, workspaceId))
        .limit(1);
      if (!row) return false;
      return row.status === "deleted" || row.status === "deleting";
    }
  };

  const sessions: SessionRepository = {
    async create(session: SessionRecord): Promise<SessionRecord> {
      return withWorkspaceContext(pool, session.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.sessions)
          .values({
            id: session.id,
            workspaceId: session.workspaceId,
            userId: session.userId,
            tokenHash: session.tokenHash,
            createdAt: session.createdAt,
            lastReauthAt: session.lastReauthAt,
            expiresAt: session.expiresAt,
            revokedAt: session.revokedAt ?? null
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create session.");
        }
        return {
          ...row,
          revokedAt: toUndefined(row.revokedAt)
        };
      });
    },
    async findByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
      const result = await pool.query<{
        id: string;
        workspace_id: string;
        user_id: string;
        token_hash: string;
        created_at: Date | string;
        last_reauth_at: Date | string;
        expires_at: Date | string;
        revoked_at: Date | string | null;
      }>(
        `SELECT id, workspace_id, user_id, token_hash, created_at, last_reauth_at, expires_at, revoked_at
         FROM phantom_find_session_by_token_hash($1)`,
        [tokenHash]
      );
      const row = result.rows[0];
      if (!row) return null;
      const toIso = (value: Date | string): string =>
        value instanceof Date ? value.toISOString() : String(value);
      return {
        id: row.id,
        workspaceId: row.workspace_id,
        userId: row.user_id,
        tokenHash: row.token_hash,
        createdAt: toIso(row.created_at),
        lastReauthAt: toIso(row.last_reauth_at),
        expiresAt: toIso(row.expires_at),
        revokedAt:
          row.revoked_at === null || row.revoked_at === undefined
            ? undefined
            : toIso(row.revoked_at)
      };
    },
    async updateLastReauth(sessionId: string, reauthAt: string): Promise<void> {
      await pool.query("SELECT phantom_update_session_reauth($1, $2)", [sessionId, reauthAt]);
    },
    async revoke(sessionId: string): Promise<void> {
      await pool.query("SELECT phantom_revoke_session($1, $2)", [
        sessionId,
        new Date().toISOString()
      ]);
    },
    async revokeAllForWorkspace(workspaceId: string): Promise<void> {
      await withWorkspaceContext(pool, workspaceId, async (db) => {
        await db
          .update(schema.sessions)
          .set({ revokedAt: new Date().toISOString() })
          .where(
            and(
              eq(schema.sessions.workspaceId, workspaceId),
              isNull(schema.sessions.revokedAt)
            )
          );
      });
    }
  };

  const consents: ConsentRepository = {
    async create(record: ConsentRecord): Promise<ConsentRecord> {
      return withWorkspaceContext(pool, record.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.consentRecords)
          .values({
            id: record.id,
            workspaceId: record.workspaceId,
            scopeVersion: record.scopeVersion,
            policyVersion: record.policyVersion,
            scopeJson: record.scopeJson,
            acceptedAt: record.acceptedAt,
            withdrawnAt: record.withdrawnAt ?? null
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create consent record.");
        }
        return {
          id: row.id,
          workspaceId: row.workspaceId,
          scopeVersion: row.scopeVersion,
          policyVersion: row.policyVersion,
          scopeJson: row.scopeJson,
          acceptedAt: row.acceptedAt,
          withdrawnAt: toUndefined(row.withdrawnAt)
        };
      });
    },
    async findLatestActive(workspaceId: string): Promise<ConsentRecord | null> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.consentRecords)
          .where(
            and(
              eq(schema.consentRecords.workspaceId, workspaceId),
              isNull(schema.consentRecords.withdrawnAt)
            )
          )
          .orderBy(desc(schema.consentRecords.acceptedAt))
          .limit(1);
        if (!row) return null;
        return {
          id: row.id,
          workspaceId: row.workspaceId,
          scopeVersion: row.scopeVersion,
          policyVersion: row.policyVersion,
          scopeJson: row.scopeJson,
          acceptedAt: row.acceptedAt,
          withdrawnAt: toUndefined(row.withdrawnAt)
        };
      });
    },
    async withdrawAll(workspaceId: string, withdrawnAt: string): Promise<void> {
      await withWorkspaceContext(pool, workspaceId, async (db) => {
        await db
          .update(schema.consentRecords)
          .set({ withdrawnAt })
          .where(
            and(
              eq(schema.consentRecords.workspaceId, workspaceId),
              isNull(schema.consentRecords.withdrawnAt)
            )
          );
      });
    }
  };

  const anchors: AnchorRepository = {
    async create(anchor: AnchorRecord): Promise<AnchorRecord> {
      return withWorkspaceContext(pool, anchor.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.anchors)
          .values({
            id: anchor.id,
            workspaceId: anchor.workspaceId,
            anchorType: anchor.anchorType,
            encryptedValue: anchor.encryptedValue,
            lookupHmac: anchor.lookupHmac,
            displayLabel: anchor.displayLabel,
            status: anchor.status,
            verifiedAt: anchor.verifiedAt ?? null,
            createdAt: anchor.createdAt
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create anchor.");
        }
        return {
          ...row,
          verifiedAt: toUndefined(row.verifiedAt)
        };
      });
    },
    async findById(workspaceId: string, anchorId: string): Promise<AnchorRecord | null> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.anchors)
          .where(
            and(eq(schema.anchors.workspaceId, workspaceId), eq(schema.anchors.id, anchorId))
          )
          .limit(1);
        if (!row) return null;
        return { ...row, verifiedAt: toUndefined(row.verifiedAt) };
      });
    },
    async listByWorkspace(workspaceId: string): Promise<AnchorRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.anchors)
          .where(eq(schema.anchors.workspaceId, workspaceId))
          .orderBy(desc(schema.anchors.createdAt));
        return rows.map((row) => ({ ...row, verifiedAt: toUndefined(row.verifiedAt) }));
      });
    },
    async updateStatus(
      workspaceId: string,
      anchorId: string,
      status: AnchorRecord["status"],
      verifiedAt?: string
    ): Promise<AnchorRecord> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .update(schema.anchors)
          .set({
            status,
            ...(verifiedAt !== undefined ? { verifiedAt } : {})
          })
          .where(
            and(eq(schema.anchors.workspaceId, workspaceId), eq(schema.anchors.id, anchorId))
          )
          .returning();
        if (!row) {
          throw new SafeApiError("NOT_FOUND", 404, "Anchor not found.");
        }
        return { ...row, verifiedAt: toUndefined(row.verifiedAt) };
      });
    },
    async delete(workspaceId: string, anchorId: string): Promise<void> {
      await withWorkspaceContext(pool, workspaceId, async (db) => {
        await db
          .delete(schema.anchors)
          .where(
            and(eq(schema.anchors.workspaceId, workspaceId), eq(schema.anchors.id, anchorId))
          );
      });
    },
    async createVerification(v: AnchorVerificationRecord): Promise<AnchorVerificationRecord> {
      return withWorkspaceContext(pool, v.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.anchorVerifications)
          .values({
            id: v.id,
            anchorId: v.anchorId,
            workspaceId: v.workspaceId,
            method: v.method,
            challengeHash: v.challengeHash,
            issuedAt: v.issuedAt,
            expiresAt: v.expiresAt,
            verifiedAt: v.verifiedAt ?? null,
            consumedAt: v.consumedAt ?? null
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create verification.");
        }
        return {
          ...row,
          verifiedAt: toUndefined(row.verifiedAt),
          consumedAt: toUndefined(row.consumedAt)
        };
      });
    },
    async findLatestVerification(
      workspaceId: string,
      anchorId: string
    ): Promise<AnchorVerificationRecord | null> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.anchorVerifications)
          .where(
            and(
              eq(schema.anchorVerifications.workspaceId, workspaceId),
              eq(schema.anchorVerifications.anchorId, anchorId)
            )
          )
          .orderBy(desc(schema.anchorVerifications.issuedAt))
          .limit(1);
        if (!row) return null;
        return {
          ...row,
          verifiedAt: toUndefined(row.verifiedAt),
          consumedAt: toUndefined(row.consumedAt)
        };
      });
    },
    async markVerificationConsumed(
      workspaceId: string,
      verificationId: string,
      verifiedAt: string
    ): Promise<void> {
      await withWorkspaceContext(pool, workspaceId, async (db) => {
        await db
          .update(schema.anchorVerifications)
          .set({ verifiedAt, consumedAt: verifiedAt })
          .where(
            and(
              eq(schema.anchorVerifications.workspaceId, workspaceId),
              eq(schema.anchorVerifications.id, verificationId)
            )
          );
      });
    }
  };

  const accounts: AccountRepository = {
    async create(account: AccountDeclarationRecord): Promise<AccountDeclarationRecord> {
      return withWorkspaceContext(pool, account.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.accountDeclarations)
          .values({
            id: account.id,
            workspaceId: account.workspaceId,
            providerClass: account.providerClass,
            label: account.label,
            criticalityClass: account.criticalityClass,
            dependsOnAnchorId: account.dependsOnAnchorId ?? null,
            dependencyTypes: account.dependencyTypes,
            declaredAt: account.declaredAt
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create account declaration.");
        }
        return {
          ...row,
          dependsOnAnchorId: toUndefined(row.dependsOnAnchorId)
        };
      });
    },
    async listByWorkspace(workspaceId: string): Promise<AccountDeclarationRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.accountDeclarations)
          .where(eq(schema.accountDeclarations.workspaceId, workspaceId))
          .orderBy(desc(schema.accountDeclarations.createdAt));
        return rows.map((row) => ({
          ...row,
          dependsOnAnchorId: toUndefined(row.dependsOnAnchorId)
        }));
      });
    },
    async delete(workspaceId: string, accountId: string): Promise<void> {
      await withWorkspaceContext(pool, workspaceId, async (db) => {
        await db
          .delete(schema.accountDeclarations)
          .where(
            and(
              eq(schema.accountDeclarations.workspaceId, workspaceId),
              eq(schema.accountDeclarations.id, accountId)
            )
          );
      });
    },
    async getDossierProfile(workspaceId: string): Promise<DossierBaselineProfile> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.dossierBaselineProfiles)
          .where(eq(schema.dossierBaselineProfiles.workspaceId, workspaceId))
          .limit(1);
        return row?.profileJson ?? { ...DEFAULT_DOSSIER_BASELINE_PROFILE };
      });
    },
    async upsertDossierProfile(
      workspaceId: string,
      profile: DossierBaselineProfile
    ): Promise<DossierBaselineProfile> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.dossierBaselineProfiles)
          .values({
            workspaceId,
            profileJson: profile,
            updatedAt: new Date().toISOString()
          })
          .onConflictDoUpdate({
            target: schema.dossierBaselineProfiles.workspaceId,
            set: {
              profileJson: profile,
              updatedAt: new Date().toISOString()
            }
          })
          .returning();
        return row?.profileJson ?? { ...profile };
      });
    }
  };

  const scans: ScanRepository = {
    async createScan(scan: ScanRunRecord): Promise<ScanRunRecord> {
      return withWorkspaceContext(pool, scan.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.scanRuns)
          .values({
            id: scan.id,
            workspaceId: scan.workspaceId,
            consentRecordId: scan.consentRecordId,
            mode: scan.mode,
            status: scan.status,
            idempotencyKey: scan.idempotencyKey,
            anchorIds: scan.anchorIds,
            connectorIds: scan.connectorIds,
            requestedAt: scan.requestedAt,
            startedAt: scan.startedAt ?? null,
            completedAt: scan.completedAt ?? null
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create scan run.");
        }
        return {
          ...row,
          startedAt: toUndefined(row.startedAt),
          completedAt: toUndefined(row.completedAt)
        };
      });
    },
    async findById(workspaceId: string, scanId: string): Promise<ScanRunRecord | null> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.scanRuns)
          .where(
            and(eq(schema.scanRuns.workspaceId, workspaceId), eq(schema.scanRuns.id, scanId))
          )
          .limit(1);
        if (!row) return null;
        return {
          ...row,
          startedAt: toUndefined(row.startedAt),
          completedAt: toUndefined(row.completedAt)
        };
      });
    },
    async findByIdempotencyKey(
      workspaceId: string,
      idempotencyKey: string
    ): Promise<ScanRunRecord | null> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.scanRuns)
          .where(
            and(
              eq(schema.scanRuns.workspaceId, workspaceId),
              eq(schema.scanRuns.idempotencyKey, idempotencyKey)
            )
          )
          .limit(1);
        if (!row) return null;
        return {
          ...row,
          startedAt: toUndefined(row.startedAt),
          completedAt: toUndefined(row.completedAt)
        };
      });
    },
    async listByWorkspace(workspaceId: string): Promise<ScanRunRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.scanRuns)
          .where(eq(schema.scanRuns.workspaceId, workspaceId))
          .orderBy(desc(schema.scanRuns.requestedAt));
        return rows.map((row) => ({
          ...row,
          startedAt: toUndefined(row.startedAt),
          completedAt: toUndefined(row.completedAt)
        }));
      });
    },
    async updateScanStatus(
      workspaceId: string,
      scanId: string,
      status: ScanRunRecord["status"],
      timestamps?: { startedAt?: string; completedAt?: string }
    ): Promise<ScanRunRecord> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .update(schema.scanRuns)
          .set({
            status,
            ...(timestamps?.startedAt !== undefined ? { startedAt: timestamps.startedAt } : {}),
            ...(timestamps?.completedAt !== undefined
              ? { completedAt: timestamps.completedAt }
              : {})
          })
          .where(
            and(eq(schema.scanRuns.workspaceId, workspaceId), eq(schema.scanRuns.id, scanId))
          )
          .returning();
        if (!row) {
          throw new SafeApiError("NOT_FOUND", 404, "Scan run not found.");
        }
        return {
          ...row,
          startedAt: toUndefined(row.startedAt),
          completedAt: toUndefined(row.completedAt)
        };
      });
    },
    async cancelActiveScans(workspaceId: string): Promise<number> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .update(schema.scanRuns)
          .set({ status: "cancelled", completedAt: new Date().toISOString() })
          .where(
            and(
              eq(schema.scanRuns.workspaceId, workspaceId),
              inArray(schema.scanRuns.status, ["created", "queued", "running"])
            )
          )
          .returning({ id: schema.scanRuns.id });
        return rows.length;
      });
    },
    async upsertConnectorRun(run: ConnectorRunRecord): Promise<ConnectorRunRecord> {
      return withWorkspaceContext(pool, run.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.connectorRuns)
          .values({
            id: run.id,
            scanRunId: run.scanRunId,
            workspaceId: run.workspaceId,
            connectorId: run.connectorId,
            status: run.status,
            resultCount: run.resultCount,
            safeErrorCode: run.safeErrorCode ?? null,
            startedAt: run.startedAt ?? null,
            completedAt: run.completedAt ?? null
          })
          .onConflictDoUpdate({
            target: schema.connectorRuns.id,
            set: {
              status: run.status,
              resultCount: run.resultCount,
              safeErrorCode: run.safeErrorCode ?? null,
              startedAt: run.startedAt ?? null,
              completedAt: run.completedAt ?? null
            }
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to upsert connector run.");
        }
        return {
          ...row,
          safeErrorCode: toUndefined(row.safeErrorCode),
          startedAt: toUndefined(row.startedAt),
          completedAt: toUndefined(row.completedAt)
        };
      });
    },
    async listConnectorRuns(workspaceId: string, scanId: string): Promise<ConnectorRunRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.connectorRuns)
          .where(
            and(
              eq(schema.connectorRuns.workspaceId, workspaceId),
              eq(schema.connectorRuns.scanRunId, scanId)
            )
          );
        return rows.map((row) => ({
          ...row,
          safeErrorCode: toUndefined(row.safeErrorCode),
          startedAt: toUndefined(row.startedAt),
          completedAt: toUndefined(row.completedAt)
        }));
      });
    }
  };

  const evidence: EvidenceRepository = {
    async createEvidence(item: EvidenceItemRecord): Promise<EvidenceItemRecord> {
      if (item.safeExcerpt.length > 500) {
        throw new SafeApiError(
          "VALIDATION_ERROR",
          400,
          "Evidence safeExcerpt exceeds 500 characters."
        );
      }
      return withWorkspaceContext(pool, item.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.evidenceItems)
          .values({
            id: item.id,
            workspaceId: item.workspaceId,
            connectorRunId: item.connectorRunId ?? null,
            connectorId: item.connectorId,
            sourceClass: item.sourceClass,
            canonicalSourceUri: item.canonicalSourceUri,
            contentHash: item.contentHash,
            retrievedAt: item.retrievedAt,
            observedAt: item.observedAt ?? null,
            temporalPrecision: item.temporalPrecision,
            provenanceClass: item.provenanceClass,
            safeExcerpt: item.safeExcerpt,
            redactionStatus: item.redactionStatus,
            status: item.status,
            structuredMetadata: item.structuredMetadata ?? {},
            retentionExpiresAt: item.retentionExpiresAt ?? null,
            createdAt: item.createdAt
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create evidence item.");
        }
        return {
          ...row,
          connectorRunId: toUndefined(row.connectorRunId),
          observedAt: toUndefined(row.observedAt),
          retentionExpiresAt: toUndefined(row.retentionExpiresAt)
        };
      });
    },
    async findById(workspaceId: string, evidenceId: string): Promise<EvidenceItemRecord | null> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.evidenceItems)
          .where(
            and(
              eq(schema.evidenceItems.workspaceId, workspaceId),
              eq(schema.evidenceItems.id, evidenceId)
            )
          )
          .limit(1);
        if (!row) return null;
        return {
          ...row,
          connectorRunId: toUndefined(row.connectorRunId),
          observedAt: toUndefined(row.observedAt),
          retentionExpiresAt: toUndefined(row.retentionExpiresAt)
        };
      });
    },
    async listByWorkspace(
      workspaceId: string,
      limit = 100,
      offset = 0
    ): Promise<EvidenceItemRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.evidenceItems)
          .where(eq(schema.evidenceItems.workspaceId, workspaceId))
          .orderBy(desc(schema.evidenceItems.createdAt))
          .limit(limit)
          .offset(offset);
        return rows.map((row) => ({
          ...row,
          connectorRunId: toUndefined(row.connectorRunId),
          observedAt: toUndefined(row.observedAt),
          retentionExpiresAt: toUndefined(row.retentionExpiresAt)
        }));
      });
    },
    async existsAll(workspaceId: string, evidenceIds: string[]): Promise<boolean> {
      if (evidenceIds.length === 0) return true;
      const uniqueIds = Array.from(new Set(evidenceIds));
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select({ id: schema.evidenceItems.id })
          .from(schema.evidenceItems)
          .where(
            and(
              eq(schema.evidenceItems.workspaceId, workspaceId),
              inArray(schema.evidenceItems.id, uniqueIds)
            )
          );
        return rows.length === uniqueIds.length;
      });
    }
  };

  const graph: GraphRepository = {
    async createClaim(claim: ClaimRecord): Promise<ClaimRecord> {
      if (claim.evidenceIds.length === 0) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Claim must reference at least one evidence item (N4)."
        );
      }
      return withWorkspaceContext(pool, claim.workspaceId, async (db) => {
        await assertPgEvidenceExists(db, claim.workspaceId, claim.evidenceIds);
        const [row] = await db
          .insert(schema.claims)
          .values({
            id: claim.id,
            workspaceId: claim.workspaceId,
            claimType: claim.claimType,
            normalisedValueRef: claim.normalisedValueRef,
            displayValue: claim.displayValue,
            evidenceIds: claim.evidenceIds,
            provenanceClass: claim.provenanceClass,
            basisClass: claim.basisClass,
            resolutionStatus: claim.resolutionStatus,
            metadata: claim.metadata,
            createdAt: claim.createdAt
          })
          // Claim ids are deterministic; re-emitting a claim replaces it (matches in-memory repo).
          .onConflictDoUpdate({
            target: schema.claims.id,
            set: {
              claimType: claim.claimType,
              normalisedValueRef: claim.normalisedValueRef,
              displayValue: claim.displayValue,
              evidenceIds: claim.evidenceIds,
              provenanceClass: claim.provenanceClass,
              basisClass: claim.basisClass,
              resolutionStatus: claim.resolutionStatus,
              metadata: claim.metadata
            }
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create claim.");
        }
        return row;
      });
    },
    async listClaims(workspaceId: string): Promise<ClaimRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        return db
          .select()
          .from(schema.claims)
          .where(eq(schema.claims.workspaceId, workspaceId))
          .orderBy(desc(schema.claims.createdAt));
      });
    },
    async createHypothesis(h: EntityHypothesisRecord): Promise<EntityHypothesisRecord> {
      if (h.evidenceIds.length === 0) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Entity hypothesis must reference at least one evidence item (N4)."
        );
      }
      return withWorkspaceContext(pool, h.workspaceId, async (db) => {
        await assertPgEvidenceExists(db, h.workspaceId, h.evidenceIds);
        const [row] = await db
          .insert(schema.entityHypotheses)
          .values({
            id: h.id,
            workspaceId: h.workspaceId,
            entityKind: h.entityKind,
            displayLabel: h.displayLabel,
            resolutionTier: h.resolutionTier,
            confidence: h.confidence,
            status: h.status,
            rejectionReason: h.rejectionReason ?? null,
            evidenceIds: h.evidenceIds,
            provenanceClass: h.provenanceClass,
            basisClass: h.basisClass,
            modelVersion: h.modelVersion,
            createdAt: h.createdAt
          })
          // Hypotheses are re-derived each scan with deterministic ids (`hyp_<claimId>`);
          // user rejections carry forward via fingerprints, so replace like the in-memory repo.
          .onConflictDoUpdate({
            target: schema.entityHypotheses.id,
            set: {
              entityKind: h.entityKind,
              displayLabel: h.displayLabel,
              resolutionTier: h.resolutionTier,
              confidence: h.confidence,
              status: h.status,
              rejectionReason: h.rejectionReason ?? null,
              evidenceIds: h.evidenceIds,
              provenanceClass: h.provenanceClass,
              basisClass: h.basisClass,
              modelVersion: h.modelVersion
            }
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create hypothesis.");
        }
        return { ...row, rejectionReason: toUndefined(row.rejectionReason) };
      });
    },
    async listHypotheses(workspaceId: string): Promise<EntityHypothesisRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.entityHypotheses)
          .where(eq(schema.entityHypotheses.workspaceId, workspaceId))
          .orderBy(desc(schema.entityHypotheses.createdAt));
        return rows.map((row) => ({
          ...row,
          rejectionReason: toUndefined(row.rejectionReason)
        }));
      });
    },
    async updateHypothesisStatus(
      workspaceId: string,
      hypothesisId: string,
      status: EntityHypothesisRecord["status"],
      rejectionReason?: string
    ): Promise<EntityHypothesisRecord> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .update(schema.entityHypotheses)
          .set({
            status,
            ...(rejectionReason !== undefined ? { rejectionReason } : {})
          })
          .where(
            and(
              eq(schema.entityHypotheses.workspaceId, workspaceId),
              eq(schema.entityHypotheses.id, hypothesisId)
            )
          )
          .returning();
        if (!row) {
          throw new SafeApiError("NOT_FOUND", 404, "Hypothesis not found.");
        }
        return { ...row, rejectionReason: toUndefined(row.rejectionReason) };
      });
    },
    async createEdge(edge: GraphEdgeRecord): Promise<GraphEdgeRecord> {
      if (edge.evidenceIds.length === 0) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Graph edge must reference at least one evidence item (N4)."
        );
      }
      return withWorkspaceContext(pool, edge.workspaceId, async (db) => {
        await assertPgEvidenceExists(db, edge.workspaceId, edge.evidenceIds);
        const [row] = await db
          .insert(schema.graphEdges)
          .values({
            id: edge.id,
            workspaceId: edge.workspaceId,
            fromNodeId: edge.fromNodeId,
            toNodeId: edge.toNodeId,
            edgeType: edge.edgeType,
            validFrom: edge.validFrom ?? null,
            validTo: edge.validTo ?? null,
            recordedAt: edge.recordedAt,
            supersededAt: edge.supersededAt ?? null,
            temporalPrecision: edge.temporalPrecision,
            confidence: edge.confidence,
            evidenceIds: edge.evidenceIds,
            provenanceClass: edge.provenanceClass,
            basisClass: edge.basisClass
          })
          // Edge ids are deterministic; re-emitting an edge replaces it (matches in-memory repo).
          .onConflictDoUpdate({
            target: schema.graphEdges.id,
            set: {
              fromNodeId: edge.fromNodeId,
              toNodeId: edge.toNodeId,
              edgeType: edge.edgeType,
              validFrom: edge.validFrom ?? null,
              validTo: edge.validTo ?? null,
              recordedAt: edge.recordedAt,
              supersededAt: edge.supersededAt ?? null,
              temporalPrecision: edge.temporalPrecision,
              confidence: edge.confidence,
              evidenceIds: edge.evidenceIds,
              provenanceClass: edge.provenanceClass,
              basisClass: edge.basisClass
            }
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create graph edge.");
        }
        return {
          ...row,
          validFrom: toUndefined(row.validFrom),
          validTo: toUndefined(row.validTo),
          supersededAt: toUndefined(row.supersededAt)
        };
      });
    },
    async listEdges(workspaceId: string, asOf?: string): Promise<GraphEdgeRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const conditions = [eq(schema.graphEdges.workspaceId, workspaceId)];
        if (asOf) {
          conditions.push(
            or(isNull(schema.graphEdges.validFrom), lte(schema.graphEdges.validFrom, asOf)) ??
              sql`true`
          );
          conditions.push(
            or(isNull(schema.graphEdges.validTo), gt(schema.graphEdges.validTo, asOf)) ??
              sql`true`
          );
          conditions.push(
            or(
              isNull(schema.graphEdges.supersededAt),
              gt(schema.graphEdges.supersededAt, asOf)
            ) ?? sql`true`
          );
        }
        const rows = await db
          .select()
          .from(schema.graphEdges)
          .where(and(...conditions))
          .orderBy(desc(schema.graphEdges.recordedAt));
        return rows.map((row) => ({
          ...row,
          validFrom: toUndefined(row.validFrom),
          validTo: toUndefined(row.validTo),
          supersededAt: toUndefined(row.supersededAt)
        }));
      });
    }
  };

  const findings: FindingRepository = {
    async createFinding(finding: FindingRecord): Promise<FindingRecord> {
      const hasEvidence = finding.evidenceIds.length > 0;
      const hasModelLineage =
        (finding.basisClass === "MODELLED" || finding.basisClass === "ASSUMED") &&
        finding.assumptionIds.length > 0 &&
        Object.keys(finding.modelVersions).length > 0;

      if (!hasEvidence && !hasModelLineage) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Finding requires evidenceIds or modelled assumptionIds + modelVersions (N4)."
        );
      }

      return withWorkspaceContext(pool, finding.workspaceId, async (db) => {
        if (hasEvidence) {
          await assertPgEvidenceExists(db, finding.workspaceId, finding.evidenceIds);
        }
        const [row] = await db
          .insert(schema.findings)
          .values({
            id: finding.id,
            workspaceId: finding.workspaceId,
            findingType: finding.findingType,
            accountId: finding.accountId ?? null,
            title: finding.title,
            summary: finding.summary,
            severity: finding.severity,
            confidence: finding.confidence,
            freshness: finding.freshness,
            resilienceClass: finding.resilienceClass ?? null,
            breakTier: finding.breakTier ?? null,
            lastWall: finding.lastWall ?? null,
            oracleSensitive: finding.oracleSensitive ?? null,
            evidenceIds: finding.evidenceIds,
            provenanceClass: finding.provenanceClass,
            basisClass: finding.basisClass,
            assumptionIds: finding.assumptionIds,
            modelVersions: finding.modelVersions,
            createdAt: finding.createdAt
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create finding.");
        }
        return {
          ...row,
          accountId: toUndefined(row.accountId),
          resilienceClass: toUndefined(row.resilienceClass),
          breakTier: toUndefined(row.breakTier),
          lastWall: toUndefined(row.lastWall),
          oracleSensitive: toUndefined(row.oracleSensitive)
        };
      });
    },
    async listFindings(workspaceId: string): Promise<FindingRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.findings)
          .where(eq(schema.findings.workspaceId, workspaceId))
          .orderBy(desc(schema.findings.createdAt));
        return rows.map((row) => ({
          ...row,
          accountId: toUndefined(row.accountId),
          resilienceClass: toUndefined(row.resilienceClass),
          breakTier: toUndefined(row.breakTier),
          lastWall: toUndefined(row.lastWall),
          oracleSensitive: toUndefined(row.oracleSensitive)
        }));
      });
    },
    async createRecommendation(rec: RecommendationRecord): Promise<RecommendationRecord> {
      if (rec.officialSourceRefs.length === 0 && Object.keys(rec.modelVersions).length === 0) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Recommendation requires officialSourceRefs or modelVersions."
        );
      }
      return withWorkspaceContext(pool, rec.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.recommendations)
          .values({
            id: rec.id,
            workspaceId: rec.workspaceId,
            findingId: rec.findingId ?? null,
            actionTemplateId: rec.actionTemplateId,
            title: rec.title,
            whyNow: rec.whyNow,
            affectedAccountClasses: rec.affectedAccountClasses,
            affectedRouteCount: rec.affectedRouteCount,
            currentBarrier: rec.currentBarrier,
            predictedBarrier: rec.predictedBarrier,
            confidence: rec.confidence,
            effortBand: rec.effortBand,
            verificationLevelAvailable: rec.verificationLevelAvailable,
            officialSourceRefs: rec.officialSourceRefs,
            assumptionIds: rec.assumptionIds,
            modelVersions: rec.modelVersions,
            createdAt: rec.createdAt
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create recommendation.");
        }
        return {
          ...row,
          findingId: toUndefined(row.findingId)
        };
      });
    },
    async listRecommendations(workspaceId: string): Promise<RecommendationRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.recommendations)
          .where(eq(schema.recommendations.workspaceId, workspaceId))
          .orderBy(desc(schema.recommendations.createdAt));
        return rows.map((row) => ({
          ...row,
          findingId: toUndefined(row.findingId)
        }));
      });
    }
  };

  const scenarios: ScenarioRepository = {
    async saveAssessment(assessment: ScenarioAssessmentRecord): Promise<ScenarioAssessmentRecord> {
      if (
        assessment.evidenceIds.length === 0 &&
        assessment.assumptionIds.length === 0 &&
        assessment.userSignalIds.length === 0
      ) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Scenario assessment requires evidenceIds, assumptionIds, or userSignalIds."
        );
      }
      return withWorkspaceContext(pool, assessment.workspaceId, async (db) => {
        if (assessment.evidenceIds.length > 0) {
          await assertPgEvidenceExists(db, assessment.workspaceId, assessment.evidenceIds);
        }
        const [row] = await db
          .insert(schema.scenarioAssessments)
          .values({
            id: assessment.id,
            workspaceId: assessment.workspaceId,
            scenarioKey: assessment.scenarioKey,
            scenarioVersionId: assessment.scenarioVersionId,
            family: assessment.family,
            applicabilityState: assessment.applicabilityState,
            assessmentBases: assessment.assessmentBases,
            provenanceClass: assessment.provenanceClass,
            confidence: assessment.confidence,
            severityBand: assessment.severityBand,
            evidenceIds: assessment.evidenceIds,
            assumptionIds: assessment.assumptionIds,
            userSignalIds: assessment.userSignalIds,
            controlKeys: assessment.controlKeys,
            coverageNotes: assessment.coverageNotes,
            evaluatedAt: assessment.evaluatedAt
          })
          .onConflictDoUpdate({
            target: schema.scenarioAssessments.id,
            set: {
              applicabilityState: assessment.applicabilityState,
              assessmentBases: assessment.assessmentBases,
              provenanceClass: assessment.provenanceClass,
              confidence: assessment.confidence,
              severityBand: assessment.severityBand,
              evidenceIds: assessment.evidenceIds,
              assumptionIds: assessment.assumptionIds,
              userSignalIds: assessment.userSignalIds,
              controlKeys: assessment.controlKeys,
              coverageNotes: assessment.coverageNotes,
              evaluatedAt: assessment.evaluatedAt
            }
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to save scenario assessment.");
        }
        return row;
      });
    },
    async listAssessments(workspaceId: string): Promise<ScenarioAssessmentRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        return db
          .select()
          .from(schema.scenarioAssessments)
          .where(eq(schema.scenarioAssessments.workspaceId, workspaceId))
          .orderBy(desc(schema.scenarioAssessments.evaluatedAt));
      });
    },
    async findAssessmentByKey(
      workspaceId: string,
      scenarioKey: string
    ): Promise<ScenarioAssessmentRecord | null> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.scenarioAssessments)
          .where(
            and(
              eq(schema.scenarioAssessments.workspaceId, workspaceId),
              eq(schema.scenarioAssessments.scenarioKey, scenarioKey)
            )
          )
          .orderBy(desc(schema.scenarioAssessments.evaluatedAt))
          .limit(1);
        return row ?? null;
      });
    },
    async createSignal(signal: ScenarioSignalRecord): Promise<ScenarioSignalRecord> {
      if (signal.basis !== "USER_ATTESTED") {
        throw new SafeApiError(
          "VALIDATION_ERROR",
          400,
          "Scenario signal basis must be USER_ATTESTED."
        );
      }
      if (signal.safeSummary.length > 500) {
        throw new SafeApiError(
          "VALIDATION_ERROR",
          400,
          "Scenario signal safeSummary exceeds 500 characters."
        );
      }
      if (signal.evidenceIds.length === 0) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Scenario signal must reference a safe self-attestation evidence envelope."
        );
      }
      return withWorkspaceContext(pool, signal.workspaceId, async (db) => {
        await assertPgEvidenceExists(db, signal.workspaceId, signal.evidenceIds);
        const [row] = await db
          .insert(schema.scenarioSignals)
          .values({
            id: signal.id,
            workspaceId: signal.workspaceId,
            signalType: signal.signalType,
            incidentType: signal.incidentType,
            providerClass: signal.providerClass,
            basis: signal.basis,
            safeSummary: signal.safeSummary,
            occurredAtApproximate: signal.occurredAtApproximate,
            recordedAt: signal.recordedAt,
            evidenceIds: signal.evidenceIds,
            retentionExpiresAt: signal.retentionExpiresAt
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create scenario signal.");
        }
        return row;
      });
    },
    async listSignals(workspaceId: string): Promise<ScenarioSignalRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        return db
          .select()
          .from(schema.scenarioSignals)
          .where(eq(schema.scenarioSignals.workspaceId, workspaceId))
          .orderBy(desc(schema.scenarioSignals.recordedAt));
      });
    }
  };

  const defences: DefenceRepository = {
    async upsertAction(action: DefenceActionRecord): Promise<DefenceActionRecord> {
      return withWorkspaceContext(pool, action.workspaceId, async (db) => {
        if (action.evidenceIds.length > 0) {
          await assertPgEvidenceExists(db, action.workspaceId, action.evidenceIds);
        }
        const [row] = await db
          .insert(schema.defenceActions)
          .values({
            id: action.id,
            workspaceId: action.workspaceId,
            actionTemplateId: action.actionTemplateId,
            status: action.status,
            verificationLevel: action.verificationLevel,
            claimedAt: action.claimedAt ?? null,
            verifiedAt: action.verifiedAt ?? null,
            staleAfterAt: action.staleAfterAt ?? null,
            evidenceIds: action.evidenceIds,
            updatedAt: action.updatedAt
          })
          .onConflictDoUpdate({
            target: schema.defenceActions.id,
            set: {
              status: action.status,
              verificationLevel: action.verificationLevel,
              claimedAt: action.claimedAt ?? null,
              verifiedAt: action.verifiedAt ?? null,
              staleAfterAt: action.staleAfterAt ?? null,
              evidenceIds: action.evidenceIds,
              updatedAt: action.updatedAt
            }
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to upsert defence action.");
        }
        return {
          ...row,
          claimedAt: toUndefined(row.claimedAt),
          verifiedAt: toUndefined(row.verifiedAt),
          staleAfterAt: toUndefined(row.staleAfterAt)
        };
      });
    },
    async listActions(workspaceId: string): Promise<DefenceActionRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.defenceActions)
          .where(eq(schema.defenceActions.workspaceId, workspaceId))
          .orderBy(desc(schema.defenceActions.updatedAt));
        return rows.map((row) => ({
          ...row,
          claimedAt: toUndefined(row.claimedAt),
          verifiedAt: toUndefined(row.verifiedAt),
          staleAfterAt: toUndefined(row.staleAfterAt)
        }));
      });
    },
    async appendPostureEvent(event: PostureEventRecord): Promise<PostureEventRecord> {
      return withWorkspaceContext(pool, event.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.postureEvents)
          .values({
            id: event.id,
            workspaceId: event.workspaceId,
            eventType: event.eventType,
            occurredAt: event.occurredAt,
            summary: event.summary,
            findingIds: event.findingIds,
            evidenceIds: event.evidenceIds,
            modelVersions: event.modelVersions
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to append posture event.");
        }
        return row;
      });
    },
    async listPostureEvents(workspaceId: string): Promise<PostureEventRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        return db
          .select()
          .from(schema.postureEvents)
          .where(eq(schema.postureEvents.workspaceId, workspaceId))
          .orderBy(desc(schema.postureEvents.occurredAt));
      });
    }
  };

  const audit: AuditRepository = {
    async append(event: AuditEventRecord): Promise<void> {
      await withWorkspaceContext(pool, event.workspaceId, async (db) => {
        await db.insert(schema.auditEvents).values({
          id: event.id,
          workspaceId: event.workspaceId,
          actorId: event.actorId,
          action: event.action,
          objectType: event.objectType,
          objectId: event.objectId,
          createdAt: event.createdAt,
          safeMetadata: event.safeMetadata
        });
      });
    },
    async listByWorkspace(workspaceId: string, limit = 100): Promise<AuditEventRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        return db
          .select()
          .from(schema.auditEvents)
          .where(eq(schema.auditEvents.workspaceId, workspaceId))
          .orderBy(desc(schema.auditEvents.createdAt))
          .limit(limit);
      });
    }
  };

  const assessments: AssessmentRepository = {
    async save(
      record: PersistedIntelligenceAssessmentRecord
    ): Promise<PersistedIntelligenceAssessmentRecord> {
      return withWorkspaceContext(pool, record.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.intelligenceAssessments)
          .values({
            id: record.id,
            workspaceId: record.workspaceId,
            schemaVersion: record.schemaVersion,
            generatedAt: record.generatedAt,
            exposureSeverity: record.exposureSeverity,
            defensiveResilience: record.defensiveResilience,
            confidenceBand: record.confidenceBand,
            verifiedDefenceFraction: record.verifiedDefenceFraction,
            reportJson: record.reportJson,
            modelVersions: record.modelVersions,
            createdAt: record.createdAt
          })
          .onConflictDoUpdate({
            target: schema.intelligenceAssessments.id,
            set: {
              reportJson: record.reportJson,
              modelVersions: record.modelVersions,
              verifiedDefenceFraction: record.verifiedDefenceFraction
            }
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to save assessment.");
        }
        return row;
      });
    },
    async findById(
      workspaceId: string,
      assessmentId: string
    ): Promise<PersistedIntelligenceAssessmentRecord | null> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.intelligenceAssessments)
          .where(
            and(
              eq(schema.intelligenceAssessments.workspaceId, workspaceId),
              eq(schema.intelligenceAssessments.id, assessmentId)
            )
          )
          .limit(1);
        return row ?? null;
      });
    },
    async findLatest(
      workspaceId: string
    ): Promise<PersistedIntelligenceAssessmentRecord | null> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.intelligenceAssessments)
          .where(eq(schema.intelligenceAssessments.workspaceId, workspaceId))
          .orderBy(desc(schema.intelligenceAssessments.generatedAt))
          .limit(1);
        return row ?? null;
      });
    },
    async listByWorkspace(
      workspaceId: string,
      limit = 50
    ): Promise<PersistedIntelligenceAssessmentRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        return db
          .select()
          .from(schema.intelligenceAssessments)
          .where(eq(schema.intelligenceAssessments.workspaceId, workspaceId))
          .orderBy(desc(schema.intelligenceAssessments.generatedAt))
          .limit(limit);
      });
    }
  };

  const lifecycle: LifecycleRepository = {
    async upsert(record: ExposureLifecycleRecord): Promise<ExposureLifecycleRecord> {
      return withWorkspaceContext(pool, record.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.exposureLifecycleRecords)
          .values({
            id: record.id,
            workspaceId: record.workspaceId,
            claimFingerprint: record.claimFingerprint,
            claimType: record.claimType,
            normalisedValueRef: record.normalisedValueRef,
            lifecycleState: record.lifecycleState,
            firstObservedAt: record.firstObservedAt,
            lastObservedAt: record.lastObservedAt,
            firstScanId: record.firstScanId ?? null,
            lastScanId: record.lastScanId ?? null,
            observationCount: record.observationCount,
            reappearanceCount: record.reappearanceCount,
            distinctSourceClasses: record.distinctSourceClasses,
            evidenceIds: record.evidenceIds,
            provenanceClass: record.provenanceClass,
            updatedAt: record.updatedAt
          })
          .onConflictDoUpdate({
            target: [
              schema.exposureLifecycleRecords.workspaceId,
              schema.exposureLifecycleRecords.claimFingerprint
            ],
            set: {
              lifecycleState: record.lifecycleState,
              lastObservedAt: record.lastObservedAt,
              lastScanId: record.lastScanId ?? null,
              observationCount: record.observationCount,
              reappearanceCount: record.reappearanceCount,
              distinctSourceClasses: record.distinctSourceClasses,
              evidenceIds: record.evidenceIds,
              provenanceClass: record.provenanceClass,
              updatedAt: record.updatedAt
            }
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to upsert lifecycle record.");
        }
        return {
          ...row,
          firstScanId: toUndefined(row.firstScanId),
          lastScanId: toUndefined(row.lastScanId)
        };
      });
    },
    async listByWorkspace(workspaceId: string): Promise<ExposureLifecycleRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.exposureLifecycleRecords)
          .where(eq(schema.exposureLifecycleRecords.workspaceId, workspaceId))
          .orderBy(desc(schema.exposureLifecycleRecords.lastObservedAt));
        return rows.map((row) => ({
          ...row,
          firstScanId: toUndefined(row.firstScanId),
          lastScanId: toUndefined(row.lastScanId)
        }));
      });
    }
  };

  const advisories: AdvisoryRepository = {
    async upsert(record: AdvisoryIntelligenceRecord): Promise<AdvisoryIntelligenceRecord> {
      const [row] = await rootDb
        .insert(schema.advisoryIntelligenceRecords)
        .values({
          id: record.id,
          agency: record.agency,
          advisoryId: record.advisoryId,
          title: record.title,
          sourceUri: record.sourceUri,
          publishedAt: record.publishedAt,
          threatFamilies: record.threatFamilies,
          mappedScenarioKeys: record.mappedScenarioKeys,
          mappedProviderClasses: record.mappedProviderClasses,
          summary: record.summary,
          freshnessStatus: record.freshnessStatus,
          ingestedAt: record.ingestedAt
        })
        .onConflictDoUpdate({
          target: [
            schema.advisoryIntelligenceRecords.agency,
            schema.advisoryIntelligenceRecords.advisoryId
          ],
          set: {
            title: record.title,
            sourceUri: record.sourceUri,
            publishedAt: record.publishedAt,
            threatFamilies: record.threatFamilies,
            mappedScenarioKeys: record.mappedScenarioKeys,
            mappedProviderClasses: record.mappedProviderClasses,
            summary: record.summary,
            freshnessStatus: record.freshnessStatus,
            ingestedAt: record.ingestedAt
          }
        })
        .returning();
      if (!row) {
        throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to upsert advisory.");
      }
      return row;
    },
    async listActive(): Promise<AdvisoryIntelligenceRecord[]> {
      return rootDb
        .select()
        .from(schema.advisoryIntelligenceRecords)
        .orderBy(desc(schema.advisoryIntelligenceRecords.publishedAt));
    }
  };

  const postureSnapshots: PostureSnapshotRepository = {
    async append(record: PostureSnapshotRecord): Promise<PostureSnapshotRecord> {
      return withWorkspaceContext(pool, record.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.postureSnapshots)
          .values({
            id: record.id,
            workspaceId: record.workspaceId,
            assessmentId: record.assessmentId ?? null,
            capturedAt: record.capturedAt,
            weakestResilience: record.weakestResilience,
            accountResilienceJson: record.accountResilienceJson,
            spofHubCount: record.spofHubCount,
            maxTransitiveBlastRadius: record.maxTransitiveBlastRadius,
            activeExposureCount: record.activeExposureCount,
            reappearedExposureCount: record.reappearedExposureCount,
            activeScenarioCount: record.activeScenarioCount,
            attestedDefenceFraction: record.attestedDefenceFraction,
            verifiedDefenceFraction: record.verifiedDefenceFraction,
            staleDefenceCount: record.staleDefenceCount,
            modelVersions: record.modelVersions,
            createdAt: record.createdAt
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to append posture snapshot.");
        }
        return {
          ...row,
          assessmentId: toUndefined(row.assessmentId)
        };
      });
    },
    async listByWorkspace(
      workspaceId: string,
      limit = 50
    ): Promise<PostureSnapshotRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.postureSnapshots)
          .where(eq(schema.postureSnapshots.workspaceId, workspaceId))
          .orderBy(desc(schema.postureSnapshots.capturedAt))
          .limit(limit);
        return rows.map((row) => ({
          ...row,
          assessmentId: toUndefined(row.assessmentId)
        }));
      });
    }
  };

  const interventions: InterventionRepository = {
    async create(record: InterventionOutcomeRecord): Promise<InterventionOutcomeRecord> {
      return withWorkspaceContext(pool, record.workspaceId, async (db) => {
        const [row] = await db
          .insert(schema.interventionOutcomes)
          .values({
            id: record.id,
            workspaceId: record.workspaceId,
            defenceActionId: record.defenceActionId,
            actionTemplateId: record.actionTemplateId,
            baselineAssessmentId: record.baselineAssessmentId ?? null,
            latestAssessmentId: record.latestAssessmentId ?? null,
            predictedDeltaJson: record.predictedDeltaJson,
            measuredDeltaJson: record.measuredDeltaJson,
            verificationLevel: record.verificationLevel,
            effectivenessStatus: record.effectivenessStatus,
            durabilityChecksPassed: record.durabilityChecksPassed,
            createdAt: record.createdAt,
            lastEvaluatedAt: record.lastEvaluatedAt
          })
          .returning();
        if (!row) {
          throw new SafeApiError("INTERNAL_ERROR", 500, "Failed to create intervention outcome.");
        }
        return {
          ...row,
          baselineAssessmentId: toUndefined(row.baselineAssessmentId),
          latestAssessmentId: toUndefined(row.latestAssessmentId)
        };
      });
    },
    async update(record: InterventionOutcomeRecord): Promise<InterventionOutcomeRecord> {
      return withWorkspaceContext(pool, record.workspaceId, async (db) => {
        const [row] = await db
          .update(schema.interventionOutcomes)
          .set({
            latestAssessmentId: record.latestAssessmentId ?? null,
            measuredDeltaJson: record.measuredDeltaJson,
            verificationLevel: record.verificationLevel,
            effectivenessStatus: record.effectivenessStatus,
            durabilityChecksPassed: record.durabilityChecksPassed,
            lastEvaluatedAt: record.lastEvaluatedAt
          })
          .where(
            and(
              eq(schema.interventionOutcomes.workspaceId, record.workspaceId),
              eq(schema.interventionOutcomes.id, record.id)
            )
          )
          .returning();
        if (!row) {
          throw new SafeApiError("NOT_FOUND", 404, "Intervention outcome not found.");
        }
        return {
          ...row,
          baselineAssessmentId: toUndefined(row.baselineAssessmentId),
          latestAssessmentId: toUndefined(row.latestAssessmentId)
        };
      });
    },
    async findByDefenceActionId(
      workspaceId: string,
      defenceActionId: string
    ): Promise<InterventionOutcomeRecord | null> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const [row] = await db
          .select()
          .from(schema.interventionOutcomes)
          .where(
            and(
              eq(schema.interventionOutcomes.workspaceId, workspaceId),
              eq(schema.interventionOutcomes.defenceActionId, defenceActionId)
            )
          )
          .limit(1);
        if (!row) return null;
        return {
          ...row,
          baselineAssessmentId: toUndefined(row.baselineAssessmentId),
          latestAssessmentId: toUndefined(row.latestAssessmentId)
        };
      });
    },
    async listByWorkspace(workspaceId: string): Promise<InterventionOutcomeRecord[]> {
      return withWorkspaceContext(pool, workspaceId, async (db) => {
        const rows = await db
          .select()
          .from(schema.interventionOutcomes)
          .where(eq(schema.interventionOutcomes.workspaceId, workspaceId))
          .orderBy(desc(schema.interventionOutcomes.lastEvaluatedAt));
        return rows.map((row) => ({
          ...row,
          baselineAssessmentId: toUndefined(row.baselineAssessmentId),
          latestAssessmentId: toUndefined(row.latestAssessmentId)
        }));
      });
    }
  };

  return {
    workspaces,
    sessions,
    consents,
    anchors,
    accounts,
    scans,
    evidence,
    graph,
    findings,
    scenarios,
    defences,
    audit,
    assessments,
    lifecycle,
    advisories,
    postureSnapshots,
    interventions
  };
}
