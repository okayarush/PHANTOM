import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import {
  useAssessmentComparison,
  useAssessmentHistory,
  useCorrelationIntelligence,
  useGenerateAssessment,
  useIdentityMap,
  useEvidence,
  useLatestAssessment
} from "@/api/hooks";
import type { IdentityMapNode, IndiaScenarioBriefing } from "@/api/types";
import { useCopilot } from "@/components/copilot-context";
import { Button, Icon, ProvenanceNote, QueryState, TechDetails, TextLink } from "@/components/ui";
import { IdentityOrbit } from "@/components/world/IdentityOrbit";
import { FirstLight } from "@/components/world/FirstLight";
import { CaseFile } from "@/components/world/CaseFile";
import { buildInvestigation, RECORD_KIND_WORDS } from "@/lib/investigation";
import { ScenarioPlateArt, scenarioArt } from "@/components/world/scenario-art";
import {
  anchorInfo,
  briefingHeadline,
  countWord,
  findHubs,
  labelMap,
  nodeIcon,
  nodeShortLabel,
  plain,
  relevanceTone,
  serviceInfo,
  severityWords,
  severityRank,
  sortFindings,
  sourceName
} from "@/lib/intel";
import { describeEffort } from "@/lib/plain-language";
import { shortDate, weakestProvenance } from "@/lib/format";
import { useReduced } from "@/lib/scroll";

const rise = {
  hidden: { opacity: 0, y: 18, filter: "blur(8px)" },
  show: { opacity: 1, y: 0, filter: "blur(0px)" }
};

export function OverviewScreen() {
  const asm = useLatestAssessment();
  const map = useIdentityMap();
  const generate = useGenerateAssessment();

  if (!asm.isLoading && !asm.error && !asm.data) {
    return (
      <FirstLight
        title="Let's see what the internet connects to you."
        body="Verify an email address, phone number or username, and PHANTOM will map what's exposed, how it connects, and what to do first."
        primary={{ label: generate.isPending ? "Building your briefing…" : "Build my first briefing", onClick: () => generate.mutate(), disabled: generate.isPending }}
        secondary={{ label: "Guided setup", to: "/app/onboarding" }}
        error={generate.error}
      />
    );
  }

  return (
    <QueryState isLoading={asm.isLoading || map.isLoading} error={asm.error ?? map.error} rows={3} onRetry={() => void asm.refetch()}>
      {asm.data && map.data ? <Briefing /> : null}
    </QueryState>
  );
}

function Briefing() {
  const { data: a } = useLatestAssessment();
  const { data: map } = useIdentityMap();
  const corr = useCorrelationIntelligence();
  const history = useAssessmentHistory();
  const hasHistory = (history.data?.length ?? 0) >= 2;
  const compare = useAssessmentComparison(hasHistory);
  const copilot = useCopilot();
  const reduced = useReduced();

  const evidence = useEvidence();
  const hubs = useMemo(() => findHubs(map, a), [map, a]);
  const hub = hubs[0];
  const headline = briefingHeadline(map, hubs);
  const inv = useMemo(
    () => (map ? buildInvestigation(map, evidence.data ?? [], a, corr.data) : null),
    [map, evidence.data, a, corr.data]
  );
  const [openCase, setOpenCase] = useState<string | null>("recovery-hub");
  const scenarioTitles = useMemo(
    () => new Map((corr.data?.indiaScenarios ?? []).map((s) => [s.scenarioKey, s.title])),
    [corr.data]
  );
  const labels = useMemo(() => labelMap(map), [map]);
  if (!a || !map) return null;

  const cov = map.coverageSummary;
  const sorted = sortFindings(map.nodes);
  const findings = sorted.all;
  const protectionSummary = summariseProtection(sorted.protection);
  const highlight = hub ? [hub.anchor.id, ...hub.dependents.map((d) => d.id), "self"] : null;
  const plan = a.preventivePlan?.immediateHighLeverage?.[0] ?? a.preventivePlan?.structuralDecoupling?.[0];
  const firstRec = a.prioritisedRecommendations?.[0];
  const scenarios = (corr.data?.indiaScenarios ?? [])
    .slice()
    .sort((x, y) => rank(y.relevanceBand) - rank(x.relevanceBand))
    .slice(0, 6);
  const weakest = weakestProvenance([
    ...findings.map((f) => f.provenanceClass),
    ...a.evidenceAndProvenanceIndex.map((e) => e.provenanceClass)
  ]);

  const ask = (label: string, kind: "assessment" | "node" | "scenario" | "recommendation" | "correlation" = "assessment", id?: string) =>
    copilot.openWithContext({ kind, id, label });

  return (
    <div className="ov">
      {/* ---------- First viewport: the briefing ---------- */}
      <section className="ov-hero" aria-labelledby="ov-title">
        <motion.div
          className="ov-hero-copy"
          initial="hidden"
          animate="show"
          variants={{ show: { transition: { staggerChildren: reduced ? 0 : 0.09, delayChildren: 0.15 } } }}
        >
          <motion.p variants={rise} className="ov-date">
            Briefing for {shortDate(a.generatedAt)}
          </motion.p>
          <motion.h1 id="ov-title" variants={rise} className="display-l ov-headline">
            {headline ? (
              <>
                {headline.before}
                <em>{headline.emphasis}</em>
                {headline.after}
              </>
            ) : (
              "Your identity is mapped. Nothing stands out yet."
            )}
          </motion.h1>
          <motion.p variants={rise} className="lede ov-lede">
            PHANTOM mapped <strong>{countWord(cov.verifiedAnchorsCount)} identifiers</strong> and{" "}
            <strong>{countWord(cov.declaredAccountsCount)} services</strong> you use, checked{" "}
            {countWord(cov.checkedSources.length)} {cov.checkedSources.length === 1 ? "source" : "sources"}, and found{" "}
            <strong>
              {countWord(sorted.attention.length)} {sorted.attention.length === 1 ? "thing" : "things"}
            </strong>{" "}
            worth your attention{sorted.matches.length > 0 ? `, plus ${countWord(sorted.matches.length)} possible mentions of you to review` : ""}.
            {hub && (
              <>
                {" "}
                Most of your accounts lean on one {anchorInfo(hub.anchor.subKind).noun},{" "}
                <span className="value">{hub.anchor.label}</span>, to sign in or recover access
                {inv?.connections[0]?.id === "recovery-hub" && inv.connections[0].recordIds.length > 0
                  ? ", and that number is tied to your name in public."
                  : "."}
              </>
            )}
          </motion.p>
          <motion.div variants={rise} className="ov-actions">
            <Button variant="primary" to="/app/correlation" arrow>
              See how it connects
            </Button>
            <Button
              variant="ghost"
              icon="sparkle"
              onClick={() => ask(hub ? `Why ${hub.anchor.label} matters` : "Your latest assessment", hub ? "node" : "assessment", hub?.anchor.id)}
            >
              Ask PHANTOM AI why
            </Button>
          </motion.div>
        </motion.div>

        <motion.div
          className="ov-hero-orbit"
          initial={reduced ? false : { opacity: 0, scale: 0.94, filter: "blur(14px)" }}
          animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
          transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1] }}
        >
          <IdentityOrbit
            map={map}
            variant="hero"
            highlightIds={highlight}
            showSources={false}
            nodeFilter={(n) => n.kind === "self" || n.kind === "anchor" || n.kind === "account" || (n.kind === "exposure" && severityRank(n.severity) >= 3)}
          />
          <Link to="/app/map" className="ov-orbit-link">
            <span>Explore your Identity Map</span>
            <Icon name="arrow" />
          </Link>
        </motion.div>
      </section>

      <div className="page ov-body">
        {/* ---------- The investigation ---------- */}
        {inv && inv.connections.length > 0 && (
          <section className="band" aria-labelledby="ov-inv">
            <div className="band-head-row">
              <div className="band-head">
                <h2 id="ov-inv" className="display-s">
                  What the investigation connected
                </h2>
                <p className="body">
                  PHANTOM examined {countWord(inv.records.length)} records across {countWord(inv.footprint.length)} places.
                  Individually, most are harmless. These {countWord(inv.connections.length)} combinations are not, ranked
                  by what they could enable. Each one is explained from the records up.
                </p>
              </div>
              <TextLink to="/app/correlation#cases">Full chain of reasoning</TextLink>
            </div>
            <ol className="cases">
              {inv.connections.map((c, i) => (
                <li key={c.id}>
                  <CaseFile
                    c={c}
                    rank={i + 1}
                    open={openCase === c.id}
                    onToggle={() => {
                      setOpenCase(openCase === c.id ? null : c.id);
                      if (openCase !== c.id) copilot.setContext({ kind: "assessment", label: c.title });
                    }}
                    scenarioTitles={scenarioTitles}
                  />
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* ---------- Public footprint ---------- */}
        {inv && inv.footprint.length > 0 && (
          <section className="band" aria-labelledby="ov-footprint">
            <div className="band-head">
              <h2 id="ov-footprint" className="display-s">
                Where your identity shows up
              </h2>
              <p className="body">
                Every place PHANTOM drew on, and what it holds. Open any record from the Identity Map to see exactly what
                it says and how it was classified.
              </p>
            </div>
            <ul className="footprint" role="list">
              {inv.footprint.map((f) => (
                <li key={f.platform}>
                  <span className="footprint-host">{f.platform}</span>
                  <span className="footprint-what">{footprintGist(f.records[0]!.text)}</span>
                  <span className="footprint-kind">
                    {f.records.length > 1 ? `${countWord(f.records.length)} records · ` : ""}
                    {RECORD_KIND_WORDS[f.records[0]!.kind].label}
                  </span>
                </li>
              ))}
            </ul>
            <p className="small" style={{ marginTop: 16 }}>
              Illustrative records imitate the named platform so the demo reads realistically; they were not retrieved from
              it. Modelled records are assumptions about the ecosystem. Both are marked on every record.
            </p>
          </section>
        )}

        {/* ---------- What PHANTOM found ---------- */}
        <section className="band" aria-labelledby="ov-found">
          <div className="band-head-row">
            <div className="band-head">
              <h2 id="ov-found" className="display-s">
                Findings from PHANTOM's model
              </h2>
              <p className="body">
                What the deterministic engine concluded about your accounts, separate from the records above. Each one
                says whether it was observed or modelled.
              </p>
            </div>
            <TextLink to="/app/map">See them on your map</TextLink>
          </div>
          {findings.length === 0 ? (
            <p className="body">Nothing was found in the sources PHANTOM checked. That isn't proof of absence; unchecked places stay unknown.</p>
          ) : (
            <>
              {sorted.attention.length > 0 && (
                <ol className="ov-findings">
                  {sorted.attention.map((f, i) => (
                    <FindingRow key={f.id} n={f} index={i} labels={labels} onAsk={() => ask(nodeShortLabel(f), "node", f.id)} />
                  ))}
                </ol>
              )}
              <ul className="ov-summaries" role="list">
                {sorted.protection.length > 0 && (
                  <li>
                    <span className="ov-summary-icon">
                      <Icon name="shield" />
                    </span>
                    <p>
                      <strong>Protection checked on {countWord(protectionSummary.count)} services.</strong> {protectionSummary.text}
                    </p>
                    <TextLink to="/app/defence">Defence Centre</TextLink>
                  </li>
                )}
                {sorted.matches.length > 0 && (
                  <li>
                    <span className="ov-summary-icon is-amber">
                      <Icon name="question" />
                    </span>
                    <p>
                      <strong>
                        {capitalise(countWord(sorted.matches.length))} possible {sorted.matches.length === 1 ? "mention" : "mentions"} of you, not confirmed.
                      </strong>{" "}
                      Some could be a namesake. Tell PHANTOM which are you, and it will stop guessing.
                    </p>
                    <TextLink to="/app/map?filter=hypothesis">Review matches</TextLink>
                  </li>
                )}
              </ul>
            </>
          )}
        </section>

        {/* ---------- Threats ---------- */}
        {scenarios.length > 0 && (
          <section className="band" aria-labelledby="ov-threats">
            <div className="band-head-row">
              <div className="band-head">
                <h2 id="ov-threats" className="display-s">
                  Scams in India that your setup could feed
                </h2>
                <p className="body">
                  Documented patterns from official Indian advisories, matched to what's in your map. Relevance isn't an
                  incident; it means these are worth knowing.
                </p>
              </div>
              <TextLink to="/app/correlation#threats">All threat briefings</TextLink>
            </div>
            <ul className="ov-threats" role="list">
              {scenarios.map((s, i) => (
                <ThreatPlate key={s.scenarioKey} s={s} index={i} />
              ))}
            </ul>
          </section>
        )}

        {/* ---------- Next move + since last time ---------- */}
        <section className="band ov-next" aria-labelledby="ov-next">
          <div className="ov-next-move">
            <h2 id="ov-next" className="display-s">
              Your next move
            </h2>
            {plan || firstRec ? (
              <>
                <p className="ov-move-title">{plan?.title ?? firstRec?.title}</p>
                <p className="body">
                  {plan
                    ? plainOutcome(plan.modelledCounterfactual)
                    : plain(firstRec?.whyNow, labels)}
                </p>
                <div className="ov-move-meta">
                  <span>
                    <Icon name="clock" />
                    {describeEffort(plan?.modelledCounterfactual.effortBand ?? firstRec?.effortBand ?? "medium")}
                  </span>
                  <span>
                    <Icon name="layers" />
                    Modelled outcome, not a verified change
                  </span>
                </div>
                <div className="ov-actions">
                  <Button variant="light" to="/app/defence" arrow>
                    Open your defence plan
                  </Button>
                  <Button
                    variant="quiet"
                    onClick={() => ask(plan?.title ?? firstRec?.title ?? "Your next move", "recommendation", plan?.controlKeys[0] ?? firstRec?.actionTemplateId)}
                  >
                    What changes if I do this?
                  </Button>
                </div>
              </>
            ) : (
              <p className="body">No defensive action is pending right now. PHANTOM will suggest one when your map changes.</p>
            )}
          </div>

          <div className="ov-since">
            <h3 className="title">Since your last assessment</h3>
            {hasHistory && compare.data ? (
              <ul className="ov-deltas">
                <Delta label="Confirmed exposures" value={compare.data.confirmedExposureDelta} />
                <Delta label="Probable exposures" value={compare.data.probableExposureDelta} />
                <Delta label="Connections between items" value={compare.data.relationshipsDelta} />
                <li>
                  <span>Threat patterns newly relevant</span>
                  <strong className="num">{compare.data.newlyAddedScenarioKeys.length}</strong>
                </li>
              </ul>
            ) : (
              <div className="ov-first">
                <span className="ov-first-mark" aria-hidden="true" />
                <p className="body">
                  This is your first assessment, recorded {shortDate(a.generatedAt)}. There's nothing to compare yet, so
                  PHANTOM won't invent a trend. Run another scan after you make changes and this space will show exactly
                  what moved.
                </p>
                <TextLink to="/app/timeline">Open your timeline</TextLink>
              </div>
            )}
          </div>
        </section>

        {/* ---------- What was checked ---------- */}
        <section className="ov-coverage" aria-labelledby="ov-cov">
          <h2 id="ov-cov" className="title-s">
            What was checked, and what stays unknown
          </h2>
          <p className="small">
            Checked: {cov.checkedSources.map(sourceName).join(", ") || "no sources yet"}.{" "}
            {cov.unsupportedCount > 0 &&
              `${countWord(cov.unsupportedCount)} kinds of private systems (telecom, banking, devices, identity services) are outside what PHANTOM can see. `}
            Finding nothing in a checked place doesn't prove nothing is out there.
          </p>
          <ProvenanceNote provenance={weakest}>every finding links back to its record</ProvenanceNote>
          <TechDetails
            rows={[
              ["Assessment", a.assessmentId],
              ["Generated", new Date(a.generatedAt).toLocaleString("en-IN")],
              ["Overall severity", a.compositeRisk.exposureSeverity],
              ["Weakest protection class", a.compositeRisk.defensiveResilience],
              ["Attribution confidence", a.compositeRisk.confidenceBand],
              ["Model versions", Object.entries(a.modelVersions).map(([k, v]) => `${k} ${v}`).join(" · ")]
            ]}
          />
        </section>
      </div>
    </div>
  );
}

/* ---------------- Finding row ---------------- */
function FindingRow({ n, index, labels, onAsk }: { n: IdentityMapNode; index: number; labels: Map<string, string>; onAsk: () => void }) {
  const sev = severityWords(n.severity);
  return (
    <motion.li
      className="finding"
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ delay: index * 0.08, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
    >
      <span className={`finding-flare tone-${sev.tone}`} aria-hidden="true">
        <Icon name={nodeIcon(n)} />
      </span>
      <div className="finding-main">
        <p className={`finding-sev tone-${sev.tone}`}>
          {sev.label}
          {n.certainty !== "confirmed" && <span> · {n.certainty === "plausible" ? "plausible, not confirmed" : "uncertain"}</span>}
        </p>
        <h3 className="title">{plain(n.label, labels)}</h3>
        <p className="body">{plain(n.whyItMatters, labels)}</p>
      </div>
      <div className="finding-actions">
        <TextLink to={`/app/map?focus=${encodeURIComponent(n.id)}`}>Evidence</TextLink>
        <TextLink onClick={onAsk} icon="sparkle">
          Explain
        </TextLink>
      </div>
    </motion.li>
  );
}

/* ---------------- Threat plate ---------------- */
function ThreatPlate({ s, index }: { s: IndiaScenarioBriefing; index: number }) {
  const art = scenarioArt(s.scenarioKey, s.illustrationKey);
  const tone = relevanceTone(s.relevanceBand);
  return (
    <motion.li
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ delay: index * 0.07, duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
    >
      <Link to={`/app/correlation#${s.scenarioKey}`} className="plate">
        <span className="plate-art">
          <ScenarioPlateArt scenarioKey={s.scenarioKey} illustrationKey={s.illustrationKey} />
        </span>
        <span className="plate-copy">
          <span className={`plate-band tone-${tone}`}>{s.relevanceBand}</span>
          <span className="plate-title">{s.title}</span>
          <span className="plate-sub">{art.hook}</span>
        </span>
      </Link>
    </motion.li>
  );
}

function Delta({ label, value }: { label: string; value: number }) {
  return (
    <li>
      <span>{label}</span>
      <strong className={`num ${value > 0 ? "signal-text" : ""}`}>
        {value > 0 ? `+${value}` : value === 0 ? "No change" : value}
      </strong>
    </li>
  );
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** One line per service: the same service can be modelled in more than one assessment. */
function summariseProtection(all: IdentityMapNode[]): { count: number; text: string } {
  const byService = new Map<string, IdentityMapNode>();
  for (const n of all) byService.set(n.label.replace(/ — R[0-4]$/, ""), n);
  const nodes = [...byService.values()];
  const counts = new Map<string, number>();
  for (const n of nodes) {
    const m = n.label.match(/— (R[0-4])$/);
    const r = (m?.[1] ?? n.resilienceClass ?? "") as string;
    const label = protectionLabel(r);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const parts = [...counts.entries()].map(([l, c]) => `${countWord(c)} ${l}`);
  return {
    count: nodes.length,
    text: parts.length ? `PHANTOM's model rates ${parts.join(", ")}, assuming a password or code has leaked.` : ""
  };
}
function protectionLabel(r: string) {
  switch (r) {
    case "R4":
      return "strongly protected";
    case "R3":
      return "with layered protection";
    case "R2":
      return "with partial protection";
    case "R1":
      return "behind a single barrier";
    case "R0":
      return "with a critical gap";
    default:
      return "not yet modelled";
  }
}

function footprintGist(text: string): string {
  const first = text.split(/(?<=\.)\s/)[0] ?? text;
  return first.length > 150 ? `${first.slice(0, 147).trimEnd()}…` : first;
}

function rank(band: string) {
  return band.startsWith("High") ? 3 : band.startsWith("Medium") ? 2 : 1;
}

function plainOutcome(c: { liftedAccountCount: number; spofChokePointsEliminated: number; correlatedCollapsesResolved: number; maxBlastRadiusBefore: number; maxBlastRadiusAfter: number }): string {
  const parts: string[] = [];
  if (c.spofChokePointsEliminated > 0)
    parts.push(`removes ${countWord(c.spofChokePointsEliminated)} single point of failure${c.spofChokePointsEliminated > 1 ? "s" : ""}`);
  if (c.correlatedCollapsesResolved > 0)
    parts.push(`stops ${countWord(c.correlatedCollapsesResolved)} shared barrier from failing for several accounts at once`);
  if (c.liftedAccountCount > 0) parts.push(`strengthens ${countWord(c.liftedAccountCount)} account${c.liftedAccountCount > 1 ? "s" : ""}`);
  if (c.maxBlastRadiusAfter < c.maxBlastRadiusBefore)
    parts.push(`shrinks what one compromise can reach from ${c.maxBlastRadiusBefore} accounts to ${c.maxBlastRadiusAfter}`);
  if (!parts.length) return "PHANTOM's model ranks this first for leverage and low effort, though it doesn't change the modelled protection level on its own.";
  return `In PHANTOM's model this ${parts.join(", ")}.`;
}
