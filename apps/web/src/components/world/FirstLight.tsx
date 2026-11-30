import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { Button, StatePanel } from "@/components/ui";
import { useReduced } from "@/lib/scroll";

/**
 * Empty / first-run state: a lone figure on the planet's night side, before first light.
 * Used whenever a destination has nothing to show yet, so "empty" still feels like the world.
 */
export function FirstLight({
  title,
  body,
  primary,
  secondary,
  error,
  children
}: {
  title: string;
  body: string;
  primary?: { label: string; onClick?: () => void; to?: string; disabled?: boolean };
  secondary?: { label: string; onClick?: () => void; to?: string };
  error?: unknown;
  children?: ReactNode;
}) {
  const reduced = useReduced();
  return (
    <section className="first-light">
      <motion.div
        className="first-light-art"
        aria-hidden="true"
        initial={reduced ? false : { opacity: 0, scale: 1.06 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 1.8, ease: [0.16, 1, 0.3, 1] }}
      >
        <img src="/illustrations/hero-horizon.jpg" alt="" />
      </motion.div>
      <motion.div
        className="first-light-copy"
        initial={reduced ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.9, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
      >
        <h1 className="display-m">{title}</h1>
        <p className="lede">{body}</p>
        <div className="ov-actions">
          {primary && (
            <Button variant="primary" arrow onClick={primary.onClick} to={primary.to} disabled={primary.disabled}>
              {primary.label}
            </Button>
          )}
          {secondary && (
            <Button variant="ghost" onClick={secondary.onClick} to={secondary.to}>
              {secondary.label}
            </Button>
          )}
        </div>
        {error ? <StatePanel kind="error" title="That didn't work" body="PHANTOM couldn't complete this. Check that your identifiers are verified, then try again." error={error} /> : null}
        {children}
      </motion.div>
    </section>
  );
}
