import type { ProvenanceClass, ResilienceClass, SeverityLevel } from "@/api/types";

export const PROVENANCE_ORDER: ProvenanceClass[] = ["SYNTHETIC", "PLANTED", "REAL"]; // weakest → strongest

/** N8: the UI shows the weakest provenance behind any derived finding. */
export function weakestProvenance(list: Array<ProvenanceClass | undefined>): ProvenanceClass | null {
  const present = list.filter((p): p is ProvenanceClass => !!p);
  if (!present.length) return null;
  return present.reduce((a, b) => (PROVENANCE_ORDER.indexOf(a) <= PROVENANCE_ORDER.indexOf(b) ? a : b));
}

export function isSimulatedProvenance(p: ProvenanceClass | null | undefined): boolean {
  return p === "SYNTHETIC" || p === "PLANTED";
}

export const RESILIENCE_ORDER: ResilienceClass[] = ["R0", "R1", "R2", "R3", "R4"];
export function resilienceIndex(r: ResilienceClass | undefined): number {
  const i = RESILIENCE_ORDER.indexOf(r as ResilienceClass);
  return i < 0 ? -1 : i;
}
export const SEVERITY_ORDER: SeverityLevel[] = ["Low", "Low-Medium", "Medium", "High", "Critical"];
export function severityIndex(s: SeverityLevel | undefined): number {
  return Math.max(0, SEVERITY_ORDER.indexOf(s as SeverityLevel));
}

export function humanise(s: string): string {
  return s
    .replace(/[_-]+/g, " ")
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bUpi\b/g, "UPI")
    .replace(/\bSms\b/g, "SMS")
    .replace(/\bOtp\b/g, "OTP");
}

export function pct(n: number | undefined, digits = 0): string {
  return `${((n ?? 0) * 100).toFixed(digits)}%`;
}

export function relTime(iso: string | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "—";
  const diff = t - now;
  const abs = Math.abs(diff);
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["day", 86_400_000],
    ["hour", 3_600_000],
    ["minute", 60_000]
  ];
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [u, ms] of units) if (abs >= ms) return rtf.format(Math.round(diff / ms), u);
  return "just now";
}

export function shortDate(iso: string | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function host(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
}

export function clamp(n: number, a: number, b: number) {
  return Math.min(b, Math.max(a, n));
}

/** Deterministic hash → [0,1). Used only to give waveform *shapes* organic variation, never data. */
export function seeded(seed: string, i: number): number {
  let h = 2166136261;
  const s = `${seed}:${i}`;
  for (let k = 0; k < s.length; k++) {
    h ^= s.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}
