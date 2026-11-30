import { useEffect, useRef } from "react";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import type { IndiaScenarioBriefing } from "@/api/types";
import { Button, Icon, ProvenanceNote, TechDetails, TextLink } from "@/components/ui";
import { ScenarioPlateArt, scenarioArt } from "@/components/world/scenario-art";
import { describeEffort } from "@/lib/plain-language";
import { plain as rawPlain, relevanceTone } from "@/lib/intel";

const plain = (t: string | undefined, l?: Map<string, string>) => tidy(rawPlain(t, l));
import { useReduced } from "@/lib/scroll";
import { tidy, type CorrelationStory } from "./model";

const ease = [0.16, 1, 0.3, 1] as const;

export function relevanceRank(band: string) {
  return band.startsWith("High") ? 3 : band.startsWith("Medium") ? 2 : 1;
}

/**
 * India threat library: one open briefing beside a browsable index of every documented pattern.
 */
export function ThreatLibrary({
  scenarios,
  activeKey,
  onSelect,
  onAsk,
  stories,
  onStory,
  labels
}: {
  scenarios: IndiaScenarioBriefing[];
  activeKey: string | null;
  onSelect: (key: string) => void;
  onAsk: (s: IndiaScenarioBriefing) => void;
  stories: CorrelationStory[];
  onStory: (key: string) => void;
  labels: Map<string, string>;
}) {
  const active = scenarios.find((s) => s.scenarioKey === activeKey) ?? scenarios[0];
  if (!active) return null;
  return (
    <div className="tl">
      <AnimatePresence mode="wait" initial={false}>
        <ScenarioBriefing
          key={active.scenarioKey}
          s={active}
          onAsk={() => onAsk(active)}
          stories={stories.filter((st) => st.scenarioKeys.includes(active.scenarioKey))}
          onStory={onStory}
          labels={labels}
        />
      </AnimatePresence>
      <ThreatIndex scenarios={scenarios} activeKey={active.scenarioKey} onSelect={onSelect} />
    </div>
  );
}

function ThreatIndex({
  scenarios,
  activeKey,
  onSelect
}: {
  scenarios: IndiaScenarioBriefing[];
  activeKey: string;
  onSelect: (key: string) => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const reduced = useReduced();
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-key="${activeKey}"]`);
    const list = listRef.current;
    if (el && list && list.scrollHeight > list.clientHeight) {
      list.scrollTo({ top: el.offsetTop - list.offsetTop - 12, behavior: reduced ? "auto" : "smooth" });
    }
  }, [activeKey, reduced]);
  return (
    <nav className="tl-index" aria-label="All documented threat patterns">
      <p className="tl-index-head">
        {scenarios.length} documented patterns, most relevant first
      </p>
      <LayoutGroup id="threat-index">
        <ol ref={listRef} role="list">
          {scenarios.map((s) => {
            const on = s.scenarioKey === activeKey;
            const tone = relevanceTone(s.relevanceBand);
            return (
              <li key={s.scenarioKey} data-key={s.scenarioKey}>
                <button type="button" className={`tl-item ${on ? "is-on" : ""}`} aria-current={on ? "true" : undefined} onClick={() => onSelect(s.scenarioKey)}>
                  {on && <motion.span layoutId="tl-item-ind" className="tl-item-ind" transition={{ duration: 0.45, ease }} />}
                  <span className="tl-thumb">
                    <ScenarioPlateArt scenarioKey={s.scenarioKey} illustrationKey={s.illustrationKey} />
                  </span>
                  <span className="tl-item-text">
                    <span className="tl-item-title">{s.title}</span>
                    <span className={`tl-item-band tone-${tone}`}>
                      <i aria-hidden="true" />
                      {s.relevanceBand}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </LayoutGroup>
    </nav>
  );
}

function ScenarioBriefing({
  s,
  onAsk,
  stories,
  onStory,
  labels
}: {
  s: IndiaScenarioBriefing;
  onAsk: () => void;
  stories: CorrelationStory[];
  onStory: (key: string) => void;
  labels: Map<string, string>;
}) {
  const reduced = useReduced();
  const art = scenarioArt(s.scenarioKey, s.illustrationKey);
  const tone = relevanceTone(s.relevanceBand);
  const enter = reduced ? { opacity: 0 } : { opacity: 0, y: 16, filter: "blur(8px)" };
  return (
    <motion.article
      className="tb"
      aria-labelledby={`tb-${s.scenarioKey}`}
      initial={enter}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8, filter: "blur(6px)", transition: { duration: 0.18 } }}
      transition={{ duration: 0.55, ease }}
    >
      <div className="tb-plate">
        <ScenarioPlateArt scenarioKey={s.scenarioKey} illustrationKey={s.illustrationKey} />
        <div className="tb-plate-copy">
          <span className={`tb-band tone-${tone}`}>
            <i aria-hidden="true" />
            {s.relevanceBand}
          </span>
          <h3 id={`tb-${s.scenarioKey}`} className="display-s">
            {s.title}
          </h3>
          <p className="tb-hook">{art.hook}</p>
        </div>
      </div>

      <div className="tb-body">
        <div className="tb-main">
          <section className="tb-sec">
            <h4>What it is</h4>
            <p className="body">{plain(s.whatItIs, labels)}</p>
          </section>

          {s.warningSigns.length > 0 && (
            <section className="tb-sec">
              <h4>Signs you're being targeted</h4>
              <ul className="tb-signs" role="list">
                {s.warningSigns.map((w) => (
                  <li key={w}>
                    <Icon name="eye" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="tb-sec tb-you">
            <h4>Why it's relevant to you</h4>
            <p className="body">{plain(s.whyItMatters, labels)}</p>
            {s.matchedSignals.length > 0 && (
              <ul className="tb-signals" role="list">
                {s.matchedSignals.map((m) => (
                  <li key={m}>
                    <span className="tb-signal-dot" aria-hidden="true" />
                    {plain(m, labels)}
                  </li>
                ))}
              </ul>
            )}
            {stories.length > 0 && (
              <div className="tb-stories">
                <span className="small">Connected to what PHANTOM found:</span>
                {stories.map((st) => (
                  <TextLink key={st.key} onClick={() => onStory(st.key)} icon="converge">
                    {st.title}
                  </TextLink>
                ))}
              </div>
            )}
          </section>

          {s.potentialConsequences.length > 0 && (
            <section className="tb-sec">
              <h4>What could happen</h4>
              <ul className="tb-cons" role="list">
                {s.potentialConsequences.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="tb-side" aria-label="How to protect yourself">
          <section className="tb-sec">
            <h4>How to protect yourself</h4>
            <ol className="tb-steps" role="list">
              {s.defensiveControls.map((c) => (
                <li key={c.controlKey}>
                  <span className="tb-step-mark" aria-hidden="true">
                    <Icon name="shield" />
                  </span>
                  <div>
                    <p className="tb-step-title">{c.title}</p>
                    <p className="small">{c.stepsSummary}</p>
                    <p className="tb-step-effort">{describeEffort(c.effortBand)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {s.verifiedSources.length > 0 && (
            <section className="tb-sec">
              <h4>Official sources</h4>
              <ul className="tb-sources" role="list">
                {s.verifiedSources.map((v) => (
                  <li key={v.id}>
                    <a href={v.url} target="_blank" rel="noreferrer noopener" className="tb-source">
                      <span className="tb-source-org">{v.organisation}</span>
                      <span className="tb-source-title">
                        {v.title}
                        <Icon name="external" />
                      </span>
                      {v.keyNote && <span className="small">{v.keyNote}</span>}
                      <span className="tb-source-meta">
                        {v.published} · checked {v.lastCheckedAt}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Button variant="ghost" icon="sparkle" onClick={onAsk}>
            Ask PHANTOM AI about this scam
          </Button>
        </aside>
      </div>

      <footer className="tb-foot">
        {(s.assumptions.length > 0 || s.knownLimitations) && (
          <p className="small">
            {s.assumptions.map((a) => plain(a, labels)).join(" ")} {s.knownLimitations}
          </p>
        )}
        <ProvenanceNote provenance={s.provenanceClass}>relevance is modelled from your map, not a sign you've been targeted</ProvenanceNote>
        <TechDetails
          rows={[
            ["Scenario", s.scenarioKey],
            ["Applicability", s.applicabilityState],
            ["Connection", plain(s.howPhantomConnectsIt, labels)],
            ["Evidence", s.evidenceIds.length ? s.evidenceIds.join(", ") : "None attached; relevance is modelled"]
          ]}
        />
      </footer>
    </motion.article>
  );
}
