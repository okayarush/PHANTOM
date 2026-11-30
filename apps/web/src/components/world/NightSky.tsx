import { useEffect, useState } from "react";

/**
 * The fixed backdrop behind every screen: a night field with a low crimson horizon whose
 * altitude shifts per destination, so moving between screens feels like moving through one
 * world. As you scroll into content the horizon sets below the fold, so it never sits behind
 * text you are reading. Pure CSS; ambient drift stops under reduced motion.
 */
export function NightSky({ scene = "overview" }: { scene?: string }) {
  const [set, setSet] = useState(false);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setSet(window.scrollY > 120));
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", on);
    };
  }, []);
  return (
    <div className={`night-sky scene-${scene} ${set ? "is-set" : ""}`} aria-hidden="true">
      <div className="sky-dust" />
      <div className="sky-horizon" />
      <div className="sky-glow" />
      <div className="sky-grain" />
    </div>
  );
}
