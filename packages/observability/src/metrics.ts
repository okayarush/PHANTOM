import type {
  ConnectorStatus,
  ResolutionTier,
  ScanMode,
  ScanStatus
} from "@phantom/domain";

const FORBIDDEN_LABEL_KEYS = new Set([
  "email",
  "phone",
  "aadhaar",
  "pan",
  "token",
  "otp",
  "challenge",
  "rawtext",
  "safeexcerpt",
  "encryptedvalue",
  "anchorvalue",
  "password",
  "cookie",
  "authorization"
]);

const AADHAAR_LIKE_PATTERN = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_LIKE_PATTERN = /\b[A-Z]{5}\d{4}[A-Z]\b/;
const EMAIL_LIKE_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type MetricLabels = Record<string, string>;

export interface HistogramSummary {
  count: number;
  sum: number;
  min: number;
  max: number;
}

export interface MetricsSnapshot {
  counters: Record<string, number>;
  histograms: Record<string, HistogramSummary>;
  gauges: Record<string, number>;
}

function assertNoPiiLabels(labels: MetricLabels): void {
  for (const [key, value] of Object.entries(labels)) {
    if (FORBIDDEN_LABEL_KEYS.has(key.toLowerCase())) {
      throw new Error(`Forbidden PII metric label key: ${key}`);
    }
    if (
      AADHAAR_LIKE_PATTERN.test(value) ||
      PAN_LIKE_PATTERN.test(value) ||
      EMAIL_LIKE_PATTERN.test(value)
    ) {
      throw new Error(`Metric label "${key}" contains PII-like value`);
    }
  }
}

function formatMetricKey(name: string, labels: MetricLabels): string {
  const entries = Object.entries(labels).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) {
    return name;
  }
  const serialized = entries.map(([k, v]) => `${k}=${v}`).join(",");
  return `${name}{${serialized}}`;
}

/**
 * In-memory metrics collector for PHANTOM §20.3 observability.
 * Enforces zero-PII label invariants on every recorded metric.
 */
export class MetricsCollector {
  private readonly counters = new Map<string, number>();
  private readonly histograms = new Map<string, HistogramSummary>();
  private readonly gauges = new Map<string, number>();

  private incrementCounter(name: string, labels: MetricLabels, delta = 1): void {
    assertNoPiiLabels(labels);
    const key = formatMetricKey(name, labels);
    this.counters.set(key, (this.counters.get(key) ?? 0) + delta);
  }

  private observeHistogram(name: string, labels: MetricLabels, value: number): void {
    assertNoPiiLabels(labels);
    const key = formatMetricKey(name, labels);
    const existing = this.histograms.get(key);
    if (!existing) {
      this.histograms.set(key, {
        count: 1,
        sum: value,
        min: value,
        max: value
      });
      return;
    }
    existing.count += 1;
    existing.sum += value;
    existing.min = Math.min(existing.min, value);
    existing.max = Math.max(existing.max, value);
  }

  private setGauge(name: string, labels: MetricLabels, value: number): void {
    assertNoPiiLabels(labels);
    const key = formatMetricKey(name, labels);
    this.gauges.set(key, value);
  }

  recordScanDuration(
    durationMs: number,
    labels: { mode: ScanMode; status: ScanStatus }
  ): void {
    this.observeHistogram("phantom.scan.duration_ms", labels, durationMs);
  }

  recordConnectorStatus(connectorFamily: string, status: ConnectorStatus): void {
    this.incrementCounter("phantom.connector.status_total", {
      connectorFamily,
      status
    });
  }

  recordQueueDelay(delayMs: number, queueName: string): void {
    this.observeHistogram("phantom.queue.delay_ms", { queueName }, delayMs);
  }

  recordParseFailure(connectorFamily: string, errorCode: string): void {
    this.incrementCounter("phantom.parse.failures_total", {
      connectorFamily,
      errorCode
    });
  }

  recordRedaction(rule: string, count = 1): void {
    this.incrementCounter("phantom.redaction.count_total", { rule }, count);
  }

  recordRejectedClaim(reason: string): void {
    this.incrementCounter("phantom.claims.rejected_total", { reason });
  }

  recordResolutionTier(tier: ResolutionTier): void {
    this.incrementCounter("phantom.resolution.tier_total", { tier });
  }

  recordRfmStaleness(providerClass: string, ageDays: number): void {
    this.setGauge("phantom.rfm.staleness_days", { providerClass }, ageDays);
  }

  recordAlertDelivery(channel: string, status: "sent" | "failed"): void {
    this.incrementCounter("phantom.alert.delivery_total", { channel, status });
  }

  recordDeletionCompletion(
    resourceType: string,
    status: "completed" | "failed"
  ): void {
    this.incrementCounter("phantom.deletion.completion_total", {
      resourceType,
      status
    });
  }

  getSnapshot(): MetricsSnapshot {
    const counters: Record<string, number> = {};
    for (const [k, v] of this.counters.entries()) {
      counters[k] = v;
    }
    const histograms: Record<string, HistogramSummary> = {};
    for (const [k, v] of this.histograms.entries()) {
      histograms[k] = { ...v };
    }
    const gauges: Record<string, number> = {};
    for (const [k, v] of this.gauges.entries()) {
      gauges[k] = v;
    }
    return { counters, histograms, gauges };
  }

  reset(): void {
    this.counters.clear();
    this.histograms.clear();
    this.gauges.clear();
  }
}
