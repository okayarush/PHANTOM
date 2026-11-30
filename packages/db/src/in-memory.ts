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

interface InMemoryState {
  workspaces: Map<string, WorkspaceRecord>;
  sessions: Map<string, SessionRecord>;
  consents: Map<string, ConsentRecord>;
  anchors: Map<string, AnchorRecord>;
  anchorVerifications: Map<string, AnchorVerificationRecord>;
  accounts: Map<string, AccountDeclarationRecord>;
  dossierProfiles: Map<string, DossierBaselineProfile>;
  scans: Map<string, ScanRunRecord>;
  connectorRuns: Map<string, ConnectorRunRecord>;
  evidence: Map<string, EvidenceItemRecord>;
  claims: Map<string, ClaimRecord>;
  hypotheses: Map<string, EntityHypothesisRecord>;
  edges: Map<string, GraphEdgeRecord>;
  findings: Map<string, FindingRecord>;
  recommendations: Map<string, RecommendationRecord>;
  scenarioAssessments: Map<string, ScenarioAssessmentRecord>;
  scenarioSignals: Map<string, ScenarioSignalRecord>;
  defenceActions: Map<string, DefenceActionRecord>;
  postureEvents: Map<string, PostureEventRecord>;
  auditEvents: AuditEventRecord[];
  deletionLedger: Map<string, DeletionReceipt>;
  assessments: Map<string, PersistedIntelligenceAssessmentRecord>;
  lifecycle: Map<string, ExposureLifecycleRecord>;
  advisories: Map<string, AdvisoryIntelligenceRecord>;
  postureSnapshots: Map<string, PostureSnapshotRecord>;
  interventions: Map<string, InterventionOutcomeRecord>;
}

function createInitialState(): InMemoryState {
  return {
    workspaces: new Map(),
    sessions: new Map(),
    consents: new Map(),
    anchors: new Map(),
    anchorVerifications: new Map(),
    accounts: new Map(),
    dossierProfiles: new Map(),
    scans: new Map(),
    connectorRuns: new Map(),
    evidence: new Map(),
    claims: new Map(),
    hypotheses: new Map(),
    edges: new Map(),
    findings: new Map(),
    recommendations: new Map(),
    scenarioAssessments: new Map(),
    scenarioSignals: new Map(),
    defenceActions: new Map(),
    postureEvents: new Map(),
    auditEvents: [],
    deletionLedger: new Map(),
    assessments: new Map(),
    lifecycle: new Map(),
    advisories: new Map(),
    postureSnapshots: new Map(),
    interventions: new Map()
  };
}

function assertWorkspaceActive(state: InMemoryState, workspaceId: string): void {
  const ws = state.workspaces.get(workspaceId);
  if (!ws) {
    throw new SafeApiError("NOT_FOUND", 404, "Workspace not found.");
  }
  if (ws.status === "deleted") {
    throw new SafeApiError("WORKSPACE_DELETED", 410, "Workspace has been deleted.");
  }
}

function assertEvidenceExists(
  state: InMemoryState,
  workspaceId: string,
  evidenceIds: string[]
): void {
  for (const id of evidenceIds) {
    const item = state.evidence.get(id);
    if (!item || item.workspaceId !== workspaceId) {
      throw new SafeApiError(
        "LINEAGE_INVARIANT_VIOLATION",
        400,
        `Referenced evidence ${id} does not exist in workspace.`
      );
    }
  }
}

export function createInMemoryRepositories(): RepositoryBundle {
  const state = createInitialState();

  const workspaces: WorkspaceRepository = {
    async create(ownerUserId: string): Promise<WorkspaceRecord> {
      for (const existing of state.workspaces.values()) {
        if (existing.ownerUserId === ownerUserId) {
          throw new SafeApiError("VALIDATION_ERROR", 409, "Owner already has a workspace.");
        }
      }
      const record: WorkspaceRecord = {
        id: newId("workspace"),
        ownerUserId,
        status: "active",
        createdAt: new Date().toISOString()
      };
      state.workspaces.set(record.id, record);
      return { ...record };
    },
    async findById(workspaceId: string): Promise<WorkspaceRecord | null> {
      const ws = state.workspaces.get(workspaceId);
      return ws ? { ...ws } : null;
    },
    async findByOwnerUserId(ownerUserId: string): Promise<WorkspaceRecord | null> {
      for (const ws of state.workspaces.values()) {
        if (ws.ownerUserId === ownerUserId) {
          return { ...ws };
        }
      }
      return null;
    },
    async markDeleting(workspaceId: string, requestId: string): Promise<DeletionReceipt> {
      const ws = state.workspaces.get(workspaceId);
      if (!ws) {
        throw new SafeApiError("NOT_FOUND", 404, "Workspace not found.");
      }
      ws.status = "deleting";
      const receipt: DeletionReceipt = {
        workspaceId,
        requestId,
        status: "initiated",
        requestedAt: new Date().toISOString(),
        backupExpiryNote: "Encrypted backups expire within 30 days."
      };
      state.deletionLedger.set(workspaceId, receipt);
      return { ...receipt };
    },
    async isDeleted(workspaceId: string): Promise<boolean> {
      const ws = state.workspaces.get(workspaceId);
      if (!ws) return false;
      return ws.status === "deleted" || ws.status === "deleting";
    }
  };

  const sessions: SessionRepository = {
    async create(session: SessionRecord): Promise<SessionRecord> {
      assertWorkspaceActive(state, session.workspaceId);
      state.sessions.set(session.id, { ...session });
      return { ...session };
    },
    async findByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
      for (const ses of state.sessions.values()) {
        if (ses.tokenHash === tokenHash) {
          return { ...ses };
        }
      }
      return null;
    },
    async updateLastReauth(sessionId: string, reauthAt: string): Promise<void> {
      const ses = state.sessions.get(sessionId);
      if (ses) {
        ses.lastReauthAt = reauthAt;
      }
    },
    async revoke(sessionId: string): Promise<void> {
      const ses = state.sessions.get(sessionId);
      if (ses && !ses.revokedAt) {
        ses.revokedAt = new Date().toISOString();
      }
    },
    async revokeAllForWorkspace(workspaceId: string): Promise<void> {
      const now = new Date().toISOString();
      for (const ses of state.sessions.values()) {
        if (ses.workspaceId === workspaceId && !ses.revokedAt) {
          ses.revokedAt = now;
        }
      }
    }
  };

  const consents: ConsentRepository = {
    async create(record: ConsentRecord): Promise<ConsentRecord> {
      assertWorkspaceActive(state, record.workspaceId);
      state.consents.set(record.id, { ...record, scopeJson: { ...record.scopeJson } });
      return { ...record };
    },
    async findLatestActive(workspaceId: string): Promise<ConsentRecord | null> {
      const matches = Array.from(state.consents.values())
        .filter((c) => c.workspaceId === workspaceId && !c.withdrawnAt)
        .sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt));
      return matches[0] ? { ...matches[0] } : null;
    },
    async withdrawAll(workspaceId: string, withdrawnAt: string): Promise<void> {
      for (const c of state.consents.values()) {
        if (c.workspaceId === workspaceId && !c.withdrawnAt) {
          c.withdrawnAt = withdrawnAt;
        }
      }
    }
  };

  const anchors: AnchorRepository = {
    async create(anchor: AnchorRecord): Promise<AnchorRecord> {
      assertWorkspaceActive(state, anchor.workspaceId);
      for (const existing of state.anchors.values()) {
        if (
          existing.workspaceId === anchor.workspaceId &&
          existing.lookupHmac === anchor.lookupHmac
        ) {
          throw new SafeApiError("VALIDATION_ERROR", 409, "Anchor already exists in workspace.");
        }
      }
      state.anchors.set(anchor.id, { ...anchor });
      return { ...anchor };
    },
    async findById(workspaceId: string, anchorId: string): Promise<AnchorRecord | null> {
      const a = state.anchors.get(anchorId);
      if (!a || a.workspaceId !== workspaceId) return null;
      return { ...a };
    },
    async listByWorkspace(workspaceId: string): Promise<AnchorRecord[]> {
      return Array.from(state.anchors.values())
        .filter((a) => a.workspaceId === workspaceId)
        .map((a) => ({ ...a }));
    },
    async updateStatus(
      workspaceId: string,
      anchorId: string,
      status: AnchorRecord["status"],
      verifiedAt?: string
    ): Promise<AnchorRecord> {
      const a = state.anchors.get(anchorId);
      if (!a || a.workspaceId !== workspaceId) {
        throw new SafeApiError("NOT_FOUND", 404, "Anchor not found.");
      }
      a.status = status;
      if (verifiedAt !== undefined) {
        a.verifiedAt = verifiedAt;
      }
      return { ...a };
    },
    async delete(workspaceId: string, anchorId: string): Promise<void> {
      const a = state.anchors.get(anchorId);
      if (a && a.workspaceId === workspaceId) {
        state.anchors.delete(anchorId);
      }
    },
    async createVerification(v: AnchorVerificationRecord): Promise<AnchorVerificationRecord> {
      assertWorkspaceActive(state, v.workspaceId);
      const a = state.anchors.get(v.anchorId);
      if (!a || a.workspaceId !== v.workspaceId) {
        throw new SafeApiError("NOT_FOUND", 404, "Anchor not found.");
      }
      state.anchorVerifications.set(v.id, { ...v });
      return { ...v };
    },
    async findLatestVerification(
      workspaceId: string,
      anchorId: string
    ): Promise<AnchorVerificationRecord | null> {
      const matches = Array.from(state.anchorVerifications.values())
        .filter((v) => v.workspaceId === workspaceId && v.anchorId === anchorId)
        .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
      return matches[0] ? { ...matches[0] } : null;
    },
    async markVerificationConsumed(
      workspaceId: string,
      verificationId: string,
      verifiedAt: string
    ): Promise<void> {
      const v = state.anchorVerifications.get(verificationId);
      if (!v || v.workspaceId !== workspaceId) {
        throw new SafeApiError("NOT_FOUND", 404, "Verification challenge not found.");
      }
      v.verifiedAt = verifiedAt;
      v.consumedAt = verifiedAt;
    }
  };

  const accounts: AccountRepository = {
    async create(account: AccountDeclarationRecord): Promise<AccountDeclarationRecord> {
      assertWorkspaceActive(state, account.workspaceId);
      state.accounts.set(account.id, {
        ...account,
        dependencyTypes: [...account.dependencyTypes]
      });
      return { ...account };
    },
    async listByWorkspace(workspaceId: string): Promise<AccountDeclarationRecord[]> {
      return Array.from(state.accounts.values())
        .filter((a) => a.workspaceId === workspaceId)
        .map((a) => ({ ...a, dependencyTypes: [...a.dependencyTypes] }));
    },
    async delete(workspaceId: string, accountId: string): Promise<void> {
      const acc = state.accounts.get(accountId);
      if (acc && acc.workspaceId === workspaceId) {
        state.accounts.delete(accountId);
      }
    },
    async getDossierProfile(workspaceId: string): Promise<DossierBaselineProfile> {
      return (
        state.dossierProfiles.get(workspaceId) ?? { ...DEFAULT_DOSSIER_BASELINE_PROFILE }
      );
    },
    async upsertDossierProfile(
      workspaceId: string,
      profile: DossierBaselineProfile
    ): Promise<DossierBaselineProfile> {
      assertWorkspaceActive(state, workspaceId);
      state.dossierProfiles.set(workspaceId, { ...profile });
      return { ...profile };
    }
  };

  const scans: ScanRepository = {
    async createScan(scan: ScanRunRecord): Promise<ScanRunRecord> {
      assertWorkspaceActive(state, scan.workspaceId);
      for (const existing of state.scans.values()) {
        if (
          existing.workspaceId === scan.workspaceId &&
          existing.idempotencyKey === scan.idempotencyKey
        ) {
          throw new SafeApiError(
            "IDEMPOTENCY_CONFLICT",
            409,
            "Scan with this idempotency key already exists."
          );
        }
      }
      state.scans.set(scan.id, {
        ...scan,
        anchorIds: [...scan.anchorIds],
        connectorIds: [...scan.connectorIds]
      });
      return { ...scan };
    },
    async findById(workspaceId: string, scanId: string): Promise<ScanRunRecord | null> {
      const s = state.scans.get(scanId);
      if (!s || s.workspaceId !== workspaceId) return null;
      return { ...s };
    },
    async findByIdempotencyKey(
      workspaceId: string,
      idempotencyKey: string
    ): Promise<ScanRunRecord | null> {
      for (const s of state.scans.values()) {
        if (s.workspaceId === workspaceId && s.idempotencyKey === idempotencyKey) {
          return { ...s };
        }
      }
      return null;
    },
    async listByWorkspace(workspaceId: string): Promise<ScanRunRecord[]> {
      return Array.from(state.scans.values())
        .filter((s) => s.workspaceId === workspaceId)
        .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
        .map((s) => ({ ...s }));
    },
    async updateScanStatus(
      workspaceId: string,
      scanId: string,
      status: ScanRunRecord["status"],
      timestamps?: { startedAt?: string; completedAt?: string }
    ): Promise<ScanRunRecord> {
      const s = state.scans.get(scanId);
      if (!s || s.workspaceId !== workspaceId) {
        throw new SafeApiError("NOT_FOUND", 404, "Scan run not found.");
      }
      s.status = status;
      if (timestamps?.startedAt !== undefined) s.startedAt = timestamps.startedAt;
      if (timestamps?.completedAt !== undefined) s.completedAt = timestamps.completedAt;
      return { ...s };
    },
    async cancelActiveScans(workspaceId: string): Promise<number> {
      let count = 0;
      const now = new Date().toISOString();
      for (const s of state.scans.values()) {
        if (
          s.workspaceId === workspaceId &&
          (s.status === "created" || s.status === "queued" || s.status === "running")
        ) {
          s.status = "cancelled";
          s.completedAt = now;
          count += 1;
        }
      }
      return count;
    },
    async upsertConnectorRun(run: ConnectorRunRecord): Promise<ConnectorRunRecord> {
      assertWorkspaceActive(state, run.workspaceId);
      state.connectorRuns.set(run.id, { ...run });
      return { ...run };
    },
    async listConnectorRuns(workspaceId: string, scanId: string): Promise<ConnectorRunRecord[]> {
      return Array.from(state.connectorRuns.values())
        .filter((r) => r.workspaceId === workspaceId && r.scanRunId === scanId)
        .map((r) => ({ ...r }));
    }
  };

  const evidence: EvidenceRepository = {
    async createEvidence(item: EvidenceItemRecord): Promise<EvidenceItemRecord> {
      assertWorkspaceActive(state, item.workspaceId);
      if (item.safeExcerpt.length > 500) {
        throw new SafeApiError(
          "VALIDATION_ERROR",
          400,
          "Evidence safeExcerpt exceeds 500 characters."
        );
      }
      state.evidence.set(item.id, { ...item });
      return { ...item };
    },
    async findById(workspaceId: string, evidenceId: string): Promise<EvidenceItemRecord | null> {
      const item = state.evidence.get(evidenceId);
      if (!item || item.workspaceId !== workspaceId) return null;
      return { ...item };
    },
    async listByWorkspace(
      workspaceId: string,
      limit = 100,
      offset = 0
    ): Promise<EvidenceItemRecord[]> {
      return Array.from(state.evidence.values())
        .filter((e) => e.workspaceId === workspaceId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(offset, offset + limit)
        .map((e) => ({ ...e }));
    },
    async existsAll(workspaceId: string, evidenceIds: string[]): Promise<boolean> {
      return evidenceIds.every((id) => {
        const item = state.evidence.get(id);
        return Boolean(item && item.workspaceId === workspaceId);
      });
    }
  };

  const graph: GraphRepository = {
    async createClaim(claim: ClaimRecord): Promise<ClaimRecord> {
      assertWorkspaceActive(state, claim.workspaceId);
      if (claim.evidenceIds.length === 0) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Claim must reference at least one evidence item (N4)."
        );
      }
      assertEvidenceExists(state, claim.workspaceId, claim.evidenceIds);
      state.claims.set(claim.id, {
        ...claim,
        evidenceIds: [...claim.evidenceIds],
        metadata: { ...claim.metadata }
      });
      return { ...claim };
    },
    async listClaims(workspaceId: string): Promise<ClaimRecord[]> {
      return Array.from(state.claims.values())
        .filter((c) => c.workspaceId === workspaceId)
        .map((c) => ({ ...c }));
    },
    async createHypothesis(h: EntityHypothesisRecord): Promise<EntityHypothesisRecord> {
      assertWorkspaceActive(state, h.workspaceId);
      if (h.evidenceIds.length === 0) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Entity hypothesis must reference at least one evidence item (N4)."
        );
      }
      assertEvidenceExists(state, h.workspaceId, h.evidenceIds);
      state.hypotheses.set(h.id, { ...h, evidenceIds: [...h.evidenceIds] });
      return { ...h };
    },
    async listHypotheses(workspaceId: string): Promise<EntityHypothesisRecord[]> {
      return Array.from(state.hypotheses.values())
        .filter((h) => h.workspaceId === workspaceId)
        .map((h) => ({ ...h }));
    },
    async updateHypothesisStatus(
      workspaceId: string,
      hypothesisId: string,
      status: EntityHypothesisRecord["status"],
      rejectionReason?: string
    ): Promise<EntityHypothesisRecord> {
      const h = state.hypotheses.get(hypothesisId);
      if (!h || h.workspaceId !== workspaceId) {
        throw new SafeApiError("NOT_FOUND", 404, "Hypothesis not found.");
      }
      h.status = status;
      if (rejectionReason !== undefined) {
        h.rejectionReason = rejectionReason;
      }
      return { ...h };
    },
    async createEdge(edge: GraphEdgeRecord): Promise<GraphEdgeRecord> {
      assertWorkspaceActive(state, edge.workspaceId);
      if (edge.evidenceIds.length === 0) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Graph edge must reference at least one evidence item (N4)."
        );
      }
      assertEvidenceExists(state, edge.workspaceId, edge.evidenceIds);
      state.edges.set(edge.id, { ...edge, evidenceIds: [...edge.evidenceIds] });
      return { ...edge };
    },
    async listEdges(workspaceId: string, asOf?: string): Promise<GraphEdgeRecord[]> {
      return Array.from(state.edges.values())
        .filter((e) => {
          if (e.workspaceId !== workspaceId) return false;
          if (!asOf) return true;
          const afterStart = !e.validFrom || e.validFrom <= asOf;
          const beforeEnd = !e.validTo || e.validTo >= asOf;
          const notSuperseded = !e.supersededAt || e.supersededAt > asOf;
          return afterStart && beforeEnd && notSuperseded;
        })
        .map((e) => ({ ...e }));
    }
  };

  const findings: FindingRepository = {
    async createFinding(finding: FindingRecord): Promise<FindingRecord> {
      assertWorkspaceActive(state, finding.workspaceId);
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
      if (hasEvidence) {
        assertEvidenceExists(state, finding.workspaceId, finding.evidenceIds);
      }
      state.findings.set(finding.id, {
        ...finding,
        evidenceIds: [...finding.evidenceIds],
        assumptionIds: [...finding.assumptionIds],
        modelVersions: { ...finding.modelVersions }
      });
      return { ...finding };
    },
    async listFindings(workspaceId: string): Promise<FindingRecord[]> {
      return Array.from(state.findings.values())
        .filter((f) => f.workspaceId === workspaceId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((f) => ({ ...f }));
    },
    async createRecommendation(rec: RecommendationRecord): Promise<RecommendationRecord> {
      assertWorkspaceActive(state, rec.workspaceId);
      if (rec.findingId) {
        const finding = state.findings.get(rec.findingId);
        if (!finding || finding.workspaceId !== rec.workspaceId) {
          throw new SafeApiError(
            "LINEAGE_INVARIANT_VIOLATION",
            400,
            "Recommendation references missing finding in workspace."
          );
        }
      }
      if (rec.officialSourceRefs.length === 0 && Object.keys(rec.modelVersions).length === 0) {
        throw new SafeApiError(
          "LINEAGE_INVARIANT_VIOLATION",
          400,
          "Recommendation requires officialSourceRefs or modelVersions."
        );
      }
      state.recommendations.set(rec.id, {
        ...rec,
        affectedAccountClasses: [...rec.affectedAccountClasses],
        officialSourceRefs: [...rec.officialSourceRefs],
        assumptionIds: [...rec.assumptionIds],
        modelVersions: { ...rec.modelVersions }
      });
      return { ...rec };
    },
    async listRecommendations(workspaceId: string): Promise<RecommendationRecord[]> {
      return Array.from(state.recommendations.values())
        .filter((r) => r.workspaceId === workspaceId)
        .map((r) => ({ ...r }));
    }
  };

  const scenarios: ScenarioRepository = {
    async saveAssessment(assessment: ScenarioAssessmentRecord): Promise<ScenarioAssessmentRecord> {
      assertWorkspaceActive(state, assessment.workspaceId);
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
      if (assessment.evidenceIds.length > 0) {
        assertEvidenceExists(state, assessment.workspaceId, assessment.evidenceIds);
      }
      state.scenarioAssessments.set(assessment.id, { ...assessment });
      return { ...assessment };
    },
    async listAssessments(workspaceId: string): Promise<ScenarioAssessmentRecord[]> {
      return Array.from(state.scenarioAssessments.values())
        .filter((a) => a.workspaceId === workspaceId)
        .map((a) => ({ ...a }));
    },
    async findAssessmentByKey(
      workspaceId: string,
      scenarioKey: string
    ): Promise<ScenarioAssessmentRecord | null> {
      const matches = Array.from(state.scenarioAssessments.values())
        .filter((a) => a.workspaceId === workspaceId && a.scenarioKey === scenarioKey)
        .sort((a, b) => b.evaluatedAt.localeCompare(a.evaluatedAt));
      return matches[0] ? { ...matches[0] } : null;
    },
    async createSignal(signal: ScenarioSignalRecord): Promise<ScenarioSignalRecord> {
      assertWorkspaceActive(state, signal.workspaceId);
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
      assertEvidenceExists(state, signal.workspaceId, signal.evidenceIds);
      state.scenarioSignals.set(signal.id, { ...signal });
      return { ...signal };
    },
    async listSignals(workspaceId: string): Promise<ScenarioSignalRecord[]> {
      return Array.from(state.scenarioSignals.values())
        .filter((s) => s.workspaceId === workspaceId)
        .map((s) => ({ ...s }));
    }
  };

  const defences: DefenceRepository = {
    async upsertAction(action: DefenceActionRecord): Promise<DefenceActionRecord> {
      assertWorkspaceActive(state, action.workspaceId);
      if (action.evidenceIds.length > 0) {
        assertEvidenceExists(state, action.workspaceId, action.evidenceIds);
      }
      state.defenceActions.set(action.id, { ...action, evidenceIds: [...action.evidenceIds] });
      return { ...action };
    },
    async listActions(workspaceId: string): Promise<DefenceActionRecord[]> {
      return Array.from(state.defenceActions.values())
        .filter((a) => a.workspaceId === workspaceId)
        .map((a) => ({ ...a }));
    },
    async appendPostureEvent(event: PostureEventRecord): Promise<PostureEventRecord> {
      assertWorkspaceActive(state, event.workspaceId);
      state.postureEvents.set(event.id, { ...event });
      return { ...event };
    },
    async listPostureEvents(workspaceId: string): Promise<PostureEventRecord[]> {
      return Array.from(state.postureEvents.values())
        .filter((e) => e.workspaceId === workspaceId)
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
        .map((e) => ({ ...e }));
    }
  };

  const audit: AuditRepository = {
    async append(event: AuditEventRecord): Promise<void> {
      state.auditEvents.push({ ...event, safeMetadata: { ...event.safeMetadata } });
    },
    async listByWorkspace(workspaceId: string, limit = 100): Promise<AuditEventRecord[]> {
      return state.auditEvents
        .filter((e) => e.workspaceId === workspaceId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map((e) => ({ ...e }));
    }
  };

  const assessments: AssessmentRepository = {
    async save(
      record: PersistedIntelligenceAssessmentRecord
    ): Promise<PersistedIntelligenceAssessmentRecord> {
      assertWorkspaceActive(state, record.workspaceId);
      const copy: PersistedIntelligenceAssessmentRecord = {
        ...record,
        reportJson: { ...record.reportJson },
        modelVersions: { ...record.modelVersions }
      };
      state.assessments.set(record.id, copy);
      return { ...copy };
    },
    async findById(
      workspaceId: string,
      assessmentId: string
    ): Promise<PersistedIntelligenceAssessmentRecord | null> {
      const found = state.assessments.get(assessmentId);
      if (!found || found.workspaceId !== workspaceId) return null;
      return { ...found };
    },
    async findLatest(
      workspaceId: string
    ): Promise<PersistedIntelligenceAssessmentRecord | null> {
      const list = Array.from(state.assessments.values())
        .filter((a) => a.workspaceId === workspaceId)
        .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
      return list[0] ? { ...list[0] } : null;
    },
    async listByWorkspace(
      workspaceId: string,
      limit = 50
    ): Promise<PersistedIntelligenceAssessmentRecord[]> {
      return Array.from(state.assessments.values())
        .filter((a) => a.workspaceId === workspaceId)
        .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))
        .slice(0, limit)
        .map((a) => ({ ...a }));
    }
  };

  const lifecycle: LifecycleRepository = {
    async upsert(record: ExposureLifecycleRecord): Promise<ExposureLifecycleRecord> {
      assertWorkspaceActive(state, record.workspaceId);
      const key = `${record.workspaceId}::${record.claimFingerprint}`;
      const copy: ExposureLifecycleRecord = {
        ...record,
        distinctSourceClasses: [...record.distinctSourceClasses],
        evidenceIds: [...record.evidenceIds]
      };
      state.lifecycle.set(key, copy);
      return { ...copy };
    },
    async listByWorkspace(workspaceId: string): Promise<ExposureLifecycleRecord[]> {
      return Array.from(state.lifecycle.values())
        .filter((r) => r.workspaceId === workspaceId)
        .sort((a, b) => b.lastObservedAt.localeCompare(a.lastObservedAt))
        .map((r) => ({ ...r }));
    }
  };

  const advisories: AdvisoryRepository = {
    async upsert(record: AdvisoryIntelligenceRecord): Promise<AdvisoryIntelligenceRecord> {
      const key = `${record.agency}::${record.advisoryId}`;
      const copy: AdvisoryIntelligenceRecord = {
        ...record,
        threatFamilies: [...record.threatFamilies],
        mappedScenarioKeys: [...record.mappedScenarioKeys],
        mappedProviderClasses: [...record.mappedProviderClasses]
      };
      state.advisories.set(key, copy);
      return { ...copy };
    },
    async listActive(): Promise<AdvisoryIntelligenceRecord[]> {
      return Array.from(state.advisories.values())
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
        .map((r) => ({ ...r }));
    }
  };

  const postureSnapshots: PostureSnapshotRepository = {
    async append(record: PostureSnapshotRecord): Promise<PostureSnapshotRecord> {
      assertWorkspaceActive(state, record.workspaceId);
      const copy: PostureSnapshotRecord = {
        ...record,
        accountResilienceJson: { ...record.accountResilienceJson },
        modelVersions: { ...record.modelVersions }
      };
      state.postureSnapshots.set(record.id, copy);
      return { ...copy };
    },
    async listByWorkspace(
      workspaceId: string,
      limit = 50
    ): Promise<PostureSnapshotRecord[]> {
      return Array.from(state.postureSnapshots.values())
        .filter((s) => s.workspaceId === workspaceId)
        .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
        .slice(0, limit)
        .map((s) => ({ ...s }));
    }
  };

  const interventions: InterventionRepository = {
    async create(record: InterventionOutcomeRecord): Promise<InterventionOutcomeRecord> {
      assertWorkspaceActive(state, record.workspaceId);
      const copy: InterventionOutcomeRecord = {
        ...record,
        predictedDeltaJson: { ...record.predictedDeltaJson },
        measuredDeltaJson: { ...record.measuredDeltaJson }
      };
      state.interventions.set(record.id, copy);
      return { ...copy };
    },
    async update(record: InterventionOutcomeRecord): Promise<InterventionOutcomeRecord> {
      assertWorkspaceActive(state, record.workspaceId);
      const copy: InterventionOutcomeRecord = {
        ...record,
        predictedDeltaJson: { ...record.predictedDeltaJson },
        measuredDeltaJson: { ...record.measuredDeltaJson }
      };
      state.interventions.set(record.id, copy);
      return { ...copy };
    },
    async findByDefenceActionId(
      workspaceId: string,
      defenceActionId: string
    ): Promise<InterventionOutcomeRecord | null> {
      const found = Array.from(state.interventions.values()).find(
        (i) => i.workspaceId === workspaceId && i.defenceActionId === defenceActionId
      );
      return found ? { ...found } : null;
    },
    async listByWorkspace(workspaceId: string): Promise<InterventionOutcomeRecord[]> {
      return Array.from(state.interventions.values())
        .filter((i) => i.workspaceId === workspaceId)
        .sort((a, b) => b.lastEvaluatedAt.localeCompare(a.lastEvaluatedAt))
        .map((i) => ({ ...i }));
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
