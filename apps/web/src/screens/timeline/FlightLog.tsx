import { useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button, Icon, ProvenanceBadge, TextLink, type IconName } from "@/components/ui";
import { EvidenceList, InspectorSection, useInspector } from "@/components/Inspector";
import { useReduced } from "@/lib/scroll";
import { LANES, fmtDay, fmtTime, type Cluster, type Day, type Mark, type MarkKind } from "./model";

export const KIND_ICON: Record<MarkKind, IconName> = {
  assessment: "orbit",
  discovery: "flare",
  change: "scan",
  defence: "shield",
  signal: "alert",
  scheduled: "clock"
};

const LANE_LABEL = Object.fromEntries(LANES.map((l) => [l.kind, l.label])) as Record<MarkKind, string>;

function clusterLabel(c: Cluster, day?: Day) {
  const when = day ? fmtDay(day.date, true) : c.dayKey;
  const first = c.marks[0];
  return c.marks.length === 1 && first ? `${when}: ${first.title}` : `${when}: ${c.marks.length} ${LANE_LABEL[c.kind].toLowerCase()}`;
}

export function FlightLog({
  days,
  clusters,
  selectedId,
  onSelect,
  onAsk
}: {
  days: Day[];
  clusters: Cluster[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAsk: (c: Cluster) => void;
}) {
  const reduced = useReduced();
  const dayIndex = useMemo(() => new Map(days.map((d, i) => [d.key, i])), [days]);
  const dayByKey = useMemo(() => new Map(days.map((d) => [d.key, d])), [days]);
  const selected = clusters.find((c) => c.id === selectedId) ?? null;
  const lanes = LANES.filter((l) => clusters.some((c) => c.kind === l.kind));
  const n = Math.max(1, days.length);
  const colPct = (i: number) => ((i + 0.5) / n) * 100;
  const lastPast = days.reduce((acc, d, i) => (!d.future ? i : acc), -1);
  const selIdx = selected ? (dayIndex.get(selected.dayKey) ?? 0) : lastPast;

  return (
    <div className="fl" style={{ ["--cols" as string]: n }}>
      {/* ---------- Desktop: lanes over a luminous axis ---------- */}
      <div className="fl-wide">
        <div className="fl-scroll">
          <div className="fl-board" style={{ minWidth: 150 + n * 74 }}>
            {lanes.map((lane, li) => (
              <div className={`fl-lane k-${lane.kind}`} key={lane.kind}>
                <div className="fl-lane-label" title={lane.hint}>
                  <Icon name={KIND_ICON[lane.kind]} />
                  <span>{lane.label}</span>
                </div>
                <div className="fl-lane-track">
                  {days.map((d) => {
                    const c = clusters.find((x) => x.dayKey === d.key && x.kind === lane.kind);
                    return (
                      <div className={`fl-cell ${d.future ? "is-future" : ""}`} key={d.key}>
                        {c && (
                          <motion.button
                            type="button"
                            className={`fl-mark k-${lane.kind} ${selectedId === c.id ? "is-selected" : ""}`}
                            aria-pressed={selectedId === c.id}
                            aria-label={clusterLabel(c, d)}
                            onClick={() => onSelect(c.id)}
                            initial={reduced ? false : { opacity: 0, scale: 0.4 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{
                              delay: reduced ? 0 : 0.25 + (dayIndex.get(d.key) ?? 0) * 0.06 + li * 0.04,
                              duration: 0.5,
                              ease: [0.16, 1, 0.3, 1]
                            }}
                          >
                            <span className="fl-glyph">
                              <Icon name={KIND_ICON[lane.kind]} />
                            </span>
                            {c.marks.length > 1 && <span className="fl-count num">{c.marks.length}</span>}
                          </motion.button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="fl-axis-row">
              <div className="fl-lane-label fl-axis-label">
                <span>Spacing shows order, not duration</span>
              </div>
              <div className="fl-axis">
                <span className="fl-axis-line" aria-hidden="true" />
                {lastPast >= 0 && (
                  <span
                    className="fl-axis-lit"
                    aria-hidden="true"
                    style={{ width: `${colPct(lastPast)}%` }}
                  />
                )}
                {!reduced && (
                  <motion.span
                    className="fl-comet"
                    aria-hidden="true"
                    initial={false}
                    animate={{ left: `${colPct(Math.max(0, selIdx))}%` }}
                    transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
                  />
                )}
                <ol className="fl-ticks">
                  {days.map((d, i) => (
                    <li
                      key={d.key}
                      className={`${d.future ? "is-future" : ""} ${d.isToday ? "is-today" : ""} ${i === selIdx ? "is-current" : ""}`}
                    >
                      <span className="fl-tick-dot" aria-hidden="true" />
                      <span className="fl-tick-label">
                        {fmtDay(d.date)}
                        {d.isToday && <em>Today</em>}
                        {d.future && !d.isToday && <em>Scheduled</em>}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {selected && (
            <motion.div
              key={selected.id}
              initial={{ opacity: 0, y: 10, filter: "blur(6px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -6, filter: "blur(4px)", transition: { duration: 0.15 } }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            >
              <ClusterDetail cluster={selected} day={dayByKey.get(selected.dayKey)} onAsk={() => onAsk(selected)} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ---------- Mobile: a vertical log, newest first ---------- */}
      <ol className="fl-narrow">
        {/* Recorded days first (newest first), then what's scheduled. */}
        {[...days.filter((d) => !d.future).reverse(), ...days.filter((d) => d.future)].map((d) => {
          const dayClusters = clusters.filter((c) => c.dayKey === d.key);
          return (
            <li key={d.key} className={`fl-day ${d.future ? "is-future" : ""}`}>
              <p className="fl-day-head">
                <span className="fl-day-dot" aria-hidden="true" />
                {fmtDay(d.date, true)}
                {d.isToday && <em>Today</em>}
                {d.future && <em>Scheduled</em>}
              </p>
              <ul>
                {dayClusters.map((c) => {
                  const open = selectedId === c.id;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        className={`fl-row k-${c.kind} ${open ? "is-selected" : ""}`}
                        aria-expanded={open}
                        onClick={() => onSelect(c.id)}
                      >
                        <span className="fl-glyph">
                          <Icon name={KIND_ICON[c.kind]} />
                        </span>
                        <span className="fl-row-text">
                          <span className="fl-row-lane">{LANE_LABEL[c.kind]}</span>
                          <span className="fl-row-title">
                            {c.marks.length === 1 ? c.marks[0]?.title : `${c.marks.length} ${LANE_LABEL[c.kind].toLowerCase()}`}
                          </span>
                        </span>
                        <Icon name="chevron-down" className="fl-row-chev" />
                      </button>
                      {open && (
                        <div className="fl-row-detail">
                          <ClusterDetail cluster={c} day={d} onAsk={() => onAsk(c)} compact />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ClusterDetail({ cluster, day, onAsk, compact }: { cluster: Cluster; day?: Day; onAsk: () => void; compact?: boolean }) {
  const inspector = useInspector();
  const openEvidence = (m: Mark) =>
    inspector.open({
      eyebrow: `Recorded ${fmtTime(m.at)}`,
      title: m.title,
      children: (
        <InspectorSection title="Source records">
          <EvidenceList ids={m.evidenceIds} />
        </InspectorSection>
      )
    });

  return (
    <section className={`fl-detail ${compact ? "is-compact" : ""} k-${cluster.kind}`} aria-live="polite">
      {!compact && (
        <header className="fl-detail-head">
          <div>
            <h3 className="title">
              {cluster.marks.length === 1 ? cluster.marks[0]?.title : `${cluster.marks.length} ${LANE_LABEL[cluster.kind].toLowerCase()}`}
            </h3>
            <p className="small">
              {day ? fmtDay(day.date, true) : cluster.dayKey} · {LANE_LABEL[cluster.kind]}
              {day?.future ? " · scheduled, not yet run" : ""}
            </p>
          </div>
          <Button variant="ghost" size="sm" icon="sparkle" onClick={onAsk}>
            Ask PHANTOM AI what changed
          </Button>
        </header>
      )}
      <ul className="fl-entries">
        {cluster.marks.map((m) => (
          <li key={m.id} className="fl-entry">
            {cluster.marks.length > 1 && <p className="fl-entry-title">{m.title}</p>}
            <p className="body">{m.detail}</p>
            <dl className="fl-meta">
              {m.meta.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <div className="fl-entry-foot">
              {m.provenance && <ProvenanceBadge provenance={m.provenance} />}
              {m.evidenceIds.length > 0 && (
                <TextLink onClick={() => openEvidence(m)} icon="source">
                  See the {m.evidenceIds.length === 1 ? "record" : `${m.evidenceIds.length} records`}
                </TextLink>
              )}
            </div>
          </li>
        ))}
      </ul>
      {compact && (
        <Button variant="ghost" size="sm" icon="sparkle" onClick={onAsk}>
          Ask PHANTOM AI what changed
        </Button>
      )}
    </section>
  );
}
