/**
 * Correlation stories: a presentation model over engine briefings.
 * Groups and de-duplicates; never adds a finding, link, consequence or action.
 */
import type { CorrelationBriefing, IdentityMapNode, IdentityMapResponse, ProvenanceClass } from "@/api/types";
import {
  anchorInfo,
  countWord,
  exposureShortTitle,
  groupBriefings,
  labelMap,
  nodeShortLabel,
  plain,
  serviceInfo,
  severityRank,
  type BriefingGroup,
  type BriefingKind
} from "@/lib/intel";
import { weakestProvenance } from "@/lib/format";
import type { IconName } from "@/components/ui";

export interface StoryPiece {
  key: string;
  label: string;
  detail: string;
  icon: IconName;
  provenance: ProvenanceClass | null;
  evidenceIds: string[];
  nodeId?: string;
  /** A literal identifier (phone, email, handle, domain), set in mono. */
  literal?: boolean;
}

export interface CorrelationStory {
  key: string;
  kind: BriefingKind;
  title: string;
  /** One short line used in the story selector. */
  short: string;
  severity: string;
  confidence: string;
  members: CorrelationBriefing[];
  pieces: StoryPiece[];
  connected: string[];
  combined: string;
  consequences: string[];
  actions: Array<{ controlKey: string; title: string; effortBand: string }>;
  assumptions: string[];
  uncertainty: string[];
  evidenceIds: string[];
  scenarioKeys: string[];
  provenance: ProvenanceClass | null;
}

const uniq = <T,>(xs: T[]) => [...new Set(xs)];

function mergeDocuments(groups: BriefingGroup[]): BriefingGroup[] {
  const docs = groups.filter((g) => g.kind === "document");
  if (docs.length <= 1) return groups;
  const first = docs[0]!;
  const merged: BriefingGroup = {
    ...first,
    key: "document:all",
    members: docs.flatMap((d) => d.members),
    memberNodes: docs.flatMap((d) => d.memberNodes),
    severity: docs.reduce((s, d) => (severityRank(d.severity) > severityRank(s) ? d.severity : s), first.severity)
  };
  const out: BriefingGroup[] = [];
  let placed = false;
  for (const g of groups) {
    if (g.kind !== "document") out.push(g);
    else if (!placed) {
      out.push(merged);
      placed = true;
    }
  }
  return out;
}

const an = (w: string) => (/^[aeiou]/i.test(w) && !/^U[A-Z]/.test(w) ? `An ${w}` : `A ${w}`);

/** Engine text sometimes capitalises "Your" mid-sentence after rewording; keep it lower-case there. */
export function tidy(s: string): string {
  return s.replace(/([a-z,]) Your\b/g, "$1 your").replace(/"Demo /g, "\u201c").replace(/"([^"]*)"/g, "\u201c$1\u201d");
}

function nodePiece(n: IdentityMapNode, detail: string): StoryPiece {
  const icon: IconName = n.kind === "anchor" ? anchorInfo(n.subKind).icon : n.kind === "account" ? serviceInfo(n.subKind).icon : "flare";
  return {
    key: n.id,
    label: n.kind === "anchor" ? n.label : nodeShortLabel(n),
    detail,
    icon,
    provenance: n.provenanceClass,
    evidenceIds: n.evidenceIds,
    nodeId: n.id,
    literal: n.kind === "anchor"
  };
}

export function buildStories(briefings: CorrelationBriefing[], map: IdentityMapResponse | null | undefined): CorrelationStory[] {
  const labels = labelMap(map);
  const groups = mergeDocuments(groupBriefings(briefings, map));
  // Convergence stories (one identifier → many services) lead when severity ties.
  const lead = (k: BriefingKind) => (k === "phone" || k === "email" ? 1 : 0);
  const ordered = groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => severityRank(b.g.severity) - severityRank(a.g.severity) || lead(b.g.kind) - lead(a.g.kind) || a.i - b.i)
    .map((x) => x.g);
  return ordered.map((g) => {
    const pieces: StoryPiece[] = [];
    if ((g.kind === "phone" || g.kind === "email") && g.root) {
      pieces.push(nodePiece(g.root, `Your verified ${anchorInfo(g.root.subKind).noun}`));
      for (const n of g.memberNodes) pieces.push(nodePiece(n, `${an(serviceInfo(n.subKind).noun)} you declared`));
    } else if (g.kind === "recovery") {
      for (const n of g.memberNodes) pieces.push(nodePiece(n, `${an(serviceInfo(n.subKind).noun)} you declared`));
    }
    const seen = new Set(pieces.map((p) => p.key));
    for (const b of g.members) {
      for (const e of b.stages.individualExposures) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        pieces.push({
          key: e.id,
          label: exposureShortTitle(plain(e.label, labels)),
          detail: `Seen in ${e.source}`,
          icon: "flare",
          provenance: e.provenanceClass,
          evidenceIds: e.evidenceIds,
          nodeId: e.id
        });
      }
    }

    const consequences = uniq(g.members.flatMap((b) => b.stages.potentialConsequences.map((c) => tidy(plain(c, labels)))));
    const actionsMap = new Map<string, { controlKey: string; title: string; effortBand: string }>();
    for (const b of g.members) for (const a of b.stages.defensiveActions) if (!actionsMap.has(a.controlKey)) actionsMap.set(a.controlKey, a);
    const connected = uniq(g.members.map((b) => tidy(plain(b.stages.connectedInformation, labels))).filter(Boolean));
    const combined = uniq(g.members.map((b) => tidy(plain(b.stages.combinedExposure, labels))).filter(Boolean))[0] ?? "";
    const evidenceIds = uniq([...g.members.flatMap((b) => b.evidenceIds), ...pieces.flatMap((p) => p.evidenceIds)]);
    const provenance = weakestProvenance([...g.members.map((b) => b.provenanceClass), ...pieces.map((p) => p.provenance ?? undefined)]);
    const confidence = g.members.reduce(
      (c, b) => (["Low", "Medium", "High"].indexOf(b.confidence) > ["Low", "Medium", "High"].indexOf(c) ? b.confidence : c),
      g.members[0]?.confidence ?? "Low"
    );

    let title = g.title;
    let short = g.title;
    const n = g.members.length;
    if (g.kind === "document") {
      title = n > 1 ? `Your details appear together in ${countWord(n)} public places` : "Your details appear together in public";
      short = `${n} public ${n === 1 ? "mention" : "mentions"}`;
    } else if (g.kind === "phone" && g.root) short = `${anchorInfo(g.root.subKind).noun} → ${g.memberNodes.length} services`;
    else if (g.kind === "email" && g.root) short = `${anchorInfo(g.root.subKind).noun} → ${g.memberNodes.length} ${g.memberNodes.length === 1 ? "service" : "services"}`;
    else if (g.kind === "recovery") short = `Recovery of ${g.memberNodes.length || n} accounts`;
    else if (g.kind === "domain") short = "Domain records";

    return {
      key: g.key,
      kind: g.kind,
      title,
      short: short.charAt(0).toUpperCase() + short.slice(1),
      severity: g.severity,
      confidence,
      members: g.members,
      pieces,
      connected,
      combined,
      consequences,
      actions: [...actionsMap.values()],
      assumptions: uniq(g.members.flatMap((b) => b.assumptions.map((a) => tidy(plain(a, labels))))),
      uncertainty: uniq(g.members.map((b) => tidy(plain(b.uncertaintyNote, labels))).filter(Boolean)),
      evidenceIds,
      scenarioKeys: uniq(g.members.flatMap((b) => b.relatedScenarioKeys)),
      provenance
    };
  });
}

/** One sentence for the combined-exposure core, built from the story's own facts. */
export function combinedHeadline(s: CorrelationStory): string {
  switch (s.kind) {
    case "phone":
    case "email": {
      const root = s.pieces[0];
      const rest = s.pieces.length - 1;
      return root ? `Whoever controls ${root.label} can reach ${countWord(rest)} ${rest === 1 ? "service" : "services"}` : s.title;
    }
    case "recovery":
      return `${countWord(s.pieces.length)} accounts share the same way back in`;
    case "document":
      return "Scattered mentions add up to a profile";
    case "domain":
      return "Public infrastructure tied to your domain";
    default:
      return s.title;
  }
}
