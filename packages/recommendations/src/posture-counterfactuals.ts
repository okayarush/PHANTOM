import type { ControlTemplate } from "@phantom/controls";
import type { EffortBand, ResilienceClass } from "@phantom/domain";
import type { AlaRouteState } from "./counterfactual.js";

export type PostureCounterfactualKind =
  | "secure_exposed_account"
  | "strengthen_recovery_dependency"
  | "decouple_public_identifier";

export interface PostureCounterfactualOutcome {
  scenarioKind: PostureCounterfactualKind;
  actionTemplateId: string;
  title: string;
  outcomeBasis: "MODELLED_OUTCOME";
  verifiedRealWorldChange: false;
  affectedAccountCount: number;
  affectedRouteCount: number;
  beforeWeakestResilience: ResilienceClass;
  afterWeakestResilience: ResilienceClass;
  summary: string;
  effortBand: EffortBand;
  officialSourceRefs: string[];
}

export interface SimulatePostureCounterfactualsInput {
  routes: AlaRouteState[];
  controls: ControlTemplate[];
  exposedAccountIds?: string[];
  publicIdentifierCount?: number;
}

const RESILIENCE_ORDER: Record<ResilienceClass, number> = {
  R0: 0,
  R1: 1,
  R2: 2,
  R3: 3,
  R4: 4,
  UNMODELLABLE: 5
};

function weakestResilience(routes: readonly AlaRouteState[]): ResilienceClass {
  const modellable = routes.filter((r) => r.resilienceClass !== "UNMODELLABLE");
  if (modellable.length === 0) {
    return routes.length > 0 ? "UNMODELLABLE" : "R0";
  }
  let weakest = modellable[0]!;
  for (const r of modellable) {
    if (RESILIENCE_ORDER[r.resilienceClass] < RESILIENCE_ORDER[weakest.resilienceClass]) {
      weakest = r;
    }
  }
  return weakest.resilienceClass;
}

function upgradeResilience(current: ResilienceClass, delta: number): ResilienceClass {
  if (current === "UNMODELLABLE" || delta <= 0) return current;
  const order: ResilienceClass[] = ["R0", "R1", "R2", "R3", "R4"];
  const idx = order.indexOf(current);
  if (idx === -1) return current;
  return order[Math.min(order.length - 1, idx + delta)]!;
}

function findControl(
  controls: readonly ControlTemplate[],
  preferredKeys: readonly string[]
): ControlTemplate | undefined {
  for (const key of preferredKeys) {
    const found = controls.find((c) => c.control_key === key);
    if (found) return found;
  }
  return controls[0];
}

/**
 * Simulates the 3 posture counterfactual families in memory without mutating caller state:
 * - secure_exposed_account
 * - strengthen_recovery_dependency
 * - decouple_public_identifier
 * Every outcome carries outcomeBasis: "MODELLED_OUTCOME" and verifiedRealWorldChange: false.
 */
export function simulatePostureCounterfactuals(
  input: SimulatePostureCounterfactualsInput
): PostureCounterfactualOutcome[] {
  const beforeWeakest = weakestResilience(input.routes);
  const exposedSet = new Set(input.exposedAccountIds ?? []);

  // 1. secure_exposed_account
  const secureControl = findControl(input.controls, [
    "rotate_compromised_credentials_and_enable_passkeys",
    "review_bank_and_psp_security_controls"
  ]);
  const exposedRoutes =
    exposedSet.size > 0
      ? input.routes.filter((r) => exposedSet.has(r.accountId))
      : input.routes.filter((r) => !r.rfmStale && r.rfmConfidence >= 0.5 && r.resilienceClass !== "R4");
  const secureAffectedAccounts = new Set(exposedRoutes.map((r) => r.accountId)).size;
  const secureAfterRoutes = input.routes.map((r) => {
    const isTarget = exposedRoutes.some((er) => er.routeId === r.routeId);
    const usable = !r.rfmStale && r.rfmConfidence >= 0.5;
    return isTarget && usable
      ? { ...r, resilienceClass: upgradeResilience(r.resilienceClass, 1) }
      : { ...r };
  });
  const secureAfterWeakest = weakestResilience(secureAfterRoutes);

  // 2. strengthen_recovery_dependency
  const recoveryControl = findControl(input.controls, [
    "decouple_sms_recovery_to_authenticator_or_passkey",
    "enable_sim_lock_and_operator_port_protection"
  ]);
  const recoveryRoutes = input.routes.filter(
    (r) => r.dependencyTypes.includes("OTP") || r.dependencyTypes.includes("recovery-channel")
  );
  const recoveryAffectedAccounts = new Set(recoveryRoutes.map((r) => r.accountId)).size;
  const recoveryAfterRoutes = input.routes.map((r) => {
    const isTarget = recoveryRoutes.some((rr) => rr.routeId === r.routeId);
    const usable = !r.rfmStale && r.rfmConfidence >= 0.5;
    return isTarget && usable
      ? { ...r, resilienceClass: upgradeResilience(r.resilienceClass, 1) }
      : { ...r };
  });
  const recoveryAfterWeakest = weakestResilience(recoveryAfterRoutes);

  // 3. decouple_public_identifier
  const decoupleControl = findControl(input.controls, [
    "reduce_public_contact_and_document_exposure",
    "decouple_sms_recovery_to_authenticator_or_passkey"
  ]);
  const decoupleRoutes = input.routes.filter((r) =>
    r.dependencyTypes.includes("recovery-channel") || r.dependencyTypes.includes("messaging-identity")
  );
  const decoupleAffectedAccounts = new Set(decoupleRoutes.map((r) => r.accountId)).size;
  const decoupleAfterRoutes = input.routes.map((r) => {
    const isTarget = decoupleRoutes.some((dr) => dr.routeId === r.routeId);
    const usable = !r.rfmStale && r.rfmConfidence >= 0.5;
    return isTarget && usable
      ? { ...r, resilienceClass: upgradeResilience(r.resilienceClass, 1) }
      : { ...r };
  });
  const decoupleAfterWeakest = weakestResilience(decoupleAfterRoutes);

  return [
    {
      scenarioKind: "secure_exposed_account",
      actionTemplateId:
        secureControl?.control_key ?? "rotate_compromised_credentials_and_enable_passkeys",
      title:
        secureControl?.title ?? "Secure exposed accounts with unique credentials and passkeys",
      outcomeBasis: "MODELLED_OUTCOME",
      verifiedRealWorldChange: false,
      affectedAccountCount: secureAffectedAccounts,
      affectedRouteCount: exposedRoutes.length,
      beforeWeakestResilience: beforeWeakest,
      afterWeakestResilience: secureAfterWeakest,
      summary: `Modelled outcome: securing ${secureAffectedAccounts} exposed account(s) across ${exposedRoutes.length} route(s) shifts weakest modelled resilience from ${beforeWeakest} to ${secureAfterWeakest}. Not a verified real-world change.`,
      effortBand: secureControl?.effort_band ?? "medium",
      officialSourceRefs: secureControl ? [...secureControl.official_source_refs] : []
    },
    {
      scenarioKind: "strengthen_recovery_dependency",
      actionTemplateId:
        recoveryControl?.control_key ?? "decouple_sms_recovery_to_authenticator_or_passkey",
      title:
        recoveryControl?.title ??
        "Strengthen SMS/recovery dependencies with authenticator or passkey barriers",
      outcomeBasis: "MODELLED_OUTCOME",
      verifiedRealWorldChange: false,
      affectedAccountCount: recoveryAffectedAccounts,
      affectedRouteCount: recoveryRoutes.length,
      beforeWeakestResilience: beforeWeakest,
      afterWeakestResilience: recoveryAfterWeakest,
      summary: `Modelled outcome: strengthening recovery dependencies across ${recoveryRoutes.length} route(s) (${recoveryAffectedAccounts} account(s)) shifts weakest modelled resilience from ${beforeWeakest} to ${recoveryAfterWeakest}. Not a verified real-world change.`,
      effortBand: recoveryControl?.effort_band ?? "medium",
      officialSourceRefs: recoveryControl ? [...recoveryControl.official_source_refs] : []
    },
    {
      scenarioKind: "decouple_public_identifier",
      actionTemplateId:
        decoupleControl?.control_key ?? "reduce_public_contact_and_document_exposure",
      title:
        decoupleControl?.title ??
        "Decouple publicly exposed identifiers from account recovery and sign-in",
      outcomeBasis: "MODELLED_OUTCOME",
      verifiedRealWorldChange: false,
      affectedAccountCount: decoupleAffectedAccounts,
      affectedRouteCount: decoupleRoutes.length,
      beforeWeakestResilience: beforeWeakest,
      afterWeakestResilience: decoupleAfterWeakest,
      summary: `Modelled outcome: decoupling ${input.publicIdentifierCount ?? decoupleRoutes.length} publicly exposed identifier path(s) across ${decoupleAffectedAccounts} account(s) shifts weakest modelled resilience from ${beforeWeakest} to ${decoupleAfterWeakest}. Not a verified real-world change.`,
      effortBand: decoupleControl?.effort_band ?? "medium",
      officialSourceRefs: decoupleControl ? [...decoupleControl.official_source_refs] : []
    }
  ];
}
