import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Icon, type IconName } from "@/components/ui";
import { useCopilot } from "@/components/copilot-context";

interface Cmd {
  id: string;
  label: string;
  hint: string;
  group: "Go to" | "Do";
  icon: IconName;
  run: () => void;
}

export function CommandPalette({ open, onClose, onOpenScan }: { open: boolean; onClose: () => void; onOpenScan: () => void }) {
  const navigate = useNavigate();
  const copilot = useCopilot();
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = "cmdk-list";

  const commands = useMemo<Cmd[]>(
    () => [
      { id: "overview", label: "Overview", hint: "Your briefing", group: "Go to", icon: "orbit", run: () => navigate("/app") },
      { id: "map", label: "Identity Map", hint: "Explore your identity", group: "Go to", icon: "map", run: () => navigate("/app/map") },
      { id: "correlation", label: "Correlation & Threats", hint: "How pieces combine, scams in India", group: "Go to", icon: "converge", run: () => navigate("/app/correlation") },
      { id: "defence", label: "Defence Centre", hint: "What to fix first", group: "Go to", icon: "shield", run: () => navigate("/app/defence") },
      { id: "timeline", label: "Timeline", hint: "What changed and when", group: "Go to", icon: "timeline", run: () => navigate("/app/timeline") },
      { id: "profile", label: "Profile & privacy", hint: "Permission, identifiers, deletion", group: "Go to", icon: "lock", run: () => navigate("/app/profile") },
      { id: "scan", label: "Run a scan", hint: "Check your verified identifiers", group: "Do", icon: "scan", run: () => onOpenScan() },
      { id: "ask", label: "Ask PHANTOM AI", hint: "About your latest assessment", group: "Do", icon: "sparkle", run: () => copilot.openWithContext({ kind: "assessment", label: "Your latest assessment" }) },
      { id: "setup", label: "Add identifiers or services", hint: "Guided setup", group: "Do", icon: "key", run: () => navigate("/app/onboarding") },
      { id: "story", label: "How PHANTOM works", hint: "The public story", group: "Go to", icon: "globe", run: () => navigate("/") }
    ],
    [navigate, onOpenScan, copilot]
  );

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return commands;
    return commands.filter((c) => `${c.label} ${c.hint} ${c.group}`.toLowerCase().includes(s));
  }, [commands, q]);

  useEffect(() => {
    if (open) {
      setQ("");
      setIdx(0);
      const t = setTimeout(() => inputRef.current?.focus(), 10);
      return () => clearTimeout(t);
    }
  }, [open]);

  useEffect(() => {
    setIdx((i) => Math.min(i, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  const exec = (c: Cmd | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="cmdk-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.div
            className="float-glass cmdk"
            role="dialog"
            aria-modal="true"
            aria-label="Search PHANTOM"
            initial={{ opacity: 0, y: -14, scale: 0.98, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -8, scale: 0.99 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="cmdk-input">
              <Icon name="search" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={filtered[idx] ? `cmdk-${filtered[idx]!.id}` : undefined}
                placeholder="Go to a screen or do something…"
                aria-label="Search commands"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") onClose();
                  else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    exec(filtered[idx]);
                  }
                }}
              />
              <kbd>esc</kbd>
            </div>
            <ul id={listId} role="listbox" aria-label="Commands" className="cmdk-list">
              {filtered.length === 0 ? (
                <li className="cmdk-empty">Nothing matches “{q}”.</li>
              ) : (
                filtered.map((c, i) => (
                  <li key={c.id} id={`cmdk-${c.id}`} role="option" aria-selected={i === idx}>
                    <button type="button" tabIndex={-1} onMouseEnter={() => setIdx(i)} onClick={() => exec(c)} className={i === idx ? "is-active" : ""}>
                      <span className="cmdk-icon">
                        <Icon name={c.icon} />
                      </span>
                      <span className="cmdk-label">
                        <span>{c.label}</span>
                        <span className="small">{c.hint}</span>
                      </span>
                      <span className="cmdk-group">{c.group}</span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
