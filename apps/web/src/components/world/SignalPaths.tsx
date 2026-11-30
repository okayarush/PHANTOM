import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useReduced } from "@/lib/scroll";

/**
 * Draws luminous paths between DOM elements inside a container, and sends "signal transit"
 * pulses along them. Elements are found by `data-sp="<key>"`. Layout stays in HTML (so it is
 * responsive and accessible); this only paints the connections that the data says exist.
 */
export interface SignalLink {
  from: string;
  to: string;
  /** crimson: the path amplifies exposure */
  hot?: boolean;
  /** dashed: plausible rather than confirmed */
  dashed?: boolean;
  /** brightened (selected/hovered) */
  active?: boolean;
  /** dimmed (another item is focused) */
  muted?: boolean;
}

interface Drawn extends SignalLink {
  d: string;
  len: number;
}

function anchor(r: DOMRect, c: DOMRect, side: "right" | "left" | "top" | "bottom") {
  const x = r.left - c.left;
  const y = r.top - c.top;
  switch (side) {
    case "right":
      return { x: x + r.width, y: y + r.height / 2 };
    case "left":
      return { x, y: y + r.height / 2 };
    case "top":
      return { x: x + r.width / 2, y };
    case "bottom":
      return { x: x + r.width / 2, y: y + r.height };
  }
}

export function SignalPaths({
  containerRef,
  links,
  pulse = true,
  className = "",
  revealKey
}: {
  containerRef: RefObject<HTMLElement | null>;
  links: SignalLink[];
  pulse?: boolean;
  className?: string;
  /** Changing this replays the draw-in. */
  revealKey?: string | number;
}) {
  const reduced = useReduced();
  const uid = useId().replace(/:/g, "");
  const [drawn, setDrawn] = useState<Drawn[]>([]);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [inView, setInView] = useState(false);
  const linksKey = JSON.stringify(links.map((l) => [l.from, l.to, l.hot, l.dashed]));
  const linksRef = useRef(links);
  linksRef.current = links;

  // The container's ref attaches after children's layout effects; retry on the next frame.
  const [ready, setReady] = useState(0);
  useLayoutEffect(() => {
    const c = containerRef.current;
    if (!c) {
      const r = requestAnimationFrame(() => setReady((n) => n + 1));
      return () => cancelAnimationFrame(r);
    }
    const measure = () => {
      const cr = c.getBoundingClientRect();
      const out: Drawn[] = [];
      for (const l of linksRef.current) {
        const a = c.querySelector<HTMLElement>(`[data-sp="${CSS.escape(l.from)}"]`);
        const b = c.querySelector<HTMLElement>(`[data-sp="${CSS.escape(l.to)}"]`);
        if (!a || !b) continue;
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        const horizontal = br.left >= ar.right - 4 || ar.left >= br.right - 4;
        let p0, p1, d: string;
        if (horizontal) {
          const ltr = br.left >= ar.right - 4;
          p0 = anchor(ar, cr, ltr ? "right" : "left");
          p1 = anchor(br, cr, ltr ? "left" : "right");
          const dx = (p1.x - p0.x) * 0.5;
          d = `M${p0.x},${p0.y} C${p0.x + dx},${p0.y} ${p1.x - dx},${p1.y} ${p1.x},${p1.y}`;
        } else {
          const down = br.top >= ar.bottom - 4;
          p0 = anchor(ar, cr, down ? "bottom" : "top");
          p1 = anchor(br, cr, down ? "left" : "left");
          // vertical drop, then curve in from the left edge
          const midY = p1.y;
          d = `M${p0.x},${p0.y} C${p0.x},${midY} ${p0.x},${midY} ${p1.x - 6},${p1.y}`;
        }
        const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) * 1.25;
        out.push({ ...l, d, len });
      }
      setDrawn(out);
      setBox({ w: cr.width, h: cr.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(c);
    c.querySelectorAll("[data-sp]").forEach((el) => ro.observe(el));
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef, linksKey, ready]);

  useEffect(() => {
    const c = containerRef.current;
    if (!c) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    // Latch: once drawn, paths stay drawn.
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) {
        setInView(true);
        io.disconnect();
      }
    }, { threshold: 0.15 });
    io.observe(c);
    return () => io.disconnect();
  }, [containerRef, ready]);

  // Merge live active/muted flags without re-measuring
  const flags = new Map(links.map((l) => [`${l.from}>${l.to}`, l]));

  return (
    <svg
      className={`signal-paths ${inView ? "is-in" : ""} ${reduced ? "is-reduced" : ""} ${className}`}
      width={box.w}
      height={box.h}
      viewBox={`0 0 ${box.w || 1} ${box.h || 1}`}
      aria-hidden="true"
      key={revealKey}
    >
      <defs>
        <linearGradient id={`${uid}-hot`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#ff303b" stopOpacity="0.25" />
          <stop offset="0.6" stopColor="#ff5b64" stopOpacity="0.85" />
          <stop offset="1" stopColor="#ff303b" stopOpacity="0.5" />
        </linearGradient>
        <radialGradient id={`${uid}-pulse`}>
          <stop offset="0" stopColor="#fff" stopOpacity="1" />
          <stop offset="0.35" stopColor="#ff7a81" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ff303b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-pulse-cool`}>
          <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#f3f1ee" stopOpacity="0" />
        </radialGradient>
      </defs>
      {drawn.map((l, i) => {
        const f = flags.get(`${l.from}>${l.to}`) ?? l;
        const id = `${uid}-p${i}`;
        return (
          <g key={id} className={`sp-link ${l.hot ? "is-hot" : ""} ${f.active ? "is-active" : ""} ${f.muted ? "is-muted" : ""}`}>
            <path
              id={id}
              d={l.d}
              className="sp-path"
              stroke={l.hot ? `url(#${uid}-hot)` : undefined}
              strokeDasharray={l.dashed ? "5 6" : `${l.len} ${l.len}`}
              style={{
                ["--len" as string]: l.len,
                ["--delay" as string]: `${i * 90}ms`
              }}
            />
            {pulse && !reduced && inView && !f.muted && (
              <circle r={l.hot ? 5 : 4} fill={`url(#${uid}-${l.hot ? "pulse" : "pulse-cool"})`} className="sp-pulse" visibility="hidden">
                {/* hidden until its motion begins, so it never rests at the origin */}
                <set attributeName="visibility" to="visible" begin={`${0.9 + i * 0.18}s`} />
                <animateMotion dur={`${2.6 + (i % 4) * 0.45}s`} begin={`${0.9 + i * 0.18}s`} repeatCount="indefinite" rotate="auto">
                  <mpath href={`#${id}`} />
                </animateMotion>
              </circle>
            )}
          </g>
        );
      })}
    </svg>
  );
}
