# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Everyday individuals in India, mostly non-technical, who want to understand and protect their own digital identity. They arrive worried or curious ("what is out there about me, and could it be used against me?") and need plain language, not security jargon. A secondary audience evaluates the product through the demo workspace, which uses the same product experience.

## Product Purpose

PHANTOM discovers supported exposures of a person's identity anchors (email, phone, handle, domain) and declared services, connects them into an identity graph, analyses what combinations of individually harmless information could enable, maps the results to documented Indian threat patterns, and recommends prioritised defensive actions. Success: the user understands what is exposed, how it connects, why the combination matters, and what to do first.

Philosophy: Discover what is exposed. Understand how it connects. Analyse what those connections could enable. Strengthen your defences.

## Positioning

Not a breach checker or a cybersecurity dashboard. PHANTOM's mechanism is correlation: explaining how separate, seemingly harmless pieces of information combine into a concrete exposure (for example, one mobile number acting as the recovery key for email, bank, UPI and messaging), grounded in recorded evidence and a deterministic engine, with an AI companion that explains but never invents.

## Operating Context

Authenticated web app with five destinations: Overview, Identity Map, Correlation & Attack Intelligence (including the India threat scenario library), Defence Centre, Timeline. A persistent PHANTOM AI companion is available everywhere and is aware of what the user is currently looking at. Supporting flows: sign-in (email code / demo session), onboarding (consent, anchor verification, declared accounts), profile and privacy controls, scan runs. A public story page at `/`.

## Capabilities and Constraints

- Frontend-only redesign: backend, API contracts (`apps/web/src/api/types.ts`), identity resolution, graph, evidence/provenance, risk and scenario calculations, recommendations and counterfactuals, assessment history, and the LLM provider architecture are preserved.
- The deterministic intelligence engine is authoritative. AI explains and interprets validated intelligence; it must not invent evidence, assert unsupported facts, or upgrade confidence.
- Invariants N1–N16 hold (see repository `PROJECT_MEMORY.md`): no external exfiltration, Aadhaar never shown beyond last 4, redaction gates, consent required for scans, provenance shown honestly (N8 weakest provenance).
- Never fabricate findings, relationships, metrics, trends or history. With a single assessment, there is no trend: say so.
- Internal codes (R0–R4, K0–K3, V0–V3, T0–T4, RFM, ALA, provider classes, raw IDs) are translated into plain language in the UI; the codes may appear only in an expandable technical detail.
- Modelled outcomes are labelled as modelled, never as verified real-world change.
- Threat scenarios are defensive briefings, never attacker playbooks.

## Brand Commitments

- Name: PHANTOM (wordmark in capitals). AI companion: PHANTOM AI.
- User-pinned visual direction (binding, from the brief): deep black canvas (#050505) with charcoal surfaces and atmospheric gradients; vivid crimson (#FF303B) used selectively for important intelligence signals; elegant, crisp modern typography with strong hierarchy; glowing planetary horizons, subtle red illumination, layered depth; floating identity nodes, luminous pathways, spatial diagrams, custom illustrations; restrained glass, fine borders, soft light. Rich, autonomous ambient motion with reduced-motion support.
- Explicitly not: generic dark cybersecurity dashboard, repetitive cards, neon cyberpunk, hacker aesthetic, walls of text, unnecessary badges.
- Demo: one subtle `DEMO` indicator beside the logo; no DEMO DATA banners on every section, while evidence-level provenance stays accurate and reachable.

## Evidence on Hand

- Demo workspace "Aarav Demo" (fixtures/planted, scripts/seed-demo.ts): 4 verified anchors, 6 declared services, 2 synthetic findings, 15 correlation briefings, 12 India scenario briefings with verified official sources (I4C, NPCI, DoT, CERT-In, RBI, SEBI), 1 assessment (no history to compare).
- Raster illustrations in `apps/web/public/illustrations/` (hero horizon, six scenario plates, defence layers).
- No testimonials, customers, usage metrics or historical trends exist; none may be invented.

## Product Principles

1. Explain the connection, not just the item: every exposure is shown with what it connects to and why that matters.
2. Evidence before assertion: anything shown traces to a record, a declaration, or a clearly labelled model.
3. Plain words first, depth on demand: the technical record is always reachable, never in the way.
4. Honest about absence: unchecked is not safe; one assessment is not a trend.
5. Always end at an action the user can take.

## Accessibility & Inclusion

WCAG 2.2 AA contrast and keyboard access; full reduced-motion support (ambient loops stop, entrances collapse to fades); mobile performance budget for canvas/WebGL; Indian English copy, INR/+91 formats.
