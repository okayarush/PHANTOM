import type {
  ConfidenceBand,
  CriticalityClass,
  DefenceActionRecord,
  ProvenanceClass,
  ResilienceClass,
  SeverityLevel
} from "@phantom/domain";

export type FreshnessSourceClass =
  | "live_public_webpage"
  | "archive_capture"
  | "certificate_registration"
  | "public_commit"
  | "breach_catalogue"
  | "user_attested_defence";

export const SOURCE_HALF_LIFE_DAYS: Record<FreshnessSourceClass, number> = {
  live_public_webpage: 90,
  archive_capture: 180,
  certificate_registration: 180,
  public_commit: 365,
  breach_catalogue: 730,
  user_attested_defence: 90
};

const SEVERITY_ORDER: readonly SeverityLevel[] = [
  "Low",
  "Low-Medium",
  "Medium",
  "High",
  "Critical"
];

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * §8.6 / §15.2: Confidence = min(resolution_tier_confidence, source_reliability, rfm_confidence).
 * Never averages away a weak component.
 */
export function computeConfidence(
  resolutionTierConfidence: number,
  sourceReliability: number,
  rfmConfidence: number
): number {
  return round4(
    clamp01(Math.min(resolutionTierConfidence, sourceReliability, rfmConfidence))
  );
}

export function getConfidenceBand(confidence: number): ConfidenceBand {
  if (confidence >= 0.85) return "High";
  if (confidence >= 0.6) return "Medium";
  return "Low";
}

export interface ComputeFreshnessInput {
  sourceClass: FreshnessSourceClass;
  observedAt?: string;
  now?: string;
  archiveOnly?: boolean;
}

/**
 * §8.7 / §15.3: Exponential decay on observedAt with source half-life and 0.5 archive multiplier.
 * Returns null (unknown) if observedAt is missing; never substitutes retrieval time.
 */
export function computeFreshness(input: ComputeFreshnessInput): number | null {
  if (!input.observedAt) {
    return null;
  }

  const observedMs = Date.parse(input.observedAt);
  const nowMs = input.now ? Date.parse(input.now) : Date.now();
  if (Number.isNaN(observedMs) || Number.isNaN(nowMs)) {
    return null;
  }

  const ageDays = Math.max(0, (nowMs - observedMs) / 86_400_000);
  const halfLifeDays = SOURCE_HALF_LIFE_DAYS[input.sourceClass];
  const multiplier =
    input.archiveOnly === true || input.sourceClass === "archive_capture" ? 0.5 : 1.0;

  return round4(Math.pow(2, -ageDays / halfLifeDays) * multiplier);
}

function stepDownSeverity(level: SeverityLevel): SeverityLevel {
  const idx = SEVERITY_ORDER.indexOf(level);
  if (idx <= 0) return "Low";
  return SEVERITY_ORDER[idx - 1] ?? "Low";
}

function capSeverity(level: SeverityLevel, maxLevel: SeverityLevel): SeverityLevel {
  const idx = SEVERITY_ORDER.indexOf(level);
  const maxIdx = SEVERITY_ORDER.indexOf(maxLevel);
  return idx > maxIdx ? maxLevel : level;
}

function baseSeverityFromMatrix(
  criticalityClass: CriticalityClass,
  resilienceClass: ResilienceClass
): SeverityLevel {
  if (resilienceClass === "UNMODELLABLE") {
    switch (criticalityClass) {
      case "primary_email_hub":
      case "telecom_number":
      case "payments":
        return "Medium";
      case "messaging":
        return "Low-Medium";
      case "social":
      case "commerce":
        return "Low";
    }
  }

  switch (criticalityClass) {
    case "primary_email_hub":
    case "telecom_number":
    case "payments":
      switch (resilienceClass) {
        case "R0":
        case "R1":
          return "Critical";
        case "R2":
          return "High";
        case "R3":
          return "Medium";
        case "R4":
          return "Low-Medium";
      }
    case "messaging":
      switch (resilienceClass) {
        case "R0":
        case "R1":
          return "High";
        case "R2":
          return "Medium";
        case "R3":
          return "Low-Medium";
        case "R4":
          return "Low";
      }
    case "social":
      switch (resilienceClass) {
        case "R0":
        case "R1":
          return "High";
        case "R2":
          return "Medium";
        case "R3":
        case "R4":
          return "Low";
      }
    case "commerce":
      switch (resilienceClass) {
        case "R0":
        case "R1":
        case "R2":
          return "Medium";
        case "R3":
        case "R4":
          return "Low";
      }
  }
}

export interface ComputeSeverityInput {
  criticalityClass: CriticalityClass;
  resilienceClass: ResilienceClass;
  confidence: number;
  rfmConfidence: number;
  staleOnly?: boolean;
  staleModelCap?: boolean;
  provenanceClass: ProvenanceClass;
  hasContradiction?: boolean;
}

/**
 * §15.4 Severity matrix with deterministic caps/downgrades for low confidence,
 * stale models (>365d), demo provenance (PLANTED/SYNTHETIC), and contradictions.
 */
export function computeSeverity(input: ComputeSeverityInput): SeverityLevel {
  let severity = baseSeverityFromMatrix(
    input.criticalityClass,
    input.resilienceClass
  );

  // Downgrade one level for low confidence or stale-only evidence
  if (input.confidence < 0.6 || input.staleOnly === true) {
    severity = stepDownSeverity(severity);
  }

  // Downgrade one level and never emit Critical for demo/synthetic provenance (§15.4)
  if (input.provenanceClass === "PLANTED" || input.provenanceClass === "SYNTHETIC") {
    severity = stepDownSeverity(severity);
    severity = capSeverity(severity, "High");
  }

  // AT-035: RFM confidence < 0.5 caps severity at Medium
  if (input.rfmConfidence < 0.5) {
    severity = capSeverity(severity, "Medium");
  }

  // §16.7: RFM > 365 days without independent review prevents High/Critical
  if (input.staleModelCap === true) {
    severity = capSeverity(severity, "Medium");
  }

  // AT-032: Contradictory evidence prevents high-severity finding
  if (input.hasContradiction === true) {
    severity = capSeverity(severity, "Medium");
  }

  return severity;
}

export interface AccountResilienceSummaryInput {
  accountId: string;
  label: string;
  criticalityClass: CriticalityClass;
  resilienceClass: ResilienceClass;
  lastWall: string[];
}

export interface HeadlineSummary {
  weakestCriticalAccountId: string | null;
  weakestCriticalAccountLabel: string | null;
  weakestCriticalResilienceClass: ResilienceClass | null;
  lastWall: string[];
  verifiedDefencesCount: number;
  totalTrackedDefencesCount: number;
  verifiedFraction: number;
  derivedRule: string;
}

const RESILIENCE_STRENGTH_RANK: Record<ResilienceClass, number> = {
  R0: 0,
  R1: 1,
  R2: 2,
  R3: 3,
  R4: 4,
  UNMODELLABLE: 5
};

function isCriticalAccountClass(c: CriticalityClass): boolean {
  return (
    c === "primary_email_hub" ||
    c === "telecom_number" ||
    c === "payments"
  );
}

/**
 * §8.8 Headline summary (no 0–100 magic score).
 * Returns the weakest Critical account's Resilience Class at K2, its last wall,
 * and the verified fraction of applied defences.
 */
export function computeHeadlineSummary(
  accounts: AccountResilienceSummaryInput[],
  defences: DefenceActionRecord[]
): HeadlineSummary {
  const criticalAccounts = accounts
    .filter((a) => isCriticalAccountClass(a.criticalityClass))
    .sort((a, b) => {
      const rankDiff =
        RESILIENCE_STRENGTH_RANK[a.resilienceClass] -
        RESILIENCE_STRENGTH_RANK[b.resilienceClass];
      if (rankDiff !== 0) return rankDiff;
      return a.accountId.localeCompare(b.accountId);
    });

  const weakest = criticalAccounts[0] ?? null;

  const activeDefences = defences.filter(
    (d) => d.status !== "invalidated" && d.status !== "superseded"
  );
  const verifiedDefencesCount = activeDefences.filter(
    (d) => d.status === "verified"
  ).length;
  const totalTrackedDefencesCount = activeDefences.length;
  const verifiedFraction =
    totalTrackedDefencesCount === 0
      ? 0
      : round4(verifiedDefencesCount / totalTrackedDefencesCount);

  return {
    weakestCriticalAccountId: weakest?.accountId ?? null,
    weakestCriticalAccountLabel: weakest?.label ?? null,
    weakestCriticalResilienceClass: weakest?.resilienceClass ?? null,
    lastWall: weakest ? [...weakest.lastWall] : [],
    verifiedDefencesCount,
    totalTrackedDefencesCount,
    verifiedFraction,
    derivedRule:
      "Headline = weakest Critical account Resilience Class at K2 + remaining last wall + verified fraction of active defences (no 0-100 score)."
  };
}
