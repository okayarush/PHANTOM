import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  useAssessmentComparison,
  useAssessmentHistory,
  useEffectiveness,
  useIncidentSignals,
  useLifecycle,
  usePosture,
  usePostureDrift,
  usePostureEvolution,
  useSchedule
} from "@/api/hooks";
import type { AssessmentComparison, VerificationLevel } from "@/api/types";
import { useCopilot } from "@/components/copilot-context";
import { Icon, ProvenanceBadge, QueryState, TechDetails, TextLink } from "@/components/ui";
import { FirstLight } from "@/components/world/FirstLight";
import { countWord, humanWords, sourceName } from "@/lib/intel";
import { describeResilience, describeTrajectory, describeVerification } from "@/lib/plain-language";
import { resilienceIndex } from "@/lib/format";
import { useReduced } from "@/lib/scroll";
import { FlightLog } from "./timeline/FlightLog";
import {
  buildClusters,
  buildDays,
  buildMarks,
  claimWords,
  fmtDay,
  lifecycleWords,
  readableRef,
  type Cluster
} from "./timeline/model";

const rise = {
  hidden: { opacity: 0, y: 16, filter: "blur(8px)" },
  show: { opacity: 1, y: 0, filter: "blur(0px)" }
};

export function ActivityScreen() {
  const history = useAssessmentHistory();
  const posture = usePosture();

  if (!history.isLoading && !history.error && (history.data?.length ?? 0) === 0) {
    return (
      <FirstLight
        title="Your timeline starts with your first assessment."
        body="Once PHANTOM has assessed your identity, every scan, discovery and defence you record will appear here in order, with nothing filled in or projected."
        primary={{ label: "Go to Overview", to: "/app" }}
        secondary={{ label: "Guided setup", to: "/app/onboarding" }}
      />
    );
  }

  return (
    <QueryState
      isLoading={history.isLoading || posture.isLoading}
      error={history.error ?? posture.error}
      rows={3}
      onRetry={() => {
        void history.refetch();
        void posture.refetch();
      }}
    >
      <Timeline />
    </QueryState>
  );
}

function Timeline() {
  const history = useAssessmentHistory();
  const hasTwo = (history.data?.length ?? 0) >= 2;
  const compare = useAssessmentComparison(hasTwo);
  const posture = usePosture();
  const evolution = usePostureEvolution();
  const drift = usePostureDrift();
  const lifecycle = useLifecycle();
  const effectiveness = useEffectiveness();
  const signals = useIncidentSignals();
  const schedule = useSchedule();
  const copilot = useCopilot();
  const reduced = useReduced();

  const marks = useMemo(
    () =>
      buildMarks({
        history: history.data ?? [],
        lifecycle: lifecycle.data?.lifecycle ?? [],
        events: posture.data?.timeline ?? [],
        actions: posture.data?.actions ?? [],
        signals: (signals.data ?? []) as Parameters<typeof buildMarks>[0]["signals"],
        schedule: schedule.data ?? null
      }),
    [history.data, lifecycle.data, posture.data, signals.data, schedule.data]
  );
  const days = useMemo(() => buildDays(marks), [marks]);
  const clusters = useMemo(() => buildClusters(marks), [marks]);

  // Default selection: the most recent assessment.
  const defaultId = useMemo(() => {
    const a = [...clusters].filter((c) => c.kind === "assessment").sort((x, y) => (x.dayKey < y.dayKey ? 1 : -1))[0];
    return a?.id ?? clusters[0]?.id ?? null;
  }, [clusters]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selId = selectedId ?? defaultId;

  const syncContext = (c: Cluster, open: boolean) => {
    const first = c.marks[0];
    const label =
      c.marks.length === 1 && first ? `${first.title} (${fmtDay(new Date(first.at))})` : `Timeline: ${fmtDay(new Date(first?.at ?? Date.now()))}`;
    const ref = { kind: first?.contextKind ?? "assessment", id: first?.contextId, label } as const;
    if (open) copilot.openWithContext(ref);
    else copilot.setContext(ref);
  };

  const select = (id: string) => {
    const next = id === selectedId && window.matchMedia("(max-width: 900px)").matches ? "" : id;
    setSelectedId(next || null);
    const c = clusters.find((x) => x.id === id);
    if (c && next) syncContext(c, false);
  };

  const hist = [...(history.data ?? [])].sort((a, b) => Date.parse(a.generatedAt) - Date.parse(b.generatedAt));
  const first = hist[0];
  const latest = hist[hist.length - 1];
  const traj = drift.data ? describeTrajectory(drift.data.trajectory) : null;
  const lifecycleItems = lifecycle.data?.lifecycle ?? [];
  const pastDays = days.filter((d) => !d.future).length;

  return (
    <div className="tml">
      <section className="page tml-hero" aria-labelledby="tml-title">
        <motion.div
          initial="hidden"
          animate="show"
          variants={{ show: { transition: { staggerChildren: reduced ? 0 : 0.08, delayChildren: 0.1 } } }}
          className="tml-hero-copy"
        >
          <motion.h1 id="tml-title" variants={rise} className="display-m">
            How your identity intelligence has moved
          </motion.h1>
          <motion.p variants={rise} className="lede">
            {first && latest ? (
              <>
                PHANTOM has assessed you <strong>{countWord(hist.length)} {hist.length === 1 ? "time" : "times"}</strong>
                {hist.length > 1 &&
                fmtDay(new Date(first.generatedAt), true) !== fmtDay(new Date(latest.generatedAt), true) ? (
                  <>
                    , from {fmtDay(new Date(first.generatedAt), true)} to {fmtDay(new Date(latest.generatedAt), true)}
                  </>
                ) : (
                  <>, on {fmtDay(new Date(first.generatedAt), true)}</>
                )}
                . Below is every dated record, on the {countWord(pastDays)} {pastDays === 1 ? "day" : "days"} something happened.
                Past entries are records, not estimates; upcoming checks are marked as scheduled.
              </>
            ) : (
              "Everything PHANTOM has recorded about your identity, in order."
            )}
          </motion.p>
          {traj && drift.data && (
            <motion.p variants={rise} className={`tml-trajectory tone-${traj.tone}`}>
              <span className="tml-traj-dot" aria-hidden="true" />
              <span>
                <strong>{traj.label}.</strong>{" "}
                {drift.data.snapshotCount < 2
                  ? "PHANTOM needs at least two snapshots before it can say whether your protection is changing."
                  : sameDay(history.data)
                    ? `Based on ${countWord(drift.data.snapshotCount)} snapshots taken on the same day, so this says little about change over time yet.`
                    : `Based on ${countWord(drift.data.snapshotCount)} comparable snapshots of your protection.`}
              </span>
            </motion.p>
          )}
        </motion.div>
      </section>

      <section className="tml-log-wrap" aria-labelledby="tml-log-title">
        <div className="page tml-log-page">
          <h2 id="tml-log-title" className="sr-only">
            Flight log
          </h2>
          {marks.length === 0 ? (
            <p className="body">Nothing has been recorded yet.</p>
          ) : (
            <FlightLog
              days={days}
              clusters={clusters}
              selectedId={selId}
              onSelect={select}
              onAsk={(c) => syncContext(c, true)}
            />
          )}
        </div>
      </section>

      <div className="page tml-body">
        {/* ---------- Comparison ---------- */}
        <section className="band" aria-labelledby="tml-compare">
          <div className="band-head">
            <h2 id="tml-compare" className="display-s">
              Between your last two assessments
            </h2>
            {!hasTwo && (
              <p className="body">
                There's only one assessment so far, so there's nothing to compare yet. PHANTOM won't draw a trend from a single
                point. Run another scan after you change something and this will show exactly what moved.
              </p>
            )}
          </div>
          {hasTwo && compare.isLoading && <p className="small">Comparing…</p>}
          {hasTwo && compare.data && <Comparison c={compare.data} onAsk={() => copilot.openWithContext({ kind: "assessment", label: "What changed between my last two assessments" })} />}
          {hasTwo && !compare.isLoading && !compare.data && (
            <p className="body">PHANTOM couldn't compare these two assessments. They may not be comparable (for example, different sources were checked).</p>
          )}
        </section>

        {/* ---------- Lifecycle ---------- */}
        <section className="band" aria-labelledby="tml-life">
          <div className="band-head">
            <h2 id="tml-life" className="display-s">
              What's still out there
            </h2>
            <p className="body">
              {lifecycle.data?.absenceCaveat ??
                "When something drops out of a checked source, it only means PHANTOM didn't see it there on the latest check. It doesn't prove it was erased everywhere."}
            </p>
          </div>
          {lifecycleItems.length === 0 ? (
            <p className="body">No discoveries have been tracked across scans yet.</p>
          ) : (
            <ol className="tml-life">
              {[...lifecycleItems]
                .sort((a, b) => Date.parse(b.lastObservedAt) - Date.parse(a.lastObservedAt))
                .map((r, i) => {
                  const s = lifecycleWords(r.lifecycleState);
                  const ref = readableRef(r.normalisedValueRef);
                  const first = Date.parse(r.firstObservedAt);
                  const last = Date.parse(r.lastObservedAt);
                  const span = Math.max(0, Math.round((last - first) / 86_400_000));
                  return (
                    <motion.li
                      key={r.id}
                      className="tml-life-row"
                      initial={{ opacity: 0, y: 10 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, margin: "-30px" }}
                      transition={{ delay: Math.min(i, 8) * 0.05, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <div className="tml-life-main">
                        <p className={`tml-life-state tone-${s.tone}`}>{s.label}</p>
                        <h3 className="title-s">
                          {claimWords(r.claimType)}
                          {ref && <span className="value"> · {ref}</span>}
                        </h3>
                        <p className="small">
                          First seen {fmtDay(new Date(r.firstObservedAt), true)}
                          {span > 0 ? `, last seen ${fmtDay(new Date(r.lastObservedAt), true)}` : ""} · seen in{" "}
                          {countWord(r.observationCount)} {r.observationCount === 1 ? "check" : "checks"}
                          {r.reappearanceCount > 0 ? ` · came back ${countWord(r.reappearanceCount)} ${r.reappearanceCount === 1 ? "time" : "times"}` : ""}
                        </p>
                      </div>
                      <div className="tml-life-span" aria-hidden="true" title={span > 0 ? `Visible across ${span} days` : undefined}>
                        {span > 0 && (
                          <>
                            <span className="tml-span-dot" />
                            <span className="tml-span-line" />
                            <span className="tml-span-dot is-end" />
                          </>
                        )}
                      </div>
                      <div className="tml-life-side">
                        <ProvenanceBadge provenance={r.provenanceClass} />
                        <span className="small">{r.distinctSourceClasses.map((x) => sourceName(x)).join(", ")}</span>
                      </div>
                    </motion.li>
                  );
                })}
            </ol>
          )}
        </section>

        {/* ---------- Defence progress ---------- */}
        <section className="band tml-defence" aria-labelledby="tml-def">
          <div className="band-head-row">
            <div className="band-head">
              <h2 id="tml-def" className="display-s">
                Your defences over time
              </h2>
              <p className="body">
                Each protective step climbs from recommended, to marked done by you, to backed by proof, to independently
                verified. Only verified steps count as confirmed.
              </p>
            </div>
            <TextLink to="/app/defence">Open the Defence Centre</TextLink>
          </div>
          {evolution.data ? (
            <ol className="tml-ladder">
              {(
                [
                  ["V0", evolution.data.verifiedFractionTrend.v0RecommendedCount],
                  ["V1", evolution.data.verifiedFractionTrend.v1SelfAttestedCount],
                  ["V2", evolution.data.verifiedFractionTrend.v2EvidenceSupportedCount],
                  ["V3", evolution.data.verifiedFractionTrend.v3IndependentlyVerifiedCount]
                ] as Array<[VerificationLevel, number]>
              ).map(([lvl, count], i) => {
                const v = describeVerification(lvl);
                return (
                  <li key={lvl} className={count > 0 ? "has" : ""}>
                    <span className="tml-rung" aria-hidden="true" style={{ ["--i" as string]: i }} />
                    <strong className="num">{count}</strong>
                    <span className="tml-ladder-label">{v.label}</span>
                    <span className="small">{v.detail}</span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="small">Defence history isn't available right now.</p>
          )}
          {evolution.data && (
            <p className="small tml-scans">
              {countWord(evolution.data.exposureDeltas.totalScans)} {evolution.data.exposureDeltas.totalScans === 1 ? "scan" : "scans"} recorded,{" "}
              {countWord(evolution.data.exposureDeltas.succeededScans)} completed successfully
              {evolution.data.exposureDeltas.nonComparableScans > 0
                ? `, ${countWord(evolution.data.exposureDeltas.nonComparableScans)} not comparable with the others`
                : ""}
              . {evolution.data.exposureDeltas.absenceCaveat}
            </p>
          )}
          {(effectiveness.data ?? []).length > 0 && (
            <ul className="tml-outcomes">
              {effectiveness.data!.map((o, idx) => {
                const tpl = String(o["actionTemplateId"] ?? "action");
                const ver = String(o["verificationLevel"] ?? "V0") as VerificationLevel;
                const eff = String(o["efficacyStatus"] ?? "pending");
                return (
                  <li key={String(o["id"] ?? idx)}>
                    <Icon name="shield" />
                    <span>
                      <strong>{humanWords(tpl)}</strong>
                      <span className="small">
                        {describeVerification(ver).label} · effect {humanWords(eff).toLowerCase()}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {drift.data && (drift.data.driftSignals ?? []).length > 0 && (
            <ul className="tml-outcomes">
              {drift.data.driftSignals.map((s, i) => (
                <li key={i}>
                  <Icon name="alert" />
                  <span>{String(s.summary ?? humanWords(String(s.kind ?? "change")))}</span>
                </li>
              ))}
            </ul>
          )}
          {drift.data && (
            <TechDetails
              rows={[
                ["Trajectory", drift.data.trajectory],
                ["Snapshots", String(drift.data.snapshotCount)],
                ["Engine summary", drift.data.summary],
                ...(evolution.data ? ([["Computed", new Date(evolution.data.computedAt).toLocaleString("en-IN")]] as Array<[string, string]>) : [])
              ]}
            />
          )}
        </section>
      </div>
    </div>
  );
}

function Comparison({ c, onAsk }: { c: AssessmentComparison; onAsk: () => void }) {
  const before = describeResilience(c.weakestResilienceBefore);
  const after = describeResilience(c.weakestResilienceAfter);
  const protChange = resilienceIndex(c.weakestResilienceAfter) - resilienceIndex(c.weakestResilienceBefore);
  const rows: Array<{ label: string; text: string; tone: "up" | "down" | "same" }> = [
    {
      label: "Weakest protection",
      text: protChange === 0 ? `Unchanged: ${after.label.toLowerCase()}` : `${before.label} → ${after.label}`,
      tone: protChange > 0 ? "up" : protChange < 0 ? "down" : "same"
    },
    {
      label: "Confirmed exposures",
      text: deltaText(c.confirmedExposureDelta, "confirmed"),
      tone: c.confirmedExposureDelta > 0 ? "down" : c.confirmedExposureDelta < 0 ? "up" : "same"
    },
    {
      label: "Probable exposures",
      text: deltaText(c.probableExposureDelta, "probable"),
      tone: c.probableExposureDelta > 0 ? "down" : c.probableExposureDelta < 0 ? "up" : "same"
    },
    {
      label: "Connections between items",
      text:
        c.relationshipsDelta === 0
          ? "No change"
          : `${c.relationshipsDelta > 0 ? `${countWord(c.relationshipsDelta)} more` : `${countWord(-c.relationshipsDelta)} fewer`} links found between your identifiers and services`,
      tone: "same"
    },
    {
      label: "Defences verified",
      text:
        c.verifiedDefenceFractionBefore === c.verifiedDefenceFractionAfter
          ? `Unchanged at ${Math.round(c.verifiedDefenceFractionAfter * 100)}%`
          : `${Math.round(c.verifiedDefenceFractionBefore * 100)}% → ${Math.round(c.verifiedDefenceFractionAfter * 100)}%`,
      tone: c.verifiedDefenceFractionAfter > c.verifiedDefenceFractionBefore ? "up" : "same"
    },
    {
      label: "Threat patterns",
      text:
        c.newlyAddedScenarioKeys.length === 0 && c.resolvedOrLoweredScenarioKeys.length === 0
          ? "No change in which scams are relevant"
          : [
              c.newlyAddedScenarioKeys.length ? `${countWord(c.newlyAddedScenarioKeys.length)} newly relevant (${c.newlyAddedScenarioKeys.join(", ")})` : "",
              c.resolvedOrLoweredScenarioKeys.length
                ? `${countWord(c.resolvedOrLoweredScenarioKeys.length)} lowered or resolved (${c.resolvedOrLoweredScenarioKeys.join(", ")})`
                : ""
            ]
              .filter(Boolean)
              .join("; "),
      tone: c.newlyAddedScenarioKeys.length ? "down" : c.resolvedOrLoweredScenarioKeys.length ? "up" : "same"
    }
  ];
  return (
    <div className="tml-compare">
      <div className="tml-compare-ends" aria-hidden="true">
        <span>
          <i />
          {fmtDay(new Date(c.baselineGeneratedAt), true)}
        </span>
        <span className="tml-compare-arc" />
        <span>
          <i className="is-now" />
          {fmtDay(new Date(c.currentGeneratedAt), true)}
        </span>
      </div>
      <p className="sr-only">
        Comparing the assessment from {fmtDay(new Date(c.baselineGeneratedAt), true)} with the one from{" "}
        {fmtDay(new Date(c.currentGeneratedAt), true)}.
      </p>
      <ul className="tml-deltas">
        {rows.map((r) => (
          <li key={r.label} className={`tone-${r.tone}`}>
            <span className="tml-delta-label">{r.label}</span>
            <span className="tml-delta-text">{r.text}</span>
          </li>
        ))}
      </ul>
      <div className="tml-compare-foot">
        <p className="small">Changes are between checked sources only. Something no longer seen isn't proof it's gone.</p>
        <TextLink onClick={onAsk} icon="sparkle">
          Ask PHANTOM AI what changed
        </TextLink>
      </div>
    </div>
  );
}

function deltaText(n: number, word: string): string {
  if (n === 0) return "No change";
  return n > 0 ? `${countWord(n)} more ${word}` : `${countWord(-n)} fewer ${word} in checked sources`;
}

function sameDay(hist: Array<{ generatedAt: string }> | undefined): boolean {
  if (!hist || hist.length < 2) return false;
  const days = new Set(hist.map((h) => h.generatedAt.slice(0, 10)));
  return days.size === 1;
}
