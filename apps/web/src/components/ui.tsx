import {
  forwardRef,
  useId,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type MouseEvent,
  type ReactNode
} from "react";
import { LayoutGroup, motion } from "framer-motion";
import { Link, NavLink, type To } from "react-router-dom";
import type { ProvenanceClass, ResilienceClass } from "@/api/types";
import { ApiError } from "@/api/client";
import { RESILIENCE_ORDER } from "@/lib/format";

/* ---------------- Icons: one authored set, 1.5px stroke on a 24 grid ---------------- */
const P = {
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </>
  ),
  doc: (
    <>
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4M9.5 12h5M9.5 15.5h5" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="9" r="3" />
      <path d="M3.5 19c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5" />
      <circle cx="17" cy="10" r="2.2" />
      <path d="M16.5 14.6c2 .2 3.4 1.5 4 3.9" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M4 17l5-4.5 3.5 3 3-2.5 4.5 4" />
    </>
  ),
  domain: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3.5 9h17M3.5 15h17M12 3c-2.5 2.6-3.6 5.6-3.6 9s1.1 6.4 3.6 9M12 3c2.5 2.6 3.6 5.6 3.6 9s-1.1 6.4-3.6 9" />
    </>
  ),
  mail: (
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
      <path d="M4 7.5l8 6 8-6" />
    </>
  ),
  bank: <path d="M3.5 9.5L12 4l8.5 5.5M5.5 10v7M10 10v7M14 10v7M18.5 10v7M3.5 19.5h17" />,
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2.5" />
      <path d="M11 18h2" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="9" r="3.4" />
      <path d="M5.5 20c.8-3.6 3.4-5.4 6.5-5.4s5.7 1.8 6.5 5.4" />
    </>
  ),
  at: (
    <>
      <circle cx="12" cy="12" r="3.6" />
      <path d="M15.6 12v1.6a2.4 2.4 0 0 0 4.8 0V12a8.4 8.4 0 1 0-3.4 6.8" />
    </>
  ),
  upi: (
    <>
      <rect x="3.5" y="6" width="17" height="12" rx="2.5" />
      <path d="M3.5 10h17M7 14.5h3" />
    </>
  ),
  chat: <path d="M4.5 18.5l1.2-3.6A7.5 7.5 0 1 1 9 18.2z" />,
  briefcase: (
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2.5" />
      <path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3.5 13h17" />
    </>
  ),
  signal: (
    <>
      <path d="M5 19v-3M9.5 19v-6M14 19V9.5M18.5 19V5" />
    </>
  ),
  flare: (
    <>
      <circle cx="12" cy="12" r="2.6" />
      <path d="M12 3v3.2M12 17.8V21M3 12h3.2M17.8 12H21M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2" />
    </>
  ),
  source: (
    <>
      <ellipse cx="12" cy="6.5" rx="7" ry="2.8" />
      <path d="M5 6.5v11c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-11M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8" />
    </>
  ),
  question: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.7M12 17h.01" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7.5 2.8v5.6c0 4.4-3 8.2-7.5 9.6-4.5-1.4-7.5-5.2-7.5-9.6V5.8z" />
      <path d="M9 11.8l2.2 2.2 3.8-4" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="M11 12l8.5-8.5M16 7l2.5 2.5M14 9l2 2" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  orbit: (
    <>
      <circle cx="12" cy="12" r="2.4" />
      <ellipse cx="12" cy="12" rx="9.5" ry="4.2" transform="rotate(-24 12 12)" />
    </>
  ),
  map: (
    <>
      <circle cx="12" cy="12" r="2.2" />
      <circle cx="5" cy="6" r="1.6" />
      <circle cx="19" cy="7" r="1.6" />
      <circle cx="17" cy="19" r="1.6" />
      <circle cx="5.5" cy="17.5" r="1.6" />
      <path d="M6.3 7l4 3.6M17.6 7.9l-3.8 3M15.9 17.8l-2.6-4M6.8 16.6l3.5-3" />
    </>
  ),
  converge: (
    <>
      <path d="M3 5c6 0 8 7 13 7M3 19c6 0 8-7 13-7M3 12h13" />
      <circle cx="19" cy="12" r="2.4" />
    </>
  ),
  layers: (
    <>
      <path d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8z" />
      <path d="M3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" />
    </>
  ),
  timeline: (
    <>
      <path d="M3 12h18" />
      <circle cx="6.5" cy="12" r="1.8" />
      <circle cx="13" cy="12" r="1.8" />
      <circle cx="18.5" cy="12" r="1.8" />
      <path d="M6.5 6v4.2M13 13.8V18" />
    </>
  ),
  scan: (
    <>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <path d="M4 12h16" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4l9 16H3z" />
      <path d="M12 10v4.5M12 17.2h.01" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
  send: <path d="M4 12l16-8-6 17-3-7z" />,
  menu: <path d="M4 7h16M4 12h16M4 17h10" />,
  external: <path d="M14 4h6v6M20 4l-9 9M18 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5.5" />,
  sparkle: <path d="M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8zM18.5 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />,
  minus: <path d="M5 12h14" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  "arrow-left": <path d="M19 12H5M11 6l-6 6 6 6" />,
  check: <path d="M5 12.5l4.2 4.2L19 7" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2" />
    </>
  ),
  chevron: <path d="M9 6l6 6-6 6" />,
  "chevron-down": <path d="M6 9l6 6 6-6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5.2l3.2 2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  signout: <path d="M10 5H6a1.5 1.5 0 0 0-1.5 1.5v11A1.5 1.5 0 0 0 6 19h4M15 8l4 4-4 4M19 12H9" />
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof P;
export function Icon({ name, className, style }: { name: IconName; className?: string; style?: CSSProperties }) {
  return (
    <svg className={`icon ${className ?? ""}`} style={style} viewBox="0 0 24 24" aria-hidden="true">
      {P[name]}
    </svg>
  );
}

/* ---------------- Typography ---------------- */
/** @deprecated Kept for API compatibility. Headings should carry their own weight. */
export function Eyebrow({ children }: { num?: string; children: ReactNode }) {
  return <span className="label">{children}</span>;
}

/* ---------------- Surfaces ---------------- */
export function GlassPanel({
  children,
  className = "",
  pad = true,
  tight = false,
  style,
  as: Tag = "div",
  ...rest
}: {
  children: ReactNode;
  className?: string;
  pad?: boolean;
  tight?: boolean;
  style?: CSSProperties;
  as?: "div" | "section" | "article" | "li";
} & Omit<React.HTMLAttributes<HTMLElement>, "style">) {
  const T = Tag as "div";
  return (
    <T className={`glass ${pad ? "pad" : ""} ${tight ? "tight" : ""} ${className}`} style={style} {...rest}>
      {children}
    </T>
  );
}

/* ---------------- Buttons ---------------- */
type BtnProps = {
  variant?: "primary" | "ghost" | "quiet" | "risk" | "light";
  size?: "md" | "sm";
  arrow?: boolean;
  icon?: IconName;
  to?: To;
  children: ReactNode;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">;

/** Primary buttons carry a cursor-tracked specular highlight. */
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = "ghost", size = "md", arrow, icon, to, children, className = "", onMouseMove, ...rest },
  ref
) {
  const cls = `btn btn-${variant} ${size === "sm" ? "btn-sm" : ""} ${className}`;
  const track = (e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
  };
  const inner = (
    <>
      {icon && <Icon name={icon} />}
      {children}
      {arrow && <Icon name="arrow" className="arrow" />}
    </>
  );
  if (to) {
    return (
      <Link to={to} className={cls} onMouseMove={track}>
        {inner}
      </Link>
    );
  }
  return (
    <button
      ref={ref}
      type="button"
      className={cls}
      onMouseMove={(e) => {
        track(e);
        onMouseMove?.(e);
      }}
      {...rest}
    >
      {inner}
    </button>
  );
});

/** Inline text link with a travelling arrow. */
export function TextLink({
  to,
  onClick,
  children,
  icon = "arrow"
}: {
  to?: To;
  onClick?: () => void;
  children: ReactNode;
  icon?: IconName;
}) {
  const inner = (
    <>
      <span>{children}</span>
      <Icon name={icon} />
    </>
  );
  if (to)
    return (
      <Link className="link" to={to}>
        {inner}
      </Link>
    );
  return (
    <button type="button" className="link" onClick={onClick}>
      {inner}
    </button>
  );
}

/* ---------------- Segmented control with shared-layout indicator ---------------- */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
  label: string;
}) {
  const id = useId();
  return (
    <LayoutGroup id={id}>
      <div className="segmented" role="group" aria-label={label}>
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
            {value === o.value && (
              <motion.span layoutId="seg" className="seg-ind" transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }} />
            )}
            <span className="seg-label">{o.label}</span>
          </button>
        ))}
      </div>
    </LayoutGroup>
  );
}

export function SegmentedNav({ items, label }: { items: Array<{ to: string; label: string; end?: boolean }>; label: string }) {
  const id = useId();
  return (
    <LayoutGroup id={id}>
      <nav className="segmented" aria-label={label}>
        {items.map((o) => (
          <NavLink key={o.to} to={o.to} end={o.end}>
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span layoutId="segnav" className="seg-ind" transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }} />
                )}
                <span className="seg-label" aria-current={isActive ? "page" : undefined}>
                  {o.label}
                </span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </LayoutGroup>
  );
}

/* ---------------- Provenance (N8) ---------------- */
const PROV: Record<ProvenanceClass, { label: string; sim: boolean; title: string }> = {
  REAL: { label: "Real", sim: false, title: "Observed from a permitted real source." },
  PLANTED: { label: "Planted demo", sim: true, title: "Planted fixture data, not a real exposure." },
  SYNTHETIC: { label: "Synthetic", sim: true, title: "Simulated data, not a real person or live exposure." }
};

/** Provenance is a required prop on every finding / evidence / scenario surface. */
export function ProvenanceBadge({ provenance }: { provenance: ProvenanceClass }) {
  const p = PROV[provenance];
  return (
    <span className={`chip ${p.sim ? "sim dashed" : "dawn"}`} title={p.title} data-provenance={provenance}>
      <i />
      {p.label}
    </span>
  );
}

/** Quiet inline provenance footnote: used once per section instead of badges everywhere. */
export function ProvenanceNote({ provenance, children }: { provenance: ProvenanceClass | null; children?: ReactNode }) {
  if (!provenance) return null;
  const p = PROV[provenance];
  return (
    <p className="provenance-note" data-provenance={provenance} title={p.title}>
      <span className="dot" aria-hidden="true" />
      <span>
        {provenance === "REAL" ? "From permitted sources and your own declarations" : provenance === "PLANTED" ? "Planted demo record" : "Synthetic demo record"}
        {children ? <> · {children}</> : null}
      </span>
    </p>
  );
}

const BASIS_LABEL: Record<string, string> = {
  OBSERVED: "Observed",
  CORRELATED: "Correlated",
  MODELLED: "Modelled",
  USER_ATTESTED: "You told us",
  ASSUMED: "Assumption"
};
export function BasisBadge({ basis }: { basis: string }) {
  const assumed = basis === "ASSUMED";
  return (
    <span className={`chip ${assumed ? "dashed" : ""}`} title={`Assessment basis: ${basis}`}>
      {BASIS_LABEL[basis] ?? basis}
    </span>
  );
}

export function ModelledBadge({ children = "Modelled outcome" }: { children?: ReactNode }) {
  return (
    <span className="chip sim dashed" title="A modelled outcome, not a verified real-world change.">
      <i />
      {children}
    </span>
  );
}

export function Chip({
  children,
  tone,
  dashed
}: {
  children: ReactNode;
  tone?: "risk" | "bright" | "amber" | "dawn" | "signal";
  dashed?: boolean;
}) {
  return <span className={`chip ${tone ?? ""} ${dashed ? "dashed" : ""}`}>{children}</span>;
}

/* ---------------- Technical detail disclosure ---------------- */
export function TechDetails({
  rows,
  children,
  label = "Technical record"
}: {
  rows?: Array<[string, ReactNode]>;
  children?: ReactNode;
  label?: string;
}) {
  return (
    <details className="tech">
      <summary>
        <span>{label}</span>
        <Icon name="chevron" />
      </summary>
      <div className="tech-body">
        {rows && rows.length > 0 && (
          <dl>
            {rows.map(([k, v]) => (
              <div key={k} style={{ display: "contents" }}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {children}
      </div>
    </details>
  );
}

/* ---------------- Meters ---------------- */
/** Five-step ordinal protection meter (R0–R4). Ordinal, never a score. */
export function ResilienceMeter({ value, after }: { value: ResilienceClass; after?: ResilienceClass }) {
  const idx = RESILIENCE_ORDER.indexOf(value);
  const aIdx = after ? RESILIENCE_ORDER.indexOf(after) : -1;
  return (
    <div className="rmeter" role="img" aria-label={`Protection step ${idx + 1} of 5${after ? `, modelled to step ${aIdx + 1}` : ""}`}>
      {RESILIENCE_ORDER.map((r, i) => (
        <span
          key={r}
          className={`seg ${i <= idx ? "on" : ""} ${i > idx && i <= aIdx ? "ghost" : ""} ${idx <= 1 && i <= idx ? "weak" : ""}`}
        />
      ))}
    </div>
  );
}

export function RatioBar({ value, label, risk = false }: { value: number; label: string; risk?: boolean }) {
  return (
    <div className="ratio" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={1} aria-valuenow={value}>
      <motion.span
        className={risk ? "fill risk" : "fill"}
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(value * 100, value > 0 ? 3 : 0)}%` }}
        transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
      />
    </div>
  );
}

/* ---------------- Switch ---------------- */
export function Switch({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="switch"
      onClick={() => onChange(!checked)}
    />
  );
}

/* ---------------- States ---------------- */
export function Skeleton({ h = 16, w = "100%", r }: { h?: number; w?: number | string; r?: number }) {
  return <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} aria-hidden="true" />;
}

export function LoadingBlock({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div className="state-loading" role="status" aria-live="polite">
      <span className="sr-only">{label}…</span>
      <Skeleton h={40} w="52%" />
      <Skeleton h={14} w="38%" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} h={72} w={`${100 - i * 8}%`} r={18} />
      ))}
    </div>
  );
}

type StateKind = "empty" | "error" | "unsupported" | "notchecked";
export function StatePanel({
  kind,
  title,
  body,
  action,
  error
}: {
  kind: StateKind;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  error?: unknown;
}) {
  const code = error instanceof ApiError ? error.code : undefined;
  const rid = error instanceof ApiError ? error.requestId : undefined;
  return (
    <div className={`state-panel ${kind}`} role={kind === "error" ? "alert" : "status"}>
      <div className="state-glyph" aria-hidden="true">
        <span />
      </div>
      <div className="state-copy">
        <h3>{title}</h3>
        {body && <p>{body}</p>}
        {code && (
          <p className="small mono">
            {code}
            {rid ? ` · ${rid}` : ""}
          </p>
        )}
        {action && <div style={{ marginTop: 12 }}>{action}</div>}
      </div>
    </div>
  );
}

/** Standard async view wrapper: loading, API error (with 404/unsupported mapping), or content. */
export function QueryState({
  isLoading,
  error,
  children,
  rows,
  onRetry
}: {
  isLoading: boolean;
  error: unknown;
  children: ReactNode;
  rows?: number;
  onRetry?: () => void;
}) {
  if (isLoading) return <LoadingBlock rows={rows} />;
  if (error) {
    const e = error as ApiError;
    if (e instanceof ApiError && e.isUnsupported) {
      return (
        <StatePanel
          kind="unsupported"
          title="Not available in this environment"
          body="This needs a backend mode that isn't switched on here. Nothing is hidden; it simply can't be served."
          error={error}
        />
      );
    }
    return (
      <StatePanel
        kind="error"
        title="PHANTOM couldn't load this"
        body={e instanceof ApiError ? e.message : "Something went wrong. Try again in a moment."}
        error={error}
        action={
          onRetry && (
            <Button size="sm" onClick={onRetry}>
              Try again
            </Button>
          )
        }
      />
    );
  }
  return <>{children}</>;
}
