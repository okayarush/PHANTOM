/**
 * Defence Centre view-model. Pure re-shaping of engine output: no numbers are created here,
 * only grouped, joined and phrased.
 */
import type {
  AccountDelta,
  Assessment,
  CounterfactualResult,
  DefenceAction,
  PlanItem,
  Recommendation,
  ResilienceClass,
  WeaknessModel
} from "@/api/types";
import { RESILIENCE_ORDER } from "@/lib/format";
import { barrierWords, countWord, humanWords } from "@/lib/intel";

/** 0..4 for R0..R4, -1 when not modellable. */
export function levelOf(r: ResilienceClass | string | undefined): number {
  return RESILIENCE_ORDER.indexOf(r as ResilienceClass);
}

export interface AccountState {
  id: string;
  label: string;
  providerClass: string;
  resilience: ResilienceClass;
  level: number;
  /** When a shared root collapses barriers, the level it would have on paper. */
  nominal?: ResilienceClass;
  nominalLevel?: number;
  sharedRootLabel?: string;
  sharedRootExplanation?: string;
  lastWall: string[];
  severity: string;
}

export function shortName(label: string): string {
  return label.replace(/^Demo\s+/i, "");
}

export function accountStates(a: Assessment | null | undefined, w: WeaknessModel | null | undefined): AccountState[] {
  if (!a) return [];
  const collapse = new Map((w?.correlatedBarriers ?? a.structuralWeaknesses?.correlatedBarriers ?? []).map((c) => [c.accountId, c]));
  return a.authAndRecoveryWeaknesses.map((x) => {
    const c = collapse.get(x.accountId);
    const collapsed = !!c?.correlatedBarrierCollapse;
    const resilience = collapsed ? c!.effectiveResilienceClass : x.resilienceClass;
    return {
      id: x.accountId,
      label: shortName(x.accountLabel),
      providerClass: x.providerClass,
      resilience,
      level: levelOf(resilience),
      nominal: collapsed ? c!.nominalResilienceClass : undefined,
      nominalLevel: collapsed ? levelOf(c!.nominalResilienceClass) : undefined,
      sharedRootLabel: collapsed ? c!.sharedRootLabel : undefined,
      sharedRootExplanation: collapsed ? c!.explanation : undefined,
      lastWall: x.lastWall,
      severity: x.severity
    };
  });
}

export function lastWallWords(walls: string[]): string {
  if (!walls.length) return "PHANTOM couldn't identify a final barrier.";
  return `Last line of protection: ${walls.map(barrierWords).join(" and ")}.`;
}

/* ---------------- Plan ---------------- */

export type Stage = "immediate" | "structural" | "hygiene" | "more";

export const STAGE_COPY: Record<Stage, { title: string; body: string }> = {
  immediate: {
    title: "Do these first",
    body: "Quick steps that remove a shared point of failure or close the widest gap."
  },
  structural: {
    title: "Then untangle the dependencies",
    body: "Bigger changes that stop one identifier from holding the keys to everything."
  },
  hygiene: {
    title: "Keep it that way",
    body: "Periodic checks that stop old exposures from quietly coming back."
  },
  more: {
    title: "Also recommended",
    body: "Further steps PHANTOM suggests for your setup."
  }
};

interface Dimensions {
  eliminatesSpofOrCorrelatedCollapse?: boolean;
  criticalResilienceLiftCount?: number;
  transitiveBlastRadiusReduction?: number;
  activeDriftSignalsAddressed?: number;
  verificationLevelAvailable?: string;
  effortBand?: string;
  userInconvenience?: string;
}

export interface PlanEntry {
  key: string;
  stage: Stage;
  rank?: number;
  title: string;
  controlKeys: string[];
  primaryKey: string;
  isBundle: boolean;
  why: string[];
  whyRaw?: string;
  effortBand: string;
  outcome?: CounterfactualResult;
  rec?: Recommendation;
  officialSourceRefs: string[];
  status?: DefenceAction;
}

export function whyWords(d: Dimensions | undefined, rec?: Recommendation): string[] {
  const out: string[] = [];
  if (d?.eliminatesSpofOrCorrelatedCollapse) out.push("Breaks a shared point of failure");
  if ((d?.criticalResilienceLiftCount ?? 0) > 0)
    out.push(`Strengthens ${countWord(d!.criticalResilienceLiftCount!)} critical account${d!.criticalResilienceLiftCount! > 1 ? "s" : ""}`);
  if ((d?.transitiveBlastRadiusReduction ?? 0) > 0)
    out.push(`Narrows what one takeover can reach by ${d!.transitiveBlastRadiusReduction}`);
  if ((d?.activeDriftSignalsAddressed ?? 0) > 0) out.push("Answers a recent change PHANTOM noticed");
  if (d?.effortBand === "low") out.push("Quick to do");
  if (d?.verificationLevelAvailable === "V2" || d?.verificationLevelAvailable === "V3") out.push("You can record proof");
  if (!out.length && rec && rec.affectedRouteCount > 0)
    out.push(`Touches ${countWord(rec.affectedRouteCount)} sign-in or recovery route${rec.affectedRouteCount > 1 ? "s" : ""}`);
  return out;
}

export function buildPlan(
  plan: Assessment["preventivePlan"] | null | undefined,
  recs: Recommendation[],
  actions: DefenceAction[]
): PlanEntry[] {
  const recBy = new Map(recs.map((r) => [r.actionTemplateId, r]));
  const actBy = new Map(actions.map((a) => [a.actionTemplateId, a]));
  const used = new Set<string>();
  const out: PlanEntry[] = [];
  const stages: Array<[Stage, PlanItem[] | undefined]> = [
    ["immediate", plan?.immediateHighLeverage],
    ["structural", plan?.structuralDecoupling],
    ["hygiene", plan?.hygieneAndReconfirmation]
  ];
  for (const [stage, items] of stages) {
    for (const it of items ?? []) {
      const primaryKey = it.controlKeys[0] ?? it.title;
      const rec = it.controlKeys.map((k) => recBy.get(k)).find(Boolean);
      it.controlKeys.forEach((k) => used.add(k));
      out.push({
        key: `${stage}:${it.controlKeys.join("+")}`,
        stage,
        rank: it.rank,
        title: it.title,
        controlKeys: it.controlKeys,
        primaryKey,
        isBundle: it.isBundle,
        why: whyWords((it as PlanItem & { dimensions?: Dimensions }).dimensions, rec),
        whyRaw: it.whyRankedHere,
        effortBand: it.modelledCounterfactual?.effortBand ?? rec?.effortBand ?? "medium",
        outcome: it.modelledCounterfactual,
        rec,
        officialSourceRefs: rec?.officialSourceRefs ?? [],
        status: it.controlKeys.map((k) => actBy.get(k)).find(Boolean)
      });
    }
  }
  for (const r of recs) {
    if (used.has(r.actionTemplateId)) continue;
    used.add(r.actionTemplateId);
    out.push({
      key: `more:${r.actionTemplateId}`,
      stage: "more",
      title: r.title,
      controlKeys: [r.actionTemplateId],
      primaryKey: r.actionTemplateId,
      isBundle: false,
      why: whyWords(undefined, r),
      effortBand: r.effortBand,
      rec: r,
      officialSourceRefs: r.officialSourceRefs,
      status: actBy.get(r.actionTemplateId)
    });
  }
  return out;
}

/* ---------------- Modelled outcome phrasing ---------------- */

export interface OutcomeWords {
  gains: string[];
  /** Accounts the model places lower after the step (shown, never hidden). */
  lowered: AccountDelta[];
  raised: AccountDelta[];
  neutral: boolean;
}

export function outcomeWords(c: CounterfactualResult | undefined): OutcomeWords {
  if (!c) return { gains: [], lowered: [], raised: [], neutral: true };
  const gains: string[] = [];
  if (c.spofChokePointsEliminated > 0)
    gains.push(`removes ${countWord(c.spofChokePointsEliminated)} single point of failure${c.spofChokePointsEliminated > 1 ? "s" : ""}`);
  if (c.correlatedCollapsesResolved > 0)
    gains.push(
      `stops ${countWord(c.correlatedCollapsesResolved)} shared barrier${c.correlatedCollapsesResolved > 1 ? "s" : ""} failing for several accounts at once`
    );
  if (c.liftedAccountCount > 0) gains.push(`strengthens ${countWord(c.liftedAccountCount)} account${c.liftedAccountCount > 1 ? "s" : ""}`);
  if (c.maxBlastRadiusAfter < c.maxBlastRadiusBefore)
    gains.push(`shrinks what one takeover can reach from ${c.maxBlastRadiusBefore} accounts to ${c.maxBlastRadiusAfter}`);
  const raised = c.accountDeltas.filter((d) => levelOf(d.afterResilience) > levelOf(d.beforeResilience));
  const lowered = c.accountDeltas.filter((d) => levelOf(d.afterResilience) < levelOf(d.beforeResilience));
  return { gains, lowered, raised, neutral: gains.length === 0 && raised.length === 0 };
}

export function outcomeSentence(c: CounterfactualResult | undefined): string {
  if (!c) return "PHANTOM hasn't modelled this step yet. It's recommended from your setup and official guidance.";
  const o = outcomeWords(c);
  if (o.gains.length) return `In PHANTOM's model, this ${o.gains.join(", ")}.`;
  if (o.raised.length) return `In PHANTOM's model, this raises protection on ${countWord(o.raised.length)} account${o.raised.length > 1 ? "s" : ""}.`;
  return "In PHANTOM's model this doesn't change protection levels on its own. It's ranked for leverage and low effort.";
}

export function previewMap(c: CounterfactualResult | undefined): Map<string, { before: number; after: number }> {
  const m = new Map<string, { before: number; after: number }>();
  for (const d of c?.accountDeltas ?? []) m.set(d.accountId, { before: levelOf(d.beforeResilience), after: levelOf(d.afterResilience) });
  return m;
}

/* ---------------- Assumptions ---------------- */

const ASSUMPTION: Record<string, string> = {
  name_and_name_variants_assumed_known: "Your name and its spellings",
  father_name_class_assumed_known: "Your father's name",
  age_band_class_assumed_known: "Your approximate age",
  gender_class_assumed_known: "Your gender",
  current_or_previous_address_class_assumed_known: "A current or past address",
  alternate_contact_class_assumed_known: "An alternate phone number or email",
  telecom_metadata_class_assumed_known: "Who your mobile operator is",
  government_identifier_class_assumed_known: "Partial government ID numbers",
  payment_attribute_class_assumed_known: "Payment details such as your UPI ID"
};

export function assumptionLabel(key: string): string {
  return ASSUMPTION[key] ?? humanWords(key.replace(/_class|_assumed_known/g, ""));
}

export function verificationTone(level: string | undefined): "quiet" | "self" | "proof" | "verified" {
  switch (level) {
    case "V1":
      return "self";
    case "V2":
      return "proof";
    case "V3":
      return "verified";
    default:
      return "quiet";
  }
}

/** Infers the kind of identifier from its display label (labels are already display-safe). */
export function rootKind(label: string | undefined): "phone" | "email" | "domain" | "handle" {
  if (!label) return "phone";
  if (/@/.test(label) && !label.startsWith("@")) return "email";
  if (label.startsWith("@")) return "handle";
  if (/^[+\d][\d\s-]+$/.test(label)) return "phone";
  return "domain";
}
