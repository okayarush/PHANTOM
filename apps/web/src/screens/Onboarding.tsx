import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useAnchors, useConnectors, useConsent, useGenerateAssessment, useRunScan, useSaveConsent, useAccounts } from "@/api/hooks";
import { ApiError } from "@/api/client";
import { Button, Icon, StatePanel, type IconName } from "@/components/ui";
import { countWord } from "@/lib/intel";
import { useReduced } from "@/lib/scroll";
import { AccountManager, AnchorManager } from "./IdentityControls";

type Step = 0 | 1 | 2 | 3;
const STEPS: Array<{ title: string; short: string; icon: IconName }> = [
  { title: "Give PHANTOM permission", short: "Permission", icon: "lock" },
  { title: "Prove what's yours", short: "Your identifiers", icon: "key" },
  { title: "Tell PHANTOM what you rely on", short: "Your services", icon: "layers" },
  { title: "Run your first scan", short: "First scan", icon: "scan" }
];

export function OnboardingScreen() {
  const navigate = useNavigate();
  const reduced = useReduced();
  const consent = useConsent();
  const anchors = useAnchors();
  const accounts = useAccounts();
  const connectors = useConnectors();
  const saveConsent = useSaveConsent();
  const runScan = useRunScan();
  const genAssessment = useGenerateAssessment();
  const [step, setStep] = useState<Step>(0);
  const [err, setErr] = useState<unknown>(null);

  const verified = (anchors.data ?? []).filter((a) => a.status === "verified");
  const done: Record<Step, boolean> = {
    0: !!consent.data,
    1: verified.length > 0,
    2: (accounts.data?.length ?? 0) > 0,
    3: false
  };

  const acceptConsent = async () => {
    setErr(null);
    try {
      await saveConsent.mutateAsync({
        anchorIds: verified.map((a) => a.id),
        connectorIds: ["planted_demo", "synthetic_dossier"],
        allowSynthetic: true
      });
      setStep(1);
    } catch (e) {
      setErr(e);
    }
  };

  const firstScan = async () => {
    setErr(null);
    try {
      const anchorIds = verified.map((a) => a.id);
      const ids = (connectors.data ?? []).map((c) => c.id).filter((id) => id === "planted_demo" || id === "synthetic_dossier");
      const connectorIds = ids.length ? ids : ["planted_demo"];
      const c = await saveConsent.mutateAsync({ anchorIds, connectorIds, allowSynthetic: true });
      await runScan.mutateAsync({ anchorIds, connectorIds, mode: "synthetic", consentVersion: c.scopeVersion });
      await genAssessment.mutateAsync();
      navigate("/app");
    } catch (e) {
      setErr(e);
    }
  };

  const scanning = runScan.isPending || genAssessment.isPending || (saveConsent.isPending && step === 3);

  return (
    <div className="page onb">
      <header className="onb-head">
        <h1 className="display-m">Set up your workspace</h1>
        <p className="lede">Four calm steps. You can leave at any point and come back; nothing is scanned until you say so.</p>
      </header>

      <div className="onb-body">
        <nav className="onb-rail" aria-label="Setup steps">
          <ol>
            {STEPS.map((s, i) => {
              const state = i === step ? "is-current" : done[i as Step] ? "is-done" : "";
              return (
                <li key={s.title} className={state}>
                  <button type="button" onClick={() => setStep(i as Step)} aria-current={i === step ? "step" : undefined}>
                    <span className="onb-node" aria-hidden="true">
                      {done[i as Step] && i !== step ? <Icon name="check" /> : <span>{i + 1}</span>}
                    </span>
                    <span className="onb-rail-label">
                      <span>{s.short}</span>
                      <span className="small">{done[i as Step] ? "Done" : i === step ? "In progress" : "To do"}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <section className="onb-stage" aria-live="polite">
          {err ? (
            <StatePanel kind="error" title="That step didn't complete" body={err instanceof ApiError ? err.message : "Check your input and try again."} error={err} />
          ) : null}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={step}
              className="onb-step"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16, filter: "blur(6px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8, filter: "blur(4px)" }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="onb-step-head">
                <span className="onb-step-icon" aria-hidden="true">
                  <Icon name={STEPS[step]!.icon} />
                </span>
                <h2 className="display-s">{STEPS[step]!.title}</h2>
              </div>

              {step === 0 && (
                <>
                  <p className="body">
                    PHANTOM only checks permitted sources, and only for identifiers you own and approve. You can withdraw
                    permission or delete your whole workspace at any time from your profile.
                  </p>
                  <ul className="onb-promises" role="list">
                    <li>
                      <Icon name="check" />
                      Only identifiers you've verified as yours are ever scanned.
                    </li>
                    <li>
                      <Icon name="check" />
                      Every permission change is written to an audit record you can't lose.
                    </li>
                    <li>
                      <Icon name="x" />
                      Never share Aadhaar numbers, PANs, passwords, OTPs or bank credentials here.
                    </li>
                  </ul>
                  <div className="ov-actions">
                    <Button variant="primary" arrow disabled={saveConsent.isPending} onClick={() => void acceptConsent()}>
                      {saveConsent.isPending ? "Saving…" : consent.data ? "Permission is active, continue" : "I agree, continue"}
                    </Button>
                  </div>
                </>
              )}

              {step === 1 && (
                <>
                  <p className="body">
                    Add the email addresses, phone numbers, usernames or domains you want PHANTOM to look after. Each one
                    gets a quick code so PHANTOM knows it's really yours.
                  </p>
                  <AnchorManager />
                  <div className="onb-next">
                    <Button variant="primary" arrow onClick={() => setStep(2)}>
                      Continue to your services
                    </Button>
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <p className="body">
                    Which accounts would hurt most to lose, such as email, mobile, UPI and bank? And where do their codes and
                    recovery go? This is how PHANTOM finds the connections that matter.
                  </p>
                  <AccountManager />
                  <div className="onb-next">
                    <Button variant="primary" arrow onClick={() => setStep(3)}>
                      Continue to your first scan
                    </Button>
                  </div>
                </>
              )}

              {step === 3 && (
                <>
                  <p className="body">
                    {verified.length > 0
                      ? `${countWord(verified.length).replace(/^./, (c) => c.toUpperCase())} verified ${verified.length === 1 ? "identifier is" : "identifiers are"} ready. PHANTOM will run an offline scan against its demo sources and build your first briefing.`
                      : "You need at least one verified identifier before PHANTOM can scan."}
                  </p>
                  {scanning && (
                    <div className="onb-scanning" role="status">
                      <span className="onb-sweep" aria-hidden="true" />
                      Scanning your sources and building the briefing…
                    </div>
                  )}
                  <div className="ov-actions">
                    <Button variant="primary" arrow disabled={verified.length === 0 || scanning} onClick={() => void firstScan()}>
                      {scanning ? "Scanning…" : "Run my first scan"}
                    </Button>
                    {verified.length === 0 && (
                      <Button variant="ghost" onClick={() => setStep(1)}>
                        Verify an identifier
                      </Button>
                    )}
                    <Button variant="quiet" onClick={() => navigate("/app")}>
                      Skip to Overview
                    </Button>
                  </div>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </section>
      </div>
    </div>
  );
}
