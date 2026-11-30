import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Icon } from "@/components/ui";
import { SignalPaths, type SignalLink } from "@/components/world/SignalPaths";
import { describeEffort } from "@/lib/plain-language";
import { countWord } from "@/lib/intel";
import { useReduced } from "@/lib/scroll";
import { combinedHeadline, type CorrelationStory, type StoryPiece } from "./model";

const MAX_PIECES = 6;
const ease = [0.16, 1, 0.3, 1] as const;

/**
 * Individual exposures → connected information → combined exposure → potential consequences
 * → defensive actions, drawn as one luminous convergence. Every node is a fact from the story.
 */
export function ConvergenceFlow({
  story,
  onPiece,
  onCombined,
  onAction
}: {
  story: CorrelationStory;
  onPiece: (p: StoryPiece) => void;
  onCombined: () => void;
  onAction: (a: CorrelationStory["actions"][number]) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReduced();
  const [focus, setFocus] = useState<string | null>(null);
  // Layout follows the space the flow actually has (the AI column can take a third of the screen).
  const [mode, setMode] = useState<"wide" | "compact" | "stacked">("wide");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = e?.contentRect.width ?? 1200;
      setMode(w >= 1080 ? "wide" : w >= 700 ? "compact" : "stacked");
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const shown = story.pieces.slice(0, MAX_PIECES);
  const extra = story.pieces.length - shown.length;
  const consequences = story.consequences.slice(0, 3);
  const actions = story.actions.slice(0, 3);

  const links = useMemo<SignalLink[]>(() => {
    const out: SignalLink[] = [];
    for (const p of shown) out.push({ from: `p:${p.key}`, to: "connect", active: focus === p.key, muted: !!focus && focus !== p.key });
    out.push({ from: "connect", to: "core", hot: true });
    consequences.forEach((_, i) => out.push({ from: "core", to: `c:${i}`, hot: true }));
    if (mode === "compact") actions.forEach((_, j) => out.push({ from: "core", to: `a:${j}`, dashed: true }));
    else consequences.forEach((_, i) => actions.forEach((__, j) => out.push({ from: `c:${i}`, to: `a:${j}`, dashed: true })));
    return mode === "stacked" ? [] : out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story.key, focus, shown.length, consequences.length, actions.length, mode]);

  const col = (i: number) => ({
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 14, filter: "blur(6px)" },
    animate: { opacity: 1, y: 0, filter: "blur(0px)" },
    transition: { duration: 0.6, delay: reduced ? 0 : 0.12 + i * 0.14, ease }
  });

  return (
    <div className={`cv-flow is-${mode}`} ref={ref}>
      <SignalPaths containerRef={ref} links={links} revealKey={`${story.key}-${mode}`} className="cv-paths" />

      <motion.div className="cv-col cv-pieces" role="group" aria-label="Separate pieces" {...col(0)}>
        <ul role="list">
          {shown.map((p) => (
            <li key={p.key}>
              <button
                type="button"
                className={`cv-piece ${focus === p.key ? "is-focus" : ""}`}
                data-sp={`p:${p.key}`}
                onMouseEnter={() => setFocus(p.key)}
                onMouseLeave={() => setFocus(null)}
                onFocus={() => setFocus(p.key)}
                onBlur={() => setFocus(null)}
                onClick={() => onPiece(p)}
              >
                <span className="cv-piece-icon">
                  <Icon name={p.icon} />
                </span>
                <span className="cv-piece-text">
                  <span className={`cv-piece-label ${p.literal ? "value" : ""}`}>
                    {p.label}
                  </span>
                  <span className="cv-piece-detail">{p.detail}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {extra > 0 && <p className="cv-more">and {countWord(extra)} more, listed below</p>}
      </motion.div>

      <motion.div className="cv-col cv-connect-col" role="group" aria-label="How they connect" {...col(1)}>
        <div className="cv-connect" data-sp="connect">
          <span className="cv-lens" aria-hidden="true">
            <Icon name="link" />
          </span>
          <p className="cv-connect-count">
            {countWord(story.connected.length)} {story.connected.length === 1 ? "link" : "links"} found
          </p>
          <p className="cv-connect-text">{story.connected[0]}</p>
        </div>
      </motion.div>

      <motion.div className="cv-col cv-core-col" role="group" aria-label="Combined exposure" {...col(2)}>
        <button type="button" className={`cv-core sev-${story.severity.replace(/\W/g, "").toLowerCase()}`} data-sp="core" onClick={onCombined}>
          <span className="cv-core-glow" aria-hidden="true" />
          <span className="cv-core-title">{withLiteral(combinedHeadline(story), story.pieces.find((p) => p.literal)?.label)}</span>
          <span className="cv-core-sub">{story.confidence} confidence · modelled, not an incident</span>
          <span className="cv-core-ask">
            <Icon name="sparkle" />
            Ask why
          </span>
        </button>
      </motion.div>

      <motion.div className="cv-col cv-cons" role="group" aria-label="What it could enable" {...col(3)}>
        <ul role="list">
          {consequences.map((c, i) => (
            <li key={c} className="cv-con" data-sp={`c:${i}`}>
              <Icon name="alert" />
              <span>{c}</span>
            </li>
          ))}
        </ul>
      </motion.div>

      <motion.div className="cv-col cv-acts" role="group" aria-label="What stops it" {...col(4)}>
        <ul role="list">
          {actions.map((a, i) => (
            <li key={a.controlKey}>
              <button type="button" className="cv-act" data-sp={`a:${i}`} onClick={() => onAction(a)}>
                <Icon name="shield" />
                <span className="cv-act-text">
                  <span>{a.title}</span>
                  <small>{describeEffort(a.effortBand)}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </motion.div>

      <ol className="cv-axis" aria-hidden="true">
        <li>Separate pieces</li>
        <li>How they connect</li>
        <li>Combined</li>
        <li>What it could enable</li>
        <li>What stops it</li>
      </ol>

    </div>
  );
}

/** Keeps a literal identifier (e.g. a phone number) on one line inside the headline. */
function withLiteral(text: string, literal?: string) {
  if (!literal || !text.includes(literal)) return text;
  const [a, b] = text.split(literal);
  return (
    <>
      {a}
      <span className="cv-literal">{literal}</span>
      {b}
    </>
  );
}
