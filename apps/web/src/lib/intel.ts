/**
 * Plain-language intelligence layer.
 *
 * Pure presentation: every function here re-phrases or groups what the deterministic engine
 * already returned. Nothing here creates a finding, a relationship, a number or a trend.
 */
import type {
  Assessment,
  CorrelationBriefing,
  IdentityMapNode,
  IdentityMapRelationship,
  IdentityMapResponse,
  ResilienceClass
} from "@/api/types";
import type { IconName } from "@/components/ui";
import { describeResilience } from "@/lib/plain-language";

/* ---------------- Vocabulary ---------------- */

const SERVICE: Record<string, { word: string; noun: string; icon: IconName }> = {
  primary_email: { word: "Email", noun: "email account", icon: "mail" },
  telecom_mobile: { word: "Mobile network", noun: "mobile network account", icon: "signal" },
  payments_upi: { word: "UPI", noun: "UPI app", icon: "upi" },
  banking_access: { word: "Bank", noun: "bank account", icon: "bank" },
  messaging_app: { word: "Messaging", noun: "messaging app", icon: "chat" },
  social_professional: { word: "Professional profile", noun: "professional profile", icon: "briefcase" },
  social: { word: "Social profile", noun: "social profile", icon: "people" },
  government_id: { word: "Government ID", noun: "government ID service", icon: "doc" }
};

const ANCHOR: Record<string, { noun: string; icon: IconName }> = {
  email: { noun: "email address", icon: "mail" },
  phone: { noun: "phone number", icon: "phone" },
  handle: { noun: "username", icon: "at" },
  domain: { noun: "website domain", icon: "domain" }
};

export function serviceInfo(providerClass: string | undefined) {
  return (
    SERVICE[providerClass ?? ""] ?? {
      word: humanWords(providerClass ?? "Service"),
      noun: humanWords(providerClass ?? "service").toLowerCase(),
      icon: "globe" as IconName
    }
  );
}

export function anchorInfo(type: string | undefined) {
  return ANCHOR[type ?? ""] ?? { noun: "identifier", icon: "key" as IconName };
}

export function humanWords(s: string): string {
  const t = s.replace(/[_-]+/g, " ").trim();
  return t
    .replace(/\bupi\b/gi, "UPI")
    .replace(/\bsms\b/gi, "SMS")
    .replace(/\botp\b/gi, "OTP")
    .replace(/\bcertin\b/gi, "CERT-In")
    .replace(/^./, (c) => c.toUpperCase());
}

/** Icon for an identity map node. */
export function nodeIcon(n: Pick<IdentityMapNode, "kind" | "subKind">): IconName {
  switch (n.kind) {
    case "self":
      return "user";
    case "anchor":
      return anchorInfo(n.subKind).icon;
    case "account":
      return serviceInfo(n.subKind).icon;
    case "exposure":
      return "flare";
    case "hypothesis":
      return "question";
    case "source":
      return "source";
  }
}

/** Short, human label for orbit nodes. */
/** Short orbit/list label for a possible match, built from its record text. */
export function hypothesisShortLabel(label: string): string {
  const platform = label.match(/\b([a-z0-9-]+\.(?:com|org|in|google|net))\b/i)?.[1]?.replace(/^www\./, "");
  if (/^Public code commit email:/i.test(label)) return `Commit email${platform ? ` on ${platform}` : ""}`;
  if (/^Public repository handle:/i.test(label)) return "Repository username";
  if (/^DNS security posture for/i.test(label)) return "DNS check on your domain";
  if (/^Modelled record/i.test(label)) return /caller-ID/i.test(label) ? "Caller-ID name (modelled)" : "Profile attributes (modelled)";
  if (/^Illustrative record/i.test(label) && platform) {
    if (/archived/i.test(label)) return `Archived page · ${platform}`;
    if (/post/i.test(label)) return `Post · ${platform}`;
    if (/profile/i.test(label)) return `Profile · ${platform}`;
    if (/event|speaker/i.test(label)) return `Event listing · ${platform}`;
    if (/directory/i.test(label)) return `Directory listing · ${platform}`;
    if (/commit/i.test(label)) return `Commit metadata · ${platform}`;
    return `Mention · ${platform}`;
  }
  return label.length > 48 ? `${label.slice(0, 46).trimEnd()}…` : label;
}

export function nodeShortLabel(n: IdentityMapNode): string {
  if (n.kind === "self") return "You";
  if (n.kind === "hypothesis") return hypothesisShortLabel(n.label);
  if (n.kind === "account") return n.label.replace(/^Demo\s+/i, "");
  if (n.kind === "source") return sourceName(n.subKind || n.label);
  if (n.kind === "exposure") return exposureShortTitle(n.label);
  return n.label;
}

export function nodeKindWord(n: Pick<IdentityMapNode, "kind" | "subKind">): string {
  switch (n.kind) {
    case "self":
      return "Your identity";
    case "anchor":
      return `Your ${anchorInfo(n.subKind).noun}`;
    case "account":
      return `A service you use · ${serviceInfo(n.subKind).noun}`;
    case "exposure":
      return "Something PHANTOM found";
    case "hypothesis":
      return "Possible match, needs your review";
    case "source":
      return "A place PHANTOM checked";
  }
}

export function sourceName(id: string): string {
  const synthetic = /synthetic|planted/i.test(id);
  const base = id
    .replace(/^src_/, "")
    .replace(/^(synthetic|planted)[_ ]/i, "")
    .replace(/_/g, " ");
  const nice = humanWords(base)
    .replace(/\bCERT-In advisory\b/i, "CERT-In advisory feed")
    .replace(/\bPublic web\b/i, "Public web");
  return synthetic ? `${nice} (demo source)` : nice;
}

export function exposureShortTitle(title: string): string {
  const m = title.match(/^(?:Demo\s+)?(.+?) \((?:[a-z_]+)\) — (R[0-4])$/);
  if (m) return `${m[1]} protection`;
  return title
    .replace(/^Modelled APP social-engineering surface for declared UPI account$/i, "Payment-scam surface on UPI")
    .replace(/recovery depends on single SMS channel/i, "recovery rests on one SMS code")
    .replace(/^Primary Email/i, "Email");
}

/* ---------------- Code → words ---------------- */

const BREAK_TIER: Record<string, string> = {
  K0: "With nothing leaked",
  K1: "If a password or one-time code leaked",
  K2: "If someone had your password and could intercept codes",
  K3: "If someone also controlled your phone"
};

/**
 * Replaces internal engine vocabulary in a sentence with plain words. IDs are resolved to the
 * labels the engine itself returned. The meaning is unchanged.
 */
const BARRIER: Record<string, string> = {
  registered_mobile_control: "control of your registered mobile number",
  alternate_contact_control: "control of your alternate contact",
  registered_device_binding: "your registered device",
  hardware_key: "your hardware security key",
  authenticator_app: "your authenticator app",
  passkey: "your passkey"
};
export function barrierWords(key: string): string {
  return BARRIER[key] ?? humanWords(key).toLowerCase();
}

export function plain(text: string | undefined, labels?: Map<string, string>): string {
  if (!text) return "";
  let s = text;
  s = s.replace(
    /Modelled at (K[0-3]) with [^;]+; remaining barrier: ([a-z_, ]+)\.?/g,
    (_m, k: string, list: string) =>
      `${BREAK_TIER[k] ?? "Under PHANTOM's leak assumption"}, the last thing protecting this account is ${list
        .split(/,\s*/)
        .filter(Boolean)
        .map(barrierWords)
        .join(" and ")}.`
  );
  s = s.replace(/^Modelled APP social-engineering surface for declared UPI account$/i, "Your UPI app could be targeted by payment scams");
  s = s.replace(
    /^Public contact exposure \+ declared payment account creates a modelled social-engineering surface \(not a transaction claim\)\.?$/i,
    "Your public contact details plus a UPI account give a scammer a believable way to reach you. This models a risk; it isn't a record of any transaction."
  );
  s = s.replace(/^(.+?) recovery depends on single SMS channel$/i, (_m, a: string) => `Your ${a.replace(/^Primary /, "").toLowerCase()} can be recovered with a single SMS code`);
  s = s.replace(/SMS OTP recovery leaves (?:Primary )?(\w[\w ]*?) with single barrier\.?$/i, (_m, a: string) => `a single SMS code would be enough to recover your ${a.toLowerCase()}.`);
  s = s.replace(
    /Controls (\d+) transitive account\(s\) across (\d+) critical class\(es\)\.?/gi,
    (_m, a: string, c: string) => `Gives access to ${a} of your accounts, across ${c} kinds of service.`
  );
  s = s.replace(/Primary email hub bridges recovery for (\d+) downstream account\(s\)\.?/gi, (_m, a: string) => `Your email account is the recovery route for ${a} other accounts.`);
  s = s.replace(/\b(\d+) ([A-Za-z-]+)\((e?s)\)/g, (_m, n: string, w: string, suf: string) => `${n} ${n === "1" ? w : w + suf}`);
  s = s.replace(/\btransitive\b\s*/gi, "");
  s = s.replace(/^Insufficient identity evidence in checked sources\.?$/i, "Not enough evidence yet to say this is you. Review it before PHANTOM treats it as yours.");
  s = s.replace(/^(.+?) \((?:[a-z_]+)\) — (R[0-4])$/, (_m, name: string, r: string) => `${name.replace(/^Demo\s+/i, "")}: ${describeResilience(r).label.toLowerCase()}`);
  s = s.replace(/\b(acc|anc|fnd|src|hyp)_[a-z0-9_]+/gi, (id) => {
    const l = labels?.get(id);
    return l ? `“${l.replace(/^Demo\s+/i, "")}”` : "this item";
  });
  s = s.replace(/Under (K[0-3]) assume-leak conditions,?\s*/g, (_m, k: string) => `${BREAK_TIER[k] ?? "Under a leak assumption"}, `);
  s = s.replace(/\bevaluated at (R[0-4])\b/g, (_m, r: string) => `rated “${describeResilience(r).label.toLowerCase()}”`);
  s = s.replace(/\bat (R[0-4]) resilience\b/g, (_m, r: string) => `with ${describeResilience(r).label.toLowerCase()}`);
  s = s.replace(/\b(R[0-4])\b/g, (_m, r: string) => describeResilience(r).label.toLowerCase());
  s = s.replace(/;?\s*modelled from public RFM conditions\.?/gi, ", based on how this kind of provider handles recovery.");
  s = s.replace(/\bresolved at T[0-4]\b/gi, "not yet confirmed as yours");
  s = s.replace(/\bclassified at T[0-4]\b/gi, "recorded for context");
  s = s.replace(/\s*\((?:banking_access|primary_email|messaging_app|social_professional|telecom_mobile|payments_upi)\)/g, "");
  s = s.replace(/verified mobile hub/gi, "your verified phone number");
  s = s.replace(/verified email anchor/gi, "your verified email address");
  s = s.replace(/(^|[.!?]\s+)?Declared account/g, (_m, start: string | undefined) => (start !== undefined ? `${start}Your` : "your"));
  s = s.replace(/\(OTP, ([^)]+)\)/g, (_m, rest: string) => `(one-time codes, ${rest.replace(/-/g, " ")})`);
  s = s.replace(/\brecovery-channel\b/g, "account recovery").replace(/\bnotification-channel\b/g, "alerts");
  s = s.replace(/\bdevice-binding\b/g, "device binding").replace(/\bmessaging-identity\b/g, "messaging identity");
  s = s.replace(/\bAPP\b/g, "authorised-payment");
  s = s.replace(/\bSPOF\b/g, "single point of failure");
  s = s.replace(/\bRFM\b/g, "recovery model");
  s = s.replace(/\bALA\b/g, "takeover analysis");
  s = s.replace(/“Demo /g, "“").replace(/"Demo /g, "\"");
  s = s.replace(/\s+,/g, ",").replace(/,\s*,/g, ",").replace(/\.\./g, ".").replace(/,\s*\./g, ".");
  return s.trim();
}

export function labelMap(map?: IdentityMapResponse | null): Map<string, string> {
  const m = new Map<string, string>();
  for (const n of map?.nodes ?? []) m.set(n.id, n.label);
  return m;
}

/* ---------------- Hubs: the connection that matters most ---------------- */

export interface Hub {
  anchor: IdentityMapNode;
  dependents: IdentityMapNode[];
  relationships: IdentityMapRelationship[];
  /** Count reported by the engine's structural model when available (transitive). */
  reach: number;
  isSinglePointOfFailure: boolean;
}

/** The anchors that other services depend on for sign-in or recovery, strongest first. */
export function findHubs(map: IdentityMapResponse | null | undefined, assessment?: Assessment | null): Hub[] {
  if (!map) return [];
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const out = new Map<string, Hub>();
  for (const r of map.relationships) {
    if (r.kind.toLowerCase() !== "recovery_dependency") continue;
    const a = byId.get(r.from);
    const d = byId.get(r.to);
    if (!a || !d || a.kind !== "anchor" || d.kind !== "account") continue;
    const hub = out.get(a.id) ?? { anchor: a, dependents: [], relationships: [], reach: 0, isSinglePointOfFailure: !!a.isSpof };
    if (!hub.dependents.some((x) => x.id === d.id)) hub.dependents.push(d);
    if (!hub.relationships.some((x) => x.to === r.to && x.label === r.label)) hub.relationships.push(r);
    out.set(a.id, hub);
  }
  const structural = new Map((assessment?.structuralWeaknesses?.hubs ?? []).map((h) => [h.hubId, h]));
  const hubs = [...out.values()].map((h) => {
    const s = structural.get(h.anchor.id);
    return {
      ...h,
      reach: Math.max(h.dependents.length, s?.transitiveDependentCount ?? 0),
      isSinglePointOfFailure: h.isSinglePointOfFailure || !!s?.isSinglePointOfFailure
    };
  });
  return hubs.sort((a, b) => b.reach - a.reach);
}

/* ---------------- Briefing language ---------------- */

const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
export function countWord(n: number): string {
  return SMALL[n] ?? String(n);
}

export interface Headline {
  /** Sentence split so the key phrase can be emphasised. */
  before: string;
  emphasis: string;
  after: string;
  plain: string;
}

/** The one-sentence briefing at the top of Overview. Derived from engine output only. */
export function briefingHeadline(map: IdentityMapResponse | null | undefined, hubs: Hub[]): Headline | null {
  if (!map) return null;
  const top = hubs[0];
  if (top && top.reach >= 2) {
    const noun = anchorInfo(top.anchor.subKind).noun;
    const total = map.coverageSummary.declaredAccountsCount;
    const emphasis = top.reach >= total ? `every one of your ${countWord(total)} accounts` : `${countWord(top.reach)} of your ${countWord(total)} accounts`;
    return {
      before: `One ${noun} can open `,
      emphasis,
      after: ".",
      plain: `One ${noun} can open ${emphasis}.`
    };
  }
  const exposures = map.coverageSummary.exposuresCount;
  if (exposures > 0) {
    const emphasis = `${countWord(exposures)} ${exposures === 1 ? "thing" : "things"} about you`;
    return { before: "PHANTOM found ", emphasis, after: " worth understanding.", plain: `PHANTOM found ${emphasis} worth understanding.` };
  }
  return null;
}

/* ---------------- Correlation briefings → plain stories ---------------- */

export type BriefingKind = "recovery" | "phone" | "email" | "document" | "domain" | "other";

export function briefingKind(b: CorrelationBriefing): BriefingKind {
  const id = b.id ?? "";
  if (id.startsWith("rel_auth_weak")) return "recovery";
  if (id.startsWith("rel_phone_id")) return "phone";
  if (id.startsWith("rel_email_dep")) return "email";
  if (id.startsWith("rel_doc")) return "document";
  if (id.startsWith("rel_domain")) return "domain";
  return "other";
}

/** Node ids referenced inside a briefing id (anchors/accounts). */
export function briefingNodeIds(b: CorrelationBriefing, knownIds?: Iterable<string>): string[] {
  if (knownIds) {
    const found: string[] = [];
    for (const id of knownIds) if ((id.startsWith("acc_") || id.startsWith("anc_")) && (b.id ?? "").includes(id)) found.push(id);
    if (found.length) return found.sort((a, b2) => (b.id ?? "").indexOf(a) - (b.id ?? "").indexOf(b2));
  }
  return [...(b.id ?? "").matchAll(/(acc|anc)_[a-z0-9]+?0{3,}\d+/gi)].map((m) => m[0]);
}

export function briefingTitle(b: CorrelationBriefing, labels: Map<string, string>): string {
  const ids = briefingNodeIds(b, labels.keys());
  const acc = ids.find((i) => i.startsWith("acc_"));
  const accLabel = acc ? (labels.get(acc) ?? "").replace(/^Demo\s+/i, "") : "";
  switch (briefingKind(b)) {
    case "recovery":
      return accLabel ? `How your ${accLabel} gets recovered` : "How this account gets recovered";
    case "phone":
      return accLabel ? `Your phone number unlocks your ${accLabel}` : "Your phone number unlocks a service";
    case "email":
      return accLabel ? `Your email address unlocks your ${accLabel}` : "Your email address unlocks a service";
    case "document":
      return "Your details appear together in public";
    case "domain":
      return "Public records about your domain";
    default:
      return humanWords(b.title);
  }
}

export interface BriefingGroup {
  key: string;
  kind: BriefingKind;
  title: string;
  /** The shared root (e.g. the phone number) when several briefings converge on it. */
  root?: IdentityMapNode;
  members: CorrelationBriefing[];
  memberNodes: IdentityMapNode[];
  severity: string;
  confidence: string;
}

const SEV_RANK: Record<string, number> = { Critical: 5, High: 4, Medium: 3, "Low-Medium": 2, Low: 1 };
export function severityRank(s: string | undefined): number {
  return SEV_RANK[s ?? ""] ?? 0;
}

/**
 * Groups briefings that share the same anchor into one convergence story
 * ("your phone number unlocks 5 services") instead of five identical rows.
 */
export function groupBriefings(briefings: CorrelationBriefing[], map: IdentityMapResponse | null | undefined): BriefingGroup[] {
  const labels = labelMap(map);
  const byId = new Map((map?.nodes ?? []).map((n) => [n.id, n]));
  const groups = new Map<string, BriefingGroup>();
  for (const b of briefings) {
    const kind = briefingKind(b);
    const ids = briefingNodeIds(b, labels.keys());
    const anc = ids.find((i) => i.startsWith("anc_"));
    const acc = ids.find((i) => i.startsWith("acc_"));
    const key =
      (kind === "phone" || kind === "email") && anc
        ? `${kind}:${anc}`
        : kind === "recovery" || kind === "document"
          ? kind
          : `${kind}:${b.id}`;
    const g =
      groups.get(key) ??
      ({
        key,
        kind,
        title: "",
        root: anc ? byId.get(anc) : undefined,
        members: [],
        memberNodes: [],
        severity: b.severity,
        confidence: b.confidence
      } as BriefingGroup);
    g.members.push(b);
    const node = acc ? byId.get(acc) : undefined;
    if (node && !g.memberNodes.some((n) => n.id === node.id)) g.memberNodes.push(node);
    if (severityRank(b.severity) > severityRank(g.severity)) g.severity = b.severity;
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    const n = g.memberNodes.length;
    if ((g.kind === "phone" || g.kind === "email") && g.root) {
      const noun = anchorInfo(g.root.subKind).noun;
      g.title = n > 1 || !g.members[0] ? `One ${noun} unlocks ${countWord(n)} of your services` : briefingTitle(g.members[0], labels);
    } else if (g.kind === "document" && g.members.length > 1) {
      g.title = `Your details appear together in ${countWord(g.members.length)} public places`;
    } else if (g.kind === "recovery") {
      g.title = `How ${countWord(n || g.members.length)} of your accounts get recovered`;
    } else {
      g.title = g.members[0] ? briefingTitle(g.members[0], labels) : humanWords(g.kind);
    }
  }
  return [...groups.values()].sort(
    (a, b) => severityRank(b.severity) - severityRank(a.severity) || b.memberNodes.length - a.memberNodes.length
  );
}

/* ---------------- Misc ---------------- */

export function confidenceWords(c: string | number | undefined): string {
  if (typeof c === "number") return c >= 0.75 ? "High confidence" : c >= 0.45 ? "Medium confidence" : "Low confidence";
  if (!c) return "Confidence not stated";
  return `${c} confidence`;
}

export function severityWords(s: string | undefined): { label: string; tone: "signal" | "amber" | "quiet" } {
  switch (s) {
    case "Critical":
      return { label: "Act now", tone: "signal" };
    case "High":
      return { label: "Needs attention", tone: "signal" };
    case "Medium":
      return { label: "Worth reviewing", tone: "amber" };
    case "Low-Medium":
      return { label: "Low concern", tone: "quiet" };
    case "Low":
      return { label: "Low concern", tone: "quiet" };
    default:
      return { label: "Not rated", tone: "quiet" };
  }
}

export function protectionWords(r: ResilienceClass | string | undefined) {
  return describeResilience(r);
}

/** Splits findings into what needs attention, modelled protection checks, and unconfirmed matches. */
export function sortFindings(nodes: IdentityMapNode[]) {
  const all = nodes.filter((n) => n.kind === "exposure" || n.kind === "hypothesis");
  const isProtectionCheck = (n: IdentityMapNode) => n.kind === "exposure" && /— R[0-4]$/.test(n.label);
  const attention = all
    .filter((n) => n.kind === "exposure" && !isProtectionCheck(n) && severityRank(n.severity) >= 3)
    .sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
  const otherExposures = all.filter((n) => n.kind === "exposure" && !isProtectionCheck(n) && severityRank(n.severity) < 3);
  const protection = all.filter(isProtectionCheck);
  const matches = all.filter((n) => n.kind === "hypothesis");
  return { all, attention: [...attention, ...otherExposures], protection, matches };
}

export function relevanceTone(band: string): "signal" | "amber" | "quiet" {
  if (band.startsWith("High")) return "signal";
  if (band.startsWith("Medium")) return "amber";
  return "quiet";
}
