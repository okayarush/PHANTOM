import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IdentityMapNode, IdentityMapRelationship, IdentityMapResponse } from "@/api/types";
import { Icon } from "@/components/ui";
import { nodeIcon, nodeKindWord, nodeShortLabel } from "@/lib/intel";
import { useReduced } from "@/lib/scroll";
import { seeded } from "@/lib/format";

/**
 * The Identity Orbit — PHANTOM's signature visual.
 *
 * You sit at the centre as a night-side planet. Your identifiers circle on the inner orbit,
 * the services that depend on them on the outer orbit, findings flare beside the service they
 * affect, and checked sources drift at the edge. Every line drawn is a relationship the engine
 * returned; nothing is decorative data. "Signal transit" pulses travel along real paths.
 */

type Variant = "hero" | "explore";

interface Placed {
  node: IdentityMapNode;
  ring: number;
  base: number; // base angle
  speed: number; // rad / s
}

interface Edge {
  key: string;
  from: string;
  to: string;
  amplifies: boolean;
  certainty: IdentityMapRelationship["certainty"];
  rels: IdentityMapRelationship[];
  phase: number;
}

const RING = { anchor: 0.36, account: 0.64, exposure: 0.84, hypothesis: 1.0, source: 1.14 } as const;
const ringOf = (k: string): number => (RING as Record<string, number>)[k] ?? 0.9;

function layout(nodes: IdentityMapNode[], rels: IdentityMapRelationship[]): Placed[] {
  const out: Placed[] = [];
  const self = nodes.find((n) => n.kind === "self");
  if (self) out.push({ node: self, ring: 0, base: 0, speed: 0 });

  const anchors = nodes.filter((n) => n.kind === "anchor");
  const accounts = nodes.filter((n) => n.kind === "account");
  const parentOf = new Map<string, string>();
  for (const r of rels) if (r.kind.toLowerCase() === "recovery_dependency" && !parentOf.has(r.to)) parentOf.set(r.to, r.from);

  const anchorAngle = new Map<string, number>();
  anchors.forEach((a, i) => {
    const base = -Math.PI / 2 + (i / Math.max(1, anchors.length)) * Math.PI * 2 + 0.35;
    anchorAngle.set(a.id, base);
    out.push({ node: a, ring: RING.anchor, base, speed: 0.016 });
  });

  // Accounts ordered by their parent anchor so dependents cluster around it.
  const orderedAcc = [...accounts].sort(
    (a, b) => (anchorAngle.get(parentOf.get(a.id) ?? "") ?? 9) - (anchorAngle.get(parentOf.get(b.id) ?? "") ?? 9)
  );
  orderedAcc.forEach((a, i) => {
    const base = -Math.PI / 2 + (i / Math.max(1, orderedAcc.length)) * Math.PI * 2 + 0.1;
    out.push({ node: a, ring: RING.account, base, speed: 0.011 });
  });
  const accAngle = new Map(out.filter((p) => p.node.kind === "account").map((p) => [p.node.id, p.base]));

  // Findings sit just beyond the service they affect.
  const affects = new Map<string, string>();
  for (const r of rels) if (r.kind === "account_exposure") affects.set(r.to, r.from);
  const exposures = nodes.filter((n) => n.kind === "exposure");
  const perParent = new Map<string, number>();
  exposures.forEach((f, i) => {
    const parent = affects.get(f.id);
    let base: number;
    if (parent && accAngle.has(parent)) {
      const k = perParent.get(parent) ?? 0;
      perParent.set(parent, k + 1);
      // alternate either side of the service so several findings don't stack
      const step = Math.ceil((k + 1) / 2) * 0.17 * (k % 2 === 0 ? 1 : -1);
      base = accAngle.get(parent)! + step;
    } else {
      base = (i / Math.max(1, exposures.length)) * Math.PI * 2;
    }
    out.push({ node: f, ring: ringOf(f.kind), base, speed: 0.011 });
  });
  // Possible matches: an outer dashed orbit, evenly spaced (they are not yet tied to you).
  const matches = nodes.filter((n) => n.kind === "hypothesis");
  matches.forEach((f, i) => {
    const base = -Math.PI / 2 + 0.2 + (i / Math.max(1, matches.length)) * Math.PI * 2;
    out.push({ node: f, ring: ringOf(f.kind), base, speed: 0.007 });
  });

  const sources = nodes.filter((n) => n.kind === "source");
  sources.forEach((s, i) => {
    const base = Math.PI * 0.15 + (i / Math.max(1, sources.length)) * Math.PI * 2;
    out.push({ node: s, ring: RING.source, base, speed: 0.005 });
  });
  return out;
}

function buildEdges(rels: IdentityMapRelationship[]): Edge[] {
  const m = new Map<string, Edge>();
  for (const r of rels) {
    if (r.certainty === "contradicted") continue;
    const key = [r.from, r.to].sort().join("|");
    const e = m.get(key);
    if (e) {
      e.rels.push(r);
      e.amplifies = e.amplifies || r.amplifiesRisk;
      if (r.certainty === "confirmed") e.certainty = "confirmed";
    } else {
      m.set(key, {
        key,
        from: r.from,
        to: r.to,
        amplifies: r.amplifiesRisk,
        certainty: r.certainty,
        rels: [r],
        phase: seeded(key, 1)
      });
    }
  }
  return [...m.values()];
}

export interface IdentityOrbitProps {
  map: IdentityMapResponse;
  variant?: Variant;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  /** Nodes to bring forward (e.g. a hub and its dependents). Others recede. */
  highlightIds?: string[] | null;
  /** Nodes hidden by the current filter (drawn as faint ghosts). */
  dimIds?: Set<string>;
  showSources?: boolean;
  /** Restrict which nodes are drawn (e.g. the hero shows only notable findings). */
  nodeFilter?: (n: IdentityMapNode) => boolean;
  /** Magnification of the orbit radius (explore zoom). */
  zoom?: number;
  className?: string;
  ariaLabel?: string;
}

export function IdentityOrbit({
  map,
  variant = "explore",
  selectedId = null,
  onSelect,
  highlightIds,
  dimIds,
  showSources = variant === "explore",
  nodeFilter,
  zoom = 1,
  className = "",
  ariaLabel
}: IdentityOrbitProps) {
  const reduced = useReduced();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodeRefs = useRef(new Map<string, HTMLButtonElement>());
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const nodes = useMemo(
    () => map.nodes.filter((n) => (showSources || n.kind !== "source") && (!nodeFilter || nodeFilter(n))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map.nodes, showSources]
  );
  const nodeIds = useMemo(() => new Set(nodes.map((n) => n.id)), [nodes]);
  const rels = useMemo(
    () => map.relationships.filter((r) => nodeIds.has(r.from) && nodeIds.has(r.to)),
    [map.relationships, nodeIds]
  );
  const placed = useMemo(() => layout(nodes, rels), [nodes, rels]);
  const edges = useMemo(() => buildEdges(rels), [rels]);

  // Focus set: selection (and its neighbours) or the provided highlight.
  const focus = useMemo(() => {
    const id = selectedId ?? hoverId;
    if (id) {
      const s = new Set([id]);
      for (const e of edges) {
        if (e.from === id) s.add(e.to);
        if (e.to === id) s.add(e.from);
      }
      return s;
    }
    if (highlightIds?.length) return new Set(highlightIds);
    return null;
  }, [selectedId, hoverId, highlightIds, edges]);

  // Live values read by the animation loop without re-subscribing it.
  const live = useRef({ focus, selectedId, dimIds, hoverId: null as string | null, burstAt: 0, burstFrom: null as string | null, speedMul: 1, t: 0 });
  live.current.focus = focus;
  live.current.hoverId = hoverId;
  live.current.selectedId = selectedId;
  live.current.dimIds = dimIds;

  useEffect(() => {
    if (selectedId) {
      live.current.burstAt = performance.now();
      live.current.burstFrom = selectedId;
    }
  }, [selectedId]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const r = entry.contentRect;
      setSize({ w: Math.round(r.width), h: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Visibility gating for the ambient loop.
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { threshold: 0.02 });
    io.observe(el);
    const onVis = () => setVisible(document.visibilityState === "visible" && el.isConnected);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const stars = useMemo(
    () =>
      Array.from({ length: variant === "hero" ? 160 : 110 }, (_, i) => ({
        x: seeded("sx", i),
        y: seeded("sy", i),
        r: 0.3 + seeded("sr", i) * 0.9,
        tw: seeded("st", i) * Math.PI * 2,
        a: 0.12 + seeded("sa", i) * 0.4
      })),
    [variant]
  );

  const draw = useCallback(
    (now: number, tSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas || !size.w || !size.h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== size.w * dpr || canvas.height !== size.h * dpr) {
        canvas.width = size.w * dpr;
        canvas.height = size.h * dpr;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);

      const { w, h } = size;
      const hero = variant === "hero";
      const cx = w * 0.5;
      const cy = h * (hero ? 0.52 : 0.5);
      const flat = hero ? 0.5 : 0.6;
      const maxRing = placed.reduce<number>((m, p) => Math.max(m, p.ring), RING.account);
      const R = (Math.min(w * 0.47, (h * 0.45) / flat) / Math.max(maxRing, 0.9)) * zoom;
      const L = live.current;
      const focusSet = L.focus;

      // Stars
      for (const s of stars) {
        const a = s.a * (reduced ? 1 : 0.65 + 0.35 * Math.sin(tSec * 0.8 + s.tw));
        ctx.fillStyle = `rgba(243,241,238,${a})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Orbits
      const present = new Set(placed.map((p) => p.ring));
      const rings: number[] = [RING.anchor, RING.account, RING.exposure, RING.hypothesis, RING.source].filter(
        (r, i) => i < 2 || present.has(r)
      );
      rings.forEach((rr, i) => {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(cx, cy, R * rr, R * rr * flat, 0, 0, Math.PI * 2);
        const g = ctx.createLinearGradient(0, cy - R * rr * flat, 0, cy + R * rr * flat);
        g.addColorStop(0, "rgba(243,241,238,0.03)");
        g.addColorStop(1, `rgba(243,241,238,${i === 2 ? 0.1 : 0.14})`);
        ctx.strokeStyle = g;
        ctx.lineWidth = 1;
        if (i >= 2 && rr !== RING.exposure) ctx.setLineDash([2, 6]);
        ctx.stroke();
        ctx.restore();
      });

      // Positions
      const pos = new Map<string, { x: number; y: number; depth: number }>();
      for (const p of placed) {
        if (p.ring === 0) {
          pos.set(p.node.id, { x: cx, y: cy, depth: 1 });
          continue;
        }
        const a = p.base + tSec * p.speed;
        const x = cx + Math.cos(a) * R * p.ring;
        const y = cy + Math.sin(a) * R * p.ring * flat;
        const depth = (Math.sin(a) + 1) / 2; // 0 back, 1 front
        pos.set(p.node.id, { x, y, depth });
      }

      // Planet (you)
      const pr = R * (hero ? 0.16 : 0.13);
      const breathe = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(tSec * 0.9);
      const halo = ctx.createRadialGradient(cx, cy, pr * 0.8, cx, cy, pr * 2.6);
      halo.addColorStop(0, `rgba(255,48,59,${0.16 + breathe * 0.08})`);
      halo.addColorStop(0.45, "rgba(255,48,59,0.05)");
      halo.addColorStop(1, "rgba(255,48,59,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, pr * 2.6, 0, Math.PI * 2);
      ctx.fill();

      const body = ctx.createRadialGradient(cx - pr * 0.35, cy - pr * 0.55, pr * 0.1, cx, cy, pr);
      body.addColorStop(0, "#1b1416");
      body.addColorStop(0.55, "#0a0808");
      body.addColorStop(1, "#050505");
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(cx, cy, pr, 0, Math.PI * 2);
      ctx.fill();

      // Crimson rim light along the upper limb
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, pr, Math.PI * 1.02, Math.PI * 1.98);
      const rim = ctx.createLinearGradient(cx - pr, cy, cx + pr, cy);
      rim.addColorStop(0, "rgba(255,48,59,0)");
      rim.addColorStop(0.5, `rgba(255,91,100,${0.75 + breathe * 0.25})`);
      rim.addColorStop(1, "rgba(255,48,59,0)");
      ctx.strokeStyle = rim;
      ctx.lineWidth = 1.6;
      ctx.shadowColor = "rgba(255,48,59,0.9)";
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.restore();

      // Edges
      const sel = L.selectedId;
      for (const e of edges) {
        const a = pos.get(e.from);
        const b = pos.get(e.to);
        if (!a || !b) continue;
        const inFocus = !focusSet || (focusSet.has(e.from) && focusSet.has(e.to));
        const dimmed = L.dimIds && (L.dimIds.has(e.from) || L.dimIds.has(e.to));
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const qx = mx + (cx - mx) * 0.22;
        const qy = my + (cy - my) * 0.22;
        let alpha = e.amplifies ? 0.5 : 0.2;
        if (!inFocus) alpha *= 0.18;
        if (dimmed) alpha *= 0.2;
        if (focusSet && inFocus) alpha = Math.min(1, alpha * 1.7);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(qx, qy, b.x, b.y);
        ctx.strokeStyle = e.amplifies ? `rgba(255,48,59,${alpha})` : `rgba(243,241,238,${alpha})`;
        ctx.lineWidth = e.amplifies ? 1.25 : 1;
        if (e.certainty === "plausible") ctx.setLineDash([5, 5]);
        if (e.certainty === "uncertain") ctx.setLineDash([1.5, 5]);
        ctx.stroke();
        ctx.restore();

        // Signal transit: ambient comets on amplifying paths; bursts from the selection.
        const comets: number[] = [];
        if (!reduced && e.amplifies && inFocus && !dimmed) {
          comets.push((tSec / 4.2 + e.phase) % 1);
        }
        let burst = -1;
        if (sel && (e.from === sel || e.to === sel)) {
          const bt = (now - L.burstAt) / 1100;
          if (bt >= 0 && bt <= 1) burst = e.from === sel ? bt : 1 - bt;
          if (reduced) burst = -1;
        }
        const pts = [...comets.map((c) => ({ t: c, big: false })), ...(burst >= 0 ? [{ t: burst, big: true }] : [])];
        for (const p of pts) {
          const t = p.t;
          const x = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * qx + t * t * b.x;
          const y = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * qy + t * t * b.y;
          const rad = p.big ? 10 : 6;
          const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
          const col = e.amplifies ? "255,90,99" : "243,241,238";
          g.addColorStop(0, `rgba(${col},${p.big ? 0.95 : 0.8})`);
          g.addColorStop(1, `rgba(${col},0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Place DOM nodes
      for (const p of placed) {
        const el = nodeRefs.current.get(p.node.id);
        const q = pos.get(p.node.id);
        if (!el || !q) continue;
        const scale = p.ring === 0 ? 1 : 0.84 + q.depth * 0.22;
        const back = p.ring === 0 ? 1 : 0.55 + q.depth * 0.45;
        const inFocus = !focusSet || focusSet.has(p.node.id);
        const dimmed = L.dimIds?.has(p.node.id);
        el.style.transform = `translate3d(${q.x}px, ${q.y}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
        el.style.opacity = String((dimmed ? 0.22 : inFocus ? 1 : 0.32) * back);
        el.style.zIndex = String(p.ring === 0 ? 5 : Math.round(10 + q.depth * 10));
      }
    },
    [size, variant, stars, placed, edges, reduced, showSources, zoom]
  );

  // Animation loop
  useEffect(() => {
    if (!size.w) return;
    let raf = 0;
    let last = performance.now();
    const hoverPause = variant === "explore";
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // Ease drift to a stop while the user is focused on something in explore mode.
      const L = live.current;
      const target = hoverPause && (L.selectedId || L.hoverId) ? 0.12 : 1;
      L.speedMul += (target - L.speedMul) * Math.min(1, dt * 3);
      L.t += dt * L.speedMul;
      draw(now, L.t);
      raf = requestAnimationFrame(loop);
    };
    if (reduced || !visible) {
      draw(performance.now(), 0);
      return;
    }
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [draw, reduced, visible, size.w, variant]);

  // Static redraw for reduced motion when focus changes.
  useEffect(() => {
    if (reduced) draw(performance.now(), 0);
  }, [reduced, draw, focus, dimIds]);

  const label =
    ariaLabel ??
    `Identity orbit: ${map.coverageSummary.verifiedAnchorsCount} identifiers, ${map.coverageSummary.declaredAccountsCount} services, ${map.coverageSummary.exposuresCount} findings.`;

  return (
    <div
      ref={wrapRef}
      className={`orbit orbit-${variant} ${focus ? "has-focus" : ""} ${className}`}
      role="group"
      aria-label={label}
      onClick={(e) => {
        if (e.target === e.currentTarget || e.target === canvasRef.current) onSelect?.(null);
      }}
    >
      <canvas ref={canvasRef} className="orbit-canvas" aria-hidden="true" />
      {placed.map((p) => {
        const n = p.node;
        const sel = selectedId === n.id;
        const isFlare = n.kind === "exposure" || n.kind === "hypothesis";
        const hot = isFlare && (n.severity === "High" || n.severity === "Critical");
        return (
          <button
            key={n.id}
            ref={(el) => {
              if (el) nodeRefs.current.set(n.id, el);
              else nodeRefs.current.delete(n.id);
            }}
            type="button"
            className={`orbit-node k-${n.kind} ${sel ? "is-selected" : ""} ${hot ? "is-hot" : ""} ${n.isSpof ? "is-hub" : ""} ${focus?.has(n.id) ? "is-focus" : ""} ${n.certainty !== "confirmed" ? `c-${n.certainty}` : ""}`}
            aria-pressed={onSelect ? sel : undefined}
            aria-label={`${nodeKindWord(n)}: ${n.kind === "self" ? "you" : n.label}`}
            tabIndex={onSelect ? 0 : -1}
            onClick={(e) => {
              e.stopPropagation();
              onSelect?.(sel ? null : n.id);
            }}
            onMouseEnter={() => setHoverId(n.id)}
            onMouseLeave={() => setHoverId((h) => (h === n.id ? null : h))}
            onFocus={() => setHoverId(n.id)}
            onBlur={() => setHoverId((h) => (h === n.id ? null : h))}
          >
            {n.kind !== "self" && (
              <span className="orbit-dot">
                <Icon name={nodeIcon(n)} />
              </span>
            )}
            {n.kind === "self" && <span className="orbit-self">You</span>}
            {n.kind !== "self" && <span className="orbit-label">{nodeShortLabel(n)}</span>}
          </button>
        );
      })}
    </div>
  );
}
