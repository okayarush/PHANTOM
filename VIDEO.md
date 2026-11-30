# VIDEO.md — Reusable Cinematic Video Production System

A self-contained, project-independent playbook for producing high-craft cinematic product & technical demo videos with **Remotion**, **real-app deterministic capture**, **data-verified overlays**, and **frame-synced audio**.

This methodology was reverse-engineered from the **ANTICIPATE** 3-minute launch film (`1920×1080`, `30 fps`, `5,400 frames`) and generalized so any AI coding agent can drop `VIDEO.md` into a completely different repository and produce a comparable, studio-grade rendered video.

---

## Table of Contents

1. [Production Philosophy](#1-production-philosophy)
2. [Reference Architecture: How ANTICIPATE Was Built](#2-reference-architecture-how-anticipate-was-built)
3. [Universal Project Adaptation Workflow](#3-universal-project-adaptation-workflow)
4. [Technical Implementation Guide (Remotion)](#4-technical-implementation-guide-remotion)
5. [AI-Assisted & Procedural Asset Production](#5-ai-assisted--procedural-asset-production)
6. [Quality Assurance & Rendering Pipeline](#6-quality-assurance--rendering-pipeline)
7. [HOW TO USE THIS FILE IN ANOTHER PROJECT](#how-to-use-this-file-in-another-project)

---

## 1. Production Philosophy

Great product films are **narratives with visual proof**, not animated slide decks. Every design choice in this system serves clarity, emotional pacing, and technical credibility:

1. **Strong Opening Hook (0–20s):** Start with a human tension or relatable failure mode—a minimal, high-contrast visual (e.g., a blinking cursor typing a real user query) before revealing the product name or logo.
2. **Narrative-Driven Storytelling:** Structure the film as a multi-act arc rather than a feature checklist:
   - *Act 1 — The Hook & Question:* Establish the human problem and introduce the thesis.
   - *Act 2 — The Status Quo / Problem:* Show why conventional approaches fail, using restrained colour/desaturation and mechanical pacing.
   - *Act 3 — The Core Breakthrough:* Bring the real product on screen; reveal how it works step by step.
   - *Act 4 — The Moment of Truth (Edge Case / Stress Test):* Prove reliability under pressure (e.g., user changes mind mid-stream, failure recovery, safety gating).
   - *Act 5 — Depth & Generalization:* Show a second, harder real-world scenario (e.g., multilingual/noisy input) plus an editorial product/comparison reveal.
   - *Act 6 — Architecture & Verified Evidence:* Show the system pipeline and benchmark numbers pulled directly from code.
   - *Act 7 — The Future & Brand Reveal:* Drop narration, deliver a two-beat typographic thesis, and land on the brand mark and credits.
3. **Visual Variety & Intentional Transitions:** Mix macro typography, generative SVG motifs, live UI captures with virtual camera moves, data visualizations, and glassmorphic cards. Use **dip-through-black** between distinct chapters, and **continuous spatial carry-over** (e.g., shattering text tiles gathering and docking into the real app's search bar) when two acts form a cause-and-effect bridge.
4. **High-Quality Typography:** Pair a clean neo-grotesque display sans (with dramatic weight contrast: `200` light vs `700` bold) and a crisp monospace face for technical telemetry, labels, and timestamps. Reserve tight tracking (`-0.03em`) for large headlines and wide uppercase tracking (`0.16em–0.34em`) for metadata.
5. **Cinematic Composition & Reserved Screen Bands:** Never let UI captures, annotations, and captions collide. Divide the `1920×1080` canvas into disciplined zones:
   - **Top band (`0–150px`):** Monospace technical `Tag` annotations over a top gradient `Scrim`.
   - **Center stage (`150–860px`):** Primary visual (app window, diagrams, hero typography, cards).
   - **Bottom band (`860–1080px`):** Phrase-by-phrase `Captions` over a bottom gradient `Scrim`, plus a subtle corner `Note` (`14px` mono) for provenance/disclaimers.
6. **Motion That Communicates Meaning:** Never animate for decoration. Every motion encodes state:
   - Light threads (`SVG pathLength`) connect a spoken/typed word to the exact UI slot it updated.
   - An "eclipse" (desaturation + darkening) isolates a correction cue while dimming everything else.
   - A diagonal "blade" slash visualizes invalidation of stale state.
   - A 3D perspective camera (`perspective(3200px) scale() rotateX()`) directs attention to the active UI region without cropping context.
7. **Consistent Design Language:** Define one central token file (`theme.ts`) for palette, fonts, and act timings, plus one shared motif (e.g., a glowing horizon arc, glass surface style, subtle background grid, and procedural film grain) that recurs across acts to unify the film.
8. **Carefully Timed Narration & Captions:** Generate or record **one audio file per phrase** (`<id>.wav`) so caption entry/exit frames are computed mathematically from actual audio duration—never guessed by hand. Support inline emphasis (e.g., `*highlighted words*` rendered in the accent colour).
9. **Music & Sound Design That Reinforce the Story:** Treat audio as 50% of the perceived polish. Tie sound effects directly to the same frame triggers and DOM X-coordinates as the visuals (stereo panning follows element position; harmonic motifs mark key breakthroughs; sidechain ducking keeps narration crystal-clear).
10. **Strong Ending & Memorable Brand Reveal:** Let the final 10–15 seconds breathe without narration—music swells, the core thesis lands in bold typography, and the brand mark resolves cleanly over the recurring visual motif.

---

## 2. Reference Architecture: How ANTICIPATE Was Built

This section documents **only** what was genuinely implemented and observed in the ANTICIPATE video (`video/`).

### Directory Layout

```text
video/
├── package.json              # Remotion 4.0.547, kokoro-js, playwright, npm scripts
├── remotion.config.ts        # JPEG frames (q=95), chrome-for-testing executable
├── tsconfig.json             # Strict ES2022 + bundler resolution
├── stills.mjs                # Render chosen keyframes to out/stills/fNNNN.png
├── sheet.mjs                 # Assemble 2×4 contact sheets via Playwright (out/sheetN.png)
├── capture/
│   ├── export_data.py        # Exports real runs, metrics, topology → video/data/*.json
│   ├── capture.mjs           # Playwright + CDP frame-by-frame capture → public/app/
│   └── verify.py             # Asserts every hardcoded claim in annotations matches JSON
├── audio/
│   ├── script.json           # Phrase-by-phrase narration script with act & target frame
│   ├── tts.mjs               # Local Kokoro-82M TTS (with --audition & per-line takes)
│   ├── voice.py              # Trims silence, computes exact frame timings → voice.json + .srt
│   ├── check_voice.mjs       # Local Whisper ASR verification of every rendered WAV
│   ├── synth.py              # Procedural NumPy score, Foley, ducking, LUFS mastering
│   └── check_mix.py          # Verifies voice-over-bed dB margin and per-act effect audibility
├── data/                     # Generated JSONs (timeline inputs, capture boxes, metrics, voice)
├── public/
│   ├── app/<run>/NN_FF.jpg   # 2x Retina cropped app frames per word & animation frame
│   └── audio/
│       ├── soundtrack.wav    # Mastered 48 kHz stereo mix (-16 LUFS)
│       └── voice/<id>.wav    # Individual trimmed narration phrases
├── src/
│   ├── index.ts              # registerRoot(Root)
│   ├── Root.tsx              # Single <Composition id="Film" ... />
│   ├── timeline.json         # Single source of truth for FPS, act lengths, word frames
│   ├── theme.ts              # Colours, fonts, ACTS cumulative offsets, DURATION
│   ├── kit.tsx               # Shared primitives: ease, ramp, window_, mix, Horizon, Captions, Tag, Scrim, Grain
│   ├── data.ts               # Typed imports of video/data/*.json
│   ├── AppShot.tsx           # Virtual 3D camera + frame-accurate Img playback + SVG Threads
│   ├── Tiles.tsx             # Shattered glass word tiles (bridging Act 2 → Act 3)
│   ├── ProductArt.tsx        # Reuses app's own SVG generator directly in Remotion
│   ├── Film.tsx              # Sequences all 7 acts with Dip transitions, Grain, and <Audio>
│   └── scenes/Act1.tsx..Act7.tsx
└── out/
    ├── anticipate-draft.mp4  # Final H.264 + AAC 320k faststart render
    ├── anticipate.srt        # Subtitles generated from voice.json
    ├── narration.md          # Timestamped narration script
    ├── stems/                # music.wav, effects.wav, voice.wav for mix QA
    ├── stills/ & sheet*.png  # Visual QA contact sheets
    └── voice-auditions/      # Candidate TTS voice samples
```

### What Was Actually Used vs. Not Used

| Feature / Technique | Used in ANTICIPATE? | Notes from Implementation |
| :--- | :--- | :--- |
| `<Composition>`, `<Sequence>`, `<AbsoluteFill>`, `<Img>` | **Yes** | Core Remotion layout and sequencing |
| `<Audio>` from `@remotion/media` | **Yes** | Plays single mastered `soundtrack.wav` across `Film.tsx` |
| `useCurrentFrame()`, `interpolate()`, `Easing.bezier()`, `random()`, `staticFile()` | **Yes** | All motion via custom `ramp()`, `window_()`, `mix()` helpers |
| Virtual 3D camera (`viewAt`, `focus`) | **Yes** | CSS `perspective(3200px) scale() rotateX() rotateY()` driven by captured DOM bounding boxes |
| Playwright + CDP animation scrubbing (`capture.mjs`) | **Yes** | Freezes CSS/Web animations (`Animation.setPlaybackRate(0)`), scrubs 24 frames/word at `deviceScaleFactor: 2` |
| Procedural SVG + Canvas (`Horizon`, `Threads`, `Grain`) | **Yes** | SVG `pathLength` light threads; 256×256 procedural noise jittered per frame |
| Local TTS (`kokoro-js`) + Whisper ASR check (`@huggingface/transformers`) | **Yes** | Offline, reproducible voiceover with automated intelligibility verification |
| Procedural Python/NumPy score & Foley (`synth.py`) | **Yes** | Zero external samples; chord progression, arps, kicks, risers, whooshes, sidechain ducking, `-16 LUFS` mastering |
| `@remotion/transitions` | **No** | Replaced by custom `Dip` wrapper and spatial tile-docking carry-over |
| `spring()` | **No** | Replaced by deterministic `Easing.bezier(0.16, 1, 0.3, 1)` ramps |
| `<Video>` / `<OffthreadVideo>` | **No** | Replaced by frame-indexed `<Img>` sequences captured via Playwright CDP for exact frame-to-audio lock |

---

## 3. Universal Project Adaptation Workflow

When you drop `VIDEO.md` into a new repository, execute these 11 steps in order:

1. **Inspect the New Project:** Read `README.md`, architecture docs, `package.json` / `pyproject.toml`, core source modules, UI routes/components, test suites, and benchmark outputs.
2. **Understand the Product First:** Identify the core problem the software solves, what makes it technically distinct, what real data/metrics exist, and what live UI or CLI flows can be demonstrated.
3. **Define Audience & Purpose:** Determine who is watching (e.g., hackathon judges, enterprise buyers, open-source developers) and the target runtime (typically `90–180s` at `1920×1080`, `30 fps`).
4. **Develop Narrative & Storyboard:** Map the product onto a 5-to-7-act narrative arc (Hook → Problem → Core Solution → Stress Test/Edge Case → Depth/Comparison → Verified Evidence → Brand Reveal). Write the phrase-by-phrase narration script (`script.json`) early—narration paces the edit.
5. **Establish Visual Identity from the Project:** Extract the new project's actual colour palette, typography, logo/mark, and UI aesthetic. Do **not** copy ANTICIPATE's obsidian/crimson/Λ branding unless the new project uses them.
6. **Plan Scenes, Transitions, Motion & Sound:** Assign each act a primary visual mode (macro type, live UI capture, diagram, data chart, editorial card), plan transitions (dip vs. continuous carry-over), and map key emotional/technical beats to sound cues.
7. **Implement in Remotion:** Scaffold `video/` with `timeline.json` as the single source of truth, `export_data` scripts for real metrics/runs, deterministic UI/asset capture, `kit.tsx` primitives, scene components, and audio pipeline.
8. **Render Drafts & Contact Sheets:** Run data verification (`verify.py`), render keyframe stills (`stills.mjs` + `sheet.mjs`), and render the full `.mp4` draft.
9. **Review the Actual Rendered Output:** Inspect the contact sheets *and* watch/inspect the rendered `.mp4` end-to-end. Check audio stem separation, LUFS loudness, and ASR transcription.
10. **Fix Issues:** Adjust frame offsets in `timeline.json`, fix any overlapping text/scrims, tune camera zoom targets, or re-generate mispronounced TTS lines.
11. **Final Export:** Re-run verification and render the final H.264 + AAC `faststart` MP4.

---

## 4. Technical Implementation Guide (Remotion)

### 4.1 Project Setup & Dependencies

Minimal `video/package.json` dependencies for Remotion v4:

```json
{
  "dependencies": {
    "@remotion/bundler": "4.0.547",
    "@remotion/cli": "4.0.547",
    "@remotion/media": "4.0.547",
    "@remotion/renderer": "4.0.547",
    "react": "19.2.0",
    "react-dom": "19.2.0",
    "remotion": "4.0.547"
  },
  "devDependencies": {
    "@types/react": "19.2.2",
    "playwright": "^1.56.1",
    "typescript": "5.9.3"
  }
}
```

In `remotion.config.ts`, configure JPEG frame rendering (`95` quality) and point to a known Chromium executable if running offline/sandboxed:

```ts
import {Config} from '@remotion/cli/config';
Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(95);
Config.setChromeMode('chrome-for-testing');
```

### 4.2 Composition & Single-Source Timeline (`timeline.json`)

Keep all act durations and key event frames in `src/timeline.json` so **both** TypeScript scenes (`theme.ts`) and Python/Node audio scripts (`voice.py`, `synth.py`) read the exact same frame numbers:

```json
{
  "fps": 30,
  "acts": [
    {"name": "01 Hook", "frames": 450},
    {"name": "02 Problem", "frames": 600}
  ],
  "act2Events": [60, 140, 220]
}
```

Compute cumulative start frames in `src/theme.ts`:

```ts
import timeline from './timeline.json';
export const FPS = timeline.fps;
export const ACTS = timeline.acts.map((a, i, all) => ({
  ...a,
  from: all.slice(0, i).reduce((n, x) => n + x.frames, 0),
}));
export const DURATION = ACTS.reduce((n, a) => n + a.frames, 0);
```

And assemble in `src/Film.tsx`:

```tsx
export const Film = () => (
  <AbsoluteFill style={{background: C.bg, color: C.fg, fontFamily: FONT}}>
    {ACTS.map((a, i) => {
      const Scene = SCENES[i];
      return (
        <Sequence key={a.name} name={a.name} from={a.from} durationInFrames={a.frames}>
          <Dip i={i} frames={a.frames}>
            <Scene />
          </Dip>
        </Sequence>
      );
    })}
    <Grain />
    <Audio src={staticFile('audio/soundtrack.wav')} />
  </AbsoluteFill>
);
```

### 4.3 Frame-Based Animation, Interpolation & Easing

Use three tiny, composable helpers in `src/kit.tsx` instead of repeating `interpolate()` boilerplate:

```ts
import {Easing, interpolate} from 'remotion';

export const ease = Easing.bezier(0.16, 1, 0.3, 1);

/** 0 -> 1 between frames a and b, eased and clamped. */
export const ramp = (f: number, a: number, b: number, e: (t: number) => number = ease) =>
  interpolate(f, [a, b], [0, 1], {easing: e, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

/** Visible between frames a and b with soft d-frame fade edges. */
export const window_ = (f: number, a: number, b: number, d = 12) =>
  ramp(f, a, a + d) * (1 - ramp(f, b - d, b));

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
```

### 4.4 Transitions: Dip-Through-Black vs. Continuous Carry-Over

- **Dip-Through-Black:** Wrap each `<Sequence>` in `<Dip i={i} frames={a.frames}>` using `FADE_IN` / `FADE_OUT` boolean arrays (e.g., 12-frame linear fade).
- **Continuous Spatial Carry-Over:** Set `FADE_OUT[i] = false` and `FADE_IN[i + 1] = false` when an element from Act `i` physically transforms into the opening of Act `i + 1` (e.g., scattered word tiles in Act 2 gathering and scaling down into the exact `[x, y]` coordinates of the app's search bar in Act 3).

### 4.5 Deterministic Real-App Capture & Virtual 3D Camera

Rather than screen-recording a live browser (which suffers from dropped frames, variable network timing, and audio desync), capture the real UI deterministically:

1. **Freeze time & animations** in Playwright (`await page.clock.install()` and CDP `Animation.setPlaybackRate({playbackRate: 0})`).
2. **Scrub each step** for `N` frames at `30 fps` (`scrub(f * 1000 / 30)`), cropping `#window` at `deviceScaleFactor: 2` into `public/app/<run>/<step>_<frame>.jpg`.
3. **Export DOM bounding boxes** (`getBoundingClientRect()` relative to `#window`) into `data/capture.json`.
4. **Drive a Virtual Camera** in `AppShot.tsx` using `viewAt(f, keys)` and `focus(box, scale, targetX, targetY)` so the camera smoothly pans, zooms, and tilts (`perspective(3200px) scale(...) rotateX(...)`) onto the exact UI element being narrated—and draw SVG `Threads` from word boxes to slot boxes using those exact coordinates.

### 4.6 Captions, Tags & Scrims

Drive captions directly from `data/voice.json` (generated by `voice.py`), reserving the bottom band and supporting `*accent*` spans:

```tsx
export const Captions: React.FC<{act: number}> = ({act}) => {
  const f = useCurrentFrame();
  return (
    <>
      {voice.lines
        .filter((l) => l.act === act && f >= l.captionFrom && f < l.captionTo)
        .map(({captionFrom: a, captionTo: b, text, id}) => (
          <div key={id} style={{position: 'absolute', left: 160, right: 160, bottom: 44, height: 124, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', fontSize: 48, fontWeight: 600, opacity: window_(f, a, b, 6)}}>
            <div style={{maxWidth: 1400, translate: `0px ${(1 - ramp(f, a, a + 14)) * 18}px`}}>
              {text.split('*').map((part, i) => (
                <span key={i} style={{color: i % 2 ? C.accent : C.fg}}>{part}</span>
              ))}
            </div>
          </div>
        ))}
    </>
  );
};
```

### 4.7 Optional Remotion Techniques (Not Used in ANTICIPATE)

Depending on the target project, you may optionally add:
- `spring()` from `remotion` for bouncy UI cards or physical micro-interactions.
- `@remotion/transitions` (`TransitionSeries`) for wipes/slides if you don't need custom spatial carry-over.
- `<OffthreadVideo>` if integrating pre-recorded external camera footage or 3D renders.
- `@remotion/three` for 3D product hardware showcases.

### 4.8 Rendering & Export Commands

```bash
# 1. Export real data & verify all hardcoded claims
npm run data && npm run verify

# 2. Capture real app frames & bounding boxes (with app server running)
npm run capture

# 3. Generate TTS takes, compute caption timings, and synthesize/master audio
npm run voice

# 4. Preview interactively in Remotion Studio
npm run studio

# 5. Render contact-sheet stills for fast visual QA
npm run stills

# 6. Render final H.264 + AAC 320k MP4 with faststart
remotion render src/index.ts Film out/untrimmed.mp4 --crf=18 --concurrency=6 && \
remotion ffmpeg -v error -i out/untrimmed.mp4 -c:v copy -c:a aac -b:a 320k -t <duration_sec> -movflags +faststart -y out/final.mp4 && \
rm out/untrimmed.mp4
```

---

## 5. AI-Assisted & Procedural Asset Production

Keep the asset pipeline **tool-agnostic and local-first**—never require paid APIs, while allowing upgrades to external tools if the user already has them.

| Asset Type | Recommended Approach | Consistency, Naming & Storage |
| :--- | :--- | :--- |
| **Cinematic Backgrounds** | Procedural SVG gradients/arcs, CSS radial glows, subtle grid masks, and 256×256 canvas `Grain` | Match `theme.ts` tokens; `1920×1080` (`16:9`) |
| **Product Visuals / Mockups** | Reuse the app's own SVG/component art directly (e.g., `ProductArt.tsx`) or clean vector mockups | Wrap in `glass` cards with consistent `borderRadius` & shadows |
| **Interface Footage** | Playwright + CDP frame-by-frame capture at `2×` Retina (`deviceScaleFactor: 2`), `quality: 93` JPEG | Store in `public/app/<run>/<step>_<frame>.jpg`; metadata in `data/capture.json` |
| **Diagrams & Charts** | Data-driven SVG (`<polyline>`, `<circle>`, `<line>`) reading `data/metrics.json` or `data/catalogue.json` | Never hardcode chart coordinates or benchmark numbers in TSX |
| **Narration (Voiceover)** | Local **Kokoro-82M** (`kokoro-js`) with `--audition` to pick the best voice, or fallback to OS TTS (`say`) / human mic takes | `48 kHz mono 16-bit WAV` per phrase: `audio/takes/<id>.wav` → trimmed to `public/audio/voice/<id>.wav` |
| **Music & Sound Effects** | Procedural NumPy/SciPy synthesis (`synth.py`) or DAW/royalty-free stems, sidechain-ducked under `voice`, mastered to `-16 LUFS` | `48 kHz stereo 16-bit WAV`: `public/audio/soundtrack.wav` + `out/stems/{music,effects,voice}.wav` |

**Key Audio Rules:**
- Separate pronunciation overrides (`"say": "Agent X"`) from display captions (`"text": "Underneath is *AgentX:*"`).
- Verify every TTS phrase with local ASR (e.g., Whisper via `@huggingface/transformers`) so mispronounced words are caught before rendering.
- Duck music (`~70%`) and effects (`~64%`) smoothly around voice presence (`0.25s` window + Hanning smoothing), and converge on `-16 LUFS` via `ffmpeg loudnorm`.

---

## 6. Quality Assurance & Rendering

Never declare a video "done" after a single render. Run this verification loop:

1. **Data & Claim Verification (`verify.py`):** Assert every number, step index, and product ID mentioned in `Tag` annotations and `script.json` matches the exported `data/*.json` files.
2. **Keyframe Contact Sheets (`stills.mjs` + `sheet.mjs`):** Render 12–16 critical frames (hooks, transitions, zoomed UI, edge-case beats, data cards, end card) into `2×4` contact sheets and visually inspect every cell for:
   - Text clipping, awkward line wraps, or collisions between UI, `Tag`, and `Captions`.
   - Scrim opacity (captions must remain legible over bright UI elements).
   - Visual hierarchy and alignment.
3. **Audio & Mix Verification (`check_voice.mjs` + `check_mix.py`):**
   - Confirm `100%` of narration lines transcribe cleanly.
   - Check narration-over-bed dB margin per phrase (target comfortable positive SNR), per-act effect audibility, zero clipping/limiter abuse, and clean silence at head/tail.
   - Confirm `-16 LUFS` integrated loudness and safe true peak (`< -1.0 dBTP`).
4. **Full Video Playback Inspection:** Watch/inspect the complete rendered `.mp4` end-to-end (checking `ffprobe` streams, duration, audio sync, no black frames, no missing `staticFile()` assets, no jarring cuts).
5. **Fix & Re-Render:** Any visual, timing, or audio defect triggers a targeted fix and a fresh full render + verification pass.

**Definition of Done:**
- `verify.py` passes `100%` of claims.
- `check_voice.mjs` and `check_mix.py` pass with clean intelligibility and mix headroom.
- Contact sheets and full `.mp4` playback show zero black frames, zero missing assets, zero overlapping captions/annotations, and smooth transitions from first frame to final brand card.

---

## HOW TO USE THIS FILE IN ANOTHER PROJECT

When `VIDEO.md` is placed in a new repository, follow these instructions as your **mandatory video-production standard**:

1. **Do NOT build a slide deck or stop at a storyboard.** Your deliverable is a **rendered, verified `.mp4` video** (plus its Remotion source in `video/`).
2. **Do NOT redesign or modify the main application UI** unless a tiny, non-invasive hook (like a deterministic port or existing preset) is strictly required for capture.
3. **Do NOT copy ANTICIPATE's branding, colours, logo, or story.** Derive the visual identity, palette, typography, and narrative arc from the new project's actual codebase, docs, and purpose.
4. **Execute the 11-step workflow in Section 3:**
   - Read the repo first (`README`, source, UI, tests/benchmarks).
   - Write a narrative script (`audio/script.json`) and master timeline (`src/timeline.json`).
   - Export real data/metrics (`export_data`) and capture real UI/product visuals deterministically (`capture.mjs` or equivalent).
   - Build the Remotion composition (`src/Film.tsx` + `src/scenes/` + `src/kit.tsx`) with reserved `Tag` and `Captions` bands, meaningful motion, and intentional transitions.
   - Generate/record phrase-level narration, verify transcription, and mix music + sound effects to `-16 LUFS`.
   - Run `stills.mjs` + `sheet.mjs`, inspect the contact sheets and full `.mp4`, fix every defect, and re-render until the Definition of Done in Section 6 is met.
