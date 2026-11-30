import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Link } from "react-router-dom";
import { Icon, TextLink } from "@/components/ui";
import { EvidenceList, InspectorSection, useInspector } from "@/components/Inspector";
import { useCopilot } from "@/components/copilot-context";
import { SignalPaths, type SignalLink } from "@/components/world/SignalPaths";
import { RECORD_KIND_WORDS, type Connection, type Piece } from "@/lib/investigation";
import { describeEffort } from "@/lib/plain-language";
import { shortDate } from "@/lib/format";
import { useReduced } from "@/lib/scroll";

const QUESTION: Record<string, string> = {
  "recovery-hub": "What happens if I lose access to my phone number?",
  "identity-chain": "Show me exactly how my identifiers are connected.",
  "services-in-public": "What evidence supports this finding?",
  "domain-spoofing": "What evidence supports this finding?",
  "public-persona": "Which conclusions are verified and which are assumptions?"
};

/**
 * One connection, explained end to end: the separate pieces, what joins them, why the
 * combination matters, what it could enable, what breaks it, and what is verified, inferred
 * or assumed. Every record piece opens the evidence behind it.
 */
export function CaseFile({
  c,
  rank,
  open,
  onToggle,
  scenarioTitles
}: {
  c: Connection;
  rank: number;
  open: boolean;
  onToggle: () => void;
  scenarioTitles: Map<string, string>;
}) {
  const reduced = useReduced();
  const platforms = [...new Set(c.pieces.filter((p) => p.record).map((p) => p.label))];
  return (
    <article className={`case tone-${c.tone} ${open ? "is-open" : ""}`} id={`case-${c.id}`}>
      <button type="button" className="case-head" aria-expanded={open} aria-controls={`case-body-${c.id}`} onClick={onToggle}>
        <span className="case-rank" aria-hidden="true">
          {rank}
        </span>
        <span className="case-head-copy">
          <span className="case-title">{c.title}</span>
          <span className="case-summary">{c.summary}</span>
          {platforms.length > 0 && (
            <span className="case-platforms">
              {platforms.map((p) => (
                <span key={p}>{p}</span>
              ))}
            </span>
          )}
        </span>
        <Icon name="chevron-down" className="case-chevron" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={`case-body-${c.id}`}
            className="case-body"
            initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, height: "auto" }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          >
            <CaseBody c={c} scenarioTitles={scenarioTitles} />
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

function CaseBody({ c, scenarioTitles }: { c: Connection; scenarioTitles: Map<string, string> }) {
  const ref = useRef<HTMLDivElement>(null);
  const inspector = useInspector();
  const copilot = useCopilot();
  const [focus, setFocus] = useState<string | null>(null);

  const openEvidence = (ids: string[], title: string) =>
    inspector.open({
      title,
      eyebrow: "The records behind this connection",
      children: (
        <InspectorSection title="Source records">
          <EvidenceList ids={ids} />
        </InspectorSection>
      )
    });

  const links: SignalLink[] = [
    ...c.pieces.map((p) => ({
      from: `p-${p.key}`,
      to: "combined",
      hot: c.tone === "signal",
      dashed: p.record?.kind === "modelled",
      active: focus === p.key,
      muted: !!focus && focus !== p.key
    })),
    { from: "combined", to: "consequence", hot: true },
    ...c.defences.map((d) => ({ from: "consequence", to: `d-${d.key}` }))
  ];

  return (
    <div className="case-inner">
      <div className="case-chain" ref={ref}>
        <SignalPaths containerRef={ref} links={links} />
        <div className="case-col">
          <h4 className="case-col-title">The pieces</h4>
          <ul className="case-pieces" role="list">
            {c.pieces.map((p) => (
              <li key={p.key}>
                <PieceNode
                  p={p}
                  onFocus={setFocus}
                  onOpen={() => (p.record ? openEvidence([p.record.id], `${p.label} record`) : undefined)}
                />
              </li>
            ))}
          </ul>
        </div>
        <div className="case-col case-col-mid">
          <h4 className="case-col-title">What joins them</h4>
          <div className="case-core" data-sp="combined">
            <p className="case-link">{c.link}</p>
            <p className="case-why">{c.why}</p>
          </div>
        </div>
        <div className="case-col">
          <h4 className="case-col-title">What it could enable</h4>
          <div className="case-consequence" data-sp="consequence">
            <p>{c.consequence}</p>
            {c.scenarioKeys
              .filter((k) => scenarioTitles.has(k))
              .map((k) => (
                <Link key={k} to={`/app/correlation#${k}`} className="case-scenario">
                  <Icon name="alert" />
                  <span>{scenarioTitles.get(k)}</span>
                </Link>
              ))}
          </div>
          <h4 className="case-col-title case-col-title-gap">What breaks it</h4>
          <ul className="case-defences" role="list">
            {c.defences.map((d) => (
              <li key={d.key} data-sp={`d-${d.key}`}>
                <span className="case-def-mark" aria-hidden="true">
                  <Icon name="shield" />
                </span>
                <span>
                  <strong>{d.title}</strong>
                  <span className="case-def-meta">
                    {d.effort ? describeEffort(d.effort) : null}
                    {d.effort ? " · " : null}
                    {d.inPlan ? "In your defence plan" : "From the finding itself"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="case-basis">
        <Basis title="Verified" tone="dawn" items={c.verified} note="Declared by you, or a record that contains your identifier word for word." />
        <Basis title="Inferred" tone="amber" items={c.inferred} note="Conclusions PHANTOM drew from the verified pieces." />
        <Basis title="Assumed" tone="quiet" items={c.assumptions} note="Modelling assumptions. Not facts about you." />
      </div>

      <div className="case-actions">
        {c.recordIds.length > 0 && (
          <TextLink onClick={() => openEvidence(c.recordIds, c.title)} icon="source">
            See all {c.recordIds.length} source {c.recordIds.length === 1 ? "record" : "records"}
          </TextLink>
        )}
        <TextLink
          icon="sparkle"
          onClick={() => copilot.ask(QUESTION[c.id] ?? "Why is this particular connection important?", { kind: "assessment", label: c.title })}
        >
          {QUESTION[c.id] ? `Ask: “${QUESTION[c.id]}”` : "Ask PHANTOM AI why this matters"}
        </TextLink>
        <TextLink to="/app/defence">Open your defence plan</TextLink>
      </div>
    </div>
  );
}

function PieceNode({ p, onFocus, onOpen }: { p: Piece; onFocus: (k: string | null) => void; onOpen: () => void }) {
  const r = p.record;
  const inner = (
    <>
      <span className={`piece-dot k-${p.kind} ${r ? `r-${r.kind}` : ""}`}>
        <Icon name={p.icon} />
      </span>
      <span className="piece-copy">
        <span className={`piece-label ${p.kind === "identifier" ? "value" : ""}`}>{p.label}</span>
        <span className="piece-sub">
          {r ? `${RECORD_KIND_WORDS[r.kind].label} · ${shortDate(r.observedAt)}` : p.sub}
        </span>
        {r && <span className="piece-text">{r.text}</span>}
      </span>
    </>
  );
  const handlers = {
    onMouseEnter: () => onFocus(p.key),
    onMouseLeave: () => onFocus(null),
    onFocus: () => onFocus(p.key),
    onBlur: () => onFocus(null)
  };
  if (r) {
    return (
      <button type="button" className="piece is-record" data-sp={`p-${p.key}`} onClick={onOpen} {...handlers} title={RECORD_KIND_WORDS[r.kind].detail}>
        {inner}
      </button>
    );
  }
  return (
    <Link className="piece" data-sp={`p-${p.key}`} to={`/app/map?focus=${encodeURIComponent(p.nodeId ?? "")}`} {...handlers}>
      {inner}
    </Link>
  );
}

function Basis({ title, tone, items, note }: { title: string; tone: "dawn" | "amber" | "quiet"; items: string[]; note: string }) {
  if (!items.length) return null;
  return (
    <section className={`basis tone-${tone}`}>
      <h4>
        <span className="basis-dot" aria-hidden="true" />
        {title}
      </h4>
      <p className="basis-note">{note}</p>
      <ul role="list">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </section>
  );
}
