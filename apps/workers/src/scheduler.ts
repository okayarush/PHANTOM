import {
  getConnectorRegistryEntry,
  getConnectorReliabilityProfile,
  type SourceVolatility
} from "@phantom/connectors";
import { SafeApiError, type PostureTrajectory } from "@phantom/domain";

const DEFAULT_CADENCE_DAYS = 30;
const SECONDS_PER_DAY = 86_400;
const MAX_CADENCE_DAYS = 90;

export interface ScheduleInput {
  connectorId: string;
  lastRunAt: string;
  priorChangeRate?: number; // 0..1
  quotaRemainingRatio?: number; // 0..1
  defaultCadenceDays?: number;
  volatilityOverride?: SourceVolatility;
  postureTrajectory?: PostureTrajectory;
}

export interface ComputedScanSchedule {
  connectorId: string;
  intervalSeconds: number;
  nextRunAt: string;
  volatility: SourceVolatility;
  minIntervalSeconds: number;
  reason: string;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function volatilityMultiplier(volatility: SourceVolatility): number {
  switch (volatility) {
    case "high":
      return 0.25;
    case "medium":
      return 0.5;
    case "low":
      return 1.0;
  }
}

/**
 * Deterministic adaptive refresh scheduler (§11.3, §11.5).
 * Balances source volatility, prior change rate, and remaining quota while
 * strictly respecting each connector's compile-time minIntervalSeconds floor.
 */
export function computeNextScanSchedule(
  input: ScheduleInput
): ComputedScanSchedule {
  const entry = getConnectorRegistryEntry(input.connectorId);
  if (!entry) {
    throw new SafeApiError(
      "CONNECTOR_NOT_ALLOWLISTED",
      403,
      `Connector '${input.connectorId}' is not on the compile-time allowlist.`
    );
  }

  const lastRunMs = Date.parse(input.lastRunAt);
  if (!Number.isFinite(lastRunMs)) {
    throw new SafeApiError(
      "VALIDATION_ERROR",
      400,
      "Invalid lastRunAt timestamp for schedule calculation."
    );
  }

  const profile = getConnectorReliabilityProfile(input.connectorId);
  const volatility: SourceVolatility =
    input.volatilityOverride ?? profile?.volatility ?? "medium";
  const defaultDays = input.defaultCadenceDays ?? DEFAULT_CADENCE_DAYS;
  const baseSeconds = Math.max(1, defaultDays) * SECONDS_PER_DAY;

  const volFactor = volatilityMultiplier(volatility);
  const changeRate = clamp01(input.priorChangeRate ?? 0.25);
  const changeFactor = changeRate === 0 ? 1.15 : 1 - 0.4 * changeRate;

  const quotaRatio = clamp01(input.quotaRemainingRatio ?? 1.0);
  const quotaFactor =
    quotaRatio < 0.25 ? 2.0 : quotaRatio < 0.5 ? 1.25 : 1.0;

  const driftFactor =
    input.postureTrajectory === "deteriorating"
      ? 0.5
      : input.postureTrajectory === "watch"
        ? 0.75
        : 1.0;

  const rawInterval = Math.round(
    baseSeconds * volFactor * changeFactor * quotaFactor * driftFactor
  );
  const maxSeconds = MAX_CADENCE_DAYS * SECONDS_PER_DAY;
  const intervalSeconds = Math.max(
    entry.minIntervalSeconds,
    Math.min(rawInterval, maxSeconds)
  );

  const nextRunAt = new Date(lastRunMs + intervalSeconds * 1000).toISOString();

  return {
    connectorId: input.connectorId,
    intervalSeconds,
    nextRunAt,
    volatility,
    minIntervalSeconds: entry.minIntervalSeconds,
    reason: `volatility=${volatility},changeRate=${changeRate.toFixed(2)},quotaRatio=${quotaRatio.toFixed(2)}`
  };
}
