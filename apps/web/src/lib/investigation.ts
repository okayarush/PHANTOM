/**
 * The investigation layer.
 *
 * Turns what the engine returned (evidence records, identity-map relationships, the structural
 * model, the preventive plan and the India scenario library) into a small number of ranked,
 * fully explained connections. Everything here is derived: a connection only exists when the
 * records or relationships that make it up exist, and every sentence names its basis.
 * Literal identifier matching against record text is the only inference made here, and it is
 * labelled as such.
 */
import type {
  Assessment,
  CorrelationIntelligenceResponse,
  EvidenceItem,
  IdentityMapNode,
  IdentityMapResponse,
  ProvenanceClass
} from "@/api/types";
import type { IconName } from "@/components/ui";
import { anchorInfo, countWord, findHubs, serviceInfo } from "@/lib/intel";

/* ---------------- Records ---------------- */

export type RecordKind = "observed" | "illustrative" | "modelled";

export interface InvestigationRecord {
  id: string;
  platform: string;
  sourceClass: string;
  /** Excerpt without the provenance prefix (the prefix is shown as `kind`). */
  text: string;
  observedAt?: string;
  provenance: ProvenanceClass;
  kind: RecordKind;
  /** Your verified identifiers that appear word for word in this record. */
  identifiers: IdentityMapNode[];
  /** Your declared services that this record names (brand words, e.g. "HDFC", "PhonePe"). */
  services: IdentityMapNode[];
  /** How the engine resolved claims built from this record, best tier first. */
  resolution?: { tier?: string; status: string; nodeId: string };
}

export function platformOf(uri: string): string {
  try {
    return new URL(uri).host.replace(/^www\./, "");
  } catch {
    return uri;
  }
}

export function recordKind(p: ProvenanceClass, sourceClass: string): RecordKind {
  if (p === "REAL") return "observed";
  if (p === "PLANTED") return "illustrative";
  return sourceClass.startsWith("synthetic_") ? "modelled" : "illustrative";
}

export const RECORD_KIND_WORDS: Record<RecordKind, { label: string; detail: string }> = {
  observed: { label: "Observed", detail: "Retrieved from a permitted source." },
  illustrative: {
    label: "Illustrative record",
    detail: "A demo record that imitates the named platform. It was not retrieved from that platform."
  },
  modelled: {
    label: "Modelled assumption",
    detail: "Describes what is commonly true, not something found about you."
  }
};

const PREFIX = /^(?:Illustrative|Modelled) record(?: \((?:planted|synthetic)\))?:\s*/i;

function digits(s: string) {
  return s.replace(/\D+/g, "");
}

function mentions(text: string, n: IdentityMapNode): boolean {
  const t = text.toLowerCase();
  if (n.subKind === "phone") {
    const d = digits(n.label);
    return d.length >= 8 && digits(text).includes(d.slice(-10));
  }
  const v = n.label.trim().toLowerCase().replace(/^@/, "");
  if (v.length < 4) return false;
  if (n.subKind === "domain") {
    const total = t.split(v).length - 1;
    const inEmail = t.split(`@${v}`).length - 1;
    return total > inEmail;
  }
  return t.includes(v);
}

const GENERIC = new Set(["personal", "email", "mobile", "connection", "bank", "netbanking", "upi", "app", "account", "profile", "demo"]);
function brandWords(label: string): string[] {
  return label
    .split(/[^A-Za-z]+/)
    .filter((w) => w.length >= 3 && !GENERIC.has(w.toLowerCase()));
}

export function buildRecords(evidence: EvidenceItem[], map: IdentityMapResponse): InvestigationRecord[] {
  const anchors = map.nodes.filter((n) => n.kind === "anchor");
  const accounts = map.nodes.filter((n) => n.kind === "account");
  const hyps = map.nodes.filter((n) => n.kind === "hypothesis");
  const seen = new Set<string>();
  const out: InvestigationRecord[] = [];
  for (const e of evidence) {
    const stripped = e.safeExcerpt.replace(PREFIX, "").trim();
    const text = stripped.charAt(0).toUpperCase() + stripped.slice(1);
    const platform = platformOf(e.canonicalSourceUri);
    // The seeded copy and the scanned copy of the same record collapse into one.
    const key = `${platform}|${e.sourceClass === "dns_security_posture" ? text : text.slice(0, 30).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const services = accounts.filter((a) => {
      const brands = brandWords(a.label);
      return brands.some((b) => new RegExp(`\\b${b}\\b`).test(text) && !platform.toLowerCase().includes(b.toLowerCase()));
    });
    const linked = hyps
      .filter((h) => h.evidenceIds.includes(e.id))
      .sort((a, b) => (a.resolutionTier ?? "T9").localeCompare(b.resolutionTier ?? "T9"))[0];
    out.push({
      id: e.id,
      platform,
      sourceClass: e.sourceClass,
      text,
      observedAt: e.observedAt ?? e.retrievedAt,
      provenance: e.provenanceClass,
      kind: recordKind(e.provenanceClass, e.sourceClass),
      identifiers: anchors.filter((a) => mentions(text, a)),
      services,
      resolution: linked ? { tier: linked.resolutionTier, status: linked.status, nodeId: linked.id } : undefined
    });
  }
  return out.sort((a, b) => (b.observedAt ?? "").localeCompare(a.observedAt ?? ""));
}

/* ---------------- Connections ---------------- */

export interface Piece {
  key: string;
  kind: "identifier" | "service" | "record";
  label: string;
  sub: string;
  icon: IconName;
  nodeId?: string;
  record?: InvestigationRecord;
}

export interface Defence {
  key: string;
  title: string;
  detail?: string;
  effort?: string;
  inPlan: boolean;
}

export interface Connection {
  id: string;
  title: string;
  /** One sentence a non-technical person understands in seconds. */
  summary: string;
  pieces: Piece[];
  /** How the pieces are joined. */
  link: string;
  why: string;
  consequence: string;
  verified: string[];
  inferred: string[];
  assumptions: string[];
  scenarioKeys: string[];
  defences: Defence[];
  recordIds: string[];
  nodeIds: string[];
  tone: "signal" | "amber";
}

function idPiece(n: IdentityMapNode): Piece {
  const info = anchorInfo(n.subKind);
  return { key: n.id, kind: "identifier", label: n.label, sub: `Your ${info.noun}`, icon: info.icon, nodeId: n.id };
}
function servicePiece(n: IdentityMapNode, how?: string): Piece {
  const info = serviceInfo(n.subKind);
  return { key: n.id, kind: "service", label: n.label.replace(/^Demo\s+/i, ""), sub: how ?? `A ${info.noun} you use`, icon: info.icon, nodeId: n.id };
}
function recordPiece(r: InvestigationRecord): Piece {
  return {
    key: r.id,
    kind: "record",
    label: r.platform,
    sub: RECORD_KIND_WORDS[r.kind].label,
    icon: r.kind === "modelled" ? "layers" : "source",
    record: r
  };
}

function listWords(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function controlsFor(
  keys: string[],
  scenarioKeys: string[],
  assessment: Assessment | null | undefined,
  corr: CorrelationIntelligenceResponse | null | undefined
): Defence[] {
  const plan = [
    ...(assessment?.preventivePlan?.immediateHighLeverage ?? []),
    ...(assessment?.preventivePlan?.structuralDecoupling ?? []),
    ...(assessment?.preventivePlan?.hygieneAndReconfirmation ?? [])
  ];
  const out: Defence[] = [];
  for (const key of keys) {
    const item = plan.find((p) => p.controlKeys.length === 1 && p.controlKeys[0] === key) ?? plan.find((p) => p.controlKeys.includes(key));
    const scen = corr?.indiaScenarios.flatMap((s) => s.defensiveControls).find((c) => c.controlKey === key);
    if (!item && !scen) continue;
    out.push({
      key,
      title: scen?.title ?? item!.title,
      detail: scen?.stepsSummary,
      effort: scen?.effortBand ?? item?.modelledCounterfactual.effortBand,
      inPlan: !!item
    });
  }
  // Fall back to the scenarios' own documented controls.
  if (!out.length) {
    for (const sk of scenarioKeys) {
      const s = corr?.indiaScenarios.find((x) => x.scenarioKey === sk);
      for (const c of s?.defensiveControls ?? []) {
        if (out.some((d) => d.key === c.controlKey)) continue;
        out.push({ key: c.controlKey, title: c.title, detail: c.stepsSummary, effort: c.effortBand, inPlan: plan.some((p) => p.controlKeys.includes(c.controlKey)) });
        if (out.length >= 2) break;
      }
    }
  }
  return out;
}

export interface Investigation {
  records: InvestigationRecord[];
  connections: Connection[];
  footprint: Array<{ platform: string; records: InvestigationRecord[] }>;
  pendingMatches: number;
}

export function buildInvestigation(
  map: IdentityMapResponse,
  evidence: EvidenceItem[],
  assessment?: Assessment | null,
  corr?: CorrelationIntelligenceResponse | null
): Investigation {
  const records = buildRecords(evidence, map);
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const anchors = map.nodes.filter((n) => n.kind === "anchor");
  const connections: Connection[] = [];
  const used = new Set<string>();

  /* 1. The recovery hub, and whether it is publicly tied to you */
  const hub = findHubs(map, assessment)[0];
  if (hub && hub.dependents.length >= 2) {
    const noun = anchorInfo(hub.anchor.subKind).noun;
    const how = new Map<string, string[]>();
    for (const r of hub.relationships) {
      const w = r.label === "Recovery link" ? "account recovery" : r.label === "Sign-in / OTP link" ? "sign-in codes" : "";
      if (!w) continue;
      const arr = how.get(r.to) ?? [];
      if (!arr.includes(w)) arr.push(w);
      how.set(r.to, arr);
    }
    const publicRecs = records.filter((r) => r.identifiers.some((i) => i.id === hub.anchor.id));
    const observedPublic = publicRecs.filter((r) => r.kind !== "modelled");
    const modelledPublic = publicRecs.filter((r) => r.kind === "modelled");
    publicRecs.forEach((r) => used.add(r.id));
    const extra = (assessment?.structuralWeaknesses?.hubs.find((h) => h.hubId === hub.anchor.id) as { transitiveAccountIds?: string[] } | undefined)
      ?.transitiveAccountIds?.filter((id) => !hub.dependents.some((d) => d.id === id))
      .map((id) => byId.get(id)?.label.replace(/^Demo\s+/i, "") ?? "")
      .filter(Boolean);
    connections.push({
      id: "recovery-hub",
      title: observedPublic.length
        ? `Your ${noun} opens ${countWord(hub.reach)} accounts, and it's tied to your name in public`
        : `One ${noun} opens ${countWord(hub.reach)} of your accounts`,
      summary: observedPublic.length
        ? `${capital(listWords(hub.dependents.map((d) => d.label.replace(/^Demo\s+/i, ""))))} all trust codes sent to ${hub.anchor.label}, and a page on ${listWords(uniqStr(observedPublic.map((r) => r.platform)))} links that number to your name.`
        : `${capital(listWords(hub.dependents.map((d) => d.label.replace(/^Demo\s+/i, ""))))} all trust codes sent to ${hub.anchor.label}.`,
      pieces: [idPiece(hub.anchor), ...hub.dependents.map((d) => servicePiece(d, capital((how.get(d.id) ?? []).join(" and ") || "Depends on it"))), ...publicRecs.map(recordPiece)],
      link: `Each service treats a code sent to ${hub.anchor.label} as proof that it's you.${observedPublic.length ? ` That same number appears next to your name on ${listWords(observedPublic.map((r) => r.platform))}.` : ""}`,
      why:
        `Depending on a phone number is normal. Depending on one number for ${countWord(hub.reach)} accounts means it becomes a single key.` +
        (observedPublic.length
          ? " Because the number is publicly tied to your name, someone can call your mobile operator pretending to be you, ask for a replacement SIM, and every code that follows goes to them."
          : ""),
      consequence: `If the number is taken over (SIM swap, port-out or a stolen phone), ${listWords(hub.dependents.map((d) => d.label.replace(/^Demo\s+/i, "")))}${extra?.length ? `, and through your email ${listWords(extra)},` : ""} can be reset by whoever holds it.`,
      verified: [
        `You declared that ${countWord(hub.dependents.length)} services send sign-in or recovery codes to ${hub.anchor.label}.`,
        ...observedPublic.map((r) => `${r.platform}: ${trimSentence(r.text)} (${RECORD_KIND_WORDS[r.kind].label.toLowerCase()})`)
      ],
      inferred: [
        ...(extra?.length ? [`PHANTOM counts ${countWord(hub.reach)} accounts, not ${countWord(hub.dependents.length)}: ${listWords(extra)} recovers through an account this number controls.`] : []),
        ...(observedPublic.length ? [`The record contains your verified number word for word, so PHANTOM links it to you without needing your confirmation.`] : [])
      ],
      assumptions: [
        "PHANTOM's model assumes a password or one-time code could leak, and asks what still protects each account.",
        ...modelledPublic.map((r) => `${r.platform}: ${trimSentence(r.text)}`)
      ],
      scenarioKeys: ["IN-TEL-001", "IN-SOC-001"],
      defences: controlsFor(["enable_sim_lock_and_operator_port_protection", "decouple_sms_recovery_to_authenticator_or_passkey"], ["IN-TEL-001"], assessment, corr),
      recordIds: publicRecs.map((r) => r.id),
      nodeIds: [hub.anchor.id, ...hub.dependents.map((d) => d.id)],
      tone: "signal"
    });
  }

  /* 2. Identifiers that lead to each other (username → name → email) */
  const linking = records.filter((r) => r.kind !== "modelled" && !used.has(r.id) && r.identifiers.length >= 2);
  if (linking.length) {
    const ids = uniq(linking.flatMap((r) => r.identifiers));
    const handle = ids.find((i) => i.subKind === "handle");
    const email = ids.find((i) => i.subKind === "email");
    linking.forEach((r) => used.add(r.id));
    connections.push({
      id: "identity-chain",
      title: handle && email ? "Your username leads straight to your name and personal email" : "Your identifiers lead to each other in public",
      summary: `On ${listWords(uniqStr(linking.map((r) => r.platform)))}, ${listWords(ids.map((i) => i.label))} appear together, so each one leads to the others.`,
      pieces: [...ids.map(idPiece), ...linking.map(recordPiece)],
      link: linking.map((r) => `${r.platform} shows ${listWords(r.identifiers.map((i) => i.label))} together.`).join(" "),
      why: handle
        ? `On its own, ${handle.label} is just a username. Once it's joined to your real name${email ? ` and ${email.label}` : ""}, anyone can write to you as someone who knows your work, using details that make a message believable.`
        : "Each identifier on its own says little. Joined together, they let someone build a convincing picture of who you are.",
      consequence: "A targeted phishing message that mentions your real projects, your username and your email is far more likely to be trusted than a generic one.",
      verified: linking.map((r) => `${r.platform}: ${trimSentence(r.text)} (${RECORD_KIND_WORDS[r.kind].label.toLowerCase()})`),
      inferred: [
        `Matched by exact identifiers: each record contains ${listWords(ids.map((i) => i.label))} word for word.`,
        ...linking.filter((r) => r.resolution?.tier).map((r) => `The engine resolved the ${r.platform} record at its highest-confidence tier (${r.resolution!.tier}).`)
      ],
      assumptions: ["Assumes these public pages stay reachable; PHANTOM doesn't know who has already read them."],
      scenarioKeys: ["IN-SOC-004"],
      defences: controlsFor([], ["IN-SOC-004"], assessment, corr),
      recordIds: linking.map((r) => r.id),
      nodeIds: ids.map((i) => i.id),
      tone: "signal"
    });
  }

  /* 3. A public post that names the services you use */
  const naming = records.filter((r) => !used.has(r.id) && r.kind !== "modelled" && r.services.length > 0 && r.identifiers.length > 0);
  if (naming.length) {
    const services = uniq(naming.flatMap((r) => r.services));
    const ids = uniq(naming.flatMap((r) => r.identifiers));
    naming.forEach((r) => used.add(r.id));
    connections.push({
      id: "services-in-public",
      title: `A public post names your ${listWords(services.map((s) => serviceShort(s.label)))}`,
      summary: `A post on ${listWords(uniqStr(naming.map((r) => r.platform)))} written as ${listWords(ids.map((i) => i.label))} mentions ${listWords(services.map((s) => serviceShort(s.label)))} and a payment problem.`,
      pieces: [...ids.map(idPiece), ...naming.map(recordPiece), ...services.map((s) => servicePiece(s))],
      link: `The post is written under ${listWords(ids.map((i) => i.label))}, and it names services you declared: ${listWords(services.map((s) => s.label))}.`,
      why: "Fake customer-care callers look for exactly this: someone who has said in public which bank and payment app they use, and that something is wrong. They can call with the right names and a believable story.",
      consequence: "A call or message posing as your bank's or UPI app's support, offering to “fix” the stuck payment, and asking you to approve a request or share a code.",
      verified: [
        ...naming.map((r) => `${r.platform}: ${trimSentence(r.text)} (${RECORD_KIND_WORDS[r.kind].label.toLowerCase()})`),
        `You declared ${listWords(services.map((s) => s.label))} as services you use.`
      ],
      inferred: [
        `PHANTOM matched the service names in the post to the services you declared. It hasn't confirmed the post is yours; the username is.`,
        ...(naming.some((r) => r.resolution && r.resolution.tier !== "T0" && r.resolution.tier !== "T1") ? ["The engine keeps this post as a possible match until you confirm it."] : [])
      ],
      assumptions: ["Assumes a scammer reading the post could find your number, which connection 1 shows is possible."],
      scenarioKeys: ["IN-PAY-003", "IN-PAY-002"],
      defences: controlsFor(["verify_payment_request_out_of_band", "use_official_fraud_reporting_channel"], ["IN-PAY-003"], assessment, corr),
      recordIds: naming.map((r) => r.id),
      nodeIds: [...ids, ...services].map((n) => n.id),
      tone: "amber"
    });
  }

  /* 4. Mail can be forged from your own domain */
  const dns = records.find((r) => r.sourceClass === "dns_security_posture" && /DMARC=missing/i.test(r.text));
  const domain = anchors.find((a) => a.subKind === "domain" && dns && dns.text.toLowerCase().includes(a.label.toLowerCase()));
  if (dns && domain) {
    const mailOnDomain = anchors.filter((a) => a.subKind === "email" && a.label.toLowerCase().endsWith(`@${domain.label.toLowerCase()}`));
    used.add(dns.id);
    connections.push({
      id: "domain-spoofing",
      title: mailOnDomain.length ? "Anyone can send email that looks like it's from you" : "Your domain doesn't protect against forged email",
      summary: `${domain.label} publishes no DMARC policy${mailOnDomain.length ? `, and your address ${mailOnDomain[0]!.label} lives on it` : ""}.`,
      pieces: [idPiece(domain), ...mailOnDomain.map(idPiece), recordPiece(dns)],
      link: `A DNS lookup for ${domain.label} found an SPF record but no DMARC policy.${mailOnDomain.length ? ` Your email address uses this domain.` : ""}`,
      why: "DMARC is how a domain tells Gmail, Outlook and others to reject mail that pretends to come from it. Without it, many providers deliver forged messages normally.",
      consequence: `Someone could email your contacts as ${mailOnDomain[0]?.label ?? `someone@${domain.label}`}, for example asking a colleague or relative to pay an “urgent” UPI request.`,
      verified: [`${dns.platform}: ${trimSentence(dns.text)}`],
      inferred: mailOnDomain.length ? [`${mailOnDomain[0]!.label} is on this domain, so forged mail would carry your exact address.`] : [],
      assumptions: ["Assumes receiving providers don't block the forged mail by other means; some do."],
      scenarioKeys: ["IN-SOC-004"],
      defences: [
        {
          key: "dmarc-policy",
          title: `Publish a DMARC policy for ${domain.label}`,
          detail: "Add a _dmarc TXT record, start with p=quarantine and move to p=reject once legitimate mail passes. This step comes from the DNS finding itself; it isn't yet part of PHANTOM's ranked plan.",
          inPlan: false
        }
      ],
      recordIds: [dns.id],
      nodeIds: [domain.id, ...mailOnDomain.map((m) => m.id)],
      tone: "amber"
    });
  }

  /* 5. Name, work and city are public together */
  const persona = records.filter(
    (r) => !used.has(r.id) && r.kind !== "modelled" && /public_profile|public_event|speaker|directory/.test(r.sourceClass) && r.identifiers.length > 0
  );
  const personaModel = records.filter((r) => r.kind === "modelled" && /employer|city|name/i.test(r.text) && !used.has(r.id));
  if (persona.length) {
    const ids = uniq(persona.flatMap((r) => r.identifiers));
    connections.push({
      id: "public-persona",
      title: "Your name, job and city are public together",
      summary: `${persona.length === 1 ? "A public page on" : "Public pages on"} ${listWords(uniqStr(persona.map((r) => r.platform)))} ${persona.length === 1 ? "describes" : "describe"} who you are, what you do and which city you're in.`,
      pieces: [...ids.map(idPiece), ...persona.map(recordPiece), ...personaModel.map(recordPiece)],
      link: `Both records point back to ${listWords(ids.map((i) => i.label))}, so they describe the same person as your other identifiers.`,
      why: "Impersonation works when the caller already knows true details. A name, employer, role and city, together, let someone sound like a colleague, a recruiter or an official.",
      consequence: "A call claiming to be from police, a courier or your employer that uses true details to create urgency, the pattern behind “digital arrest” scams and voice-clone requests.",
      verified: persona.map((r) => `${r.platform}: ${trimSentence(r.text)} (${RECORD_KIND_WORDS[r.kind].label.toLowerCase()})`),
      inferred: [`Linked to you through ${listWords(ids.map((i) => i.label))}, which appear in the records.`],
      assumptions: personaModel.map((r) => `${r.platform}: ${trimSentence(r.text)}`),
      scenarioKeys: ["IN-SOC-001", "IN-SOC-006"],
      defences: controlsFor(["verify_authority_claims_via_official_channel", "verify_voice_video_deepfake_out_of_band"], ["IN-SOC-001"], assessment, corr),
      recordIds: [...persona, ...personaModel].map((r) => r.id),
      nodeIds: ids.map((i) => i.id),
      tone: "amber"
    });
  }

  const platforms = new Map<string, InvestigationRecord[]>();
  for (const r of records) {
    const arr = platforms.get(r.platform) ?? [];
    arr.push(r);
    platforms.set(r.platform, arr);
  }
  const footprint = [...platforms.entries()]
    .map(([platform, recs]) => ({ platform, records: recs }))
    .sort((a, b) => b.records.length - a.records.length || a.platform.localeCompare(b.platform));

  const pendingMatches = map.nodes.filter(
    (n) => n.kind === "hypothesis" && n.certainty !== "contradicted" && n.resolutionTier !== "T0" && n.resolutionTier !== "T1" && n.status !== "rejected_by_user"
  ).length;

  return { records, connections, footprint, pendingMatches };
}

/* ---------------- helpers ---------------- */
function uniq<T extends { id: string }>(arr: T[]): T[] {
  const m = new Map<string, T>();
  for (const x of arr) m.set(x.id, x);
  return [...m.values()];
}
function uniqStr(a: string[]): string[] {
  return [...new Set(a)];
}
function capital(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function trimSentence(s: string): string {
  const first = s.split(/(?<=\.)\s/)[0] ?? s;
  return first.replace(/\.$/, "");
}
function serviceShort(label: string): string {
  return label.replace(/^Demo\s+/i, "").replace(/\s*\(UPI\)/, " UPI app").replace(/ NetBanking$/, "");
}
