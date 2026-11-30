import type {
  AccountDeclarationRecord,
  AdvisoryIntelligenceRecord,
  AnchorRecord,
  AnchorVerificationRecord,
  AuditEventRecord,
  ClaimRecord,
  ConnectorRunRecord,
  ConsentRecord,
  DefenceActionRecord,
  DeletionReceipt,
  DossierBaselineProfile,
  EntityHypothesisRecord,
  EvidenceItemRecord,
  ExposureLifecycleRecord,
  FindingRecord,
  GraphEdgeRecord,
  InterventionOutcomeRecord,
  PersistedIntelligenceAssessmentRecord,
  PostureEventRecord,
  PostureSnapshotRecord,
  RecommendationRecord,
  ScanRunRecord,
  ScenarioAssessmentRecord,
  ScenarioSignalRecord,
  SessionRecord,
  WorkspaceRecord
} from "./contracts.js";

export interface WorkspaceRepository {
  create(ownerUserId: string): Promise<WorkspaceRecord>;
  findById(workspaceId: string): Promise<WorkspaceRecord | null>;
  findByOwnerUserId(ownerUserId: string): Promise<WorkspaceRecord | null>;
  markDeleting(workspaceId: string, requestId: string): Promise<DeletionReceipt>;
  isDeleted(workspaceId: string): Promise<boolean>;
}

export interface SessionRepository {
  create(session: SessionRecord): Promise<SessionRecord>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  updateLastReauth(sessionId: string, reauthAt: string): Promise<void>;
  revoke(sessionId: string): Promise<void>;
  revokeAllForWorkspace(workspaceId: string): Promise<void>;
}

export interface ConsentRepository {
  create(record: ConsentRecord): Promise<ConsentRecord>;
  findLatestActive(workspaceId: string): Promise<ConsentRecord | null>;
  withdrawAll(workspaceId: string, withdrawnAt: string): Promise<void>;
}

export interface AnchorRepository {
  create(anchor: AnchorRecord): Promise<AnchorRecord>;
  findById(workspaceId: string, anchorId: string): Promise<AnchorRecord | null>;
  listByWorkspace(workspaceId: string): Promise<AnchorRecord[]>;
  updateStatus(
    workspaceId: string,
    anchorId: string,
    status: AnchorRecord["status"],
    verifiedAt?: string
  ): Promise<AnchorRecord>;
  delete(workspaceId: string, anchorId: string): Promise<void>;
  createVerification(v: AnchorVerificationRecord): Promise<AnchorVerificationRecord>;
  findLatestVerification(
    workspaceId: string,
    anchorId: string
  ): Promise<AnchorVerificationRecord | null>;
  markVerificationConsumed(
    workspaceId: string,
    verificationId: string,
    verifiedAt: string
  ): Promise<void>;
}

export interface AccountRepository {
  create(account: AccountDeclarationRecord): Promise<AccountDeclarationRecord>;
  listByWorkspace(workspaceId: string): Promise<AccountDeclarationRecord[]>;
  delete(workspaceId: string, accountId: string): Promise<void>;
  getDossierProfile(workspaceId: string): Promise<DossierBaselineProfile>;
  upsertDossierProfile(
    workspaceId: string,
    profile: DossierBaselineProfile
  ): Promise<DossierBaselineProfile>;
}

export interface ScanRepository {
  createScan(scan: ScanRunRecord): Promise<ScanRunRecord>;
  findById(workspaceId: string, scanId: string): Promise<ScanRunRecord | null>;
  findByIdempotencyKey(
    workspaceId: string,
    idempotencyKey: string
  ): Promise<ScanRunRecord | null>;
  listByWorkspace(workspaceId: string): Promise<ScanRunRecord[]>;
  updateScanStatus(
    workspaceId: string,
    scanId: string,
    status: ScanRunRecord["status"],
    timestamps?: { startedAt?: string; completedAt?: string }
  ): Promise<ScanRunRecord>;
  cancelActiveScans(workspaceId: string): Promise<number>;
  upsertConnectorRun(run: ConnectorRunRecord): Promise<ConnectorRunRecord>;
  listConnectorRuns(workspaceId: string, scanId: string): Promise<ConnectorRunRecord[]>;
}

export interface EvidenceRepository {
  createEvidence(item: EvidenceItemRecord): Promise<EvidenceItemRecord>;
  findById(workspaceId: string, evidenceId: string): Promise<EvidenceItemRecord | null>;
  listByWorkspace(
    workspaceId: string,
    limit?: number,
    offset?: number
  ): Promise<EvidenceItemRecord[]>;
  existsAll(workspaceId: string, evidenceIds: string[]): Promise<boolean>;
}

export interface GraphRepository {
  createClaim(claim: ClaimRecord): Promise<ClaimRecord>;
  listClaims(workspaceId: string): Promise<ClaimRecord[]>;
  createHypothesis(h: EntityHypothesisRecord): Promise<EntityHypothesisRecord>;
  listHypotheses(workspaceId: string): Promise<EntityHypothesisRecord[]>;
  updateHypothesisStatus(
    workspaceId: string,
    hypothesisId: string,
    status: EntityHypothesisRecord["status"],
    rejectionReason?: string
  ): Promise<EntityHypothesisRecord>;
  createEdge(edge: GraphEdgeRecord): Promise<GraphEdgeRecord>;
  listEdges(workspaceId: string, asOf?: string): Promise<GraphEdgeRecord[]>;
}

export interface FindingRepository {
  createFinding(finding: FindingRecord): Promise<FindingRecord>;
  listFindings(workspaceId: string): Promise<FindingRecord[]>;
  createRecommendation(rec: RecommendationRecord): Promise<RecommendationRecord>;
  listRecommendations(workspaceId: string): Promise<RecommendationRecord[]>;
}

export interface ScenarioRepository {
  saveAssessment(assessment: ScenarioAssessmentRecord): Promise<ScenarioAssessmentRecord>;
  listAssessments(workspaceId: string): Promise<ScenarioAssessmentRecord[]>;
  findAssessmentByKey(
    workspaceId: string,
    scenarioKey: string
  ): Promise<ScenarioAssessmentRecord | null>;
  createSignal(signal: ScenarioSignalRecord): Promise<ScenarioSignalRecord>;
  listSignals(workspaceId: string): Promise<ScenarioSignalRecord[]>;
}

export interface DefenceRepository {
  upsertAction(action: DefenceActionRecord): Promise<DefenceActionRecord>;
  listActions(workspaceId: string): Promise<DefenceActionRecord[]>;
  appendPostureEvent(event: PostureEventRecord): Promise<PostureEventRecord>;
  listPostureEvents(workspaceId: string): Promise<PostureEventRecord[]>;
}

export interface AuditRepository {
  append(event: AuditEventRecord): Promise<void>;
  listByWorkspace(workspaceId: string, limit?: number): Promise<AuditEventRecord[]>;
}

export interface AssessmentRepository {
  save(record: PersistedIntelligenceAssessmentRecord): Promise<PersistedIntelligenceAssessmentRecord>;
  findById(workspaceId: string, assessmentId: string): Promise<PersistedIntelligenceAssessmentRecord | null>;
  findLatest(workspaceId: string): Promise<PersistedIntelligenceAssessmentRecord | null>;
  listByWorkspace(workspaceId: string, limit?: number): Promise<PersistedIntelligenceAssessmentRecord[]>;
}

export interface LifecycleRepository {
  upsert(record: ExposureLifecycleRecord): Promise<ExposureLifecycleRecord>;
  listByWorkspace(workspaceId: string): Promise<ExposureLifecycleRecord[]>;
}

export interface AdvisoryRepository {
  upsert(record: AdvisoryIntelligenceRecord): Promise<AdvisoryIntelligenceRecord>;
  listActive(): Promise<AdvisoryIntelligenceRecord[]>;
}

export interface PostureSnapshotRepository {
  append(record: PostureSnapshotRecord): Promise<PostureSnapshotRecord>;
  listByWorkspace(workspaceId: string, limit?: number): Promise<PostureSnapshotRecord[]>;
}

export interface InterventionRepository {
  create(record: InterventionOutcomeRecord): Promise<InterventionOutcomeRecord>;
  update(record: InterventionOutcomeRecord): Promise<InterventionOutcomeRecord>;
  findByDefenceActionId(workspaceId: string, defenceActionId: string): Promise<InterventionOutcomeRecord | null>;
  listByWorkspace(workspaceId: string): Promise<InterventionOutcomeRecord[]>;
}

export interface RepositoryBundle {
  workspaces: WorkspaceRepository;
  sessions: SessionRepository;
  consents: ConsentRepository;
  anchors: AnchorRepository;
  accounts: AccountRepository;
  scans: ScanRepository;
  evidence: EvidenceRepository;
  graph: GraphRepository;
  findings: FindingRepository;
  scenarios: ScenarioRepository;
  defences: DefenceRepository;
  audit: AuditRepository;
  assessments: AssessmentRepository;
  lifecycle: LifecycleRepository;
  advisories: AdvisoryRepository;
  postureSnapshots: PostureSnapshotRepository;
  interventions: InterventionRepository;
}
