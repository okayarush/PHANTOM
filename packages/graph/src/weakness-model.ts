import type {
  AccountDeclarationRecord,
  AnchorRecord,
  CriticalityClass,
  ProviderClass,
  ResilienceClass
} from "@phantom/domain";
import type { EvaluateAlaOutput } from "@phantom/ala";

export interface TransitiveHubExposure {
  hubId: string;
  hubKind: "anchor" | "account";
  displayLabel: string;
  directDependentCount: number;
  transitiveDependentCount: number;
  transitiveAccountIds: string[];
  criticalClassesReached: CriticalityClass[];
  isSinglePointOfFailure: boolean;
  spofReason?: string;
}

export interface CorrelatedBarrierFinding {
  accountId: string;
  accountLabel: string;
  providerClass: ProviderClass;
  nominalResilienceClass: ResilienceClass;
  effectiveResilienceClass: ResilienceClass;
  correlatedBarrierCollapse: boolean;
  sharedRootHubId?: string;
  sharedRootLabel?: string;
  nominalBarrierCount: number;
  effectiveBarrierCount: number;
  explanation: string;
}

export interface TierProximityMarginItem {
  accountId: string;
  accountLabel: string;
  providerClass: ProviderClass;
  currentResilienceClass: ResilienceClass;
  unobservedKnowledgeGapsToK0: number;
  closestCollapsingRouteId?: string;
  warning: string;
}

export interface StructuralWeaknessModel {
  workspaceId: string;
  computedAt: string;
  hubs: TransitiveHubExposure[];
  spofHubCount: number;
  maxTransitiveBlastRadius: number;
  correlatedBarriers: CorrelatedBarrierFinding[];
  correlatedCollapseCount: number;
  tierProximityMargins: TierProximityMarginItem[];
  oneExposureAwayCount: number;
}

export interface ComputeWeaknessModelInput {
  workspaceId: string;
  anchors: AnchorRecord[];
  accounts: AccountDeclarationRecord[];
  alaResults: EvaluateAlaOutput[];
  nowIso?: string;
}

function downgradeResilienceForCollapse(
  nominal: ResilienceClass,
  effectiveBarriers: number
): ResilienceClass {
  if (nominal === "UNMODELLABLE") return "UNMODELLABLE";
  if (effectiveBarriers <= 1 && (nominal === "R4" || nominal === "R3")) {
    return "R3";
  }
  return nominal;
}

/**
 * Computes multi-hop identity dependency blast radius, Single-Point-of-Failure (SPOF) choke points,
 * correlated-barrier collapse ("false R4" detection), and tier-proximity margins (J.1).
 * Strictly defensive and condition-based (N5, N9, N15).
 */
export function computeWeaknessModel(
  input: ComputeWeaknessModelInput
): StructuralWeaknessModel {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const verifiedAnchors = input.anchors.filter(
    (a) => a.workspaceId === input.workspaceId && a.status === "verified"
  );
  const accounts = input.accounts.filter((a) => a.workspaceId === input.workspaceId);

  // Build directed dependency adjacency: hubId -> dependent accountIds
  const adjacency = new Map<string, Set<string>>();
  const addEdge = (fromId: string, toId: string): void => {
    let set = adjacency.get(fromId);
    if (!set) {
      set = new Set<string>();
      adjacency.set(fromId, set);
    }
    set.add(toId);
  };

  for (const acc of accounts) {
    if (acc.dependsOnAnchorId) {
      addEdge(acc.dependsOnAnchorId, acc.id);
    }
  }

  // Multi-hop hub-to-account chains:
  // primary_email hubs act as recovery/OTP bridges to banking, cloud, social, and commerce accounts
  // when those accounts declare recovery-channel or notification-channel dependencies.
  const primaryEmailAccounts = accounts.filter((a) => a.providerClass === "primary_email");
  for (const emailAcc of primaryEmailAccounts) {
    for (const acc of accounts) {
      if (acc.id === emailAcc.id) continue;
      const usesRecoveryBridge =
        acc.dependencyTypes.includes("recovery-channel") ||
        acc.providerClass === "banking_access" ||
        acc.providerClass === "cloud_appstore" ||
        acc.providerClass === "social_professional";
      if (usesRecoveryBridge) {
        addEdge(emailAcc.id, acc.id);
      }
    }
  }

  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const hubs: TransitiveHubExposure[] = [];

  const traverse = (startId: string): { direct: number; transitive: string[] } => {
    const directSet = adjacency.get(startId) ?? new Set<string>();
    const visited = new Set<string>();
    const queue = Array.from(directSet);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (visited.has(curr)) continue;
      visited.add(curr);
      const next = adjacency.get(curr);
      if (next) {
        for (const n of next) {
          if (!visited.has(n)) queue.push(n);
        }
      }
    }
    return {
      direct: directSet.size,
      transitive: Array.from(visited).sort()
    };
  };

  for (const anchor of verifiedAnchors) {
    const { direct, transitive } = traverse(anchor.id);
    if (transitive.length === 0) continue;
    const criticalClasses = Array.from(
      new Set(
        transitive
          .map((id) => accountById.get(id)?.criticalityClass)
          .filter((c): c is CriticalityClass => Boolean(c))
      )
    ).sort();
    const isSpof = criticalClasses.length >= 2 || transitive.length >= 3;
    hubs.push({
      hubId: anchor.id,
      hubKind: "anchor",
      displayLabel: anchor.displayLabel,
      directDependentCount: direct,
      transitiveDependentCount: transitive.length,
      transitiveAccountIds: transitive,
      criticalClassesReached: criticalClasses,
      isSinglePointOfFailure: isSpof,
      spofReason: isSpof
        ? `Controls ${transitive.length} transitive account(s) across ${criticalClasses.length} critical class(es).`
        : undefined
    });
  }

  for (const emailAcc of primaryEmailAccounts) {
    const { direct, transitive } = traverse(emailAcc.id);
    if (transitive.length === 0) continue;
    const criticalClasses = Array.from(
      new Set(
        transitive
          .map((id) => accountById.get(id)?.criticalityClass)
          .filter((c): c is CriticalityClass => Boolean(c))
      )
    ).sort();
    const isSpof = criticalClasses.length >= 2 || transitive.length >= 3;
    hubs.push({
      hubId: emailAcc.id,
      hubKind: "account",
      displayLabel: emailAcc.label,
      directDependentCount: direct,
      transitiveDependentCount: transitive.length,
      transitiveAccountIds: transitive,
      criticalClassesReached: criticalClasses,
      isSinglePointOfFailure: isSpof,
      spofReason: isSpof
        ? `Primary email hub bridges recovery for ${transitive.length} downstream account(s).`
        : undefined
    });
  }

  hubs.sort((a, b) => b.transitiveDependentCount - a.transitiveDependentCount);

  // Correlated Barrier Collapse ("False R4" detection) & Tier-Proximity Margin
  const correlatedBarriers: CorrelatedBarrierFinding[] = [];
  const tierProximityMargins: TierProximityMarginItem[] = [];

  for (const ala of input.alaResults) {
    const acc = accountById.get(ala.accountId);
    if (!acc) continue;

    // Check if account depends on a mobile anchor AND its email hub also depends on the SAME mobile anchor
    const accAnchorId = acc.dependsOnAnchorId;
    const primaryEmailOnSamePhone = primaryEmailAccounts.find(
      (e) => e.id !== acc.id && e.dependsOnAnchorId && e.dependsOnAnchorId === accAnchorId
    );
    const hasBothMobileAndEmailBarriers = ala.routes.some(
      (r) =>
        r.barrierNames.includes("registered_mobile_control") &&
        (r.barrierNames.includes("backup_email_control") ||
          r.barrierNames.includes("registered_device_binding"))
    );

    const nominalBarriers =
      ala.routes.length > 0
        ? Math.min(...ala.routes.map((r) => r.independentPossessionBarriers))
        : 0;

    if (primaryEmailOnSamePhone && hasBothMobileAndEmailBarriers && nominalBarriers >= 2) {
      const rootAnchor = verifiedAnchors.find((a) => a.id === accAnchorId);
      const effectiveBarriers = Math.max(1, nominalBarriers - 1);
      const effectiveClass = downgradeResilienceForCollapse(
        ala.resilienceClass,
        effectiveBarriers
      );
      correlatedBarriers.push({
        accountId: acc.id,
        accountLabel: acc.label,
        providerClass: acc.providerClass,
        nominalResilienceClass: ala.resilienceClass,
        effectiveResilienceClass: effectiveClass,
        correlatedBarrierCollapse: true,
        sharedRootHubId: accAnchorId,
        sharedRootLabel: rootAnchor?.displayLabel,
        nominalBarrierCount: nominalBarriers,
        effectiveBarrierCount: effectiveBarriers,
        explanation: `Nominal barriers appear independent in the generic RFM, but both this account and its primary email recovery hub (${primaryEmailOnSamePhone.label}) terminate on the same mobile anchor (${rootAnchor?.displayLabel ?? accAnchorId}).`
      });
    }

    // Tier-proximity margin: count unmet knowledge conditions on routes with 0 possession barriers
    const nearCollapseRoutes = ala.routes.filter(
      (r) => !r.hasUnknownRequiredCondition && r.independentPossessionBarriers === 0
    );
    if (nearCollapseRoutes.length > 0) {
      let minGaps = Number.POSITIVE_INFINITY;
      let closestRouteId: string | undefined;
      for (const r of nearCollapseRoutes) {
        const unmetK0 = r.conditions.filter(
          (c) => c.required && c.factorType === "knowledge" && c.statesByTier.K0 === "unmet"
        ).length;
        if (unmetK0 < minGaps) {
          minGaps = unmetK0;
          closestRouteId = r.routeId;
        }
      }
      if (Number.isFinite(minGaps) && minGaps > 0 && minGaps <= 2) {
        tierProximityMargins.push({
          accountId: acc.id,
          accountLabel: acc.label,
          providerClass: acc.providerClass,
          currentResilienceClass: ala.resilienceClass,
          unobservedKnowledgeGapsToK0: minGaps,
          closestCollapsingRouteId: closestRouteId,
          warning: `Route ${closestRouteId} is ${minGaps} unobserved knowledge attribute(s) away from collapsing at K0.`
        });
      }
    }
  }

  return {
    workspaceId: input.workspaceId,
    computedAt: nowIso,
    hubs,
    spofHubCount: hubs.filter((h) => h.isSinglePointOfFailure).length,
    maxTransitiveBlastRadius: hubs[0]?.transitiveDependentCount ?? 0,
    correlatedBarriers,
    correlatedCollapseCount: correlatedBarriers.length,
    tierProximityMargins,
    oneExposureAwayCount: tierProximityMargins.filter(
      (m) => m.unobservedKnowledgeGapsToK0 === 1
    ).length
  };
}
