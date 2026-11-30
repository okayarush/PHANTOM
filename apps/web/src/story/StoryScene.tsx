import type { IconName } from "@/components/ui";
import { Icon } from "@/components/ui";

/**
 * The four-stage illustration behind the public story. It is an illustration of how PHANTOM
 * reasons, using generic labels — not anybody's data.
 *
 * 0 Discover: fragments scattered and faint.
 * 1 Understand: fragments settle into orbit around you; evidence-backed links draw in.
 * 2 Analyse: one phone number turns out to carry the recovery codes for five services.
 * 3 Defend: an independent second barrier rings each service; the chain breaks.
 */

type Frag = {
  id: string;
  label: string;
  icon: IconName;
  kind: "id" | "svc";
  scatter: [number, number];
  orbit: [number, number];
};

const C: [number, number] = [400, 312];

function ring(i: number, n: number, rx: number, ry: number, offset: number): [number, number] {
  const a = offset + (i / n) * Math.PI * 2;
  return [C[0] + Math.cos(a) * rx, C[1] + Math.sin(a) * ry];
}

const IDS: Array<Omit<Frag, "orbit" | "kind">> = [
  { id: "email", label: "Email address", icon: "mail", scatter: [120, 110] },
  { id: "phone", label: "Phone number", icon: "phone", scatter: [690, 470] },
  { id: "handle", label: "Username", icon: "at", scatter: [640, 90] },
  { id: "domain", label: "Website", icon: "domain", scatter: [90, 470] }
];
const SVCS: Array<Omit<Frag, "orbit" | "kind">> = [
  { id: "mailbox", label: "Email account", icon: "mail", scatter: [300, 60] },
  { id: "bank", label: "Bank", icon: "bank", scatter: [740, 260] },
  { id: "upi", label: "UPI app", icon: "upi", scatter: [470, 540] },
  { id: "chat", label: "Messaging", icon: "chat", scatter: [60, 290] },
  { id: "mobile", label: "Mobile network", icon: "signal", scatter: [250, 540] },
  { id: "work", label: "Work profile", icon: "briefcase", scatter: [530, 40] }
];

const FRAGS: Frag[] = [
  ...IDS.map((f, i) => ({ ...f, kind: "id" as const, orbit: ring(i, IDS.length, 150, 96, -Math.PI / 2 + 0.6) })),
  ...SVCS.map((f, i) => ({ ...f, kind: "svc" as const, orbit: ring(i, SVCS.length, 300, 196, -Math.PI / 2 + 0.25) }))
];
const byId = new Map(FRAGS.map((f) => [f.id, f]));

/** identifier → services it signs in / recovers */
const LINKS: Array<[string, string]> = [
  ["phone", "mailbox"],
  ["phone", "bank"],
  ["phone", "upi"],
  ["phone", "chat"],
  ["phone", "mobile"],
  ["email", "work"]
];

function curve(a: [number, number], b: [number, number]) {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const qx = mx + (C[0] - mx) * 0.25;
  const qy = my + (C[1] - my) * 0.25;
  return `M${a[0]},${a[1]} Q${qx},${qy} ${b[0]},${b[1]}`;
}

export function StoryScene({ stage, reduced }: { stage: number; reduced: boolean }) {
  const settled = stage >= 1;
  return (
    <svg className={`scene s${stage}`} viewBox="0 0 800 640" role="img" aria-label={SCENE_LABEL[stage]}>
      <defs>
        <radialGradient id="scene-planet" cx="42%" cy="34%" r="70%">
          <stop offset="0" stopColor="#1d1517" />
          <stop offset="0.6" stopColor="#0a0808" />
          <stop offset="1" stopColor="#050505" />
        </radialGradient>
        <radialGradient id="scene-halo">
          <stop offset="0.45" stopColor="#ff303b" stopOpacity="0.22" />
          <stop offset="1" stopColor="#ff303b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="scene-pulse">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.4" stopColor="#ff7a81" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ff303b" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* orbits */}
      <ellipse className="sc-orbit" cx={C[0]} cy={C[1]} rx="150" ry="96" />
      <ellipse className="sc-orbit" cx={C[0]} cy={C[1]} rx="300" ry="196" />

      {/* you */}
      <circle className="sc-halo" cx={C[0]} cy={C[1]} r="110" fill="url(#scene-halo)" />
      <circle cx={C[0]} cy={C[1]} r="48" fill="url(#scene-planet)" className="sc-planet" />
      <path className="sc-rim" d={`M${C[0] - 46},${C[1] - 10} A48 48 0 0 1 ${C[0] + 46},${C[1] - 10}`} />
      <text x={C[0]} y={C[1] + 5} className="sc-you">
        You
      </text>

      {/* you → identifiers */}
      {IDS.map((f) => {
        const p = byId.get(f.id)!.orbit;
        return <path key={`y-${f.id}`} className={`sc-link sc-own ${settled ? "on" : ""}`} pathLength={1} d={curve(C, p)} />;
      })}

      {/* identifiers → services */}
      {LINKS.map(([a, b], i) => {
        const pa = byId.get(a)!.orbit;
        const pb = byId.get(b)!.orbit;
        const hot = a === "phone" && stage === 2;
        const cooled = a === "phone" && stage >= 3;
        const id = `sc-l-${i}`;
        return (
          <g key={id}>
            <path
              id={id}
              className={`sc-link ${settled ? "on" : ""} ${hot ? "hot" : ""} ${cooled ? "cooled" : ""}`}
              pathLength={1}
              d={curve(pa, pb)}
              style={{ transitionDelay: settled ? `${0.25 + i * 0.08}s` : "0s" }}
            />
            {hot && !reduced && (
              <circle r="6" fill="url(#scene-pulse)">
                <animateMotion dur={`${2.2 + i * 0.3}s`} repeatCount="indefinite" begin={`${i * 0.2}s`}>
                  <mpath href={`#${id}`} />
                </animateMotion>
              </circle>
            )}
          </g>
        );
      })}

      {/* fragments */}
      {FRAGS.map((f, i) => {
        const [x, y] = settled ? f.orbit : f.scatter;
        const hot = f.id === "phone" && stage === 2;
        const target = stage === 2 && LINKS.some(([a, b]) => a === "phone" && b === f.id);
        const shielded = stage >= 3 && f.kind === "svc";
        return (
          <g
            key={f.id}
            className={`sc-frag k-${f.kind} ${hot ? "hot" : ""} ${target ? "target" : ""} ${shielded ? "shielded" : ""}`}
            style={{ transform: `translate(${x}px, ${y}px)`, transitionDelay: `${i * 0.035}s` }}
          >
            <g className="sc-drift" style={{ animationDelay: `${-i * 1.7}s` }}>
              <circle className="sc-shield" r="27" />
              <circle className="sc-dot" r={f.kind === "id" ? 21 : 18} />
              <foreignObject x="-10" y="-10" width="20" height="20" className="sc-icon">
                <Icon name={f.icon} />
              </foreignObject>
              <text y={f.kind === "id" ? 40 : 44} className="sc-label">
                {f.label}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}

const SCENE_LABEL = [
  "Illustration: scattered pieces of a digital identity: email address, phone number, username, website and six services.",
  "Illustration: the pieces arranged around you, with connections drawn between identifiers and the services they unlock.",
  "Illustration: one phone number highlighted in red, connected to five services that send it their sign-in or recovery codes.",
  "Illustration: each service now has an independent second barrier, and the phone number's links have weakened."
];
