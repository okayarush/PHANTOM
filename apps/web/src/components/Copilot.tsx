import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useConsent, useCopilotAnswer, useEvidence, useSaveConsent } from "@/api/hooks";
import type { CopilotContextRef } from "@/api/types";
import { Icon } from "@/components/ui";
import { EvidenceList, InspectorSection, useInspector } from "@/components/Inspector";
import { usePulse } from "@/lib/motion";
import { host } from "@/lib/format";
import { plain } from "@/lib/intel";
import { CopilotCtx, useCopilot, type ChatMessage } from "./copilot-context";

const DOCK_QUERY = "(min-width: 1280px)";

export function CopilotProvider({ children }: { children: ReactNode }) {
  const [context, setContext] = useState<CopilotContextRef>({ kind: "assessment", label: "Your latest assessment" });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [open, setOpen] = useState(() => (typeof window !== "undefined" ? window.matchMedia(DOCK_QUERY).matches : true));

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia(DOCK_QUERY);
    const onChange = () => setOpen(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const [pendingQuestion, setPending] = useState<string | null>(null);
  const openWithContext = useCallback((next: CopilotContextRef) => {
    setContext(next);
    setOpen(true);
  }, []);
  const ask = useCallback((question: string, next: CopilotContextRef) => {
    setContext(next);
    setOpen(true);
    setPending(question);
  }, []);
  const clearPending = useCallback(() => setPending(null), []);

  const value = useMemo(
    () => ({ context, setContext, messages, setMessages, open, setOpen, openWithContext, ask, pendingQuestion, clearPending }),
    [context, messages, open, openWithContext, ask, pendingQuestion, clearPending]
  );
  return <CopilotCtx.Provider value={value}>{children}</CopilotCtx.Provider>;
}

/* ---------------- The eclipse: PHANTOM AI's mark ---------------- */
export type EclipseState = "idle" | "listening" | "thinking" | "answered";
export function Eclipse({ state = "idle", size = 40 }: { state?: EclipseState; size?: number }) {
  return (
    <span className={`eclipse is-${state}`} style={{ ["--e" as string]: `${size}px` }} aria-hidden="true">
      <span className="eclipse-corona" />
      <span className="eclipse-disc" />
    </span>
  );
}

function useDocked() {
  const [docked, setDocked] = useState(() => (typeof window !== "undefined" ? window.matchMedia(DOCK_QUERY).matches : true));
  useEffect(() => {
    const mq = window.matchMedia(DOCK_QUERY);
    const on = () => setDocked(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return docked;
}

/**
 * The persistent companion. Docked column on wide screens (collapsible to a slim rail),
 * a floating eclipse that opens a sheet everywhere else.
 */
export function Companion() {
  const { open, setOpen, context } = useCopilot();
  const docked = useDocked();
  const [contextPulse, firePulse] = usePulse(1400);
  const lastCtx = useRef(context.label);

  useEffect(() => {
    if (lastCtx.current !== context.label) {
      lastCtx.current = context.label;
      firePulse();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context.label]);

  useEffect(() => {
    document.documentElement.dataset.companion = docked ? (open ? "docked" : "mini") : "floating";
  }, [docked, open]);

  useEffect(() => {
    if (docked || !open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [docked, open, setOpen]);

  if (docked) {
    return (
      <aside className={`companion ${open ? "is-open" : "is-mini"}`} aria-label="PHANTOM AI">
        {open ? (
          <CompanionPanel onClose={() => setOpen(false)} closeLabel="Collapse PHANTOM AI" />
        ) : (
          <button type="button" className="companion-mini" onClick={() => setOpen(true)} aria-label="Open PHANTOM AI">
            <Eclipse state={contextPulse ? "answered" : "idle"} size={34} />
            <span className="companion-mini-label">Ask PHANTOM AI</span>
            {contextPulse && <span className="companion-mini-ping" aria-hidden="true" />}
          </button>
        )}
      </aside>
    );
  }

  return (
    <>
      <button
        type="button"
        className={`companion-fab ${contextPulse ? "is-ping" : ""}`}
        aria-expanded={open}
        aria-controls="companion-sheet"
        onClick={() => setOpen(!open)}
      >
        <Eclipse state={contextPulse ? "answered" : "idle"} size={28} />
        <span className="fab-label">Ask PHANTOM AI</span>
      </button>
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              className="companion-scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />
            <motion.aside
              id="companion-sheet"
              className="companion-sheet float-glass"
              role="dialog"
              aria-modal="true"
              aria-label="PHANTOM AI"
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 30 }}
              transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
            >
              <CompanionPanel onClose={() => setOpen(false)} closeLabel="Close PHANTOM AI" autoFocus />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

/** Full-page route (/app/copilot) keeps working. */
export function CopilotScreen() {
  return (
    <div className="page companion-page">
      <div className="companion-page-frame float-glass">
        <CompanionPanel />
      </div>
    </div>
  );
}

/* Kept for compatibility with any older imports. */
export const CopilotRail = Companion;
export const CopilotLauncher = () => null;

/** One chip per source platform: the same page cited twice reads as noise. */
function uniqueBySource(ids: string[], byId: Map<string, { canonicalSourceUri: string }>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    const e = byId.get(id);
    const key = e ? host(e.canonicalSourceUri).replace(/^www\./, "") : id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(id);
  }
  return out;
}

function starterQuestions(kind: CopilotContextRef["kind"]): string[] {
  switch (kind) {
    case "node":
      return ["What evidence supports this?", "Why is this information important?", "Which conclusions here are verified and which are assumptions?"];
    case "relationship":
      return ["Why does this connection matter?", "What evidence supports this link?", "How can I loosen this dependency?"];
    case "correlation":
      return ["What evidence supports this finding?", "Show me exactly how these identifiers are connected.", "What can I do to break this dependency?"];
    case "scenario":
      return ["How would this scam reach me?", "Which of my details make it more convincing?", "What should I do if it happens?"];
    case "recommendation":
      return ["What changes if I do this?", "Which accounts does this protect?", "What stays unprotected afterwards?"];
    case "evidence":
      return ["Where did this record come from?", "How reliable is this source?", "What does this record not prove?"];
    default:
      return [
        "Which of my exposures creates the greatest combined risk?",
        "What happens if I lose access to my phone number?",
        "Show me exactly how my identifiers are connected.",
        "Which conclusions are verified and which are assumptions?",
        "What can I do to break this dependency?"
      ];
  }
}

function CompanionPanel({
  onClose,
  closeLabel,
  autoFocus
}: {
  onClose?: () => void;
  closeLabel?: string;
  autoFocus?: boolean;
}) {
  const { context, setContext, messages, setMessages, pendingQuestion, clearPending } = useCopilot();
  const [question, setQuestion] = useState("");
  const [focused, setFocused] = useState(false);
  const [justAnswered, fireAnswered] = usePulse(1200);
  const answer = useCopilotAnswer();
  const consent = useConsent();
  const saveConsent = useSaveConsent();
  const evidence = useEvidence();
  const inspector = useInspector();
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastCount = useRef(0);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    const last = messages[messages.length - 1];
    if (messages.length > lastCount.current && last?.role === "assistant") fireAnswered();
    lastCount.current = messages.length;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, answer.isPending]);

  const state: EclipseState = answer.isPending ? "thinking" : justAnswered ? "answered" : focused ? "listening" : "idle";
  const hostedAllowed = consent.data?.scopeJson.allowHostedLlmReasoning === true;
  const evidenceById = useMemo(() => new Map((evidence.data ?? []).map((i) => [i.id, i])), [evidence.data]);
  const starters = useMemo(() => starterQuestions(context.kind), [context.kind]);
  const isDefaultContext = context.kind === "assessment";

  const submit = async (value = question) => {
    const text = value.trim();
    if (!text || answer.isPending) return;
    const prior = messages;
    setQuestion("");
    setMessages([...prior, { role: "user", content: text }]);
    try {
      const r = await answer.mutateAsync({
        question: text,
        context: { kind: context.kind, id: context.id, label: context.label },
        history: prior.slice(-6).map(({ role, content }) => ({ role, content }))
      });
      setMessages((cur) => [
        ...cur,
        {
          role: "assistant",
          content: r.answer,
          evidenceIds: r.evidenceIds,
          interpretation: r.interpretation,
          confidenceNote: r.confidenceNote,
          followUpQuestions: r.followUpQuestions
        }
      ]);
    } catch {
      setMessages((cur) => [
        ...cur,
        {
          role: "assistant",
          content: "I couldn't reach PHANTOM's intelligence just now. Try again in a moment."
        }
      ]);
    }
  };

  // A question asked from elsewhere in the app (e.g. "Ask PHANTOM AI why" on a case file).
  useEffect(() => {
    if (!pendingQuestion) return;
    const q = pendingQuestion;
    clearPending();
    void submit(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuestion]);

  const toggleHosted = async () => {
    const scope = consent.data?.scopeJson;
    await saveConsent.mutateAsync({
      scopeVersion: consent.data?.scopeVersion ?? "2026.11.v1",
      policyVersion: consent.data?.policyVersion ?? "2026.11.v1",
      anchorIds: scope?.allowedAnchorIds ?? [],
      connectorIds: scope?.allowedConnectorIds ?? [],
      allowSynthetic: scope?.allowSyntheticDemo ?? true,
      allowHostedLlmReasoning: !hostedAllowed
    });
  };

  const openEvidence = (id: string) =>
    inspector.open({
      eyebrow: "The record behind this answer",
      title: "Supporting evidence",
      children: (
        <InspectorSection title="Source record">
          <EvidenceList ids={[id]} />
        </InspectorSection>
      )
    });

  return (
    <div className={`companion-panel is-${state}`}>
      <header className="companion-head">
        <Eclipse state={state} size={38} />
        <div className="companion-id">
          <h2>PHANTOM AI</h2>
          <p>
            {state === "thinking"
              ? "Reading your evidence…"
              : hostedAllowed
                ? "Explains your intelligence, grounded in evidence"
                : "Answers from PHANTOM's own engine"}
          </p>
        </div>
        {onClose && (
          <button type="button" className="icon-btn" aria-label={closeLabel ?? "Close"} onClick={onClose}>
            <Icon name="x" />
          </button>
        )}
      </header>

      <div className="companion-focus" aria-live="polite">
        <span className="companion-focus-label">Looking at</span>
        <AnimatePresence mode="wait" initial={false}>
          <motion.strong
            key={context.label ?? context.kind}
            initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
            transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          >
            {context.label ?? "Your latest assessment"}
          </motion.strong>
        </AnimatePresence>
        {!isDefaultContext && (
          <button
            type="button"
            className="companion-focus-reset"
            onClick={() => setContext({ kind: "assessment", label: "Your latest assessment" })}
            aria-label="Return focus to your whole assessment"
          >
            <Icon name="x" />
          </button>
        )}
      </div>

      <div ref={scrollRef} className="companion-scroll">
        {messages.length === 0 ? (
          <div className="companion-welcome">
            <p>
              Ask about whatever you're exploring. I explain what PHANTOM found and why it matters. I never add facts that
              aren't in your evidence.
            </p>
            <ul className="companion-starters">
              {starters.map((s, i) => (
                <motion.li
                  key={`${context.kind}-${s}`}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.05 * i, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                >
                  <button type="button" onClick={() => void submit(s)}>
                    <span>{s}</span>
                    <Icon name="arrow" />
                  </button>
                </motion.li>
              ))}
            </ul>
          </div>
        ) : (
          <ol className="companion-thread" aria-live="polite">
            {messages.map((m, i) => (
              <motion.li
                key={`${m.role}-${i}`}
                className={`msg msg-${m.role}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
              >
                {m.role === "assistant" && (
                  <span className="msg-basis">
                    {m.interpretation ? "AI explanation, linked to evidence" : "From PHANTOM's engine"}
                  </span>
                )}
                {/* Engine answers are re-worded into plain language; meaning and evidence are unchanged. */}
                <p>{m.role === "assistant" ? plain(m.content) : m.content}</p>
                {!!m.evidenceIds?.length && (
                  <div className="msg-sources">
                    <span>Based on</span>
                    {uniqueBySource(m.evidenceIds, evidenceById).slice(0, 5).map((id) => {
                      const e = evidenceById.get(id);
                      return (
                        <button key={id} type="button" onClick={() => openEvidence(id)} title={id}>
                          <Icon name="source" />
                          {e ? host(e.canonicalSourceUri).replace(/^www\./, "") : `record …${id.slice(-5)}`}
                        </button>
                      );
                    })}
                  </div>
                )}
                {m.confidenceNote && <small className="msg-note">{m.confidenceNote}</small>}
                {!!m.followUpQuestions?.length && i === messages.length - 1 && (
                  <div className="msg-follow">
                    {m.followUpQuestions.slice(0, 3).map((q) => (
                      <button key={q} type="button" onClick={() => void submit(q)}>
                        {q}
                      </button>
                    ))}
                  </div>
                )}
              </motion.li>
            ))}
            {answer.isPending && (
              <li className="msg msg-thinking" role="status">
                <span className="thinking-trace" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                Tracing connections in your evidence
              </li>
            )}
          </ol>
        )}
      </div>

      <form
        className="companion-compose"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="sr-only" htmlFor="companion-input">
          Ask PHANTOM AI
        </label>
        <div className="compose-field">
          <textarea
            id="companion-input"
            ref={inputRef}
            rows={1}
            value={question}
            maxLength={1200}
            placeholder={isDefaultContext ? "Ask anything about your identity…" : "Ask about what you're looking at…"}
            onChange={(e) => setQuestion(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <button type="submit" className="compose-send" disabled={!question.trim() || answer.isPending} aria-label="Send question">
            <Icon name="send" />
          </button>
        </div>
        <div className="compose-privacy">
          <span>
            <Icon name="lock" />
            {hostedAllowed ? "Hosted AI may explain your evidence" : "Answers stay on PHANTOM's engine"}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={hostedAllowed}
            disabled={saveConsent.isPending || consent.isLoading || !consent.data}
            onClick={() => void toggleHosted()}
          >
            {hostedAllowed ? "Turn off hosted AI" : "Allow hosted AI"}
          </button>
        </div>
        {(saveConsent.isError || answer.isError) && (
          <small className="compose-error" role="alert">
            {saveConsent.isError ? "Couldn't save your AI privacy setting. Try again." : "That answer didn't come through. Try again."}
          </small>
        )}
      </form>
    </div>
  );
}
