# PHANTOM — AWS Migration Audit (Phase 0)

- **Target Cloud & Region**: Amazon Web Services — `ap-south-1` (Mumbai)
- **Account Plan**: AWS Free account plan (new account)
- **Event Context**: Techfest 2026–27 Campus to Cloud Hackathon
- **Audit Scope**: Full repository inspection only; no application code, Dockerfiles, or AWS infrastructure were modified or provisioned.
- **Core Constraint**: Preserve all existing functionality and non-negotiable invariants (**N1–N16**: no live external exfiltration during analysis, Aadhaar zero-persistence, PostgreSQL 16 Row-Level Security tenant isolation, consent & anchor verification gates, compile-time connector allowlist, deterministic ALA, redaction gates, immutable audit ledger).

---

## 1. Existing Architecture

PHANTOM v3.1 is a TypeScript 5.7 modular-monolith monorepo (`apps/*`, `packages/*`, `migrations/`, `fixtures/`, `infrastructure/`).

### 1.1 Frontend (`apps/web`)
- **Framework & Tooling**: React `19.3.1`, Vite `8.4.0`, React Router `7.18.7`, TanStack Query `5.108.4`, Framer Motion `14.14.0`, TypeScript `7.0.2` (`@typescript/native-preview`), Fontsource variable fonts (`bricolage-grotesque`, `geist`, `geist-mono`).
- **Entry Point**: `apps/web/src/main.tsx` -> `apps/web/src/App.tsx`.
- **Dependency Isolation**: `apps/web` has its own `apps/web/package-lock.json` and is intentionally installed outside root npm workspaces (`npm install --workspaces=false --prefix apps/web` in `scripts/start-local.sh`).
- **Build & Start Commands**:
  - Build: `npm --prefix apps/web run build` (`tsc --noEmit -p tsconfig.json && vite build`), outputting a static SPA bundle to `apps/web/dist/`.
  - Dev server: `npm --prefix apps/web run dev` (`vite`), binding `5173` by default.
  - Dev Proxy (`apps/web/vite.config.ts`): Proxies `/api`, `/health`, and `/dev` to `PHANTOM_API_URL` (default `http://127.0.0.1:4000`). The comment in `vite.config.ts` explicitly notes that the Fastify API ships with CORS closed (`origin: false`), so same-origin proxying is required for the `httpOnly` session cookie (`phantom_session`) to work.

### 1.2 Backend API (`apps/api`)
- **Framework**: Fastify `5.2.1` with `@fastify/cookie` `11.0.2`, `@fastify/cors` `10.0.1` (`origin: false`), `@fastify/helmet` `13.0.1`, `@fastify/rate-limit` `10.2.2` (200 req/min default, in-memory store), Drizzle ORM `0.39.0`, `pg` `8.13.3`, Pino `9.6.0`, Zod `3.24.2`.
- **Entry Point**: `apps/api/src/server.ts` -> `buildApp()` in `apps/api/src/app.ts`.
- **Port & Host**: `PORT` (default `4000`), `HOST` (default `127.0.0.1`).
- **Start Command**: `npm --workspace @phantom/api run start` (`tsx src/server.ts`). There is no `tsc` build output for `apps/api`; it executes TypeScript directly via `tsx`.
- **Storage Mode Selection**: If `DATABASE_URL` is set, `server.ts` creates a `pg.Pool`, instantiates `createPgRepositories(pool)`, `PostgresJobQueue(pool)`, and `PostgresRecurringScanScheduler(pool)`, and calls `ensureTable()` on both queue/scheduler stores. If `DATABASE_URL` is unset, it silently falls back to `createInMemoryRepositories()` and `InMemoryJobQueue` (processing scans inline inside `POST /api/v1/me/scans`).

### 1.3 Background Workers & Schedulers (`apps/workers`)
- **Entry Point**: `apps/workers/src/daemon.ts`.
- **Start Command**: `npm run worker` (`npm --workspace @phantom/workers run start` -> `node --import tsx/esm src/daemon.ts`).
- **Execution Model**: Single long-running polling loop (`PHANTOM_WORKER_POLL_MS` default `1000` ms, clamped `250–60000`; `PHANTOM_WORKER_BATCH_SIZE` default `10`, clamped `1–100`) that:
  1. Calls `PostgresRecurringScanScheduler.dispatchDue(orchestrator, repos)` on `phantom_scan_schedules`.
  2. Calls `PostgresJobQueue.dequeue(BATCH_SIZE)` on `scan_connector_jobs` using `FOR UPDATE SKIP LOCKED` with a 5-minute lease and up to 5 retry attempts (`MAX_ATTEMPTS = 5`).
  3. Runs `ScanOrchestrator.processJob` and, once the scan reaches a terminal status (`succeeded`, `partial`, `failed`), calls `runWorkspaceAnalysisPipeline` imported directly from `../../api/src/services/analysis-pipeline.js`.
- **Local Dev Demo Server (`scripts/dev-demo-server.ts`)**: Used by `npm start` / `scripts/start-local.sh`. Runs in-memory repositories only, refuses `NODE_ENV=production`, seeds the "Aarav Mehta" synthetic demo workspace, runs an initial synthetic boot scan, and mounts `POST /dev/demo-session`.

### 1.4 Existing AWS CDK Blueprint (`infrastructure/`)
- `infrastructure/lib/phantom-stack.ts` defines a CDK v2 stack targeting `ap-south-1` with a 2-AZ VPC + NAT Gateways, ALB, ECS Fargate (placeholder `node:22-alpine` on port `3000`), RDS PostgreSQL 16, 4 inline placeholder Lambda functions + SQS + DLQ + EventBridge Scheduler, S3, KMS CMK, Secrets Manager, CloudWatch Enhanced Container Insights, and SES.
- **Audit Finding**: This CDK stack is **not deployable as-is**. It uses placeholder container/Lambda code, exposes port `3000` instead of `4000`, assumes SQS+Lambda workers instead of the implemented PostgreSQL `scan_connector_jobs` daemon (`apps/workers/src/daemon.ts`), and provisions paid/high-burn services (NAT Gateways, ALB, Fargate, KMS CMK, Secrets Manager) incompatible with a strict AWS Free account budget.

---

## 2. Component Inventory

| Component / Path | Runtime / Role | Persistent Data / Disk Dependencies | Notes |
|---|---|---|---|
| `apps/web` | Static React 19 SPA (`apps/web/dist/`) | None at runtime; served via reverse proxy | Must be built on Linux (or matching target) due to Vite 8 / TypeScript 7 native binaries |
| `apps/api` | Fastify 5 REST API (`tsx src/server.ts`, port `4000`) | Reads YAML/JSON catalogues from `packages/*` and `fixtures/` | Requires same-origin proxy for `httpOnly` cookie; uses in-memory `pendingChallenges` & rate-limit |
| `apps/workers` | Standalone PG queue & schedule daemon (`daemon.ts`) | Reads YAML/JSON catalogues & `fixtures/` | Imports `apps/api/src/services/analysis-pipeline.ts` directly |
| PostgreSQL 16 (`packages/db`, `migrations/`) | Primary relational store, RLS tenant isolation, job queue, schedules | Persistent data volume required (`pgdata`) | 33 tables, 24 with `FORCE ROW LEVEL SECURITY`, 0 extensions |
| `packages/domain`, `privacy`, `evidence`, `safety`, `connectors`, `resolution`, `graph`, `rfm`, `ala`, `controls`, `incident-signals`, `threat-scenarios`, `recommendations`, `observability`, `integrations`, `synthesis` | Workspace TS packages imported directly by `apps/api` and `apps/workers` | Read-only disk assets: `packages/rfm/models/*.yaml`, `packages/rfm/kfd/kfd-india-v1.yaml`, `packages/controls/catalogue/controls-india-v1.yaml`, `packages/threat-scenarios/catalogue/india-scenarios-v1.yaml`, `fixtures/planted/*.json`, `fixtures/connector-cassettes/*.json` | Resolved via `import.meta.url` relative paths (`fs.readFileSync`); must be present in backend container |
| `scripts/` | CLI utilities (`seed-demo.ts`, `reset-demo.ts`, `verify-privacy-invariants.ts`, `verify-release-gates.ts`) | Reads `fixtures/` | `dev-demo-server.ts` & `start-local.sh` are dev-only |
| `video/`, `tests/` | Remotion video assets & Vitest suites | Dev/CI only | Exclude from production container images |

### File Uploads & Local Filesystem
- **User File Uploads**: None. No `multipart` parser, upload endpoint, or S3 upload code exists in `apps/api` or `apps/web`. Per N2/N10 and `packages/incident-signals/src/triage.ts`, users are explicitly instructed never to upload OTPs, PINs, or identity documents.
- **Local Filesystem**: Read-only at runtime (YAML models/catalogues and JSON fixture cassettes). No runtime writes to local disk.

---

## 3. Deployment Blockers (Verified in Source)

1. **B1 — Critical RLS Failure on `sessions` Table (`packages/db/src/pg-repositories.ts` vs `migrations/0001_initial_schema.sql`)**:
   - `migrations/0001_initial_schema.sql` (lines 454, 476–482) enables `ALTER TABLE sessions ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` with policy `workspace_id = current_setting('app.workspace_id', true)`.
   - However, `sessions.findByTokenHash`, `sessions.updateLastReauth`, and `sessions.revoke` in `packages/db/src/pg-repositories.ts` (lines 188–211) query `rootDb` directly without setting `app.workspace_id` (since `workspaceId` is not yet known before looking up the session token hash).
   - **Impact**: Under any non-superuser PostgreSQL role (such as Amazon RDS `rds_superuser` or a least-privilege `phantom_app` role without `BYPASSRLS`), `findByTokenHash` returns `null` and **every authenticated API request fails with `401 UNAUTHORIZED`**.
2. **B2 — Worker Hard-Exits in `NODE_ENV=production` (`apps/workers/src/daemon.ts:23–25`)**:
   - `daemon.ts` explicitly throws `Error("The standalone worker currently requires a production KMS key-provider integration.")` whenever `process.env.NODE_ENV === "production"`.
   - Meanwhile, `apps/api/src/app.ts` uses `LocalDevKeyProvider` with `PHANTOM_ENVELOPE_KEY_HEX` and `PHANTOM_HMAC_KEY_HEX`.
3. **B3 — Auth Email Delivery (SES) Is Unimplemented (`apps/api/src/routes/auth.ts:44–57`)**:
   - `POST /api/v1/auth/magic-link` generates a random code when `PHANTOM_DEMO_OTP_STUB !== "true"`, stores its hash in `pendingChallenges`, and returns `{ delivery: "email_ses" }`, but **never calls Amazon SES or any SMTP/email transport** to deliver the code. Without `PHANTOM_DEMO_OTP_STUB=true` (or implementing email delivery), non-demo users cannot sign in.
4. **B4 — In-Memory Auth Challenges (`apps/api/src/routes/auth.ts:36`)**:
   - `pendingChallenges = new Map<string, PendingAuthChallenge>()` is process-local. Multi-instance API scaling without sticky sessions or API restarts during login will drop pending OTP challenges.
5. **B5 — `/dev/demo-session` Missing from Production API & Seeded Anchors Unreadable (`apps/web/src/api/auth.tsx`, `scripts/seed-demo.ts`)**:
   - The frontend `SignInScreen` ("Explore the demo workspace") calls `POST /dev/demo-session`, which is only mounted in `scripts/dev-demo-server.ts` and returns `404` on `apps/api/src/server.ts`.
   - Additionally, `scripts/seed-demo.ts` inserts placeholder ciphertext into `anchors.encrypted_value` rather than real `EnvelopeCipher` envelopes (unlike `dev-demo-server.ts`, which re-seals them at boot). Running a real scan on seeded PostgreSQL demo anchors will fail decryption unless `seed-demo.ts` seals them with `EnvelopeCipher`.
6. **B6 — Hardcoded `127.0.0.1` Bind Default, Missing Graceful Shutdown & Readiness Endpoint (`apps/api/src/server.ts`, `apps/api/src/app.ts`)**:
   - `HOST` defaults to `127.0.0.1` (must be overridden to `0.0.0.0` in containers).
   - `server.ts` has no `SIGINT`/`SIGTERM` handler calling `app.close()` and `pool.end()`.
   - `GET /health` only returns static JSON and does not verify PostgreSQL connectivity (`/ready`).
7. **B7 — `secure: true` Session Cookie Requires HTTPS in Production (`apps/api/src/routes/auth.ts:117`)**:
   - When `NODE_ENV=production`, `phantom_session` is set with `secure: true`. Serving over plain HTTP causes browsers to reject the cookie, breaking all authenticated flows.
8. **B8 — Missing Dockerfiles/Compose & Pre-existing Root `tsc` Errors**:
   - No `Dockerfile` or `docker-compose.yml` exists in the repository.
   - `apps/workers/src/daemon.ts` imports `../../api/src/services/analysis-pipeline.js` across app boundaries.
   - `PROJECT_MEMORY.md` notes pre-existing root `tsc --noEmit` errors in `apps/api/src/services/` (`correlation-intelligence.ts`, `identity-map-copilot.ts`), so containers should run via `tsx` (matching existing `start` scripts) rather than `tsc` compilation.
9. **B9 — `pg.Pool` TLS Configuration (`packages/db/src/client.ts`)**:
   - `createPgPool` passes `{ connectionString: url }` without explicit SSL options. Connecting to Amazon RDS PostgreSQL 16 (which enforces TLS by default) requires `ssl` configuration or `sslmode` handling.

---

## 4. Database Migration Requirements

- **Engine**: PostgreSQL 16 (`pg` `8.13.3` + `drizzle-orm` `0.39.0`).
- **Extensions**: None required. No `CREATE EXTENSION` statements exist in `migrations/`.
- **Migration Files (must run in numeric order with `ON_ERROR_STOP=1`)**:
  1. `migrations/0001_initial_schema.sql` — 26 tables, N1–N4/N8 CHECK constraints, `FORCE ROW LEVEL SECURITY` on 20 tenant tables.
  2. `migrations/0002_phase_i_j_intelligence_defence.sql` — 5 tables (`intelligence_assessments`, `exposure_lifecycle_records`, `advisory_intelligence_records`, `posture_snapshots`, `intervention_outcomes`), `FORCE ROW LEVEL SECURITY` on 4 tenant tables.
  3. `migrations/0003_worker_runtime.sql` — 2 operational tables (`scan_connector_jobs`, `phantom_scan_schedules`), no RLS.
  4. **Required New Migration (`0004_session_rls_lookup.sql`)**: Remediate **B1** so `sessions` lookup by `token_hash` works under `FORCE ROW LEVEL SECURITY` with a non-superuser DB role.
- **Role Separation (N3)**: Migrations run as DB admin/owner; `apps/api` and `apps/workers` must connect as a dedicated `phantom_app` role (`NOSUPERUSER NOBYPASSRLS`) so `FORCE ROW LEVEL SECURITY` is genuinely enforced.
- **Seeds & Resets**: `npm run seed:demo` (`scripts/seed-demo.ts`) and `npm run reset:demo` (`scripts/reset-demo.ts`).

---

## 5. Environment Variable Inventory (Names Only)

| Variable Name | Component(s) | Required | Sensitivity | Purpose / Notes |
|---|---|---|---|---|
| `NODE_ENV` | `api`, `workers`, `privacy` | Yes | Config | `production` enables `secure` cookies and strict key checks |
| `PHANTOM_ENV` | `api`, `infrastructure` | Yes | Config | `local`, `preview`, `demo`, or `production` |
| `PORT` | `api` | Optional (`4000`) | Config | Fastify listen port |
| `HOST` | `api` | Required in Docker (`0.0.0.0`) | Config | Defaults to `127.0.0.1` |
| `DATABASE_URL` | `api`, `workers`, `scripts` | Yes (PG mode) | Secret (contains DB creds) | PostgreSQL 16 connection string |
| `LOG_LEVEL` | `api`, `workers`, `observability` | Optional (`info`) | Config | Pino log level (body logging always disabled) |
| `PHANTOM_COOKIE_SECRET` | `api` | Yes in prod | Secret | `@fastify/cookie` signing secret (32+ chars) |
| `PHANTOM_ENVELOPE_KEY_HEX` | `api`, `workers` | Yes in prod | Secret | 64-char hex AES-256-GCM key |
| `PHANTOM_HMAC_KEY_HEX` | `api`, `workers` | Yes in prod | Secret | 64-char hex HMAC-SHA256 anchor lookup key |
| `PHANTOM_DEV_ENCRYPTION_KEY` | `privacy` (`LocalDevKeyProvider`) | Dev fallback | Secret | Alternative env key read by `LocalDevKeyProvider` |
| `PHANTOM_DEV_HMAC_KEY` | `privacy` (`LocalDevKeyProvider`) | Dev fallback | Secret | Alternative env HMAC key read by `LocalDevKeyProvider` |
| `PHANTOM_DEMO_OTP_STUB` | `api` | Demo only (`"true"`/`"false"`) | Config | Enables stubbed `123456` OTP challenge |
| `PHANTOM_WORKER_POLL_MS` | `workers` | Optional (`1000`) | Config | Poll interval in ms (`250–60000`) |
| `PHANTOM_WORKER_BATCH_SIZE` | `workers` | Optional (`10`) | Config | Max jobs claimed per poll (`1–100`) |
| `PHANTOM_API_URL` | `web` (dev Vite proxy only) | Dev only | Config | Not used in production static build |
| `GITHUB_PUBLIC_TOKEN` | `connectors` (`github_public`) | Optional | Secret | Higher GitHub API rate limit in live mode |
| `HIBP_API_KEY` / `HIBP_TEST_API_KEY` | `connectors` (`hibp_email`) | Optional | Secret | Have I Been Pwned API key in live mode |
| `INDIA_ADVISORIES_FEED_URL` | `connectors` (`official_india_advisories`) | Optional | Config | Live advisory feed URL override |
| `PHANTOM_LLM_ENABLED` | `api`, `safety` | Optional (`"false"`) | Config | Enables optional LLM explanation rewriting |
| `PHANTOM_LLM_PROVIDER` | `safety` | If LLM enabled | Config | `openai_compatible`, `gemini`, or `xai_responses` |
| `PHANTOM_LLM_ENDPOINT` | `safety` | If LLM enabled | Config | LLM HTTP endpoint URL |
| `PHANTOM_LLM_MODEL` | `safety` | If LLM enabled | Config | Model identifier |
| `PHANTOM_LLM_API_KEY` | `safety` | If LLM enabled | Secret | LLM API bearer/key |
| `CDK_DEFAULT_ACCOUNT`, `CDK_DEFAULT_REGION`, `PHANTOM_ENABLE_SCHEDULED_SCANS`, `PHANTOM_API_IMAGE_URI`, `PHANTOM_SES_SENDER_EMAIL` | `infrastructure` (CDK) | CDK only | Config | Used only if deploying `infrastructure/` CDK stack |

---

## 6. Deployment Approach Comparison

| Criteria | A. EC2 + Docker Compose | B. ECS on EC2 | C. ECS Fargate (+ ALB + RDS) | D. Hybrid (D1: EC2 + RDS / D2: CloudFront + EC2) |
|---|---|---|---|---|
| **Fit with Actual Repo** | **Exact match**: runs `apps/web` (Nginx/Caddy), `apps/api`, `apps/workers` (`daemon.ts`), and PG16 together with same-origin proxy | Good, but adds ECS agent, task definitions, ECR, and ALB/reverse-proxy complexity | Poor without refactoring: Fargate needs ALB, ECR, NAT/public subnets, and `daemon.ts` still polls PG | **D2 (CloudFront + EC2)** adds free HTTPS edge without needing a custom domain; **D1 (EC2 + RDS)** offloads PG backups |
| **AWS Free Account Plan Fit** | **Best**: single EC2 + EBS + optional CloudFront (`*.cloudfront.net`) | Moderate: ECS control plane is free, but ALB/ECR/CloudWatch add cost | **Poor**: Fargate vCPU/RAM, ALB, NAT Gateway, KMS, Secrets Manager burn credits fast | **D2: Best** (CloudFront Always Free 1TB); **D1**: depends on RDS Free eligibility |
| **Operational Complexity** | **Low**: single `docker compose up -d` | Medium-High | High | Low-Medium |
| **Same-Origin Cookie / CORS (`origin: false`)** | Native via Caddy/Nginx reverse proxy | Requires ALB path routing | Requires ALB path routing | Native via Caddy/Nginx (+ CloudFront forwarding `Host`/cookies) |
| **In-Memory Auth & Rate Limit** | Safe (single API container) | Safe if `desiredCount=1` | Breaks if scaled >1 task | Safe (single API container) |

---

## 7. Recommended & Alternative Architectures (`ap-south-1`)

### Recommended Architecture: Option A + Variant D2 (Single EC2 Docker Compose + CloudFront HTTPS)
- **Compute**: 1 EC2 instance in `ap-south-1` (`t3.small` 2 vCPU / 2 GB RAM recommended for comfortable builds & headroom; `t3.micro` or `t4g.micro` 1 GB RAM + 2 GB swap as lowest-cost fallback) with a `20–30 GB` encrypted `gp3` EBS volume.
- **Containers (Docker Compose)**:
  1. `web` (`nginx:1.27-alpine` or `caddy:2-alpine`): Serves static `apps/web/dist/` and reverse-proxies `/api/*`, `/health`, `/ready` (and `/dev/*` when `PHANTOM_ENV=demo`) to `api:4000` on the internal Docker bridge network. Preserves `origin: false` CORS and `httpOnly` + `Secure` cookies.
  2. `api` (`node:22-slim`): Runs `apps/api/src/server.ts` on internal port `4000` (`HOST=0.0.0.0`).
  3. `worker` (`node:22-slim`, same image): Runs `apps/workers/src/daemon.ts` polling `scan_connector_jobs` and `phantom_scan_schedules`.
  4. `postgres` (`postgres:16-alpine`): Internal network only (port `5432` never exposed publicly), persisted on encrypted EBS volume.
- **HTTPS Termination**:
  - **If no custom domain**: Put **Amazon CloudFront** in front of the EC2 origin (free `*.cloudfront.net` TLS certificate, Always Free 1 TB/month transfer), forwarding all methods, `Cookie` header, and query strings for `/api/*` and `/dev/*`.
  - **If a custom domain is available**: Use **Caddy** directly on EC2 for automatic Let's Encrypt HTTPS (no CloudFront needed).

### Alternative Lower-Cost / Managed-DB Architectures
- **Pure Lowest-Cost**: `t4g.micro` (ARM64) or `t3.micro` + 2 GB swap + Docker Compose + CloudFront (build images locally or on GitHub Actions to avoid 1 GB RAM build spikes).
- **Managed-DB Hybrid (Variant D1)**: Same EC2 Docker Compose for `web`, `api`, `worker`, pointing `DATABASE_URL` to a single-AZ `db.t4g.micro` / `db.t3.micro` Amazon RDS PostgreSQL 16 instance in `ap-south-1` (only if AWS Free account credits cover RDS).

---

## 8. Security Considerations (Preserving N1–N16)

- **N2 / N10 / N16 (Privacy & Logs)**: Pino `createSafeLogger` redacts sensitive keys and strips Aadhaar/PAN patterns; request/response body logging remains disabled. EBS volume encryption enabled at rest.
- **N3 (Tenant Isolation)**: API and Worker connect as non-superuser `phantom_app` (`NOSUPERUSER NOBYPASSRLS`) so PostgreSQL `FORCE ROW LEVEL SECURITY` cannot be bypassed.
- **N5 / SSRF Protection**: `packages/connectors/src/ssrf.ts` blocks RFC1918, loopback, and `169.254.169.254`. Additionally enforce **IMDSv2 required** (`HttpTokens: required`) on the EC2 instance.
- **Network Surface**: Security Group allows inbound `443` (and `80` for HTTP->HTTPS redirect) only — restricted to CloudFront managed prefix list if using CloudFront. **No public port `5432` or `4000`**. Prefer **AWS Systems Manager Session Manager** over opening SSH port `22`.
- **Secrets**: Generate fresh 64-char hex keys (`PHANTOM_ENVELOPE_KEY_HEX`, `PHANTOM_HMAC_KEY_HEX`) and `PHANTOM_COOKIE_SECRET` in AWS SSM Parameter Store (Standard parameters are free) or root-owned `chmod 600 .env` on EC2 (never committed to git).

---

## 9. Estimated Resource Requirements

| Service | Steady-State RAM | Peak RAM | CPU | Disk |
|---|---|---|---|---|
| `web` (Nginx/Caddy + static SPA) | 20–50 MB | 80 MB | < 0.1 vCPU | ~50 MB |
| `api` (Fastify + `tsx`) | 120–250 MB | 350 MB | 0.2–0.5 vCPU | ~450 MB (shared image) |
| `worker` (`daemon.ts` + `tsx`) | 100–200 MB | 350 MB | 0.2–0.5 vCPU | (shared image) |
| `postgres` (PostgreSQL 16) | 150–300 MB | 400 MB | 0.2–0.5 vCPU | 2–5 GB (growth) |
| **Total Runtime** | **~400–800 MB** | **~1.2 GB** | **1–2 vCPU** | **20–30 GB EBS gp3** |

*Note*: `vite build` + `npm ci` during Docker image builds can spike to ~1.5 GB RAM; if using a 1 GB RAM instance (`t3.micro`/`t4g.micro`), configure a 2 GB swap file or build images on GitHub Actions / local machine.

---

## 10. Services Requiring Eligibility / Pricing Verification on AWS Free Account Plan

Before provisioning in `ap-south-1` (Mumbai), verify the following in the new AWS Free account billing/free-tier console:
1. **Amazon EC2 (`t3.micro`, `t4g.micro`, `t3.small`) & EBS `gp3` (20–30 GB)**: Confirm which instance families are covered by Free Tier / Free-plan credits in `ap-south-1`.
2. **Amazon CloudFront**: Verify Always Free tier (1 TB data transfer out, 10M HTTP/HTTPS requests/month) is active on the new account.
3. **AWS Systems Manager (Parameter Store Standard & Session Manager)**: Confirm free standard parameter storage and Session Manager access.
4. **Amazon S3**: Verify 5 GB Standard storage free tier for encrypted daily `pg_dump` backups.
5. **Amazon RDS PostgreSQL 16 (`db.t4g.micro` / `db.t3.micro`)**: Only verify if choosing Variant D1 (Managed DB); otherwise avoided.
6. **Explicitly Avoided Services** (high credit-burn or paid-plan risk): NAT Gateways, Application Load Balancers (ALB), ECS Fargate, Multi-AZ RDS, KMS Customer Managed Keys (use AWS-managed EBS/S3 encryption instead), AWS Secrets Manager, CloudWatch Enhanced Container Insights, and Amazon SES production access (new accounts start in SES sandbox).
