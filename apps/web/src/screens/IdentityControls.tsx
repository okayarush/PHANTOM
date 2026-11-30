import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAccountMutations, useAccounts, useAnchorMutations, useAnchors } from "@/api/hooks";
import { ApiError } from "@/api/client";
import type { Anchor } from "@/api/types";
import { Button, Icon, StatePanel, type IconName } from "@/components/ui";
import { anchorInfo, serviceInfo } from "@/lib/intel";

/**
 * Identifier (anchor) and service (declared account) controls, shared by onboarding and profile.
 * Every capability of the API is exposed: add, request challenge, verify, re-verify, remove.
 */

const ANCHOR_TYPES: Array<{ value: string; label: string; placeholder: string; icon: IconName }> = [
  { value: "email", label: "Email address", placeholder: "you@example.in", icon: "mail" },
  { value: "phone", label: "Phone number", placeholder: "+91 98xxx xxxxx", icon: "phone" },
  { value: "handle", label: "Username", placeholder: "@yourhandle", icon: "at" },
  { value: "domain", label: "Website domain", placeholder: "yourname.in", icon: "domain" }
];

const PROVIDERS = [
  { value: "primary_email", label: "Email account" },
  { value: "telecom_mobile", label: "Mobile network account" },
  { value: "payments_upi", label: "UPI / payments app" },
  { value: "banking_access", label: "Bank account" },
  { value: "messaging_app", label: "Messaging app" },
  { value: "social_professional", label: "Social or professional profile" }
];

const CRITICALITY = [
  { value: "primary_email_hub", label: "My main email, used to recover other accounts" },
  { value: "telecom_number", label: "My phone number's account" },
  { value: "payments", label: "Payments" },
  { value: "messaging", label: "Messaging" },
  { value: "social", label: "Social / professional" },
  { value: "commerce", label: "Shopping" }
];

const CRIT_LABEL = new Map(CRITICALITY.map((c) => [c.value, c.label]));

function statusWords(a: Anchor) {
  if (a.status === "verified") return { label: "Verified as yours", tone: "dawn" };
  if (a.status === "revoked") return { label: "Revoked", tone: "quiet" };
  return { label: "Waiting for verification", tone: "amber" };
}

export function AnchorManager({ compact = false }: { compact?: boolean }) {
  const anchors = useAnchors();
  const mut = useAnchorMutations();
  const [type, setType] = useState("email");
  const [value, setValue] = useState("");
  const [challengeFor, setChallengeFor] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);

  const t = ANCHOR_TYPES.find((x) => x.value === type) ?? ANCHOR_TYPES[0]!;

  const startChallenge = async (id: string) => {
    const ch = await mut.challenge.mutateAsync(id);
    setChallengeFor(id);
    if (ch.demo_stub_notice) {
      setNotice(`${ch.demo_stub_notice} Use code 654321.`);
      setCode("654321");
    } else {
      setNotice(`We've sent a verification code by ${ch.method}.`);
      setCode("");
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const created = await mut.add.mutateAsync({ anchor_type: type, value: value.trim() });
      await startChallenge(created.id);
      setValue("");
    } catch (error) {
      setErr(error);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    if (!challengeFor) return;
    setErr(null);
    try {
      await mut.verify.mutateAsync({ id: challengeFor, code: code.trim() });
      setChallengeFor(null);
      setCode("");
      setNotice(null);
    } catch (error) {
      setErr(error);
    }
  };

  const list = anchors.data ?? [];
  const pending = list.find((a) => a.id === challengeFor);

  return (
    <div className="ctl">
      {err ? (
        <StatePanel kind="error" title="That didn't go through" body={err instanceof ApiError ? err.message : "Check the value and try again."} error={err} />
      ) : null}

      {anchors.isLoading ? (
        <p className="small">Loading your identifiers…</p>
      ) : list.length > 0 ? (
        <ul className="ctl-list" role="list">
          <AnimatePresence initial={false}>
            {list.map((a) => {
              const s = statusWords(a);
              return (
                <motion.li
                  key={a.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                  className="ctl-row"
                >
                  <span className={`ctl-icon ${a.status === "verified" ? "is-verified" : ""}`}>
                    <Icon name={anchorInfo(a.anchor_type).icon} />
                  </span>
                  <span className="ctl-main">
                    <span className="value">{a.display_label}</span>
                    <span className="small">
                      Your {anchorInfo(a.anchor_type).noun} · <span className={`tone-${s.tone}`}>{s.label}</span>
                    </span>
                  </span>
                  <span className="ctl-actions">
                    {a.status !== "verified" && (
                      <Button size="sm" variant="ghost" disabled={mut.challenge.isPending} onClick={() => void startChallenge(a.id).catch(setErr)}>
                        Verify
                      </Button>
                    )}
                    <Button size="sm" variant="quiet" disabled={mut.remove.isPending} onClick={() => mut.remove.mutate(a.id)} aria-label={`Remove ${a.display_label}`}>
                      Remove
                    </Button>
                  </span>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      ) : (
        <p className="small">No identifiers yet. Add the first one below.</p>
      )}

      {challengeFor ? (
        <form onSubmit={verify} className="ctl-form ctl-verify">
          <p className="auth-notice" role="status">
            <Icon name="key" />
            <span>
              {notice ?? "Enter the code we sent."} {pending ? <>Verifying <span className="value">{pending.display_label}</span>.</> : null}
            </span>
          </p>
          <div className="field">
            <label htmlFor="ctl-code">Verification code</label>
            <input id="ctl-code" className="auth-code" required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
          <div className="ov-actions">
            <Button type="submit" variant="primary" disabled={mut.verify.isPending}>
              {mut.verify.isPending ? "Checking…" : "Confirm it's mine"}
            </Button>
            <Button type="button" variant="quiet" onClick={() => setChallengeFor(null)}>
              Later
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={add} className={`ctl-form ${compact ? "is-compact" : ""}`}>
          <fieldset className="ctl-types">
            <legend className="sr-only">Type of identifier</legend>
            {ANCHOR_TYPES.map((x) => (
              <label key={x.value} className={`ctl-type ${type === x.value ? "is-on" : ""}`}>
                <input type="radio" name="anchor-type" value={x.value} checked={type === x.value} onChange={() => setType(x.value)} />
                <Icon name={x.icon} />
                <span>{x.label}</span>
              </label>
            ))}
          </fieldset>
          <div className="ctl-inline">
            <div className="field">
              <label htmlFor="ctl-anchor-value">{t.label}</label>
              <input id="ctl-anchor-value" required placeholder={t.placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
            </div>
            <Button type="submit" variant="ghost" icon="plus" disabled={mut.add.isPending || mut.challenge.isPending}>
              {mut.add.isPending ? "Adding…" : "Add and verify"}
            </Button>
          </div>
          <p className="small">
            Never enter Aadhaar numbers, PANs, passwords, OTPs or bank details. Aadhaar-class identifiers are rejected, and
            identifiers are stored encrypted and shown masked.
          </p>
        </form>
      )}
    </div>
  );
}

export function AccountManager() {
  const accounts = useAccounts();
  const anchors = useAnchors();
  const mut = useAccountMutations();
  const [label, setLabel] = useState("");
  const [provider, setProvider] = useState("primary_email");
  const [crit, setCrit] = useState("primary_email_hub");
  const [dep, setDep] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const verified = (anchors.data ?? []).filter((a) => a.status === "verified");
  const anchorLabel = new Map((anchors.data ?? []).map((a) => [a.id, a.display_label]));

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await mut.add.mutateAsync({
        provider_class: provider,
        label: label.trim(),
        criticality_class: crit,
        ...(dep ? { depends_on_anchor_id: dep } : {}),
        dependency_types: ["OTP", "recovery-channel"]
      });
      setLabel("");
    } catch (error) {
      setErr(error);
    }
  };

  const list = accounts.data ?? [];
  return (
    <div className="ctl">
      {err ? (
        <StatePanel kind="error" title="That service wasn't saved" body={err instanceof ApiError ? err.message : "Check the details and try again."} error={err} />
      ) : null}
      {accounts.isLoading ? (
        <p className="small">Loading your services…</p>
      ) : list.length > 0 ? (
        <ul className="ctl-list" role="list">
          <AnimatePresence initial={false}>
            {list.map((acc) => (
              <motion.li
                key={acc.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="ctl-row"
              >
                <span className="ctl-icon">
                  <Icon name={serviceInfo(acc.providerClass).icon} />
                </span>
                <span className="ctl-main">
                  <span className="ctl-name">{acc.label}</span>
                  <span className="small">
                    {serviceInfo(acc.providerClass).word}
                    {acc.dependsOnAnchorId ? (
                      <>
                        {" "}· recovers through <span className="value">{anchorLabel.get(acc.dependsOnAnchorId) ?? "a removed identifier"}</span>
                      </>
                    ) : (
                      " · independent recovery"
                    )}
                  </span>
                </span>
                <span className="ctl-actions">
                  <Button size="sm" variant="quiet" disabled={mut.remove.isPending} onClick={() => mut.remove.mutate(acc.id)} aria-label={`Remove ${acc.label}`}>
                    Remove
                  </Button>
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      ) : (
        <p className="small">No services declared yet.</p>
      )}

      <form onSubmit={add} className="ctl-form">
        <div className="ctl-grid">
          <div className="field">
            <label htmlFor="acc-label">What do you call it?</label>
            <input id="acc-label" required placeholder="e.g. Personal Gmail, SBI netbanking" value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="acc-provider">Kind of service</label>
            <select id="acc-provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
              {PROVIDERS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="acc-crit">How important is it?</label>
            <select id="acc-crit" value={crit} onChange={(e) => setCrit(e.target.value)}>
              {CRITICALITY.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="acc-dep">Where do its codes or recovery go?</label>
            <select id="acc-dep" value={dep} onChange={(e) => setDep(e.target.value)}>
              <option value="">Somewhere independent</option>
              {verified.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.display_label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="ov-actions">
          <Button type="submit" variant="ghost" icon="plus" disabled={mut.add.isPending}>
            {mut.add.isPending ? "Saving…" : "Add service"}
          </Button>
          <span className="small">PHANTOM never asks for passwords, PINs or session tokens.</span>
        </div>
      </form>
    </div>
  );
}

export { CRIT_LABEL };

/** Human names for PHANTOM's compile-time connector allowlist (falls back to the shared helper). */
const CONNECTOR_NAMES: Record<string, string> = {
  planted_demo: "Planted demo records",
  synthetic_dossier: "Synthetic dossier (demo)",
  github_public: "GitHub public profiles",
  crtsh_rdap: "Certificate & domain registries",
  archive_cdx: "Web archive",
  hibp_email: "Known data breaches (email)",
  dns_security_posture: "DNS security records",
  public_document_index: "Public documents",
  official_india_advisories: "Official Indian advisories"
};
export function connectorName(id: string, fallback: (id: string) => string): string {
  return CONNECTOR_NAMES[id] ?? fallback(id);
}
