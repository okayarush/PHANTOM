import type { ReactNode } from "react";

/**
 * Art direction for the India threat library. Six scenarios have bespoke raster plates;
 * the rest get a drawn emblem in the same world (line art on a night plate with a crimson
 * accent) instead of borrowing an image that depicts a different scam.
 * The hook lines describe the documented pattern, never anything about the user.
 */
const IMAGES: Record<string, string> = {
  "IN-SOC-001": "/illustrations/scenario-digital-arrest.jpg",
  "IN-PAY-001": "/illustrations/scenario-upi-fraud.jpg",
  "IN-TEL-001": "/illustrations/scenario-sim-swap.jpg",
  "IN-SOC-006": "/illustrations/scenario-deepfake.jpg",
  "IN-DEV-002": "/illustrations/scenario-malicious-apk.jpg",
  "IN-PAY-005": "/illustrations/scenario-investment-fraud.jpg"
};

const HOOKS: Record<string, string> = {
  "IN-SOC-001": "A video call from “police” who say you're under arrest and must pay to clear your name.",
  "IN-PAY-001": "A payment “request” or QR code that takes money instead of sending it.",
  "IN-TEL-001": "Your number is moved to someone else's SIM, and your one-time codes go with it.",
  "IN-SOC-006": "A familiar voice or face, cloned, asking urgently for money.",
  "IN-DEV-002": "An app sent over chat that can read your screen and messages once installed.",
  "IN-PAY-005": "A trading app promising guaranteed returns, showing profits that don't exist.",
  "IN-SOC-004": "A message that knows your name and details, with a link that shouldn't be trusted.",
  "IN-PAY-002": "Persuaded to send money yourself to someone posing as a person you trust.",
  "IN-TEL-002": "A mobile connection taken out in your name without your knowledge.",
  "IN-TEL-003": "A lost or stolen phone that keeps receiving your codes and alerts.",
  "IN-PAY-003": "A fake “customer care” number offering a refund that ends up costing you.",
  "IN-PAY-004": "Biometric (AePS) withdrawals attempted using leaked identity details."
};

type EmblemKind = "hook" | "handoff" | "sim-twin" | "lost-phone" | "headset" | "fingerprint" | "generic";
const EMBLEM: Record<string, EmblemKind> = {
  "IN-SOC-004": "hook",
  "IN-PAY-002": "handoff",
  "IN-TEL-002": "sim-twin",
  "IN-TEL-003": "lost-phone",
  "IN-PAY-003": "headset",
  "IN-PAY-004": "fingerprint"
};

export function scenarioArt(key: string, illustrationKey?: string): { image?: string; emblem: ReactNode; hook: string } {
  const image = IMAGES[key];
  return {
    image,
    emblem: <ScenarioEmblem kind={EMBLEM[key] ?? "generic"} />,
    hook: HOOKS[key] ?? (illustrationKey ? "A documented fraud pattern from Indian advisories." : "A documented fraud pattern.")
  };
}

/** Plate art: always renders something meaningful. */
export function ScenarioPlateArt({ scenarioKey, illustrationKey }: { scenarioKey: string; illustrationKey?: string }) {
  const art = scenarioArt(scenarioKey, illustrationKey);
  if (art.image) return <img src={art.image} alt="" loading="lazy" decoding="async" />;
  return <>{art.emblem}</>;
}

const GLYPH: Record<EmblemKind, ReactNode> = {
  hook: (
    <>
      <rect x="150" y="70" width="100" height="70" rx="8" className="em-ink" />
      <path d="M150 78l50 36 50-36" className="em-ink" />
      <path d="M200 20v58" className="em-thin" />
      <path d="M200 120v22a16 16 0 0 1-32 0v-6" className="em-hot" />
      <path d="M168 136l-6 8M168 136l7 6" className="em-hot" />
    </>
  ),
  handoff: (
    <>
      <circle cx="130" cy="96" r="16" className="em-ink" />
      <path d="M104 150c4-20 14-30 26-30s22 10 26 30" className="em-ink" />
      <circle cx="270" cy="96" r="16" className="em-thin em-dash" />
      <path d="M244 150c4-20 14-30 26-30s22 10 26 30" className="em-thin em-dash" />
      <path d="M160 110h80" className="em-hot" />
      <path d="M228 100l12 10-12 10" className="em-hot" />
      <text x="200" y="98" className="em-text">₹</text>
    </>
  ),
  "sim-twin": (
    <>
      <path d="M150 60h56l22 22v82h-78z" className="em-ink" />
      <rect x="166" y="100" width="46" height="40" rx="5" className="em-ink" />
      <path d="M200 52h56l22 22v82h-78z" className="em-hot em-dash" />
    </>
  ),
  "lost-phone": (
    <>
      <g transform="rotate(-18 200 104)">
        <rect x="170" y="46" width="60" height="116" rx="12" className="em-ink" />
        <path d="M192 150h16" className="em-ink" />
        <rect x="180" y="74" width="40" height="18" rx="4" className="em-hot" />
      </g>
      <path d="M120 168h160" className="em-thin" />
      <path d="M262 70c8 4 12 10 12 18M272 58c13 6 20 16 20 30" className="em-hot" />
    </>
  ),
  headset: (
    <>
      <path d="M150 116v-14a50 50 0 0 1 100 0v14" className="em-ink" />
      <rect x="140" y="112" width="20" height="34" rx="8" className="em-ink" />
      <rect x="240" y="112" width="20" height="34" rx="8" className="em-ink" />
      <path d="M250 146c0 14-14 22-34 22h-8" className="em-hot" />
      <circle cx="204" cy="168" r="5" className="em-hot" />
    </>
  ),
  fingerprint: (
    <>
      <path d="M170 150c-6-12-8-26-6-40a36 36 0 0 1 72 0c0 10 0 22-4 34" className="em-ink" />
      <path d="M184 154c-4-12-6-26-4-40a20 20 0 0 1 40 0c0 14-2 28-8 40" className="em-ink" />
      <path d="M200 114c0 16-2 30-8 44" className="em-hot" />
      <path d="M152 92a50 50 0 0 1 96 0" className="em-thin" />
    </>
  ),
  generic: (
    <>
      <circle cx="200" cy="104" r="34" className="em-ink" />
      <path d="M200 84v24M200 120h.01" className="em-hot" />
    </>
  )
};

export function ScenarioEmblem({ kind }: { kind: EmblemKind }) {
  return (
    <svg className="emblem" viewBox="0 0 400 224" preserveAspectRatio="xMidYMid slice" role="presentation">
      <defs>
        <radialGradient id={`em-glow-${kind}`} cx="50%" cy="100%" r="70%">
          <stop offset="0" stopColor="#ff303b" stopOpacity="0.28" />
          <stop offset="1" stopColor="#ff303b" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`em-floor-${kind}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#0c0c0e" />
          <stop offset="1" stopColor="#050505" />
        </linearGradient>
      </defs>
      <rect width="400" height="224" fill={`url(#em-floor-${kind})`} />
      <ellipse cx="200" cy="250" rx="260" ry="90" fill={`url(#em-glow-${kind})`} />
      <path d="M-20 196 Q200 168 420 196" className="em-horizon" />
      {Array.from({ length: 14 }, (_, i) => (
        <circle key={i} cx={(i * 97) % 400} cy={(i * 53) % 150} r={i % 3 === 0 ? 1.1 : 0.7} className="em-star" />
      ))}
      <g className="em-glyph">{GLYPH[kind]}</g>
    </svg>
  );
}
