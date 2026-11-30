import type {
  AccountDeclarationRecord,
  AnchorRecord,
  CriticalityClass,
  DependencyType,
  ProviderClass
} from "@phantom/domain";

export interface PossessionChainEdge {
  fromAnchorId: string;
  toAccountId: string;
  providerClass: ProviderClass;
  criticalityClass: CriticalityClass;
  dependencyTypes: DependencyType[];
  basis: "user_declared";
  confidence: number;
  lastVerifiedAt?: string;
}

export interface MobileHubBlastRadius {
  anchorId: string;
  displayLabel: string;
  dependentAccountCount: number;
  dependentAccounts: Array<{
    accountId: string;
    label: string;
    providerClass: ProviderClass;
    criticalityClass: CriticalityClass;
    dependencyTypes: DependencyType[];
  }>;
  dependentCriticalClasses: CriticalityClass[];
  dependentProviderClasses: ProviderClass[];
  dependencyTypesPresent: DependencyType[];
  confidence: number;
  basis: "user_declared";
  lastVerifiedAt?: string;
}

export interface PossessionChainBlastRadiusResult {
  hubs: MobileHubBlastRadius[];
  edges: PossessionChainEdge[];
  totalDependentAccountCount: number;
  dependentCriticalAccountClasses: CriticalityClass[];
  dependentProviderClasses: ProviderClass[];
  coverageNote: string;
}

/**
 * Models each verified mobile number anchor as a hub node with user-declared
 * dependent account classes (§16.6). Never infers undeclared accounts and
 * never estimates financial loss or compromise probability.
 */
export function computePossessionChainBlastRadius(
  anchors: AnchorRecord[],
  accounts: AccountDeclarationRecord[]
): PossessionChainBlastRadiusResult {
  const verifiedPhoneHubs = anchors
    .filter((a) => a.anchorType === "phone" && a.status === "verified")
    .sort((a, b) => a.id.localeCompare(b.id));

  const hubs: MobileHubBlastRadius[] = [];
  const edges: PossessionChainEdge[] = [];
  const allCriticalClasses = new Set<CriticalityClass>();
  const allProviderClasses = new Set<ProviderClass>();
  const allDependentAccountIds = new Set<string>();

  for (const hub of verifiedPhoneHubs) {
    const linkedAccounts = accounts
      .filter((acc) => acc.workspaceId === hub.workspaceId && acc.dependsOnAnchorId === hub.id)
      .sort((a, b) => a.id.localeCompare(b.id));

    const hubCriticalClasses = new Set<CriticalityClass>();
    const hubProviderClasses = new Set<ProviderClass>();
    const hubDependencyTypes = new Set<DependencyType>();

    const dependentAccounts = linkedAccounts.map((acc) => {
      hubCriticalClasses.add(acc.criticalityClass);
      hubProviderClasses.add(acc.providerClass);
      allCriticalClasses.add(acc.criticalityClass);
      allProviderClasses.add(acc.providerClass);
      allDependentAccountIds.add(acc.id);

      for (const depType of acc.dependencyTypes) {
        hubDependencyTypes.add(depType);
      }

      edges.push({
        fromAnchorId: hub.id,
        toAccountId: acc.id,
        providerClass: acc.providerClass,
        criticalityClass: acc.criticalityClass,
        dependencyTypes: [...acc.dependencyTypes],
        basis: "user_declared",
        confidence: 0.9,
        lastVerifiedAt: hub.verifiedAt
      });

      return {
        accountId: acc.id,
        label: acc.label,
        providerClass: acc.providerClass,
        criticalityClass: acc.criticalityClass,
        dependencyTypes: [...acc.dependencyTypes]
      };
    });

    hubs.push({
      anchorId: hub.id,
      displayLabel: hub.displayLabel,
      dependentAccountCount: dependentAccounts.length,
      dependentAccounts,
      dependentCriticalClasses: Array.from(hubCriticalClasses).sort(),
      dependentProviderClasses: Array.from(hubProviderClasses).sort(),
      dependencyTypesPresent: Array.from(hubDependencyTypes).sort(),
      confidence: 0.9,
      basis: "user_declared",
      lastVerifiedAt: hub.verifiedAt
    });
  }

  const criticalList = Array.from(allCriticalClasses).sort();
  const providerList = Array.from(allProviderClasses).sort();

  const coverageNote =
    verifiedPhoneHubs.length === 0
      ? "No verified mobile number anchor declared in this workspace."
      : `${allDependentAccountIds.size} user-declared account(s) across ${criticalList.length} critical class(es) depend on ${verifiedPhoneHubs.length} verified mobile number hub(s).`;

  return {
    hubs,
    edges,
    totalDependentAccountCount: allDependentAccountIds.size,
    dependentCriticalAccountClasses: criticalList,
    dependentProviderClasses: providerList,
    coverageNote
  };
}
