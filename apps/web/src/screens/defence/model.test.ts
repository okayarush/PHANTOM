import { describe, expect, it } from "vitest";
import type { CounterfactualResult, Recommendation } from "@/api/types";
import { buildPlan, levelOf, outcomeSentence, outcomeWords, rootKind, whyWords } from "./model";

const cf = (over: Partial<CounterfactualResult> = {}): CounterfactualResult => ({
  simulationId: "sim_x",
  controlKeys: ["k1"],
  isBundle: false,
  title: "Step",
  outcomeBasis: "MODELLED_OUTCOME",
  verifiedRealWorldChange: false,
  beforeWeakestResilience: "R3",
  afterWeakestResilience: "R3",
  liftedAccountCount: 0,
  spofChokePointsEliminated: 0,
  correlatedCollapsesResolved: 0,
  maxBlastRadiusBefore: 6,
  maxBlastRadiusAfter: 6,
  effortBand: "low",
  verificationLevelAvailable: "V2",
  accountDeltas: [],
  summary: "",
  ...over
});

describe("Defence view-model (no invented numbers)", () => {
  it("maps protection classes to ordinal levels", () => {
    expect(levelOf("R0")).toBe(0);
    expect(levelOf("R4")).toBe(4);
    expect(levelOf("UNMODELLABLE")).toBe(-1);
  });

  it("phrases only the gains the engine reported", () => {
    const w = outcomeWords(cf({ correlatedCollapsesResolved: 1 }));
    expect(w.gains).toEqual(["stops one shared barrier failing for several accounts at once"]);
    expect(outcomeSentence(cf())).toMatch(/doesn't change protection levels/);
    expect(outcomeSentence(undefined)).toMatch(/hasn't modelled/);
  });

  it("surfaces accounts the model places lower instead of hiding them", () => {
    const w = outcomeWords(
      cf({
        accountDeltas: [
          { accountId: "a", accountLabel: "Demo Messaging App", beforeResilience: "R3", afterResilience: "R0", improved: false },
          { accountId: "b", accountLabel: "Demo Bank", beforeResilience: "R2", afterResilience: "R3", improved: true }
        ]
      })
    );
    expect(w.lowered.map((d) => d.accountId)).toEqual(["a"]);
    expect(w.raised.map((d) => d.accountId)).toEqual(["b"]);
  });

  it("joins plan items with recommendations and posture without dropping either", () => {
    const rec = { actionTemplateId: "k2", title: "Extra", officialSourceRefs: ["https://x.gov.in"], affectedRouteCount: 2, effortBand: "medium" } as Recommendation;
    const entries = buildPlan(
      {
        immediateHighLeverage: [
          { rank: 1, stage: "immediate_high_leverage", controlKeys: ["k1"], isBundle: false, title: "First", whyRankedHere: "", modelledCounterfactual: cf() }
        ],
        structuralDecoupling: [],
        hygieneAndReconfirmation: [],
        methodologyNote: ""
      },
      [rec],
      [{ id: "d", actionTemplateId: "k1", status: "attested", verificationLevel: "V1", evidenceIds: [], updatedAt: "" }]
    );
    expect(entries.map((e) => [e.stage, e.primaryKey])).toEqual([
      ["immediate", "k1"],
      ["more", "k2"]
    ]);
    expect(entries[0]?.status?.verificationLevel).toBe("V1");
    expect(entries[1]?.officialSourceRefs).toEqual(["https://x.gov.in"]);
  });

  it("translates ranking dimensions into plain reasons", () => {
    expect(whyWords({ eliminatesSpofOrCorrelatedCollapse: true, effortBand: "low", verificationLevelAvailable: "V2" })).toEqual([
      "Breaks a shared point of failure",
      "Quick to do",
      "You can record proof"
    ]);
  });

  it("infers the identifier kind from its display label", () => {
    expect(rootKind("+91-90000-00001")).toBe("phone");
    expect(rootKind("a@b.example")).toBe("email");
    expect(rootKind("@handle")).toBe("handle");
  });
});
