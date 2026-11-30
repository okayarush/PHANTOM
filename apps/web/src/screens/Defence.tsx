import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  useCorrelationIntelligence,
  useEvidence,
  useGenerateAssessment,
  useIdentityMap,
  useLatestAssessment,
  usePosture,
  usePreventivePlan,
  useRecommendations,
  useWeaknesses
} from "@/api/hooks";
import type { CounterfactualResult } from "@/api/types";
import { useCopilot } from "@/components/copilot-context";
import { Button, ProvenanceNote, QueryState, StatePanel } from "@/components/ui";
import { FirstLight } from "@/components/world/FirstLight";
import { anchorInfo, countWord } from "@/lib/intel";
import { weakestProvenance } from "@/lib/format";
import { useReduced } from "@/lib/scroll";
import { DefenceRings } from "./defence/DefenceRings";
import { PlanPath, type BreaksMap } from "./defence/PlanPath";
import { buildInvestigation } from "@/lib/investigation";
import { Assumptions, CheckMessage, CombineSteps, RecordedSteps } from "./defence/Tools";
import { accountStates, buildPlan, rootKind, shortName } from "./defence/model";

const rise = {
  hidden: { opacity: 0, y: 16, filter: "blur(8px)" },
  show: { opacity: 1, y: 0, filter: "blur(0px)" }
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Preview = { kind: "plan"; key: string } | { kind: "sim"; result: CounterfactualResult } | null;

export function DefenceScreen() {
  const asm = useLatestAssessment();
  const generate = useGenerateAssessment();

  if (!asm.isLoading && !asm.error && !asm.data) {
    return (
      <FirstLight
        title="Your defence plan starts with a briefing."
        body="Once PHANTOM has mapped your identifiers and the services that depend on them, it can rank the steps that protect you most."
        primary={{
          label: generate.isPending ? "Building your briefing…" : "Build my first briefing",
          onClick: () => generate.mutate(),
          disabled: generate.isPending
        }}
        secondary={{ label: "Guided setup", to: "/app/onboarding" }}
        error={generate.error}
      />
    );
  }

  return (
    <QueryState isLoading={asm.isLoading} error={asm.error} rows={3} onRetry={() => void asm.refetch()}>
      {asm.data ? <DefenceCentre /> : null}
    </QueryState>
  );
}

function DefenceCentre() {
  const { data: a } = useLatestAssessment();
  const planQ = usePreventivePlan();
  const recsQ = useRecommendations();
  const posture = usePosture();
  const weak = useWeaknesses();
  const copilot = useCopilot();
  const reduced = useReduced();
  const [preview, setPreview] = useState<Preview>(null);
  const [focusId, setFocusId] = useState<string | null>(null);

  const mapQ = useIdentityMap();
  const evidenceQ = useEvidence();
  const corrQ = useCorrelationIntelligence();
  const breaks = useMemo<BreaksMap>(() => {
    const m: BreaksMap = new Map();
    if (!mapQ.data) return m;
    const inv = buildInvestigation(mapQ.data, evidenceQ.data ?? [], a, corrQ.data);
    inv.connections.forEach((c, i) => {
      for (const d of c.defences) {
        const arr = m.get(d.key) ?? [];
        arr.push({ id: c.id, title: c.title, rank: i + 1 });
        m.set(d.key, arr);
      }
    });
    return m;
  }, [mapQ.data, evidenceQ.data, a, corrQ.data]);

  const plan = planQ.data ?? a?.preventivePlan;
  const entries = useMemo(
    () => buildPlan(plan, recsQ.data ?? [], posture.data?.actions ?? []),
    [plan, recsQ.data, posture.data?.actions]
  );
  const accounts = useMemo(() => accountStates(a, weak.data), [a, weak.data]);
  const hubs = weak.data?.hubs ?? a?.structuralWeaknesses?.hubs ?? [];
  const root = hubs.find((h) => h.hubKind === "anchor" && h.isSinglePointOfFailure) ?? hubs.find((h) => h.hubKind === "anchor");
  const labelOf = new Map(accounts.map((x) => [x.id, x.label]));
  const bridges = hubs
    .filter((h) => h.hubKind === "account" && h.isSinglePointOfFailure)
    .map((h) => {
      const names = ("transitiveAccountIds" in h ? (h.transitiveAccountIds as string[]) : [])
        .map((id) => labelOf.get(id))
        .filter(Boolean);
      return names.length
        ? `Your ${shortName(h.displayLabel)} also unlocks recovery for ${names.join(" and ")}, so protecting it protects them too.`
        : "";
    })
    .filter(Boolean);

  const controls = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of entries) e.controlKeys.forEach((k, i) => !m.has(k) && m.set(k, e.isBundle && i > 0 ? k : e.title));
    for (const c of a?.predictiveCounterfactuals ?? [])
      if (!c.isBundle) c.controlKeys.forEach((k) => !m.has(k) && m.set(k, c.title));
    return [...m.entries()].slice(0, 8);
  }, [entries, a?.predictiveCounterfactuals]);

  if (!a) return null;

  const previewResult: CounterfactualResult | undefined =
    preview?.kind === "sim" ? preview.result : preview?.kind === "plan" ? entries.find((e) => e.key === preview.key)?.outcome : undefined;
  const previewTitle = preview?.kind === "plan" ? entries.find((e) => e.key === preview.key)?.title : previewResult?.title;

  const actions = posture.data?.actions ?? [];
  const self = actions.filter((x) => x.verificationLevel === "V1").length;
  const proof = actions.filter((x) => x.verificationLevel === "V2").length;
  const verified = actions.filter((x) => x.verificationLevel === "V3").length;
  const thin = accounts.filter((x) => x.level >= 0 && x.level <= 2).length;
  const provenance = weakestProvenance(a.evidenceAndProvenanceIndex.map((e) => e.provenanceClass));

  return (
    <div className="page df">
      <motion.header
        className="df-hero"
        initial="hidden"
        animate="show"
        variants={{ show: { transition: { staggerChildren: reduced ? 0 : 0.08, delayChildren: 0.1 } } }}
      >
        <motion.h1 variants={rise} className="display-m">
          Close the gaps in the order that matters.
        </motion.h1>
        <motion.p variants={rise} className="lede">
          {root ? (
            <>
              {capital(countWord(root.transitiveDependentCount))} of your {countWord(accounts.length)} accounts lean on your{" "}
              {anchorInfo(rootKind(root.displayLabel)).noun}, <span className="value">{root.displayLabel}</span>, to
              sign in or recover access.{" "}
            </>
          ) : null}
          {thin > 0
            ? `${capital(countWord(thin))} ${thin === 1 ? "account has" : "accounts have"} thinner protection than they should. `
            : "Every account has at least layered protection in PHANTOM's model; the plan below keeps it that way. "}
          PHANTOM never changes your accounts. You make each change with the provider, then record it here.
        </motion.p>
        <motion.div variants={rise} className="df-hero-foot">
          <p className="df-progress small" aria-label="Your recorded progress">
            <strong className="num">
              {self + proof + verified} of {Math.max(actions.length, entries.length)}
            </strong>{" "}
            steps recorded
            {self + proof + verified > 0 && (
              <>
                {" "}
                · {self} self-reported · {proof} with a note · {verified} independently verified
              </>
            )}
          </p>
          <Button
            size="sm"
            variant="ghost"
            icon="sparkle"
            onClick={() => copilot.openWithContext({ kind: "assessment", label: "Your defence plan" })}
          >
            Ask PHANTOM AI what to do first
          </Button>
        </motion.div>
      </motion.header>

      <div className="df-main">
        <div className="df-plan">
          {planQ.error && !plan ? (
            <StatePanel kind="error" title="Your plan didn't load" body="PHANTOM couldn't load the ranked plan. Try again." error={planQ.error} />
          ) : entries.length === 0 ? (
            <StatePanel
              kind="empty"
              title="No steps to take right now"
              body="PHANTOM didn't find a defensive step to rank for your current setup. Add the services you use, or run a new scan, and it will look again."
              action={<Button size="sm" variant="ghost" to="/app/onboarding">Add services</Button>}
            />
          ) : (
            <PlanPath
              entries={entries}
              breaks={breaks}
              previewKey={preview?.kind === "plan" ? preview.key : null}
              onPreview={(key) => {
                setPreview(key ? { kind: "plan", key } : null);
                if (key && window.matchMedia("(max-width: 1100px)").matches)
                  document.querySelector(".df-side")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
              }}
            />
          )}
        </div>

        <aside className="df-side" aria-label="Protection model">
          {accounts.length ? (
            <DefenceRings
              accounts={accounts}
              rootLabel={root?.displayLabel}
              rootKind={rootKind(root?.displayLabel)}
              rootReach={root?.transitiveDependentCount}
              rootIsSpof={!!root?.isSinglePointOfFailure}
              bridges={bridges}
              preview={previewResult}
              previewTitle={previewTitle}
              onClearPreview={() => setPreview(null)}
              focusId={focusId}
              onFocus={setFocusId}
            />
          ) : (
            <StatePanel
              kind="empty"
              title="No services to model yet"
              body="Tell PHANTOM which services you use (email, bank, UPI, messaging) and it will show how each is protected."
            />
          )}
        </aside>
      </div>

      {controls.length > 0 && (
        <CombineSteps
          controls={controls}
          precomputed={a.predictiveCounterfactuals ?? []}
          previewId={preview?.kind === "sim" ? preview.result.simulationId : null}
          onPreview={(c) => {
            setPreview(c ? { kind: "sim", result: c } : null);
            if (c) document.querySelector(".df-side")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
          }}
        />
      )}

      <Assumptions />

      <section className="band df-tools" aria-label="More tools">
        <CheckMessage />
        <RecordedSteps />
      </section>

      <footer className="df-foot">
        <ProvenanceNote provenance={provenance}>protection levels are modelled from your declared services</ProvenanceNote>
        {plan?.methodologyNote && <p className="small">Ranked without a 0–100 score: by structural leverage, accounts strengthened, reach reduced, and effort.</p>}
      </footer>
    </div>
  );
}
