/**
 * Timeline model: turns real, timestamped records into marks on the flight log.
 * Every mark has a timestamp the API returned. Nothing is interpolated or projected,
 * except scheduled checks, which are shown as future marks because the API scheduled them.
 */
import type {
  AssessmentHistoryItem,
  DefenceAction,
  IncidentSignal,
  LifecycleRecord,
  PostureEvent,
  ProvenanceClass,
  ScheduleResponse
} from "@/api/types";
import { humanWords, serviceInfo, severityWords, sourceName } from "@/lib/intel";
import { describeResilience, describeVerification } from "@/lib/plain-language";

export type MarkKind = "assessment" | "discovery" | "change" | "defence" | "signal" | "scheduled";

export const LANES: Array<{ kind: MarkKind; label: string; hint: string }> = [
  { kind: "assessment", label: "Assessments", hint: "Each time PHANTOM rebuilt your briefing" },
  { kind: "discovery", label: "First seen", hint: "When something about you first appeared in a checked source" },
  { kind: "change", label: "Changes", hint: "Scans finishing, items dropping out of or returning to checked sources" },
  { kind: "defence", label: "Defences", hint: "Protective actions recommended or recorded" },
  { kind: "signal", label: "Your reports", hint: "Concerns you reported to PHANTOM" },
  { kind: "scheduled", label: "Next checks", hint: "Checks PHANTOM has scheduled" }
];

export interface Mark {
  id: string;
  kind: MarkKind;
  at: string;
  title: string;
  detail: string;
  meta: Array<[string, string]>;
  evidenceIds: string[];
  provenance?: ProvenanceClass;
  future?: boolean;
  contextKind: "assessment" | "evidence";
  contextId?: string;
}

export interface Day {
  key: string; // YYYY-MM-DD (local)
  date: Date;
  future: boolean;
  isToday: boolean;
}

export interface Cluster {
  id: string;
  dayKey: string;
  kind: MarkKind;
  marks: Mark[];
}

const CLAIM_WORDS: Record<string, string> = {
  public_mention: "A public mention of you",
  certin_advisory_reference: "A CERT-In advisory reference",
  public_contact_exposure: "Your contact details in public",
  public_impersonation_candidate: "A possible impersonation profile",
  public_document_attribute: "Details in a public document"
};

export function claimWords(t: string): string {
  return CLAIM_WORDS[t] ?? humanWords(t);
}

/** Hide opaque fingerprints; show human-readable references. */
export function readableRef(ref: string): string | null {
  if (/^[a-f0-9]{12,}$/i.test(ref)) return null;
  return ref.replace(/^advisory:/i, "Advisory ").replace(/^(?:anchor:)?(?:email|phone|handle|domain):/i, "");
}

export function lifecycleWords(state: string): { label: string; tone: "signal" | "amber" | "quiet" | "dawn" } {
  switch (state) {
    case "new":
      return { label: "Newly seen", tone: "signal" };
    case "active":
      return { label: "Still visible in checked sources", tone: "amber" };
    case "dormant":
      return { label: "Not seen recently", tone: "quiet" };
    case "mitigated":
    case "disappeared":
    case "disappeared_checked":
      return { label: "No longer seen in checked sources", tone: "dawn" };
    case "reopened":
    case "reappeared":
      return { label: "Seen again after dropping out", tone: "signal" };
    default:
      return { label: humanWords(state), tone: "quiet" };
  }
}

const EVENT_WORDS: Record<string, string> = {
  scan_completed: "Scan finished",
  finding_disappeared_after_comparable_scans: "Items dropped out of checked sources",
  finding_reappeared: "Items reappeared",
  finding_new: "New items found",
  defence_claimed: "Defence recorded",
  defence_verified: "Defence verified",
  assessment_generated: "Assessment rebuilt"
};

/** Strips internal ids from engine event summaries. Meaning unchanged. */
export function plainEvent(summary: string): string {
  return summary
    .replace(/\s*\((?:scn_[a-z0-9]+\s*->\s*scn_[a-z0-9]+)\)/gi, "")
    .replace(/\bScan scn_[a-z0-9]+ \((\w+)\)/gi, (_m, mode: string) => `A ${mode} scan`)
    .replace(/\bscn_[a-z0-9]+/gi, "a scan")
    .replace(/\bfinding\(s\)/g, "findings")
    .replace(/\(s\)/g, "s")
    .replace(/between comparable successful scans/i, "between two comparable scans")
    .trim();
}

const APPROX: Record<string, string> = {
  last_24_hours: "in the last 24 hours",
  last_7_days: "in the last 7 days",
  last_30_days: "in the last 30 days",
  older: "more than a month ago"
};

export function dayKey(iso: string): string {
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

export function fmtDay(d: Date, withYear = false): string {
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) });
}

export function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function buildMarks(input: {
  history: AssessmentHistoryItem[];
  lifecycle: LifecycleRecord[];
  events: PostureEvent[];
  actions: DefenceAction[];
  signals: Array<IncidentSignal & { recordedAt?: string; evidenceIds?: string[] }>;
  schedule?: ScheduleResponse | null;
  now?: number;
}): Mark[] {
  const now = input.now ?? Date.now();
  const marks: Mark[] = [];
  const sortedHist = [...input.history].sort((a, b) => Date.parse(a.generatedAt) - Date.parse(b.generatedAt));

  sortedHist.forEach((a, i) => {
    const prot = describeResilience(a.defensiveResilience);
    const sev = severityWords(a.exposureSeverity);
    marks.push({
      id: `asm:${a.assessmentId}`,
      kind: "assessment",
      at: a.generatedAt,
      title: i === 0 ? "First assessment recorded" : `Assessment ${i + 1} recorded`,
      detail: `Overall: ${sev.label.toLowerCase()}. Weakest protection: ${prot.label.toLowerCase()}. ${prot.summary}`,
      meta: [
        ["Overall exposure", a.exposureSeverity],
        ["Weakest protection", prot.label],
        ["How sure PHANTOM is about attribution", `${a.confidenceBand}`],
        ["Defences verified", `${Math.round(a.verifiedDefenceFraction * 100)}%`]
      ],
      evidenceIds: [],
      contextKind: "assessment",
      contextId: a.assessmentId
    });
  });

  for (const r of input.lifecycle) {
    const ref = readableRef(r.normalisedValueRef);
    const state = lifecycleWords(r.lifecycleState);
    marks.push({
      id: `lfc:${r.id}`,
      kind: "discovery",
      at: r.firstObservedAt,
      title: claimWords(r.claimType),
      detail: `${state.label}. Seen ${r.observationCount} ${r.observationCount === 1 ? "time" : "times"} across checks, last on ${fmtDay(new Date(r.lastObservedAt), true)}.${r.reappearanceCount > 0 ? ` It has come back ${r.reappearanceCount} ${r.reappearanceCount === 1 ? "time" : "times"} after dropping out.` : ""}`,
      meta: [
        ...(ref ? ([["Reference", ref]] as Array<[string, string]>) : []),
        ["Where", r.distinctSourceClasses.map((s) => sourceName(s)).join(", ") || "A checked source"],
        ["First seen", fmtTime(r.firstObservedAt)],
        ["Last seen", fmtTime(r.lastObservedAt)]
      ],
      evidenceIds: r.evidenceIds,
      provenance: r.provenanceClass,
      contextKind: "evidence",
      contextId: r.evidenceIds[0]
    });
  }

  for (const e of input.events) {
    const ev = e as PostureEvent & { evidenceIds?: string[]; findingIds?: string[] };
    marks.push({
      id: `evt:${e.id}`,
      kind: e.eventType.startsWith("defence") ? "defence" : "change",
      at: e.occurredAt,
      title: EVENT_WORDS[e.eventType] ?? humanWords(e.eventType),
      detail: plainEvent(e.summary),
      meta: [
        ["When", fmtTime(e.occurredAt)],
        ...(ev.findingIds?.length ? ([["Items involved", String(ev.findingIds.length)]] as Array<[string, string]>) : [])
      ],
      evidenceIds: ev.evidenceIds ?? [],
      contextKind: ev.evidenceIds?.length ? "evidence" : "assessment",
      contextId: ev.evidenceIds?.[0]
    });
  }

  for (const a of input.actions) {
    const v = describeVerification(a.verificationLevel);
    marks.push({
      id: `def:${a.id}`,
      kind: "defence",
      at: a.updatedAt,
      title: humanWords(a.actionTemplateId),
      detail: `${v.label}. ${v.detail}.`,
      meta: [
        ["Status", humanWords(a.status)],
        ["Verification", v.label],
        ["Updated", fmtTime(a.updatedAt)]
      ],
      evidenceIds: a.evidenceIds,
      contextKind: a.evidenceIds.length ? "evidence" : "assessment",
      contextId: a.evidenceIds[0]
    });
  }

  for (const s of input.signals) {
    const at = s.recordedAt;
    if (!at) continue;
    const svc = s.providerClass ? serviceInfo(s.providerClass).noun : null;
    marks.push({
      id: `sig:${s.id}`,
      kind: "signal",
      at,
      title: `You reported: ${humanWords(s.signalType).replace(/\bUidai\b/i, "UIDAI")}`,
      detail: `${s.basis === "USER_ATTESTED" ? "Reported by you" : humanWords(s.basis)}${svc ? `, linked to your ${svc}` : ""}${s.occurredAtApproximate ? `, happening ${APPROX[s.occurredAtApproximate] ?? humanWords(s.occurredAtApproximate).toLowerCase()}` : ""}. PHANTOM records this as your report, not as a confirmed incident.`,
      meta: [
        ["Concern type", humanWords(s.incidentType)],
        ["Recorded", fmtTime(at)]
      ],
      evidenceIds: s.evidenceIds ?? [],
      contextKind: s.evidenceIds?.length ? "evidence" : "assessment",
      contextId: s.evidenceIds?.[0]
    });
  }

  // Scheduled checks: one mark per date, future only.
  const byDate = new Map<string, Array<{ connectorId: string; nextRunAt: string }>>();
  for (const sc of input.schedule?.schedules ?? []) {
    if (!sc.nextRunAt || Date.parse(sc.nextRunAt) < now) continue;
    const k = dayKey(sc.nextRunAt);
    const arr = byDate.get(k) ?? [];
    arr.push({ connectorId: sc.connectorId, nextRunAt: sc.nextRunAt });
    byDate.set(k, arr);
  }
  for (const [k, arr] of byDate) {
    marks.push({
      id: `sch:${k}`,
      kind: "scheduled",
      at: arr[0]!.nextRunAt,
      future: true,
      title: `${arr.length} ${arr.length === 1 ? "check" : "checks"} scheduled`,
      detail: `PHANTOM plans to look again at ${arr.map((a) => sourceName(a.connectorId)).join(", ")}. Scheduled, not yet run.`,
      meta: [["Planned for", fmtTime(arr[0]!.nextRunAt)]],
      evidenceIds: [],
      contextKind: "assessment"
    });
  }

  return marks.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export function buildDays(marks: Mark[], now = Date.now()): Day[] {
  const todayKey = dayKey(new Date(now).toISOString());
  const keys = new Set(marks.map((m) => dayKey(m.at)));
  return [...keys]
    .sort()
    .map((key) => {
      const [y, m, d] = key.split("-").map(Number);
      const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
      return { key, date, future: key > todayKey, isToday: key === todayKey };
    });
}

export function buildClusters(marks: Mark[]): Cluster[] {
  const map = new Map<string, Cluster>();
  for (const m of marks) {
    const dk = dayKey(m.at);
    const id = `${dk}|${m.kind}`;
    const c = map.get(id) ?? { id, dayKey: dk, kind: m.kind, marks: [] };
    c.marks.push(m);
    map.set(id, c);
  }
  return [...map.values()];
}
