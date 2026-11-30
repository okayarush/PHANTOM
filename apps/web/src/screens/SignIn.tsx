import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/api/auth";
import { ApiError } from "@/api/client";
import { Button, Icon, StatePanel } from "@/components/ui";
import { Sheet } from "@/components/Inspector";
import { Eclipse } from "@/components/Copilot";
import { useReduced } from "@/lib/scroll";

function SignInForm({ onAuthed }: { onAuthed: () => void }) {
  const { requestCode, verify, demoSession } = useAuth();
  const reduced = useReduced();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "code" | "verify" | "demo">(null);
  const [err, setErr] = useState<unknown>(null);

  const sendCode = async (e: FormEvent) => {
    e.preventDefault();
    setBusy("code");
    setErr(null);
    try {
      const r = await requestCode(email.trim());
      setNotice(
        r.demoNotice
          ? `${r.demoNotice} Use verification code 123456.`
          : `We've sent a sign-in code to ${email.trim()}. It's valid for a few minutes.`
      );
      if (r.demoNotice) setCode("123456");
      setStep("code");
    } catch (error) {
      setErr(error);
    } finally {
      setBusy(null);
    }
  };

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    setBusy("verify");
    setErr(null);
    try {
      await verify(email.trim(), code.trim());
      onAuthed();
    } catch (error) {
      setErr(error);
    } finally {
      setBusy(null);
    }
  };

  const enterDemo = async () => {
    setBusy("demo");
    setErr(null);
    try {
      await demoSession();
      onAuthed();
    } catch (error) {
      setErr(error);
    } finally {
      setBusy(null);
    }
  };

  const swap = reduced
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, x: 18, filter: "blur(6px)" },
        animate: { opacity: 1, x: 0, filter: "blur(0px)" },
        exit: { opacity: 0, x: -12, filter: "blur(4px)" }
      };

  return (
    <div className="auth-form">
      {err ? (
        <StatePanel
          kind="error"
          title="Sign-in didn't complete"
          body={err instanceof ApiError ? err.message : "PHANTOM couldn't verify that. Try again."}
          error={err}
        />
      ) : null}

      <AnimatePresence mode="wait" initial={false}>
        {step === "email" ? (
          <motion.form key="email" onSubmit={sendCode} className="auth-step" {...swap} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}>
            <div className="field">
              <label htmlFor="signin-email">Email address</label>
              <input
                id="signin-email"
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <p className="small">No password. We email you a one-time code, and your session stays separate from every other account you have.</p>
            <Button type="submit" variant="primary" arrow disabled={!!busy}>
              {busy === "code" ? "Sending your code…" : "Email me a code"}
            </Button>
          </motion.form>
        ) : (
          <motion.form key="code" onSubmit={submitCode} className="auth-step" {...swap} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}>
            {notice && (
              <p className="auth-notice" role="status">
                <Icon name="mail" />
                <span>{notice}</span>
              </p>
            )}
            <div className="field">
              <label htmlFor="signin-code">Sign-in code</label>
              <input
                id="signin-code"
                className="auth-code"
                required
                minLength={6}
                maxLength={64}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6-digit code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div className="ov-actions">
              <Button type="submit" variant="primary" arrow disabled={!!busy}>
                {busy === "verify" ? "Checking…" : "Verify and enter"}
              </Button>
              <Button type="button" variant="quiet" onClick={() => setStep("email")}>
                Use a different email
              </Button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="auth-demo">
        <div className="auth-demo-rule" aria-hidden="true">
          <span>or</span>
        </div>
        <p className="small">
          Explore Aarav's demo workspace. Aarav is a synthetic person; every record is planted or simulated, not a real
          person or a live exposure.
        </p>
        <Button type="button" variant="ghost" onClick={() => void enterDemo()} disabled={!!busy}>
          {busy === "demo" ? "Opening the demo…" : "Explore the demo workspace"}
        </Button>
      </div>
    </div>
  );
}

/** Kept for any caller that wants sign-in inside a dialog. */
export function SignInSheet({ open, onClose, onAuthed }: { open: boolean; onClose: () => void; onAuthed: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Sign in to PHANTOM">
      <SignInForm onAuthed={onAuthed} />
    </Sheet>
  );
}

export function SignInScreen() {
  const navigate = useNavigate();
  const reduced = useReduced();
  return (
    <div className="auth">
      <div className="auth-art" aria-hidden="true">
        <img src="/illustrations/hero-horizon.jpg" alt="" />
      </div>
      <header className="auth-bar">
        <Link to="/" className="wordmark" aria-label="PHANTOM home">
          <svg viewBox="0 0 22 22" aria-hidden="true" className="wordmark-mark">
            <circle cx="11" cy="11" r="7.2" />
            <path d="M4.2 8.4a7.4 7.4 0 0 1 13.6 0" className="rim" />
          </svg>
          <span>PHANTOM</span>
        </Link>
        <Button variant="quiet" to="/">
          <Icon name="arrow-left" />
          Back to the story
        </Button>
      </header>
      <main className="auth-main">
        <motion.div
          className="auth-panel float-glass"
          initial={reduced ? false : { opacity: 0, y: 24, filter: "blur(10px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="auth-head">
            <Eclipse size={44} />
            <h1 className="display-s">Sign in to PHANTOM</h1>
            <p className="body">You only ever scan yourself. Every identifier you add has to be verified as yours before PHANTOM looks for it.</p>
          </div>
          <SignInForm onAuthed={() => navigate("/app")} />
        </motion.div>
      </main>
    </div>
  );
}
