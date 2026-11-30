import { useEffect, useMemo, useState } from "react";
import { LayoutGroup, motion } from "framer-motion";
import { useLocation, useSearchParams } from "react-router-dom";
import { useCorrelationIntelligence, useEvidence, useIdentityMap, useLatestAssessment } from "@/api/hooks";
import type { IndiaScenarioBriefing } from "@/api/types";
import { useCopilot } from "@/components/copilot-context";
import { EvidenceList, InspectorSection, useInspector } from "@/components/Inspector";
import { Button, Icon, ProvenanceNote, QueryState, TechDetails, TextLink } from "@/components/ui";
import { FirstLight } from "@/components/world/FirstLight";
import { CaseFile } from "@/components/world/CaseFile";
import { buildInvestigation } from "@/lib/investigation";
import { countWord, labelMap, severityWords } from "@/lib/intel";
import { describeEffort } from "@/lib/plain-language";
import { useReduced } from "@/lib/scroll";
import { buildStories, combinedHeadline, type CorrelationStory, type StoryPiece } from "./correlation/model";
import { ConvergenceFlow } from "./correlation/ConvergenceFlow";
import { ThreatLibrary, relevanceRank } from "./correlation/ThreatLibrary";

const ease = [0.16, 1, 0.3, 1] as const;

export function CorrelationScreen() {
  const corr = useCorrelationIntelligence();
  const map = useIdentityMap();
  return (
    <QueryState
      isLoading={corr.isLoading || map.isLoading}
      error={corr.error}
      rows={3}
      onRetry={() => void corr.refetch()}
    >
      {corr.data && <Correlation />}
    </QueryState>
  );
}

function Correlation() {
  const { data } = useCorrelationIntelligence();
  const { data: map } = useIdentityMap();
  const copilot = useCopilot();
  const inspector = useInspector();
  const reduced = useReduced();
  const location = useLocation();
  const [params] = useSearchParams();

  const evidence = useEvidence();
  const asm = useLatestAssessment();
  const inv = useMemo(
    () => (map ? buildInvestigation(map, evidence.data ?? [], asm.data, data) : null),
    [map, evidence.data, asm.data, data]
  );
  const scenarioTitles = useMemo(() => new Map((data?.indiaScenarios ?? []).map((x) => [x.scenarioKey, x.title])), [data]);
  const [openCases, setOpenCases] = useState<Set<string>>(() => new Set(["recovery-hub"]));
  useEffect(() => {
    const hash = decodeURIComponent(location.hash.replace(/^#/, ""));
    if (hash === "cases" || hash.startsWith("case-")) {
      if (hash.startsWith("case-")) setOpenCases((o) => new Set([...o, hash.slice(5)]));
      const t = window.setTimeout(() => {
        document.getElementById(hash)?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
      }, 450);
      return () => window.clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.hash, inv?.connections.length]);

  const labels = useMemo(() => labelMap(map), [map]);
  const stories = useMemo(() => buildStories(data?.briefings ?? [], map), [data, map]);
  const scenarios = useMemo(
    () =>
      (data?.indiaScenarios ?? [])
        .map((s, i) => ({ s, i }))
        .sort((a, b) => relevanceRank(b.s.relevanceBand) - relevanceRank(a.s.relevanceBand) || a.i - b.i)
        .map((x) => x.s),
    [data]
  );

  const [storyKey, setStoryKey] = useState<string | null>(null);
  const story = stories.find((s) => s.key === storyKey) ?? stories[0];
  const [scenarioKey, setScenarioKey] = useState<string | null>(params.get("scenario"));

  // Deep links: #threats, #<scenarioKey>, ?scenario=<key>
  useEffect(() => {
    const hash = decodeURIComponent(location.hash.replace(/^#/, ""));
    const key = scenarios.find((s) => s.scenarioKey === hash)?.scenarioKey ?? params.get("scenario");
    if (key) {
      setScenarioKey(key);
      const s = scenarios.find((x) => x.scenarioKey === key);
      if (s) copilot.setContext({ kind: "scenario", id: s.scenarioKey, label: s.title });
    }
    if (hash === "threats" || key) {
      const t = window.setTimeout(() => {
        document.getElementById("threats")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
      }, 450);
      return () => window.clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.hash, scenarios.length]);

  const selectStory = (key: string, scroll = false) => {
    setStoryKey(key);
    const s = stories.find((x) => x.key === key);
    if (s) copilot.setContext({ kind: "correlation", id: s.members[0]?.id, label: s.title });
    if (scroll) document.getElementById("cv-top")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };

  const selectScenario = (key: string) => {
    setScenarioKey(key);
    const s = scenarios.find((x) => x.scenarioKey === key);
    if (s) copilot.setContext({ kind: "scenario", id: s.scenarioKey, label: s.title });
    window.history.replaceState(null, "", `#${key}`);
  };

  const askScenario = (s: IndiaScenarioBriefing) => copilot.openWithContext({ kind: "scenario", id: s.scenarioKey, label: s.title });

  if (!story && scenarios.length === 0) {
    return (
      <FirstLight
        title="Nothing has been connected yet."
        body="Once PHANTOM has verified identifiers and a scan to work from, this is where separate pieces of you are shown adding up, and what that could enable."
        primary={{ label: "Run a scan", to: "/app?scan=1" }}
        secondary={{ label: "Guided setup", to: "/app/onboarding" }}
      />
    );
  }

  const openPiece = (p: StoryPiece) =>
    inspector.open({
      eyebrow: p.detail,
      title: p.label,
      children: (
        <>
          <InspectorSection title="The record behind it">
            <EvidenceList ids={p.evidenceIds} />
          </InspectorSection>
          {p.nodeId && (
            <InspectorSection title="On your map">
              <TextLink to={`/app/map?focus=${encodeURIComponent(p.nodeId)}`}>Show it on your Identity Map</TextLink>
            </InspectorSection>
          )}
        </>
      )
    });

  const openAction = (a: CorrelationStory["actions"][number]) =>
    inspector.open({
      eyebrow: `Defensive action · ${describeEffort(a.effortBand)}`,
      title: a.title,
      children: (
        <InspectorSection title="Where to act">
          <p>
            PHANTOM ranks and tracks this step in your Defence Centre, along with what it's modelled to change. Steps are
            taken with your provider directly; PHANTOM never acts on your accounts.
          </p>
          <div style={{ marginTop: 8 }}>
            <Button variant="light" to="/app/defence" arrow>
              Open Defence Centre
            </Button>
          </div>
        </InspectorSection>
      )
    });

  const askStory = (s: CorrelationStory) =>
    copilot.openWithContext({ kind: "correlation", id: s.members[0]?.id, label: s.title });

  return (
    <div className="cr">
      {story && (
        <section className="cr-hero page" aria-labelledby="cr-title" id="cv-top">
          <div className="cr-head">
            <motion.h1
              id="cr-title"
              className="display-m"
              initial={reduced ? false : { opacity: 0, y: 16, filter: "blur(8px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              transition={{ duration: 0.8, ease }}
            >
              Harmless alone. Revealing together.
            </motion.h1>
            <motion.p
              className="lede"
              initial={reduced ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.1, ease }}
            >
              PHANTOM found {countWord(stories.length)} ways that separate pieces of your identity combine. Follow each one
              from the pieces, to what they add up to, to what stops it.
            </motion.p>
          </div>

          <StorySelector stories={stories} active={story.key} onSelect={(k) => selectStory(k)} />

          <div className="cr-story-head">
            <motion.h2 key={story.key} className="title" initial={reduced ? false : { opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.45, ease }}>
              {story.title}
            </motion.h2>
            <div className="cr-story-actions">
              <Button variant="ghost" size="sm" icon="sparkle" onClick={() => askStory(story)}>
                Ask PHANTOM AI
              </Button>
            </div>
          </div>

          <ConvergenceFlow key={story.key} story={story} onPiece={openPiece} onCombined={() => askStory(story)} onAction={openAction} />

          <StoryDossier story={story} onPiece={openPiece} onEvidence={() =>
            inspector.open({
              eyebrow: `${story.evidenceIds.length} records`,
              title: "Evidence behind this connection",
              children: (
                <InspectorSection title="Source records">
                  <EvidenceList ids={story.evidenceIds} />
                </InspectorSection>
              )
            })
          } />
        </section>
      )}

      {inv && inv.connections.length > 0 && (
        <section id="cases" className="page cr-cases" aria-labelledby="cases-title">
          <div className="band-head">
            <h2 id="cases-title" className="display-m">
              The investigation, case by case
            </h2>
            <p className="lede">
              Every connection PHANTOM drew from your records: the separate pieces, what joins them, why the combination
              matters, what it could enable and what breaks it. Each line says whether it is verified, inferred or assumed.
            </p>
          </div>
          <ol className="cases">
            {inv.connections.map((c, i) => (
              <li key={c.id}>
                <CaseFile
                  c={c}
                  rank={i + 1}
                  open={openCases.has(c.id)}
                  onToggle={() => {
                    setOpenCases((o) => {
                      const n = new Set(o);
                      if (n.has(c.id)) n.delete(c.id);
                      else {
                        n.add(c.id);
                        copilot.setContext({ kind: "assessment", label: c.title });
                      }
                      return n;
                    });
                  }}
                  scenarioTitles={scenarioTitles}
                />
              </li>
            ))}
          </ol>
          {inv.pendingMatches > 0 && (
            <p className="small" style={{ marginTop: 18 }}>
              {countWord(inv.pendingMatches)} other {inv.pendingMatches === 1 ? "mention" : "mentions"} might be you or a
              namesake. PHANTOM leaves them out of these cases until you review them on your Identity Map.
            </p>
          )}
        </section>
      )}

      {scenarios.length > 0 && (
        <section id="threats" className="cr-threats page" aria-labelledby="threats-title">
          <div className="band-head-row">
            <div className="band-head">
              <h2 id="threats-title" className="display-m">
                Scams in India, and how your details could feed them
              </h2>
              <p className="lede">
                Briefings built from official Indian advisories. Each shows how the pattern works, what in your map makes it
                more relevant, and what protects you. These are defensive briefings, not a sign you've been targeted.
              </p>
            </div>
          </div>
          <ThreatLibrary
            scenarios={scenarios}
            activeKey={scenarioKey}
            onSelect={selectScenario}
            onAsk={askScenario}
            stories={stories}
            onStory={(k) => selectStory(k, true)}
            labels={labels}
          />
          {data?.sourceRegistryNote && <p className="small cr-registry">{data.sourceRegistryNote}</p>}
        </section>
      )}
    </div>
  );
}

function StorySelector({ stories, active, onSelect }: { stories: CorrelationStory[]; active: string; onSelect: (k: string) => void }) {
  return (
    <LayoutGroup id="cr-stories">
      <div className="cr-stories" role="group" aria-label="Choose a connection to follow">
        {stories.map((s) => {
          const on = s.key === active;
          const sev = severityWords(s.severity);
          return (
            <button key={s.key} type="button" className={`cr-story ${on ? "is-on" : ""}`} aria-pressed={on} onClick={() => onSelect(s.key)}>
              {on && <motion.span layoutId="cr-story-ind" className="cr-story-ind" transition={{ duration: 0.45, ease }} />}
              <span className={`cr-story-dot tone-${sev.tone}`} aria-hidden="true" />
              <span className="cr-story-text">
                <span className="cr-story-short">{s.short}</span>
                <span className="cr-story-sev">{sev.label}</span>
              </span>
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

function StoryDossier({ story, onPiece, onEvidence }: { story: CorrelationStory; onPiece: (p: StoryPiece) => void; onEvidence: () => void }) {
  const extraPieces = story.pieces.slice(6);
  return (
    <div className="cr-dossier">
      <div className="cr-dossier-main">
        <h3 className="title-s">How the pieces connect</h3>
        <ul className="cr-links" role="list">
          {story.connected.map((c) => (
            <li key={c}>
              <span className="cr-link-mark" aria-hidden="true" />
              {c}
            </li>
          ))}
        </ul>
        {extraPieces.length > 0 && (
          <div className="cr-extra">
            <p className="small">Also part of this connection:</p>
            <div className="cr-extra-list">
              {extraPieces.map((p) => (
                <button key={p.key} type="button" className="chip" onClick={() => onPiece(p)}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {story.combined && <p className="small cr-combined-note">{story.combined}</p>}
      </div>

      <div className="cr-dossier-side">
        <h3 className="title-s">How sure PHANTOM is</h3>
        <dl className="cr-facts">
          <div>
            <dt>Confidence</dt>
            <dd>{story.confidence}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>Modelled possibility, not an incident</dd>
          </div>
          <div>
            <dt>Evidence</dt>
            <dd>
              {story.evidenceIds.length > 0 ? (
                <button type="button" className="link" onClick={onEvidence}>
                  <span>
                    {story.evidenceIds.length} {story.evidenceIds.length === 1 ? "record" : "records"}
                  </span>
                  <Icon name="arrow" />
                </button>
              ) : (
                "From your own declarations and PHANTOM's model"
              )}
            </dd>
          </div>
        </dl>
        {[...story.assumptions, ...story.uncertainty].map((a) => (
          <p key={a} className="small">
            {a}
          </p>
        ))}
        <ProvenanceNote provenance={story.provenance} />
        <TechDetails
          rows={[
            ["Briefings", story.members.map((m) => m.id).join(", ")],
            ["Engine titles", [...new Set(story.members.map((m) => m.title))].join(", ")],
            ["Severity", story.severity],
            ["Related scenarios", story.scenarioKeys.join(", ") || "None"],
            ["Combined headline", combinedHeadline(story)]
          ]}
        />
      </div>
    </div>
  );
}
