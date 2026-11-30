import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useAnalyzeArtifact, useAssumptions, useEffectiveness, useSimulate, useUpdateAssumptions } from "@/api/hooks";
import type { CounterfactualResult, VerificationLevel } from "@/api/types";
import { Button, Icon, ModelledBadge, Segmented, StatePanel, Switch } from "@/components/ui";
import { host, relTime } from "@/lib/format";
import { humanWords } from "@/lib/intel";
import { describeResilience, describeVerification } from "@/lib/plain-language";
import { assumptionLabel, outcomeSentence } from "./model";

/* ---------------- Combine steps (counterfactual simulator) ---------------- */
export function CombineSteps({
  controls,
  precomputed,
  previewId,
  onPreview
}: {
  controls: Array<[string, string]>;
  precomputed: CounterfactualResult[];
  previewId: string | null;
  onPreview: (c: CounterfactualResult | null) => void;
}) {
  const simulate = useSimulate();
  const [keys, setKeys] = useState<string[]>([]);
  const results = simulate.data?.simulations ?? precomputed;
  const fromServer = !!simulate.data;

  const toggle = (k: string) =>
    setKeys((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : prev.length >= 4 ? prev : [...prev, k]));

  return (
    <section className="band df-combine" aria-labelledby="df-combine-title">
      <div className="band-head-row">
        <div className="band-head">
          <h2 id="df-combine-title" className="display-s">
            Model a combination
          </h2>
          <p className="body">
            Steps can work better together. Pick up to four and PHANTOM will model the result on the rings above. Nothing is changed
            on your accounts.
          </p>
        </div>
        <ModelledBadge>Modelled outcome, not a verified change</ModelledBadge>
      </div>

      <div className="df-combine-grid">
        <fieldset className="df-pick">
          <legend className="sr-only">Steps to combine</legend>
          {controls.map(([k, title]) => {
            const on = keys.includes(k);
            const full = !on && keys.length >= 4;
            return (
              <label key={k} className={`df-pick-row ${on ? "is-on" : ""} ${full ? "is-full" : ""}`}>
                <input type="checkbox" checked={on} disabled={full} onChange={() => toggle(k)} />
                <span className="df-pick-box" aria-hidden="true">
                  {on && <Icon name="check" />}
                </span>
                <span>{title}</span>
              </label>
            );
          })}
          <div className="df-pick-actions">
            <Button variant="primary" size="sm" disabled={!keys.length || simulate.isPending} onClick={() => simulate.mutate(keys)}>
              {simulate.isPending ? "Modelling…" : `Model ${keys.length > 1 ? "these steps" : "this step"}`}
            </Button>
            <span className="small">{keys.length}/4 selected</span>
          </div>
          {simulate.isError && (
            <StatePanel kind="error" title="The model didn't run" body="PHANTOM couldn't model that combination. Try again." error={simulate.error} />
          )}
        </fieldset>

        <div className="df-results" aria-live="polite">
          <p className="small">{fromServer ? "Your combination" : "Combinations PHANTOM already modelled"}</p>
          {results.length === 0 ? (
            <p className="body">Nothing modelled yet. Choose steps on the left.</p>
          ) : (
            <ul className="df-result-list">
              {results.slice(0, 6).map((c, i) => {
                const active = previewId === c.simulationId;
                return (
                  <motion.li
                    key={c.simulationId}
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.05, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <button
                      type="button"
                      className={`df-result ${active ? "is-active" : ""}`}
                      aria-pressed={active}
                      onClick={() => onPreview(active ? null : c)}
                    >
                      <span className="df-result-title">{c.isBundle ? `Together: ${c.title}` : c.title}</span>
                      <span className="small">
                        Weakest account: {describeResilience(c.beforeWeakestResilience).label.toLowerCase()} →{" "}
                        {describeResilience(c.afterWeakestResilience).label.toLowerCase()}
                      </span>
                      <span className="small">{outcomeSentence(c)}</span>
                      <span className="df-result-cta">
                        <Icon name="eye" />
                        {active ? "Showing on the rings" : "Show on the rings"}
                      </span>
                    </button>
                  </motion.li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

/* ---------------- Assumptions ---------------- */
export function Assumptions() {
  const q = useAssumptions();
  const update = useUpdateAssumptions();
  const profile = q.data?.profile ?? {};
  const keys = Object.keys(profile);
  if (q.isLoading) return null;
  if (q.error)
    return <StatePanel kind="error" title="Assumptions didn't load" body="PHANTOM couldn't load the scenario it tests against." error={q.error} />;
  if (!keys.length) return null;
  return (
    <section className="band df-assume" aria-labelledby="df-assume-title">
      <div className="band-head">
        <h2 id="df-assume-title" className="display-s">
          What PHANTOM assumes a stranger already knows
        </h2>
        <p className="body">
          To test your protection, PHANTOM imagines someone who already knows these things about you. Switching one off changes the
          scenario it models; it doesn't make you safer. PHANTOM never stores the actual values.
        </p>
      </div>
      <ul className="df-assume-list" role="list">
        {keys.map((k) => (
          <li key={k}>
            <span>{assumptionLabel(k)}</span>
            <Switch
              checked={!!profile[k]}
              label={`Assume a stranger knows: ${assumptionLabel(k)}`}
              disabled={update.isPending}
              onChange={(v) => update.mutate({ [k]: v })}
            />
          </li>
        ))}
      </ul>
      {update.isError && <p className="small signal-text">That change wasn't saved. Try again.</p>}
      <p className="small">Changes apply to your next assessment.</p>
    </section>
  );
}

/* ---------------- Check a message ---------------- */
export function CheckMessage() {
  const analyze = useAnalyzeArtifact();
  const [kind, setKind] = useState<"url" | "message">("message");
  const [value, setValue] = useState("");
  const data = analyze.data as
    | {
        indicators?: Array<string | { label?: string; summary?: string }>;
        matchedScenarioKeys?: string[];
        recommendedControlKeys?: string[];
        officialGuidance?: Array<{ channel: string; officialUrl?: string; guidance: string }>;
        disclaimer?: string;
        verdict?: string;
        riskLevel?: string;
        summary?: string;
      }
    | undefined;

  return (
    <div className="df-tool">
      <h3 className="title">Check a suspicious message or link</h3>
      <p className="small">
        Paste an SMS, WhatsApp message or link. PHANTOM looks for known scam signals, then forgets it: the text is never stored.
      </p>
      <Segmented
        value={kind}
        onChange={setKind}
        label="What are you checking?"
        options={[
          { value: "message", label: "Message" },
          { value: "url", label: "Link" }
        ]}
      />
      <form
        className="df-tool-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) analyze.mutate({ kind, value: value.trim() });
        }}
      >
        <label className="field">
          <span className="sr-only">{kind === "url" ? "Link to check" : "Message to check"}</span>
          {kind === "url" ? (
            <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://…" inputMode="url" />
          ) : (
            <textarea value={value} onChange={(e) => setValue(e.target.value)} placeholder="Paste the message text…" />
          )}
        </label>
        <Button size="sm" variant="ghost" type="submit" disabled={!value.trim() || analyze.isPending}>
          {analyze.isPending ? "Checking…" : "Check it"}
        </Button>
      </form>
      {analyze.isError && <StatePanel kind="error" title="Check didn't run" body="Try again in a moment." error={analyze.error} />}
      {data && (
        <motion.div className="df-check-result" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <p className="title-s">
            {data.verdict ?? data.riskLevel ?? (data.indicators?.length ? "Scam signals found" : "No known scam signals matched")}
          </p>
          {data.summary && <p className="small">{data.summary}</p>}
          {!!data.indicators?.length && (
            <ul className="df-why">
              {data.indicators.map((x, i) => (
                <li key={i}>{typeof x === "string" ? humanWords(x) : (x.label ?? x.summary ?? "Signal")}</li>
              ))}
            </ul>
          )}
          {!!data.officialGuidance?.length && (
            <ul className="df-guidance">
              {data.officialGuidance.map((g) => (
                <li key={g.channel}>
                  <strong>{g.channel}</strong>
                  <span>{g.guidance}</span>
                  {g.officialUrl && (
                    <a href={g.officialUrl} target="_blank" rel="noreferrer">
                      {host(g.officialUrl)}
                      <Icon name="external" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
          {data.disclaimer && <p className="small">{data.disclaimer}</p>}
        </motion.div>
      )}
    </div>
  );
}

/* ---------------- Recorded history ---------------- */
export function RecordedSteps() {
  const eff = useEffectiveness();
  const rows = useMemo(() => eff.data ?? [], [eff.data]);
  return (
    <div className="df-tool">
      <h3 className="title">Steps you've recorded</h3>
      {eff.isLoading ? (
        <p className="small">Loading your record…</p>
      ) : eff.error ? (
        <StatePanel kind="error" title="History didn't load" body="Try again in a moment." error={eff.error} />
      ) : rows.length === 0 ? (
        <p className="small">
          Nothing recorded yet. When you mark a step done, it appears here and PHANTOM re-checks it after your next scan.
        </p>
      ) : (
        <ul className="df-history">
          {rows.slice(0, 8).map((o, i) => {
            const tpl = String(o["actionTemplateId"] ?? "action");
            const ver = String(o["verificationLevel"] ?? "V0") as VerificationLevel;
            const at = typeof o["lastEvaluatedAt"] === "string" ? (o["lastEvaluatedAt"] as string) : undefined;
            return (
              <li key={String(o["id"] ?? i)}>
                <span>{humanWords(tpl)}</span>
                <span className="small">
                  {describeVerification(ver).label}
                  {at ? ` · checked ${relTime(at)}` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
