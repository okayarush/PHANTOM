import { useEffect, useRef, useState, type RefObject } from "react";
import { useReduced } from "@/lib/scroll";

/**
 * Gate for any continuous/ambient animation loop (SMIL, CSS keyframe via class,
 * or rAF-driven motion). Returns true only when:
 *  - prefers-reduced-motion is off
 *  - the element is intersecting the viewport
 *  - the document tab is visible
 * Every "breathing" / orbiting / particle-flow effect in the app should be
 * gated by this so nothing animates off-screen, in a hidden tab, or against
 * the user's stated motion preference.
 */
export function useAmbient<T extends HTMLElement>(ref: RefObject<T | null>): boolean {
  const reduced = useReduced();
  const [inView, setInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => setInView(entries[0]?.isIntersecting ?? true), {
      threshold: 0.01
    });
    io.observe(node);
    return () => io.disconnect();
  }, [ref]);

  useEffect(() => {
    const onVis = () => setTabVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  return !reduced && inView && tabVisible;
}

/** Shared ease curves, matching the token values in tokens.css. */
export const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];
export const EASE_IN_OUT: [number, number, number, number] = [0.65, 0, 0.35, 1];

/** A rise-and-settle entrance: used for cards, list rows, dossier sections. */
export const riseIn = {
  hidden: { opacity: 0, y: 14, filter: "blur(6px)" },
  show: { opacity: 1, y: 0, filter: "blur(0px)" }
};

/** Container variant for staggered children entrances. */
export function stagger(gap = 0.06, delayChildren = 0) {
  return {
    hidden: {},
    show: {
      transition: { staggerChildren: gap, delayChildren }
    }
  };
}

/** A bare fade, used when reduced motion collapses a richer transition. */
export const fadeOnly = {
  hidden: { opacity: 0 },
  show: { opacity: 1 }
};

/** Returns entrance variants, collapsed to a plain fade under reduced motion. */
export function useEntrance() {
  const reduced = useReduced();
  return reduced ? fadeOnly : riseIn;
}

/** Simple hook for a value that is true for `ms` after being triggered. */
export function usePulse(ms = 900) {
  const [active, setActive] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fire = () => {
    setActive(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setActive(false), ms);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return [active, fire] as const;
}
