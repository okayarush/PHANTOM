import { useEffect, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { Link, NavLink, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { useAuth } from "@/api/auth";
import { useFindings, useLatestAssessment } from "@/api/hooks";
import { Button, Icon, LoadingBlock, StatePanel, type IconName } from "@/components/ui";
import { SignInScreen } from "@/screens/SignIn";
import { isSimulatedProvenance, weakestProvenance } from "@/lib/format";
import { useReduced } from "@/lib/scroll";
import { ScanSheet } from "./ScanSheet";
import { CommandPalette } from "./CommandPalette";
import { Companion } from "@/components/Copilot";
import { NightSky } from "@/components/world/NightSky";
import { ScreenBoundary } from "@/components/ScreenBoundary";

export interface Destination {
  id: string;
  label: string;
  short: string;
  to: string;
  icon: IconName;
}

export const DESTINATIONS: Destination[] = [
  { id: "overview", label: "Overview", short: "Overview", to: "/app", icon: "orbit" },
  { id: "map", label: "Identity Map", short: "Map", to: "/app/map", icon: "map" },
  { id: "correlation", label: "Correlation & Threats", short: "Threats", to: "/app/correlation", icon: "converge" },
  { id: "defence", label: "Defence Centre", short: "Defence", to: "/app/defence", icon: "shield" },
  { id: "timeline", label: "Timeline", short: "Timeline", to: "/app/timeline", icon: "timeline" }
];

function activeFor(pathname: string): string {
  if (pathname.startsWith("/app/map") || pathname.startsWith("/app/intelligence")) return "map";
  if (pathname.startsWith("/app/correlation")) return "correlation";
  if (pathname.startsWith("/app/defence")) return "defence";
  if (pathname.startsWith("/app/timeline") || pathname.startsWith("/app/activity")) return "timeline";
  if (pathname.startsWith("/app/profile")) return "profile";
  if (pathname.startsWith("/app/onboarding")) return "onboarding";
  return "overview";
}

export function AppShell() {
  const { status, refresh } = useAuth();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [scanOpen, setScanOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);

  useEffect(() => {
    if (searchParams.get("scan") === "1" && status === "authed") {
      setScanOpen(true);
      searchParams.delete("scan");
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, status]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdkOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (status === "loading") {
    return (
      <div className="shell">
        <NightSky />
        <main className="stage">
          <div className="page">
            <LoadingBlock rows={3} label="Checking your session" />
          </div>
        </main>
      </div>
    );
  }

  if (status === "unreachable") {
    return (
      <div className="shell">
        <NightSky />
        <main className="stage">
          <div className="page" style={{ maxWidth: 720 }}>
            <StatePanel
              kind="error"
              title="PHANTOM can't reach its service"
              body="The local API isn't answering. Start it with npm run dev and try again."
              action={
                <Button variant="primary" onClick={() => void refresh()}>
                  Try again
                </Button>
              }
            />
          </div>
        </main>
      </div>
    );
  }

  if (status === "anon") return <SignInScreen />;

  return (
    <AuthedShell
      pathname={location.pathname}
      scanOpen={scanOpen}
      setScanOpen={setScanOpen}
      cmdkOpen={cmdkOpen}
      setCmdkOpen={setCmdkOpen}
    />
  );
}

function AuthedShell({
  pathname,
  scanOpen,
  setScanOpen,
  cmdkOpen,
  setCmdkOpen
}: {
  pathname: string;
  scanOpen: boolean;
  setScanOpen: (v: boolean) => void;
  cmdkOpen: boolean;
  setCmdkOpen: (v: boolean) => void;
}) {
  const reduced = useReduced();
  const assessment = useLatestAssessment();
  const findings = useFindings();
  const { signOut } = useAuth();

  const weakest = weakestProvenance([
    ...(findings.data ?? []).map((f) => f.provenanceClass),
    ...(assessment.data?.evidenceAndProvenanceIndex ?? []).map((e) => e.provenanceClass)
  ]);
  const isDemo = isSimulatedProvenance(weakest);
  const active = activeFor(pathname);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [pathname]);

  return (
    <div className="shell" data-route={active}>
      <NightSky scene={active} />
      <a href="#stage" className="skip-link">
        Skip to content
      </a>

      <header className="bar">
        <div className="bar-brand">
          <Link to="/app" className="wordmark" aria-label="PHANTOM, go to Overview">
            <svg viewBox="0 0 22 22" aria-hidden="true" className="wordmark-mark">
              <circle cx="11" cy="11" r="7.2" />
              <path d="M4.2 8.4a7.4 7.4 0 0 1 13.6 0" className="rim" />
            </svg>
            <span>PHANTOM</span>
          </Link>
          {isDemo && (
            <span className="demo-pill" title="You're exploring a demo workspace. Every record here is synthetic or planted, not a real person.">
              DEMO
            </span>
          )}
        </div>

        <LayoutGroup id="primary-nav">
          <nav className="bar-nav" aria-label="Primary">
            {DESTINATIONS.map((d) => (
              <NavLink key={d.id} to={d.to} end={d.id === "overview"} className="bar-link">
                {() => (
                  <>
                    <span>{d.label}</span>
                    {active === d.id && (
                      <motion.span
                        layoutId="bar-filament"
                        className="bar-filament"
                        transition={{ duration: reduced ? 0 : 0.5, ease: [0.16, 1, 0.3, 1] }}
                      />
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </LayoutGroup>

        <div className="bar-actions">
          <button type="button" className="bar-search" onClick={() => setCmdkOpen(true)} aria-label="Search PHANTOM (Command K)">
            <Icon name="search" />
            <kbd>⌘K</kbd>
          </button>
          <Button size="sm" variant="ghost" icon="scan" onClick={() => setScanOpen(true)} className="bar-scan">
            Run a scan
          </Button>
          <ProfileMenu active={active === "profile"} onSignOut={() => void signOut()} />
        </div>
      </header>

      <main id="stage" className="stage" tabIndex={-1}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={pathname}
            className="stage-inner"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 14, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none", transform: "none" } }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6, filter: "blur(6px)", transition: { duration: 0.18 } }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          >
            <ScreenBoundary resetKey={pathname}>
              <Outlet />
            </ScreenBoundary>
          </motion.div>
        </AnimatePresence>
      </main>

      <nav className="dock" aria-label="Primary (compact)">
        {DESTINATIONS.map((d) => (
          <NavLink key={d.id} to={d.to} end={d.id === "overview"} className="dock-link">
            <Icon name={d.icon} />
            <span>{d.short}</span>
          </NavLink>
        ))}
      </nav>

      {pathname !== "/app/copilot" && <Companion />}
      <ScanSheet open={scanOpen} onClose={() => setScanOpen(false)} />
      <CommandPalette open={cmdkOpen} onClose={() => setCmdkOpen(false)} onOpenScan={() => setScanOpen(true)} />
    </div>
  );
}

function ProfileMenu({ active, onSignOut }: { active: boolean; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof MouseEvent && (e.target as HTMLElement).closest(".profile-menu")) return;
      setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div className="profile-menu">
      <button
        type="button"
        className={`profile-trigger ${active ? "is-active" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Your profile and privacy"
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="user" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            className="profile-pop float-glass"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <Link role="menuitem" to="/app/profile" onClick={() => setOpen(false)}>
              <Icon name="lock" />
              Profile, consent & privacy
            </Link>
            <Link role="menuitem" to="/app/onboarding" onClick={() => setOpen(false)}>
              <Icon name="key" />
              Identifiers & services
            </Link>
            <button role="menuitem" type="button" onClick={onSignOut}>
              <Icon name="signout" />
              Sign out
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
