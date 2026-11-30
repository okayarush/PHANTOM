import { useRef, type ReactNode } from "react";
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from "framer-motion";
import { clamp } from "@/lib/format";

/** Reduced-motion aware boolean. */
export function useReduced(): boolean {
  return !!useReducedMotion();
}

/**
 * A chapter "track": a tall scroll region with a sticky 100vh stage.
 * `progress` is scrubbed 0→1 by native scroll (no hijacking, fully reversible).
 * Under prefers-reduced-motion the track collapses and `progress` is pinned to 1 (fully composed end state).
 */
export function Chapter({
  id,
  tall = 320,
  className = "",
  label,
  children
}: {
  id: string;
  tall?: number;
  className?: string;
  label: string;
  children: (p: MotionValue<number>) => ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const reduced = useReduced();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const pinned = useTransform(scrollYProgress, () => 1);
  const progress = reduced ? pinned : scrollYProgress;
  return (
    <section
      id={id}
      ref={ref}
      aria-label={label}
      className={`track ${reduced ? "static" : ""} ${className}`}
      style={{ ["--tall" as string]: `${tall}vh` }}
      data-chapter={id}
    >
      <div className="stage">{children(progress)}</div>
    </section>
  );
}

/** Map progress to a window [a,b] → [0,1], clamped, with optional ease. */
export function useWindow(
  p: MotionValue<number>,
  a: number,
  b: number,
  ease: (t: number) => number = easeOutCubic
): MotionValue<number> {
  return useTransform(p, (v) => ease(clamp((v - a) / (b - a), 0, 1)));
}

export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const linear = (t: number) => t;

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Mask-reveal line: slides up out of a clipping box with a blur-to-sharp transition. */
export function RevealLine({
  children,
  delay = 0,
  className = ""
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const reduced = useReduced();
  return (
    <span className={`reveal-mask ${className}`}>
      <motion.span
        className="reveal-inner"
        initial={reduced ? false : { y: "108%", opacity: 0, filter: "blur(10px)" }}
        animate={{ y: "0%", opacity: 1, filter: "blur(0px)" }}
        transition={{ duration: 1.25, delay, ease: [0.16, 1, 0.3, 1] }}
      >
        {children}
      </motion.span>
    </span>
  );
}
