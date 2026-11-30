# PHANTOM — Persistent Project Memory

- **Canonical Root**: `/Users/okayarush/PROJECTS/PHANTOM`
- **Specification**: `PHANTOM_PRD_v3.1_India_Threat_Coverage.md`
- **Protocol File**: `PROJECT_MEMORY.md` (Mandatory canonical memory for all AI coding agents)
- **Last Updated**: `2026-11-30` (frontend redesign, demo investigation, landing)

---

## 1. Project Purpose & Core Invariants

PHANTOM v3.1 is an India-focused personal digital exposure, identity threat-coverage, and predictive defence intelligence platform. It processes personal identity anchors (Aadhaar, PAN, Indian mobile numbers, emails, EPFO/UAN, UPI handles) against synthetic and authorized threat evidence models without violating privacy.

### Non-Negotiable Invariants (N1–N16)
- **N1 (Zero External Exfiltration)**: No live external network calls to third-party data providers or unvetted endpoints during scan analysis.
- **N2 (Aadhaar Zero-Persistence)**: Raw Aadhaar numbers must never be stored on disk, logged, or retained in database tables. Strictly salt-hashed with HMAC-SHA256 (`aadhaar_hash`), truncated to last 4 digits for UI display, or encrypted in volatile memory with workspace key.
- **N3 (Tenant & Workspace Isolation)**: Strict PostgreSQL 16 Row-Level Security (`RLS`) with `workspace_isolation` across all 20+ tenant-owned tables via `withWorkspaceContext`.
- **N4 (Consent Enforcement & Ownership)**: Active, unrevoked consent with verified identity anchors required before initiating any scan.
- **N5 (Compile-Time Allowlist)**: Connectors and threat sources must be declared in compile-time allowlists; rogue scrapers rejected with `CONNECTOR_NOT_ALLOWLISTED`.
- **N6 (Deterministic ALA & Model Governance)**: K0–K3 and R0–R4 resilience classification must follow deterministic decision tables with version-pinned RFM/KFD models.
- **N8 (Anchor Verification Guard)**: Unverified anchors cannot be attached to scan requests.
- **N10 (Redaction Gates)**: Sensitive fields (full Aadhaar, plaintext passwords, unredacted account numbers) blocked by the redaction gate before persistence or API emission.
- **N16 (Immutable Audit Ledger)**: All consent grants, revocations, and data exports must produce immutable audit log entries.

---

## 2. Monorepo Architecture & Package Map

```
/Users/okayarush/PROJECTS/PHANTOM/
├── apps/
│   ├── api/                 # Fastify REST API server (auth, anchors, scans, assessments, intelligence)
│   ├── web/                 # WS8 React/Vite UI frontend (in progress)
│   └── workers/             # Background scan orchestration & lifecycle pipeline workers
├── packages/
│   ├── domain/              # Core domain entities, interfaces, branded IDs, errors, contracts
│   ├── db/                  # Drizzle ORM schema, Pg/In-memory repositories, RLS client, deletion
│   ├── privacy/             # Aadhaar masking/hashing, PII redaction gates, cryptographic helpers
│   ├── evidence/            # Claim extraction, evidence models, source ingest normalization
│   ├── safety/              # Guardrails, consent ownership validation, LLM prompt sanitizers
│   ├── connectors/          # Connector interfaces, synthetic fixtures, compile-time allowlist
│   ├── resolution/          # Indic multi-script transliteration, phonetic folding, T0–T4 claim resolver
│   ├── graph/               # Bitemporal entity-exposure graph, possession chain blast radius
│   ├── rfm/                 # Generic Indian provider RFM YAML models, KFD v1.1.0 loader
│   ├── ala/                 # Deterministic ALA evaluation engine (K0–K3, R0–R4, UNMODELLABLE)
│   ├── controls/            # Security controls catalog & defensive capability mappings
│   ├── incident-signals/    # Telemetry and incident detection signal processing
│   ├── threat-scenarios/    # ITSL v2.1 India threat scenarios (32 YAML scenarios) & advisory matcher
│   ├── recommendations/     # Predictive counterfactuals, posture drift, prioritisation, intervention tracker
│   ├── observability/       # Structured logging, metrics, audit trail dispatchers
│   ├── integrations/        # External integration wrappers (mocked/isolated per N1)
│   └── synthesis/           # Cross-source correlation, relationship analysis, composite risk calculation
├── migrations/
│   ├── 0001_initial_schema.sql                      # 26-table initial schema with RLS & N1–N4/N8 constraints
│   └── 0002_phase_i_j_intelligence_defence.sql      # Phase I/J schema extensions
├── docs/
│   ├── PRD_v3.1_phase_h_synthesis_addendum.md       # Phase H Intelligence Synthesis spec
│   └── PRD_v3.1_phase_i_j_addendum.md               # Phase I & J Intelligence & Defence spec
└── tests/
    ├── unit/                # Unit test suites (resolution, ala, itsl)
    ├── integration/         # Integration test suites (provenance monitoring)
    ├── privacy/             # Privacy invariant test suites (redaction gates)
    └── security/            # Security test suites (consent ownership, LLM safety)
```

---

## 3. Important Architectural Decisions

1. **Search Discovery vs. Identity Resolution Decoupling**:
   - Search discovery is strictly name-frequency-blind.
   - Hardcoded name-frequency classification (`COMMON_INDIAN_NAME_TOKENS`) removed from identity resolution authority (`phantom-resolver-v2.1.0`).
   - Name-only matches are preserved uniformly as low-confidence `T3 candidate` records.
   - Insufficient evidence remains `T4 candidate` (never auto-marked `contradicted` or `rejected_namesake`).
   - Only user-explicit `rejected_by_user` decisions persist across scans.
2. **Multi-Script Indic Name Normalisation**:
   - Supports 9 Indic scripts: Devanagari, Kannada, Tamil, Telugu, Bengali, Gurmukhi, Gujarati, Malayalam, Odia.
   - Handles phonetic folding (Hindi/Marathi schwa deletion, v/w, sh/s/shh folding) and South Indian naming conventions (initial-first vs initial-last).
3. **Anchor-First Tiered Identity Resolution (T0–T4)**:
   - `T0`: Cryptographic anchor match (HMAC-SHA256 Aadhaar, E.164 phone, canonical email).
   - `T1`: High-confidence multi-point correlation (e.g., PAN + DOB or Phone + Name).
   - `T2`: Moderate-confidence correlation (e.g., Email handle + Partial name + City).
   - `T3`: Low-confidence name match with missing disambiguators.
   - `T4`: Candidate claim with insufficient corroboration.
4. **Bitemporal Relational Graph & Blast Radius**:
   - Graph tracks both `valid_from`/`valid_to` (world time) and `asserted_at`/`retracted_at` (system knowledge time).
   - Computes possession-chain blast radius for SIM swap / mobile hub compromise to downstream banking and UPI exposure.
5. **Phase I & J Integration**:
   - `reconcileExposureLifecycle` unifies scan findings and updates lifecycle statuses (`new`, `active`, `mitigated`, `reopened`).
   - `computePostureEvolution` tracks defensive posture drift and intervention efficacy across consecutive assessments.

---

## 4. Current Implementation State

| Component / Layer | Implementation Status | Test / Verification Evidence | Notes |
| :--- | :--- | :--- | :--- |
| **Domain Contracts** | Implemented (`packages/domain`) | Verified in monorepo builds | Complete TypeScript strict contracts |
| **PostgreSQL Schema & RLS** | Implemented (`migrations/0001`, `0002`) | DDL verified; RLS tested via in-memory & SQL audit | 26 tables, workspace RLS on 20 tenant tables |
| **Database Repositories** | Implemented (`packages/db`) | Unit & integration tests pass | Both Pg and InMemory repo implementations |
| **Privacy & Redaction** | Implemented (`packages/privacy`) | `npm run verify:privacy` PASS, `redaction-gate.test.ts` PASS (6/6) | Invariants N2, N10, N16 strictly enforced |
| **Resolution Engine** | Implemented (`packages/resolution`) | `resolution-ala.test.ts` PASS (8/8) | Multi-script Indic normalisation & T0–T4 resolver |
| **Temporal Graph** | Implemented (`packages/graph`) | Verified in demo stage 3 | Bitemporal edge building & blast radius |
| **RFM & KFD v1.1.0** | Implemented (`packages/rfm`) | `npm run verify:release` PASS | 8 India provider classes, strict Zod schema |
| **ALA Evaluator** | Implemented (`packages/ala`) | `resolution-ala.test.ts` PASS (8/8) | K0–K3, R0–R4, UNMODELLABLE |
| **Threat Scenarios (ITSL)** | Implemented (`packages/threat-scenarios`) | `itsl.test.ts` PASS (14/14) | 32 India-specific threat scenarios |
| **Recommendations & Posture** | Implemented (`packages/recommendations`) | Verified in demo stage 3 | Drift, predictive counterfactuals, intervention tracking |
| **Synthesis Engine** | Implemented (`packages/synthesis`) | Verified in demo stage 3 | Cross-source correlation & composite risk |
| **Fastify API Server** | Implemented (`apps/api`) | `consent-ownership.test.ts` PASS (6/6) | Fastify routes with schema validation & auth |
| **Worker Orchestration** | Implemented (`apps/workers`) | `demo:stage3` PASS | Pipeline execution & lifecycle reconciliation |
| **Frontend Web App (WS8)** | Implemented (`apps/web`) — "Night orbit" redesign (2026-11-30) | web typecheck PASS, build PASS, vitest 19/19 | See §8 for the full frontend record |

---

## 5. Verification & Test Evidence

Command execution results as of **2026-11-30**:

1. **Vitest Test Suite (`npm test`)**:
   - Result: **7 test files passed, 56 tests passed, 1 skipped (57 total)**
   - Suites:
     - `tests/security/llm-safety.test.ts`: 10/10 passed (includes `AT-065` xAI Grok Responses API adapter + ungrounded span fallback)
     - `tests/unit/resolution-ala.test.ts`: 8/8 passed
     - `tests/unit/itsl.test.ts`: 14/14 passed
     - `tests/privacy/redaction-gate.test.ts`: 6/6 passed
     - `tests/integration/provenance-monitoring.test.ts`: 10 passed, 1 skipped (skipped: requires live Postgres)
     - `tests/integration/user-journeys.test.ts`: 1/1 passed (end-to-end verification of Identity Map discovery, Copilot multi-finding consequence, and Defence Centre/Timeline recording)
     - `tests/security/consent-ownership.test.ts`: 7/7 passed (includes `AT-066` evidence-grounded Identity Map & Copilot consent gating)

2. **Web App (`@phantom/web`) Verification**:
   - `npm --workspace @phantom/web run typecheck`: **PASSED** (0 errors)
   - `npm --workspace @phantom/web run build`: **PASSED**
   - `npm --workspace @phantom/web test`: **9/9 passed** (`apps/web/src/test/phantom.test.tsx`)

3. **Privacy Invariant Check (`npm run verify:privacy`)**:
   - Result: **PASSED**
   - Verified: Invariants N2 (Aadhaar non-persistence), N10 (redaction gates), N16 (audit integrity) across `migrations/`, `packages/`, `apps/`, `fixtures/`.

4. **Release Gate Check (`npm run verify:release`)**:
   - Result: **PASSED**
   - Verified: Invariants N1 (no network exfiltration), N6 (deterministic ALA), and YAML model validation.

5. **Synthetic Pipeline Cycle (`npm run demo:stage3`)**:
   - Result: **PASSED** (`providerNetworkCalls`: 0, `aadhaarPersisted`: false)

6. **Live Browser Visual QA (Blocked)**:
   - Chrome DevTools visual inspection at `1440×900`, `1280×800`, and `390×844` could not run (`DevToolsActivePort` ENOENT — Chrome remote debugging not active).

---

## 8. Frontend Experience (2026-11-30 redesign)

### Visual world & product record
- `apps/web/PRODUCT.md` holds product truth (users, positioning, honesty constraints, pinned brand direction).
- Direction contracts: `apps/web/.impeccable/surfaces/src-app-tsx.md` (authenticated app, "Night orbit") and `src-story-storypage-tsx.md` (landing, hand block print).
- Design system: `src/styles/world.css` (tokens #050505 / #FF303B / warm ink, Bricolage Grotesque display, Geist UI, Geist Mono for literal values), `shell.css`, `companion.css`, `orbit.css`, `parts.css`, `case.css`, one file per screen in `styles/screens/`. Old stylesheets and visuals were deleted.
- Unused deps removed: three, @react-three/fiber, gsap, @fontsource-variable/inter.

### Authenticated app
- Shell: top bar (wordmark + single `DEMO` pill, 5 destinations with crimson filament, search, scan, profile menu), mobile dock, `NightSky` backdrop whose horizon sets on scroll.
- PHANTOM AI companion (`components/Copilot.tsx`): docked column ≥1280px (collapsible to rail), floating eclipse + sheet below; context-aware ("Looking at …"), `ask(question, context)` lets any screen ask a question directly; answers pass through `plain()`; source chips deduped by platform.
- Signature visuals: `components/world/IdentityOrbit.tsx` (canvas + DOM nodes, signal transit along real relationships), `SignalPaths.tsx` (measured luminous paths), `CaseFile.tsx`, `FirstLight.tsx`, `scenario-art.tsx` (6 raster plates + drawn emblems; no image reused for the wrong scam).
- Plain-language layer: `lib/intel.ts` (engine codes → words, hubs, briefing grouping); investigation layer: `lib/investigation.ts` (records → ≤5 ranked connections with Verified / Inferred / Assumed, scenarios and defences, all derived from API data).
- Destinations: Overview (briefing + case files + footprint), Identity Map (explorable orbit, filters, detail panel, hypothesis feedback), Correlation & Threats (engine convergence stories, case files `#cases`, India threat library `#<scenarioKey>`), Defence Centre (layered rings, ranked plan path with "Weakens: connection" links, simulator, assumptions, message check), Timeline (flight log; scheduled checks marked, no projections).
- Landing `/` (`src/story/StoryPage.tsx`, `StoryScene.tsx`, `styles/screens/story.css`): night-horizon scroll story (hero horizon plate, pinned "How it works" scene, scam plates, principles, close). A block-print redesign was tried and reverted at the user's request on 2026-11-30.

### Demo investigation (data, not engine rewrites)
- Persona "Aarav Mehta" (fictional; RFC 2606 `.example` identifiers): `aarav@aaravmehta.example`, `+91-90000-00001`, `@aaravbuilds`, `aaravmehta.example`; services labelled as user declarations (Personal email, Jio, PhonePe, HDFC Bank NetBanking, WhatsApp, LinkedIn).
- `fixtures/planted/aarav-demo.json`: illustrative PLANTED records citing real platform domains (github.com, linkedin.com, reddit.com, web.archive.org, meetup.com, justdial.com); every excerpt says it is illustrative and URIs are platform roots only (never a person's page).
- `fixtures/planted/synthetic-dossier.json`: SYNTHETIC modelled assumptions (caller-ID, attribute aggregation).
- `fixtures/connector-cassettes/dns_security_posture.json`: added `aaravmehta.example` (DMARC missing). Old cassette entries kept for tests.
- `scripts/dev-demo-server.ts`: consent covers planted_demo, synthetic_dossier, dns_security_posture; runs one real scan in **synthetic** mode at boot (cassette connectors stamp REAL in cached mode, so the demo must never use cached).
- Small engine fixes: DNS adapter now emits `spfMissing/dmarcMissing/caaMissing` (keys the claim extractor reads); copilot (`apps/api/src/services/identity-map-copilot.ts`) gained grounded intents (lose phone, evidence, verified vs assumed, how identifiers connect, greatest combined risk, break dependency) citing evidence records; route passes `evidence`.
- Replaced the unverifiable CERT-In advisory URL (`CICA-2026-3492`, not present on cert-in.org.in) with `https://www.cert-in.org.in/` in the scenario/controls catalogues and triage.

### Resilience
- `components/ScreenBoundary.tsx` wraps each destination so one screen's render error shows an error state instead of blanking the app. Correlation briefings without an `id` (cross-source discoveries) get a stable id in `useCorrelationIntelligence`.

### Verification (2026-11-30)
- Root vitest 56 passed / 1 skipped; web vitest 20/20; `verify:privacy` PASS; `verify:release` PASS; web typecheck + build PASS.
- Live visual QA via Playwright (playwright-core + local chromium, scratchpad scripts) at 1440×900 and 390×844 for all destinations, companion Q&A, map selection, reduced motion, keyboard focus, and the landing scroll sequence. No console errors.
- Link check of every URL the app displays: all official sources 200 except npci.org.in (WAF rejects automated browsers) and linkedin.com (bot challenge); `dns.google/resolve` returns 400 without its query (host shown only).
- First finish review (app): disposition `fix`; most items addressed (counts wording, crimson-as-decoration on headlines, timeline honesty, companion plain language, source dedupe, horizon behind text, mobile AI button). Open: orbit label collisions on dense maps, Correlation flow still uses bordered piece boxes, companion "Looking at" defaults to assessment on Defence/Timeline until an item is chosen.

## 6. Known Issues & Environmental Blockers

1. **Live PostgreSQL 16 Test Suite (`AT-073`)**:
   - Integration tests verifying raw PostgreSQL RLS enforcement and SQL constraint triggers require a running PostgreSQL 16 instance (`DATABASE_URL`).
   - On the current host environment, neither PostgreSQL nor Docker daemon is running locally. In-memory repositories are used for offline testing.

---

## 7. Outstanding Tasks & Next Steps

1. **WS8 Web Frontend (`apps/web`)**:
   - Root `tsc --noEmit` reports pre-existing type errors in apps/api services (correlation-intelligence.ts, identity-map-copilot.ts outside the new intent block); web typecheck is clean.
   - Engine quirk: some counterfactuals return lower protection after an action (e.g. SIM PIN lock lowers Messaging); the Defence UI shows them as returned. Investigate in packages/recommendations.
   - Write DESIGN.md from the shipped world (impeccable documenter).
2. **Phase H/I/J Formal Test Authoring**:
   - Author dedicated unit tests for `packages/synthesis/src/cross-source-discovery.ts` and `packages/recommendations/src/intervention-tracker.ts`.
3. **Live Database Verification**:
   - Run `migrations/0001_initial_schema.sql`..`0004_session_rls_lookup.sql` against a live PostgreSQL 16 instance when a database environment is provided.

---

## 9. AWS Migration & Deployment Readiness (2026-11-30)

- **Target Architecture**: Single EC2 (`ap-south-1`, AWS Free plan) running `docker-compose.prod.yml` (`web` Nginx reverse proxy + `api` + `worker` + `postgres:16-alpine` on encrypted `25 GB` EBS `gp3`), S3 encrypted backups, optional CloudFront/Caddy TLS.
- **Phase 1 Fixes Implemented & Verified**:
  - `migrations/0004_session_rls_lookup.sql` + `packages/db/src/pg-repositories.ts` (`SECURITY DEFINER` session lookup/reauth/revoke preserving `FORCE ROW LEVEL SECURITY`).
  - `packages/db/src/client.ts` (optional `DATABASE_SSL` / `PGSSLMODE=require` TLS).
  - `packages/privacy/src/crypto.ts` + `apps/workers/src/daemon.ts` + `apps/api/src/app.ts` (`EnvKeyProvider`, `resolveKeyProviderFromEnv` rejecting missing/malformed/dev-fallback keys in `NODE_ENV=production`).
  - `apps/api/src/routes/auth.ts` (`503 OTP_DELIVERY_NOT_CONFIGURED` when stub disabled and no email transport), `apps/api/src/app.ts` (`GET /ready`, gated `POST /dev/demo-session` for `PHANTOM_ENV=demo` + `PHANTOM_DEMO_MODE_ENABLED=true`), `apps/api/src/server.ts` (`SIGINT`/`SIGTERM` shutdown), `scripts/seed-demo.ts` (real `EnvelopeCipher` sealing).
- **Container & AWS Artifacts**: `Dockerfile.backend`, `Dockerfile.web`, `docker-compose.yml`, `docker-compose.prod.yml`, `docker/nginx.conf`, `docker/Caddyfile`, `docker/postgres-init/01-init-roles.sh`, `.env.example`, `scripts/migrate.sh`, `scripts/backup-db.sh`, `scripts/restore-db.sh`, `scripts/aws/*.sh`, `scripts/smoke-test.ts`, plus `AWS_MIGRATION_AUDIT.md`, `AWS_MIGRATION_PLAN.md`, `AWS_ARCHITECTURE.md`, `AWS_BUILD_SUMMARY.md`, `AWS_OPERATIONS.md`, `AWS_DEPLOYMENT_REPORT.md`, `AWS_PHASE_REPORT.md`.
- **Verification**: `npm test` (9 files, 68 passed, 1 skipped PG), `apps/web` test (20/20) + build, `verify:privacy`, `verify:release`, `demo:stage3`, and `scripts/smoke-test.ts` (11/11 against live Fastify) all PASSED.
- **Host Blocker**: `docker`, `aws` CLI, and `psql` are not installed on this Mac, so live Docker builds and live AWS provisioning remain pending host tooling installation.

---

## 10. Direct AWS SDK v3 Service Integrations (2026-11-30)

- **Strategy Pivot**: Integrated AWS SDK v3 (`@aws-sdk/client-sts`, `@aws-sdk/client-s3`, `@aws-sdk/client-cloudwatch-logs`, `@aws-sdk/client-bedrock-runtime`) directly into `apps/api` and `apps/web` using the default IAM credential chain (`ap-south-1` default).
- **Backend (`apps/api/src/services/aws-services.ts`, `apps/api/src/routes/aws.ts`, `apps/api/src/routes/intelligence.ts`)**:
  - `redactForAwsExport` strips Aadhaar, PAN, emails, phones, tokens, and raw fields before any S3/CloudWatch export (N2/N10).
  - `PhantomS3ReportArchive`: workspace-scoped S3 report archive (`PutObject` `AES256`, `ListObjectsV2`, `GetObject` with `403` cross-workspace guard).
  - `PhantomCloudWatchTelemetry`: structured PII-free telemetry (`PutLogEvents`, `GetLogEvents`).
  - `BedrockLlmAdapter`: optional `ConverseCommand` adapter wired into `DefensiveReasoningService` when `PHANTOM_BEDROCK_ENABLED=true` (consent-gated, verbatim `sourceSpan` grounding).
  - Routes: `/api/v1/me/aws/status`, `/api/v1/me/aws/reports/archive`, `/api/v1/me/aws/reports`, `/api/v1/me/aws/reports/retrieve`, `/api/v1/me/aws/telemetry/emit`, `/api/v1/me/aws/telemetry/logs`.
- **Frontend (`apps/web/src/screens/Profile.tsx`, `hooks.ts`, `types.ts`)**: Added **AWS cloud integrations** section (`#aws`) with live probe, S3 archive/retrieve, CloudWatch emit/logs, and Bedrock status.
- **Verification**: `npm test` (10 files, 73 passed, 1 skipped PG), `apps/web` test (20/20) + build, `verify:privacy`, `verify:release` all PASSED. Live AWS calls via `scripts/verify-aws-integrations.ts` await IAM credentials on this host (`CredentialsProviderError`).
