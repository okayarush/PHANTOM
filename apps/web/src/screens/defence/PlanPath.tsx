import { useState } from "react";
import { Link } from "react-router-dom";

const MORE_VISIBLE = 4;
import { AnimatePresence, motion } from "framer-motion";
import { useClaimDefence } from "@/api/hooks";
import type { VerificationLevel } from "@/api/types";
import { useCopilot } from "@/components/copilot-context";
import { InspectorSection, useInspector } from "@/components/Inspector";
import { Button, Icon, StatePanel, TechDetails } from "@/components/ui";
import { host } from "@/lib/format";
import { countWord, plain } from "@/lib/intel";
import { describeEffort, describeVerification } from "@/lib/plain-language";
import { STAGE_COPY, type PlanEntry, type Stage, outcomeSentence, outcomeWords, verificationTone } from "./model";

export type BreaksMap = Map<string, Array<{ id: string; title: string; rank: number }>>;

export function PlanPath({
  entries,
  previewKey,
  onPreview,
  breaks
}: {
  entries: PlanEntry[];
  previewKey: string | null;
  onPreview: (key: string | null) => void;
  /** control key → investigation connections this step weakens */
  breaks?: BreaksMap;
}) {
  const stages = (["immediate", "structural", "hygiene", "more"] as Stage[])
    .map((s) => ({ stage: s, items: entries.filter((e) => e.stage === s) }))
    .filter((g) => g.items.length > 0);

  const [showAll, setShowAll] = useState(false);

  return (
    <div className="df-path">
      {stages.map((g) => {
        const collapsible = g.stage === "more" && g.items.length > MORE_VISIBLE + 1;
        const items = collapsible && !showAll ? g.items.slice(0, MORE_VISIBLE) : g.items;
        return (
        <section key={g.stage} className={`df-leg leg-${g.stage}`} aria-labelledby={`df-leg-${g.stage}`}>
          <header className="df-leg-head">
            <span className="df-leg-node" aria-hidden="true" />
            <div>
              <h3 id={`df-leg-${g.stage}`} className="title">
                {STAGE_COPY[g.stage].title}
              </h3>
              <p className="small">{STAGE_COPY[g.stage].body}</p>
            </div>
          </header>
          <ol className="df-steps">
            {items.map((e, i) => (
              <PlanStep
                key={e.key}
                entry={e}
                index={i}
                previewing={previewKey === e.key}
                onPreview={() => onPreview(previewKey === e.key ? null : e.key)}
                breaks={dedupe(e.controlKeys.flatMap((k) => breaks?.get(k) ?? []))}
              />
            ))}
          </ol>
          {collapsible && (
            <div className="df-more">
              <Button size="sm" variant="ghost" icon={showAll ? "minus" : "plus"} onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                {showAll ? "Show fewer" : `Show ${g.items.length - MORE_VISIBLE} more recommended steps`}
              </Button>
            </div>
          )}
        </section>
        );
      })}
    </div>
  );
}

function dedupe<T extends { id: string }>(a: T[]): T[] {
  return [...new Map(a.map((x) => [x.id, x])).values()];
}

function PlanStep({
  entry,
  index,
  previewing,
  onPreview,
  breaks = []
}: {
  entry: PlanEntry;
  index: number;
  previewing: boolean;
  onPreview: () => void;
  breaks?: Array<{ id: string; title: string; rank: number }>;
}) {
  const [recording, setRecording] = useState(false);
  const [proof, setProof] = useState("");
  const claim = useClaimDefence();
  const copilot = useCopilot();
  const inspector = useInspector();
  const level = (entry.status?.verificationLevel ?? "V0") as VerificationLevel;
  const ver = describeVerification(level);
  const tone = verificationTone(level);
  const done = level !== "V0";
  const words = outcomeWords(entry.outcome);
  const affected = entry.outcome?.accountDeltas.length ?? entry.rec?.affectedAccountClasses.length ?? 0;

  const record = async (withProof: boolean) => {
    try {
      await claim.mutateAsync({
        actionTemplateId: entry.primaryKey,
        proofSummary: withProof && proof.trim() ? proof.trim() : undefined
      });
      setRecording(false);
      setProof("");
    } catch {
      /* surfaced below */
    }
  };

  const openDetails = () =>
    inspector.open({
      eyebrow: "Protection step",
      title: entry.title,
      children: (
        <>
          <InspectorSection title="Why it's in your plan">
            {entry.why.length ? (
              <ul className="df-why-list">
                {entry.why.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            ) : null}
            {entry.rec?.whyNow && <p>{plain(entry.rec.whyNow)}</p>}
          </InspectorSection>
          <InspectorSection title="What PHANTOM models">
            <p>{outcomeSentence(entry.outcome)}</p>
            <p className="small">Modelled outcome, not a verified change. PHANTOM never changes your accounts for you.</p>
          </InspectorSection>
          {entry.officialSourceRefs.length > 0 && (
            <InspectorSection title="Official guidance">
              <ul className="df-sources">
                {entry.officialSourceRefs.map((u) => (
                  <li key={u}>
                    <a href={u} target="_blank" rel="noreferrer">
                      {host(u)}
                      <Icon name="external" />
                    </a>
                  </li>
                ))}
              </ul>
            </InspectorSection>
          )}
          <InspectorSection title="Your record">
            <p>
              {ver.label}. {ver.detail}.
            </p>
          </InspectorSection>
          <TechDetails
            rows={[
              ["Control keys", entry.controlKeys.join(", ")],
              ["Rank", entry.rank ? String(entry.rank) : "—"],
              ["Ranking basis", entry.whyRaw ?? "—"],
              ["Weakest before → after", entry.outcome ? `${entry.outcome.beforeWeakestResilience} → ${entry.outcome.afterWeakestResilience}` : "—"],
              ["Reach before → after", entry.outcome ? `${entry.outcome.maxBlastRadiusBefore} → ${entry.outcome.maxBlastRadiusAfter}` : "—"],
              ["Recovery routes touched", entry.rec ? String(entry.rec.affectedRouteCount) : "—"],
              ["Barrier now / predicted", entry.rec ? `${entry.rec.currentBarrier} / ${entry.rec.predictedBarrier}` : "—"],
              ["Verification", `${level} recorded · ${entry.outcome?.verificationLevelAvailable ?? entry.rec?.verificationLevelAvailable ?? "—"} available`],
              ["Outcome basis", entry.outcome?.outcomeBasis ?? "RECOMMENDATION"]
            ]}
          />
        </>
      )
    });

  return (
    <motion.li
      className={`df-step ${previewing ? "is-previewing" : ""} ${done ? "is-done" : ""}`}
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ delay: Math.min(index, 4) * 0.06, duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
    >
      <span className="df-step-node" aria-hidden="true">
        {done ? <Icon name="check" /> : null}
      </span>
      <div className="df-step-body">
        <div className="df-step-top">
          <h4 className="title-s">{entry.title}</h4>
          <span className={`df-status tone-${tone}`}>{ver.label}</span>
        </div>

        <p className="body">{outcomeSentence(entry.outcome)}</p>

        {breaks.length > 0 && (
          <ul className="df-breaks" aria-label="Connections this step weakens">
            {breaks.map((b) => (
              <li key={b.id}>
                <Link to={`/app/correlation#case-${b.id}`}>
                  <span className="df-breaks-rank">{b.rank}</span>
                  <span>
                    Weakens: <strong>{b.title}</strong>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {entry.why.length > 0 && (
          <ul className="df-why" aria-label="Why it's ranked here">
            {entry.why.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}

        <p className="df-step-meta small">
          <span>
            <Icon name="clock" />
            {describeEffort(entry.effortBand)}
          </span>
          {affected > 0 && (
            <span>
              <Icon name="layers" />
              {entry.outcome ? `Modelled across ${countWord(affected)} accounts` : `${countWord(affected)} kinds of account`}
            </span>
          )}
          {words.raised.length > 0 && (
            <span className="dawn">
              <Icon name="shield" />
              {countWord(words.raised.length)} stronger in the model
            </span>
          )}
        </p>

        <div className="df-step-actions">
          {entry.outcome && (
            <Button size="sm" variant={previewing ? "light" : "ghost"} icon="eye" onClick={onPreview} aria-pressed={previewing}>
              {previewing ? "Previewing" : "Preview the change"}
            </Button>
          )}
          {!recording && (
            <Button size="sm" variant="ghost" icon="check" onClick={() => setRecording(true)}>
              {done ? "Update my record" : "I've done this"}
            </Button>
          )}
          <Button
            size="sm"
            variant="quiet"
            icon="sparkle"
            onClick={() => copilot.openWithContext({ kind: "recommendation", id: entry.primaryKey, label: entry.title })}
          >
            Ask PHANTOM AI
          </Button>
          <Button size="sm" variant="quiet" onClick={openDetails}>
            Details & sources
          </Button>
        </div>

        <AnimatePresence initial={false}>
          {recording && (
            <motion.form
              className="df-record"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={(ev) => {
                ev.preventDefault();
                void record(true);
              }}
            >
              <label className="field">
                <span>What did you change? (optional)</span>
                <textarea
                  value={proof}
                  maxLength={400}
                  onChange={(ev) => setProof(ev.target.value)}
                  placeholder="e.g. Switched email recovery to an authenticator app"
                />
              </label>
              <p className="small">
                Never enter passwords, one-time codes, recovery codes, Aadhaar or PAN numbers. Without a note, this is recorded as
                self-reported. A note is recorded as supporting proof; neither counts as independently verified.
              </p>
              <div className="df-record-actions">
                <Button size="sm" variant="primary" type="submit" disabled={claim.isPending}>
                  {claim.isPending ? "Recording…" : proof.trim() ? "Record with my note" : "Record as done"}
                </Button>
                <Button size="sm" variant="quiet" onClick={() => setRecording(false)}>
                  Cancel
                </Button>
              </div>
              {claim.isError && (
                <StatePanel
                  kind="error"
                  title="That wasn't recorded"
                  body="PHANTOM couldn't save this step. Your accounts weren't changed; try again."
                  error={claim.error}
                />
              )}
            </motion.form>
          )}
        </AnimatePresence>
      </div>
    </motion.li>
  );
}
