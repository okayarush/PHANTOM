import { useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { CounterfactualResult } from "@/api/types";
import { Button, Icon, ModelledBadge } from "@/components/ui";
import { SignalPaths, type SignalLink } from "@/components/world/SignalPaths";
import { anchorInfo, serviceInfo } from "@/lib/intel";
import { describeResilience } from "@/lib/plain-language";
import { type AccountState, lastWallWords, outcomeWords, previewMap } from "./model";

const LEVEL_WORDS = ["Critical gap", "Single barrier", "Partial protection", "Layered protection", "Strong protection"];

/**
 * Five concentric shells: one per protection step (R0..R4). Lit shells are what the model
 * says protects the account today. In a preview, gained shells appear as dawn-coloured ghosts
 * and shells the model removes appear as dashed crimson.
 */
export function Rings({
  level,
  nominal,
  after,
  size = 52
}: {
  level: number;
  nominal?: number;
  after?: number;
  size?: number;
}) {
  const radii = [5, 9.5, 14, 18.5, 23];
  const weak = level <= 1;
  return (
    <svg className="df-rings" viewBox="0 0 52 52" width={size} height={size} aria-hidden="true">
      {radii.map((r, i) => {
        const on = i <= level;
        const paper = nominal !== undefined && i > level && i <= nominal;
        const gained = after !== undefined && i > level && i <= after;
        const lost = after !== undefined && on && i > after;
        let cls = "ring";
        if (lost) cls += " is-lost";
        else if (on) cls += weak ? " is-on is-weak" : " is-on";
        else if (gained) cls += " is-gained";
        else if (paper) cls += " is-paper";
        return <circle key={r} cx="26" cy="26" r={r} className={cls} style={{ transitionDelay: `${i * 60}ms` }} />;
      })}
      <circle cx="26" cy="26" r="2" className={`ring-core ${weak ? "is-weak" : ""}`} />
    </svg>
  );
}

export function DefenceRings({
  accounts,
  rootLabel,
  rootKind = "phone",
  rootReach,
  rootIsSpof,
  bridges,
  preview,
  previewTitle,
  onClearPreview,
  focusId,
  onFocus
}: {
  accounts: AccountState[];
  rootLabel?: string;
  rootKind?: string;
  rootReach?: number;
  rootIsSpof?: boolean;
  bridges: string[];
  preview?: CounterfactualResult;
  previewTitle?: string;
  onClearPreview: () => void;
  focusId: string | null;
  onFocus: (id: string | null) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const deltas = previewMap(preview);
  const words = outcomeWords(preview);
  const links: SignalLink[] = rootLabel
    ? accounts.map((a) => {
        const d = deltas.get(a.id);
        return {
          from: "df-root",
          to: `df-${a.id}`,
          hot: !!a.sharedRootLabel || a.level <= 1 || (!!d && d.after < d.before),
          active: focusId === a.id || (!!d && d.after !== d.before),
          muted: (!!focusId && focusId !== a.id) || (!!preview && !!d && d.after === d.before && focusId !== a.id)
        };
      })
    : [];

  return (
    <section className="df-stage" aria-labelledby="df-stage-title">
      <header className="df-stage-head">
        <h2 id="df-stage-title" className="title">
          Your protection, account by account
        </h2>
        <p className="small">
          Each shell is one step of protection in PHANTOM's model, assuming a password or code has leaked. Five lit shells is the
          strongest.
        </p>
      </header>

      <AnimatePresence initial={false}>
        {preview && (
          <motion.div
            className="df-preview-bar"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            role="status"
          >
            <div className="df-preview-inner">
              <div className="df-preview-copy">
                <span className="small">Previewing</span>
                <strong>{previewTitle ?? preview.title}</strong>
                <ModelledBadge>Modelled outcome, not a verified change</ModelledBadge>
              </div>
              <Button size="sm" variant="quiet" icon="x" onClick={onClearPreview}>
                Clear preview
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="df-chain" ref={ref}>
        {rootLabel && <SignalPaths containerRef={ref} links={links} revealKey={preview?.simulationId ?? "base"} />}
        {rootLabel && (
          <div className={`df-root ${rootIsSpof ? "is-spof" : ""}`} data-sp="df-root">
            <span className="df-root-icon">
              <Icon name={anchorInfo(rootKind).icon} />
            </span>
            <div>
              <p className="value">{rootLabel}</p>
              <p className="small">
                {rootIsSpof
                  ? `Sign-in or recovery for ${rootReach ?? accounts.length} accounts runs through this ${anchorInfo(rootKind).noun}. If it's taken over, they all lose a layer at once.`
                  : `Reaches ${rootReach ?? accounts.length} of your accounts.`}
              </p>
            </div>
          </div>
        )}

        <ul className="df-accounts" role="list">
          {accounts.map((a) => {
            const d = deltas.get(a.id);
            const after = d && d.after !== a.level ? d.after : undefined;
            const changed = after !== undefined;
            return (
              <li key={a.id}>
                <div
                  className={`df-acct ${focusId === a.id ? "is-focus" : ""} ${changed ? (after! > a.level ? "is-up" : "is-down") : ""}`}
                  data-sp={`df-${a.id}`}
                  tabIndex={0}
                  aria-label={`${a.label}: ${LEVEL_WORDS[a.level] ?? "not modelled"}${changed ? `, modelled to ${LEVEL_WORDS[after!] ?? "unknown"}` : ""}`}
                  onMouseEnter={() => onFocus(a.id)}
                  onMouseLeave={() => onFocus(null)}
                  onFocus={() => onFocus(a.id)}
                  onBlur={() => onFocus(null)}
                >
                  <Rings level={a.level} nominal={a.nominalLevel} after={after} />
                  <div className="df-acct-copy">
                    <p className="df-acct-name">
                      <Icon name={serviceInfo(a.providerClass).icon} />
                      {a.label}
                    </p>
                    <p className={`df-acct-level ${a.level <= 1 ? "is-weak" : ""}`}>
                      {describeResilience(a.resilience).label}
                      {changed && (
                        <span className={after! > a.level ? "up" : "down"}>
                          <Icon name="arrow" />
                          {LEVEL_WORDS[after!] ?? "Not modelled"}
                        </span>
                      )}
                    </p>
                    <p className="df-acct-wall">
                      {a.sharedRootLabel
                        ? `On paper it's ${describeResilience(a.nominal).label.toLowerCase()}, but its barriers all trace back to ${a.sharedRootLabel}, so one of them doesn't really count.`
                        : lastWallWords(a.lastWall)}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {preview && (
        <div className="df-preview-notes">
          {words.lowered.length > 0 && (
            <p className="small df-lowered">
              <Icon name="info" />
              The model places {words.lowered.map((d) => d.accountLabel.replace(/^Demo\s+/i, "")).join(", ")} lower after this step on
              its own. PHANTOM shows that as returned rather than hiding it; ask PHANTOM AI why, and pair the step with the ones that
              follow it.
            </p>
          )}
          {words.neutral && words.lowered.length === 0 && (
            <p className="small">No account changes protection level in this model. The value is in what it removes, described in the plan.</p>
          )}
        </div>
      )}

      {bridges.length > 0 && (
        <p className="small df-bridges">
          <Icon name="link" />
          {bridges.join(" ")}
        </p>
      )}

      <p className="df-legend small" aria-hidden="true">
        <span>
          <i className="lg on" /> protecting now
        </span>
        <span>
          <i className="lg weak" /> thin protection
        </span>
        <span>
          <i className="lg paper" /> on paper only
        </span>
        <span>
          <i className="lg gained" /> modelled gain
        </span>
      </p>
    </section>
  );
}
