import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { createPortal } from "react-dom";
import { Icon, ProvenanceBadge } from "./ui";
import { useEvidence, useLatestAssessment } from "@/api/hooks";
import type { EvidenceRef, ProvenanceClass } from "@/api/types";
import { host, shortDate } from "@/lib/format";

export interface InspectorContent {
  eyebrow?: string;
  title: string;
  badges?: ReactNode;
  children: ReactNode;
}

interface Ctx {
  open: (c: InspectorContent) => void;
  close: () => void;
}
const InspectorCtx = createContext<Ctx | null>(null);
export const useInspector = () => {
  const v = useContext(InspectorCtx);
  if (!v) throw new Error("useInspector requires InspectorProvider");
  return v;
};

export function InspectorProvider({ children }: { children: ReactNode }) {
  const [content, setContent] = useState<InspectorContent | null>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const open = useCallback((c: InspectorContent) => {
    lastFocus.current = document.activeElement as HTMLElement | null;
    setContent(c);
  }, []);
  const close = useCallback(() => {
    setContent(null);
    lastFocus.current?.focus?.();
  }, []);

  useEffect(() => {
    if (!content) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [content, close]);

  const value = useMemo(() => ({ open, close }), [open, close]);

  return (
    <InspectorCtx.Provider value={value}>
      {children}
      {createPortal(
        <AnimatePresence>
          {content && (
            <>
              <motion.div
                key="scrim"
                className="inspector-scrim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
                onClick={close}
              />
              <motion.aside
                key="panel"
                className="float-glass inspector"
                role="dialog"
                aria-modal="true"
                aria-label={content.title}
                initial={{ opacity: 0, x: 40, filter: "blur(8px)" }}
                animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, x: 30, filter: "blur(6px)" }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              >
                <header>
                  <div style={{ display: "grid", gap: 8 }}>
                    <h2>{content.title}</h2>
                    {content.eyebrow && <span className="inspector-kicker">{content.eyebrow}</span>}
                    {content.badges && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>{content.badges}</div>}
                  </div>
                  <button ref={closeRef} className="icon-btn" onClick={close} aria-label="Close inspector">
                    <Icon name="x" />
                  </button>
                </header>
                <div className="body">{content.children}</div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>,
        document.body
      )}
    </InspectorCtx.Provider>
  );
}

export function InspectorSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="sec">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

/** Resolves evidence ids to provenance-carrying rows. Every row shows its provenance (N4/N8). */
export function EvidenceList({ ids }: { ids: string[] }) {
  const ev = useEvidence();
  const asm = useLatestAssessment();
  if (!ids.length) {
    return <p className="small">No evidence record is attached to this item. It comes from your own declarations or a labelled model.</p>;
  }
  const byId = new Map<string, EvidenceRef | { id: string; canonicalSourceUri: string; provenanceClass: ProvenanceClass; safeExcerpt: string; observedAt?: string; sourceClass: string }>();
  for (const e of asm.data?.evidenceAndProvenanceIndex ?? []) byId.set(e.evidenceId, e);
  for (const e of ev.data ?? []) byId.set(e.id, e);
  return (
    <ul className="evi-list">
      {ids.map((id) => {
        const e = byId.get(id);
        if (!e) {
          return (
            <li key={id} className="evi-row">
              <span className="meta mono">{id}</span>
              <span className="excerpt">This evidence record isn't in the current page of results.</span>
            </li>
          );
        }
        return (
          <li key={id} className="evi-row">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <span className="src">{host(e.canonicalSourceUri)}</span>
              <ProvenanceBadge provenance={e.provenanceClass} />
            </div>
            <span className="excerpt">{e.safeExcerpt}</span>
            <span className="meta">
              {e.sourceClass.replace(/_/g, " ")} · observed {shortDate(e.observedAt)} · <span className="mono">{id}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------------- Centered sheet (forms) ---------------- */
export function Sheet({
  open,
  onClose,
  title,
  eyebrow,
  children
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="sheet-scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            ref={ref}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="float-glass sheet"
            initial={{ opacity: 0, y: 24, scale: 0.98, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: 12, scale: 0.99, filter: "blur(6px)" }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            style={{ outline: "none" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 22 }}>
              <div style={{ display: "grid", gap: 8 }}>
                <h2>{title}</h2>
                {eyebrow && <span className="inspector-kicker">{eyebrow}</span>}
              </div>
              <button className="icon-btn" onClick={onClose} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
