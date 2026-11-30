import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAnchors, useConnectors, useConsent, useGenerateAssessment, useRunScan, useSaveConsent } from "@/api/hooks";
import type { ScanMode, ScanResponse } from "@/api/types";
import { ApiError } from "@/api/client";
import { Button, Icon, StatePanel } from "@/components/ui";
import { Sheet } from "@/components/Inspector";
import { connectorName } from "@/screens/IdentityControls";
import { anchorInfo, humanWords, sourceName } from "@/lib/intel";

const MODES: Array<{ value: ScanMode; label: string; detail: string }> = [
  { value: "synthetic", label: "Demo sources", detail: "Offline. Uses planted and synthetic records only." },
  { value: "cached", label: "Recorded sources", detail: "Replays recorded connector responses. No live requests." },
  { value: "live", label: "Live public sources", detail: "Checks permitted public sources for your verified identifiers." }
];

export function ScanSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const anchors = useAnchors();
  const consent = useConsent();
  const connectors = useConnectors();
  const saveConsent = useSaveConsent();
  const runScan = useRunScan();
  const genAssessment = useGenerateAssessment();

  const verified = (anchors.data ?? []).filter((a) => a.status === "verified");
  const all = connectors.data ?? [];

  const [selAnchors, setSelAnchors] = useState<string[]>([]);
  const [selConnectors, setSelConnectors] = useState<string[]>(["planted_demo", "synthetic_dossier"]);
  const [mode, setMode] = useState<ScanMode>("synthetic");
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    if (open && verified.length && selAnchors.length === 0) setSelAnchors(verified.map((a) => a.id));
  }, [open, verified, selAnchors.length]);

  useEffect(() => {
    if (open) {
      setResult(null);
      setErr(null);
    }
  }, [open]);

  const toggle = (list: string[], set: (v: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const run = async () => {
    setErr(null);
    setResult(null);
    try {
      const active = consent.data;
      const needsUpdate =
        !active ||
        selAnchors.some((id) => !active.scopeJson.allowedAnchorIds.includes(id)) ||
        selConnectors.some((id) => !active.scopeJson.allowedConnectorIds.includes(id));
      let consentVersion = active?.scopeVersion ?? "2026.11.v1";
      if (needsUpdate) {
        const updated = await saveConsent.mutateAsync({ anchorIds: selAnchors, connectorIds: selConnectors, allowSynthetic: mode === "synthetic" });
        consentVersion = updated.scopeVersion;
      }
      const r = await runScan.mutateAsync({ anchorIds: selAnchors, connectorIds: selConnectors, mode, consentVersion });
      await genAssessment.mutateAsync();
      setResult(r);
    } catch (e) {
      setErr(e);
    }
  };

  const busy = saveConsent.isPending || runScan.isPending || genAssessment.isPending;
  const phase = saveConsent.isPending ? "Updating permission…" : runScan.isPending ? "Scanning sources…" : genAssessment.isPending ? "Building your briefing…" : null;

  return (
    <Sheet open={open} onClose={onClose} title="Run a scan" eyebrow="Only your verified identifiers, only permitted sources">
      {verified.length === 0 ? (
        <StatePanel
          kind="empty"
          title="Verify an identifier first"
          body="PHANTOM only scans what you've proved is yours. Add and verify an email address, phone number, username or domain to begin."
          action={
            <Button
              variant="primary"
              arrow
              onClick={() => {
                onClose();
                navigate("/app/onboarding");
              }}
            >
              Start guided setup
            </Button>
          }
        />
      ) : (
        <div className="scan">
          {err ? <StatePanel kind="error" title="The scan didn't complete" body={err instanceof ApiError ? err.message : "Try again in a moment."} error={err} /> : null}

          <fieldset className="scan-group">
            <legend className="title-s">What to scan</legend>
            <div className="scan-options">
              {verified.map((a) => (
                <label key={a.id} className="check">
                  <input type="checkbox" checked={selAnchors.includes(a.id)} onChange={() => toggle(selAnchors, setSelAnchors, a.id)} />
                  <span className="check-box" aria-hidden="true">
                    <Icon name="check" />
                  </span>
                  <Icon name={anchorInfo(a.anchor_type).icon} />
                  <span className="value">{a.display_label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="scan-group">
            <legend className="title-s">How to scan</legend>
            <div className="scan-modes">
              {MODES.map((m) => (
                <label key={m.value} className={`scan-mode ${mode === m.value ? "is-on" : ""}`}>
                  <input type="radio" name="scan-mode" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} />
                  <span className="scan-mode-label">{m.label}</span>
                  <span className="small">{m.detail}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="scan-group">
            <legend className="title-s">Where to look</legend>
            <div className="scan-options scan-sources">
              {all.map((c) => (
                <label key={c.id} className="check">
                  <input type="checkbox" checked={selConnectors.includes(c.id)} onChange={() => toggle(selConnectors, setSelConnectors, c.id)} />
                  <span className="check-box" aria-hidden="true">
                    <Icon name="check" />
                  </span>
                  <span>{connectorName(c.id, sourceName)}</span>
                  <span className="small check-meta">{humanWords(c.sourceClass)}</span>
                </label>
              ))}
              {all.length === 0 && <p className="small">Loading available sources…</p>}
            </div>
          </fieldset>

          {phase && (
            <div className="onb-scanning" role="status">
              <span className="onb-sweep" aria-hidden="true" />
              {phase}
            </div>
          )}

          {result && (
            <div className="scan-result" role="status" aria-live="polite">
              <p className="title-s">
                <Icon name="check" />
                Scan {result.scan.status === "succeeded" ? "finished" : result.scan.status}. Your briefing is updated.
              </p>
              <ul role="list">
                {result.connector_runs.map((cr) => (
                  <li key={cr.id} className={cr.status === "failed" ? "is-failed" : ""}>
                    <span>{connectorName(cr.connectorId, sourceName)}</span>
                    <span className="small">
                      {cr.status === "failed" ? "couldn't be checked" : `${cr.resultCount ?? 0} ${(cr.resultCount ?? 0) === 1 ? "record" : "records"}`}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="small">{result.coverage_note ?? "Finding nothing in a checked source doesn't prove nothing is out there."}</p>
            </div>
          )}

          <div className="scan-foot">
            <Button variant="quiet" onClick={onClose}>
              {result ? "Close" : "Cancel"}
            </Button>
            {result ? (
              <Button
                variant="primary"
                arrow
                onClick={() => {
                  onClose();
                  navigate("/app");
                }}
              >
                See your briefing
              </Button>
            ) : (
              <Button variant="primary" icon="scan" disabled={busy || selAnchors.length === 0 || selConnectors.length === 0} onClick={() => void run()}>
                {busy ? "Scanning…" : "Start scan"}
              </Button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
