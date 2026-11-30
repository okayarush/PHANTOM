import { useRef, useState } from "react";
import { motion, useMotionValueEvent, useScroll, useTransform } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/api/auth";
import { ApiError } from "@/api/client";
import { Button, Icon } from "@/components/ui";
import { ScenarioPlateArt, scenarioArt } from "@/components/world/scenario-art";
import { useReduced } from "@/lib/scroll";
import { StoryScene } from "./StoryScene";

const STEPS = [
  {
    title: "Discover what is exposed",
    body:
      "Your email address, phone number, usernames and the services you rely on are scattered across the internet. Each one looks harmless on its own. PHANTOM looks for them in the sources it's allowed to check, and only for identifiers you prove are yours."
  },
  {
    title: "Understand how it connects",
    body:
      "PHANTOM puts you at the centre and draws only the connections it can back with evidence or your own declarations: which number receives which codes, which email recovers which account."
  },
  {
    title: "Analyse what it could enable",
    body:
      "Then it asks what the combination makes possible. When one number unlocks your email, bank and UPI, a single SIM-swap call reaches all of them. PHANTOM shows that chain, and the Indian scams built to exploit it."
  },
  {
    title: "Strengthen your defences",
    body:
      "Last, the fixes, ordered by how much they protect. Each shows which links it breaks and what PHANTOM's model expects to change, labelled as a model and never as a promise."
  }
];

const THREATS = ["IN-SOC-001", "IN-TEL-001", "IN-PAY-001", "IN-SOC-006", "IN-DEV-002", "IN-PAY-005"];
const THREAT_TITLES: Record<string, string> = {
  "IN-SOC-001": "Digital arrest scams",
  "IN-TEL-001": "SIM swap and number takeover",
  "IN-PAY-001": "UPI payment-request fraud",
  "IN-SOC-006": "Deepfake voice and video",
  "IN-DEV-002": "Malicious APKs and remote access",
  "IN-PAY-005": "Fake investment and trading apps"
};

const PRINCIPLES = [
  {
    title: "It only looks at what's yours.",
    body: "Scans need your consent, and every email, number, username or domain must be verified as yours first."
  },
  {
    title: "Evidence before assertion.",
    body: "Every finding traces to a source record, your own declaration, or a model that's labelled as one."
  },
  {
    title: "Unchecked is not safe.",
    body: "PHANTOM says what it checked and what it can't see. Finding nothing doesn't prove nothing is there."
  },
  {
    title: "AI explains. It never invents.",
    body: "PHANTOM AI reasons over validated intelligence and can't add facts or raise confidence on its own."
  }
];

export function StoryPage() {
  const { status, demoSession } = useAuth();
  const navigate = useNavigate();
  const reduced = useReduced();
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoErr, setDemoErr] = useState<string | null>(null);

  const enterDemo = async () => {
    if (status === "authed") {
      navigate("/app");
      return;
    }
    setDemoBusy(true);
    setDemoErr(null);
    try {
      await demoSession();
      navigate("/app");
    } catch (e) {
      setDemoErr(
        e instanceof ApiError && e.code === "NETWORK_UNREACHABLE"
          ? "PHANTOM's service isn't reachable right now. Start the local server and try again."
          : "The demo workspace isn't available on this server."
      );
    } finally {
      setDemoBusy(false);
    }
  };

  const demoLabel = status === "authed" ? "Open PHANTOM" : demoBusy ? "Opening the demo…" : "Explore the demo";

  return (
    <div className="story">
      <a href="#story-main" className="skip-link">
        Skip to content
      </a>
      <header className="story-bar">
        <Link to="/" className="wordmark" aria-label="PHANTOM home">
          <svg viewBox="0 0 22 22" aria-hidden="true" className="wordmark-mark">
            <circle cx="11" cy="11" r="7.2" />
            <path d="M4.2 8.4a7.4 7.4 0 0 1 13.6 0" className="rim" />
          </svg>
          <span>PHANTOM</span>
        </Link>
        <nav className="story-nav" aria-label="Story">
          <a href="#how">How it works</a>
          <a href="#threats">Scams in India</a>
          <a href="#principles">Principles</a>
        </nav>
        <div className="story-bar-actions">
          {status !== "authed" && (
            <Button size="sm" variant="quiet" to="/signin">
              Sign in
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={() => void enterDemo()} disabled={demoBusy}>
            {status === "authed" ? "Open PHANTOM" : "Explore the demo"}
          </Button>
        </div>
      </header>

      <main id="story-main">
        <Hero reduced={reduced} demoLabel={demoLabel} demoBusy={demoBusy} demoErr={demoErr} onDemo={() => void enterDemo()} authed={status === "authed"} />
        <Chapters reduced={reduced} />

        <section id="threats" className="story-band story-threats" aria-labelledby="threats-title">
          <div className="story-band-head">
            <h2 id="threats-title" className="display-m">
              Built around the scams people in India actually face.
            </h2>
            <p className="lede">
              PHANTOM's threat library follows documented patterns from official Indian advisories. Each briefing shows
              how it works, the warning signs, what to do, and the official source. They're written to help you defend,
              never as a playbook.
            </p>
          </div>
          <ul className="story-plates" role="list">
            {THREATS.map((k, i) => (
              <motion.li
                key={k}
                initial={reduced ? false : { opacity: 0, y: 28 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-60px" }}
                transition={{ delay: (i % 3) * 0.08, duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
                className={`story-plate p${i}`}
              >
                <span className="plate-art">
                  <ScenarioPlateArt scenarioKey={k} />
                </span>
                <span className="story-plate-copy">
                  <span className="plate-title">{THREAT_TITLES[k]}</span>
                  <span className="plate-sub">{scenarioArt(k).hook}</span>
                </span>
              </motion.li>
            ))}
          </ul>
        </section>

        <section id="principles" className="story-band story-principles" aria-labelledby="principles-title">
          <h2 id="principles-title" className="display-m">
            Honest by design.
          </h2>
          <dl className="principles">
            {PRINCIPLES.map((p, i) => (
              <motion.div
                key={p.title}
                className="principle"
                initial={reduced ? false : { opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ delay: i * 0.07, duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
              >
                <dt>{p.title}</dt>
                <dd>{p.body}</dd>
              </motion.div>
            ))}
          </dl>
        </section>

        <section className="story-close" aria-labelledby="close-title">
          <div className="story-close-horizon" aria-hidden="true" />
          <h2 id="close-title" className="display-l">
            See your identity the way someone else could.
          </h2>
          <p className="lede">
            The demo follows Aarav, a synthetic person. Every record in it is planted or simulated, so you can explore
            everything without sharing anything of your own.
          </p>
          <div className="story-actions">
            <Button variant="primary" arrow onClick={() => void enterDemo()} disabled={demoBusy}>
              {demoLabel}
            </Button>
            {status !== "authed" && (
              <Button variant="ghost" to="/signin">
                Sign in with your email
              </Button>
            )}
          </div>
          {demoErr && (
            <p className="story-error" role="alert">
              {demoErr}
            </p>
          )}
        </section>
      </main>

      <footer className="story-footer">
        <span>PHANTOM · Digital identity intelligence for India</span>
        <span>Self-scan only · Evidence or silence · Modelled defence</span>
      </footer>
    </div>
  );
}

function Hero({
  reduced,
  demoLabel,
  demoBusy,
  demoErr,
  onDemo,
  authed
}: {
  reduced: boolean;
  demoLabel: string;
  demoBusy: boolean;
  demoErr: string | null;
  onDemo: () => void;
  authed: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], ["0%", reduced ? "0%" : "18%"]);
  const scale = useTransform(scrollYProgress, [0, 1], [1, reduced ? 1 : 1.08]);
  const fade = useTransform(scrollYProgress, [0, 0.7], [1, reduced ? 1 : 0]);

  const rise = (d: number) =>
    reduced
      ? {}
      : {
          initial: { opacity: 0, y: 22, filter: "blur(10px)" },
          animate: { opacity: 1, y: 0, filter: "blur(0px)" },
          transition: { delay: d, duration: 1.1, ease: [0.16, 1, 0.3, 1] as const }
        };

  return (
    <section ref={ref} className="story-hero" aria-labelledby="hero-title">
      <motion.div className="story-hero-art" style={{ y, scale }} aria-hidden="true">
        <img src="/illustrations/hero-horizon.jpg" alt="" />
        <span className="story-hero-rim" />
      </motion.div>
      <motion.div className="story-hero-copy" style={{ opacity: fade }}>
        <motion.h1 id="hero-title" className="display-l" {...rise(0.2)}>
          Your scattered details add up to <em>more than you think.</em>
        </motion.h1>
        <motion.p className="lede" {...rise(0.35)}>
          PHANTOM maps the email addresses, phone numbers, usernames and services that make up your digital identity,
          shows how they connect, and tells you what to strengthen first. Built for India.
        </motion.p>
        <motion.div className="story-actions" {...rise(0.5)}>
          <Button variant="primary" arrow onClick={onDemo} disabled={demoBusy}>
            {demoLabel}
          </Button>
          {!authed && (
            <Button variant="ghost" to="/signin">
              Sign in
            </Button>
          )}
        </motion.div>
        <motion.p className="story-note" {...rise(0.65)}>
          The demo uses a synthetic person. Nothing in it is real.
        </motion.p>
        {demoErr && (
          <p className="story-error" role="alert">
            {demoErr}
          </p>
        )}
      </motion.div>
      <a href="#how" className="story-scrollcue" aria-label="Scroll to how PHANTOM works">
        <span />
      </a>
    </section>
  );
}

function Chapters({ reduced }: { reduced: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [stage, setStage] = useState(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  useMotionValueEvent(scrollYProgress, "change", (v) => {
    const s = Math.min(3, Math.max(0, Math.floor(v * 4.0001)));
    setStage((cur) => (cur === s ? cur : s));
  });
  const bar = useTransform(scrollYProgress, [0, 1], ["0%", "100%"]);

  const jump = (i: number) => {
    const el = ref.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const span = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + span * ((i + 0.5) / 4), behavior: reduced ? "auto" : "smooth" });
  };

  return (
    <section id="how" ref={ref} className="story-chapters" aria-labelledby="how-title">
      <div className="story-stage">
        <div className="story-steps">
          <h2 id="how-title" className="sr-only">
            How PHANTOM works
          </h2>
          <div className="story-progress" aria-hidden="true">
            <motion.span style={{ height: bar }} />
          </div>
          <ol>
            {STEPS.map((s, i) => (
              <li key={s.title} className={i === stage ? "is-active" : i < stage ? "is-past" : ""}>
                <button type="button" onClick={() => jump(i)} aria-current={i === stage ? "step" : undefined}>
                  <span className="step-n" aria-hidden="true">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="step-title">{s.title}</span>
                </button>
                <div className="step-body" aria-hidden={i !== stage}>
                  <p>{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="story-scene">
          <StoryScene stage={stage} reduced={reduced} />
          <p className="story-scene-note">
            <Icon name="info" />
            Illustration with generic labels, not anyone's data.
          </p>
        </div>
      </div>
    </section>
  );
}
