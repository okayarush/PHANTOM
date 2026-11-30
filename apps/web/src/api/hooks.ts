import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, V1, del, get, patch, post } from "./client";
import type {
  Anchor,
  ArchivedS3ReportSummary,
  Assessment,
  AssessmentComparison,
  AssessmentHistoryItem,
  AssumptionsResponse,
  AwsIntegrationStatus,
  CloudWatchLogEntry,
  ConnectorProfile,
  ConsentRecord,
  CopilotAnswer,
  CopilotContextRef,
  CorrelationIntelligenceResponse,
  CounterfactualResult,
  DeclaredAccount,
  EvidenceItem,
  Finding,
  GraphResponse,
  IdentityMapResponse,
  IncidentSignal,
  IndiaAdvisory,
  LifecycleRecord,
  PostureDrift,
  PostureEvolution,
  PostureResponse,
  Recommendation,
  RetrievedS3Report,
  ScanMode,
  ScanResponse,
  ScenariosResponse,
  ScheduleResponse,
  WeaknessModel
} from "./types";

const stale = { staleTime: 15_000 };

/** Maps 404 NOT_FOUND to `null` so screens can render a calm empty state. */
async function orNull<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ApiError && e.isNotFound) return null;
    throw e;
  }
}

export const qk = {
  all: ["phantom"] as const
};

export function useLatestAssessment() {
  return useQuery({
    queryKey: ["assessment", "latest"],
    queryFn: () => orNull(get<{ assessment: Assessment }>(`${V1}/me/assessments/latest`)).then((r) => r?.assessment ?? null),
    ...stale
  });
}
export function useAssessmentHistory() {
  return useQuery({
    queryKey: ["assessment", "history"],
    queryFn: () => get<{ assessments: AssessmentHistoryItem[] }>(`${V1}/me/assessments`).then((r) => r.assessments),
    ...stale
  });
}
export function useAssessmentComparison(enabled: boolean) {
  return useQuery({
    queryKey: ["assessment", "compare"],
    enabled,
    queryFn: () => orNull(get<{ comparison: AssessmentComparison }>(`${V1}/me/assessments/compare`)).then((r) => r?.comparison ?? null),
    ...stale
  });
}
export function useConsent() {
  return useQuery({
    queryKey: ["consent"],
    queryFn: () => get<{ consent: ConsentRecord | null }>(`${V1}/me/consent`).then((r) => r.consent),
    ...stale
  });
}
export function useAnchors() {
  return useQuery({
    queryKey: ["anchors"],
    queryFn: () => get<{ anchors: Anchor[] }>(`${V1}/me/anchors`).then((r) => r.anchors),
    ...stale
  });
}
export function useAccounts() {
  return useQuery({
    queryKey: ["accounts"],
    queryFn: () => get<{ accounts: DeclaredAccount[] }>(`${V1}/me/accounts`).then((r) => r.accounts),
    ...stale
  });
}
export function useConnectors() {
  return useQuery({
    queryKey: ["connectors"],
    queryFn: () => get<{ connectors: ConnectorProfile[] }>(`${V1}/connectors/reliability`).then((r) => r.connectors),
    staleTime: 5 * 60_000
  });
}
export function useEvidence() {
  return useQuery({
    queryKey: ["evidence"],
    queryFn: () => get<{ items: EvidenceItem[] }>(`${V1}/me/evidence?limit=100`).then((r) => r.items),
    ...stale
  });
}
export function useFindings() {
  return useQuery({
    queryKey: ["findings"],
    queryFn: () => get<{ findings: Finding[] }>(`${V1}/me/findings`).then((r) => r.findings),
    ...stale
  });
}
export function useGraph(asOf?: string) {
  return useQuery({
    queryKey: ["graph", asOf ?? "now"],
    queryFn: () => get<GraphResponse>(`${V1}/me/graph${asOf ? `?as_of=${encodeURIComponent(asOf)}` : ""}`),
    ...stale
  });
}
export function useRecommendations() {
  return useQuery({
    queryKey: ["recommendations"],
    queryFn: () => get<{ recommendations: Recommendation[] }>(`${V1}/me/recommendations`).then((r) => r.recommendations),
    ...stale
  });
}
export function usePosture() {
  return useQuery({ queryKey: ["posture"], queryFn: () => get<PostureResponse>(`${V1}/me/posture`), ...stale });
}
export function usePostureEvolution() {
  return useQuery({
    queryKey: ["posture", "evolution"],
    queryFn: () => get<PostureEvolution>(`${V1}/me/posture/evolution`),
    ...stale
  });
}
export function usePostureDrift() {
  return useQuery({
    queryKey: ["posture", "drift"],
    queryFn: () => get<{ drift: PostureDrift }>(`${V1}/me/posture/drift`).then((r) => r.drift),
    ...stale
  });
}
export function useScenarios() {
  return useQuery({
    queryKey: ["scenarios"],
    queryFn: () => get<ScenariosResponse>(`${V1}/me/threat-scenarios`),
    ...stale
  });
}
export function useIncidentSignals() {
  return useQuery({
    queryKey: ["incident-signals"],
    queryFn: () => get<{ signals: IncidentSignal[] }>(`${V1}/me/incident-signals`).then((r) => r.signals),
    ...stale
  });
}
export function useDiscoveries() {
  return useQuery({
    queryKey: ["discoveries"],
    queryFn: () => get<{ discoveries: Array<Record<string, unknown>> }>(`${V1}/me/discoveries`).then((r) => r.discoveries),
    ...stale
  });
}
export function useLifecycle() {
  return useQuery({
    queryKey: ["lifecycle"],
    queryFn: () => get<{ lifecycle: LifecycleRecord[]; absenceCaveat: string }>(`${V1}/me/exposures/lifecycle`),
    ...stale
  });
}
export function useEffectiveness() {
  return useQuery({
    queryKey: ["effectiveness"],
    queryFn: () => get<{ outcomes: Array<Record<string, unknown>> }>(`${V1}/me/interventions/effectiveness`).then((r) => r.outcomes),
    ...stale
  });
}
export function useAssumptions() {
  return useQuery({
    queryKey: ["assumptions"],
    queryFn: () => get<AssumptionsResponse>(`${V1}/me/assumptions`),
    ...stale
  });
}
export function useSchedule() {
  return useQuery({
    queryKey: ["schedule"],
    queryFn: () => get<ScheduleResponse>(`${V1}/me/schedule`),
    retry: false,
    ...stale
  });
}

/** Invalidate everything derived from scans/assessments. */
function useRefreshIntelligence() {
  const qc = useQueryClient();
  return () => {
    for (const key of [
      "assessment",
      "findings",
      "graph",
      "recommendations",
      "posture",
      "scenarios",
      "discoveries",
      "lifecycle",
      "evidence",
      "effectiveness",
      "incident-signals",
      "identity-map",
      "correlation-intelligence"
    ]) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  };
}

export function useGenerateAssessment() {
  const refresh = useRefreshIntelligence();
  return useMutation({
    mutationFn: () => post<{ assessment: Assessment }>(`${V1}/me/assessments`).then((r) => r.assessment),
    onSuccess: refresh
  });
}

export function useRunScan() {
  const refresh = useRefreshIntelligence();
  return useMutation({
    mutationFn: (input: {
      anchorIds: string[];
      connectorIds: string[];
      mode: ScanMode;
      consentVersion: string;
    }) =>
      post<ScanResponse>(`${V1}/me/scans`, {
        anchor_ids: input.anchorIds,
        connector_ids: input.connectorIds,
        mode: input.mode,
        consent_version: input.consentVersion,
        idempotency_key: `ph-${crypto.randomUUID()}`
      }),
    onSuccess: refresh
  });
}

export function useSaveConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      anchorIds: string[];
      connectorIds: string[];
      allowSynthetic: boolean;
      allowHostedLlmReasoning?: boolean;
      scopeVersion?: string;
      policyVersion?: string;
    }) =>
      post<ConsentRecord>(`${V1}/me/consent`, {
        scope_version: input.scopeVersion ?? "2026.11.v1",
        policy_version: input.policyVersion ?? "2026.11.v1",
        allowed_anchor_ids: input.anchorIds,
        allowed_connector_ids: input.connectorIds,
        allow_synthetic_demo: input.allowSynthetic,
        ...(input.allowHostedLlmReasoning !== undefined
          ? { allow_hosted_llm_reasoning: input.allowHostedLlmReasoning }
          : {})
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["consent"] })
  });
}
export function useWithdrawConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      post<{ status: string }>(`${V1}/me/consent`, {
        scope_version: "2026.11.v1",
        policy_version: "2026.11.v1",
        allowed_anchor_ids: [],
        allowed_connector_ids: [],
        allow_synthetic_demo: false,
        withdraw: true
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["consent"] })
  });
}

export function useAnchorMutations() {
  const qc = useQueryClient();
  const inv = () => qc.invalidateQueries({ queryKey: ["anchors"] });
  return {
    add: useMutation({
      mutationFn: (i: { anchor_type: string; value: string }) => post<Anchor>(`${V1}/me/anchors`, i),
      onSuccess: inv
    }),
    challenge: useMutation({
      mutationFn: (id: string) => post<{ method: string; expires_at: string; demo_stub_notice?: string }>(`${V1}/me/anchors/${id}/challenge`, {}),
      onSuccess: inv
    }),
    verify: useMutation({
      mutationFn: (i: { id: string; code: string }) => post<Anchor>(`${V1}/me/anchors/${i.id}/verify`, { challenge_code: i.code }),
      onSuccess: inv
    }),
    remove: useMutation({ mutationFn: (id: string) => del(`${V1}/me/anchors/${id}`), onSuccess: inv })
  };
}

export function useAccountMutations() {
  const qc = useQueryClient();
  const inv = () => qc.invalidateQueries({ queryKey: ["accounts"] });
  return {
    add: useMutation({
      mutationFn: (i: {
        provider_class: string;
        label: string;
        criticality_class: string;
        depends_on_anchor_id?: string;
        dependency_types: string[];
      }) => post<DeclaredAccount>(`${V1}/me/accounts`, i),
      onSuccess: inv
    }),
    remove: useMutation({ mutationFn: (id: string) => del(`${V1}/me/accounts/${id}`), onSuccess: inv })
  };
}

export function useUpdateAssumptions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: Record<string, boolean>) => patch<AssumptionsResponse>(`${V1}/me/assumptions`, p),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["assumptions"] })
  });
}

export function useHypothesisFeedback() {
  const refresh = useRefreshIntelligence();
  return useMutation({
    mutationFn: (i: { id: string; decision: "confirm" | "reject_not_me" | "uncertain" }) =>
      post(`${V1}/me/hypotheses/${i.id}/feedback`, { decision: i.decision }),
    onSuccess: refresh
  });
}

export function useClaimDefence() {
  const refresh = useRefreshIntelligence();
  return useMutation({
    mutationFn: (i: { actionTemplateId: string; proofSummary?: string }) =>
      post(`${V1}/me/defences`, {
        action_template_id: i.actionTemplateId,
        ...(i.proofSummary ? { proof_summary: i.proofSummary } : {})
      }),
    onSuccess: refresh
  });
}

export function useSimulate() {
  return useMutation({
    mutationFn: (controlKeys: string[]) =>
      post<{ outcomeBasis: "MODELLED_OUTCOME"; verifiedRealWorldChange: false; simulations: CounterfactualResult[] }>(
        `${V1}/me/counterfactuals/simulate`,
        { control_keys: controlKeys }
      )
  });
}

export function useScanDetail(id: string | null) {
  return useQuery({
    queryKey: ["scan", id],
    enabled: !!id,
    queryFn: () => get<ScanResponse>(`${V1}/me/scans/${id}`),
    ...stale
  });
}

export function useIdentityMap(asOf?: string) {
  return useQuery({
    queryKey: ["identity-map", asOf ?? "now"],
    queryFn: () =>
      get<IdentityMapResponse>(
        `${V1}/me/identity-map${asOf ? `?as_of=${encodeURIComponent(asOf)}` : ""}`
      ),
    ...stale
  });
}

export function useWeaknesses() {
  return useQuery({
    queryKey: ["weaknesses"],
    queryFn: () => get<{ weaknesses: WeaknessModel }>(`${V1}/me/weaknesses`).then((r) => r.weaknesses),
    ...stale
  });
}

export function usePreventivePlan() {
  return useQuery({
    queryKey: ["preventive-plan"],
    queryFn: () =>
      get<{ preventivePlan: Assessment["preventivePlan"] }>(`${V1}/me/preventive-plan`).then(
        (r) => r.preventivePlan ?? null
      ),
    ...stale
  });
}

export function useAdvisories() {
  return useQuery({
    queryKey: ["advisories"],
    queryFn: () =>
      get<{ advisories: IndiaAdvisory[] }>(`${V1}/advisories/india`).then((r) => r.advisories),
    staleTime: 5 * 60_000
  });
}

export function useCorrelationIntelligence() {
  return useQuery({
    queryKey: ["correlation-intelligence"],
    queryFn: () =>
      get<CorrelationIntelligenceResponse>(`${V1}/me/correlation-intelligence`).then((r) => ({
        ...r,
        // Cross-source discoveries can arrive without an id; give them a stable one for the UI.
        briefings: (r.briefings ?? []).map((b, i) =>
          b.id ? b : { ...b, id: `disc_${i}_${(b.title ?? "briefing").toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40)}` }
        )
      })),
    ...stale
  });
}

export function useCopilotAnswer() {
  return useMutation({
    mutationFn: (input: {
      question: string;
      context: CopilotContextRef;
      history: Array<{ role: "user" | "assistant"; content: string }>;
    }) => post<CopilotAnswer>(`${V1}/me/copilot/answer`, input)
  });
}

export function useAnalyzeArtifact() {
  return useMutation({
    mutationFn: (input: { kind: "url" | "message"; value: string; channel?: "sms" | "whatsapp" | "email" | "other" }) =>
      post<Record<string, unknown>>(`${V1}/me/incident-signals/analyze-artifact`, input)
  });
}

export function useAwsStatus(probe = false) {
  return useQuery({
    queryKey: ["aws-status", probe],
    queryFn: () => get<{ status: AwsIntegrationStatus }>(`${V1}/me/aws/status${probe ? "?probe=true" : ""}`).then((r) => r.status),
    ...stale
  });
}

export function useAwsReports(enabled: boolean) {
  return useQuery({
    queryKey: ["aws-reports"],
    queryFn: () => get<{ reports: ArchivedS3ReportSummary[] }>(`${V1}/me/aws/reports`).then((r) => r.reports),
    enabled,
    ...stale
  });
}

export function useArchiveReportToS3() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => post<{ archived: ArchivedS3ReportSummary }>(`${V1}/me/aws/reports/archive`, {}).then((r) => r.archived),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["aws-reports"] })
  });
}

export function useRetrieveS3Report() {
  return useMutation({
    mutationFn: (key: string) =>
      get<{ report: RetrievedS3Report }>(`${V1}/me/aws/reports/retrieve?key=${encodeURIComponent(key)}`).then((r) => r.report)
  });
}

export function useEmitCloudWatchEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (note?: string) =>
      post<{ emitted: { accepted: boolean; timestamp: string } }>(`${V1}/me/aws/telemetry/emit`, {
        event_type: "ui_verification_ping",
        ...(note ? { note } : {})
      }).then((r) => r.emitted),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["aws-logs"] })
  });
}

export function useCloudWatchLogs(enabled: boolean) {
  return useQuery({
    queryKey: ["aws-logs"],
    queryFn: () => get<{ events: CloudWatchLogEntry[] }>(`${V1}/me/aws/telemetry/logs?limit=10`).then((r) => r.events),
    enabled,
    ...stale
  });
}
