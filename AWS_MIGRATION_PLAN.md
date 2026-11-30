# PHANTOM — AWS Migration Plan

- **Target Architecture**: Single EC2 (`ap-south-1`, Mumbai) running Docker Compose (`web` reverse proxy + `api` + `worker` + PostgreSQL 16 on encrypted EBS), fronted by Amazon CloudFront (or Caddy + custom domain) for HTTPS.
- **Guiding Principle**: Least unnecessary code changes, lowest practical cost on an AWS Free account plan, zero loss of functionality, and full preservation of **N1–N16**.
- **Status**: Phase 0 Audit complete — **awaiting approval before starting Phase 1**.

---

## 1. Ordered Migration Phases

### Phase 1: Pre-Migration Blocker Remediation (Minimal Code Changes)
1. **Fix `sessions` RLS Lookup (Blocker B1)**:
   - Add `migrations/0004_session_rls_lookup.sql` with a `SECURITY DEFINER` lookup function (or scoped token-hash lookup) and update `packages/db/src/pg-repositories.ts` (`sessions.findByTokenHash`, `updateLastReauth`, `revoke`) so authentication works under `FORCE ROW LEVEL SECURITY` with a non-superuser `phantom_app` role.
2. **Unblock Worker Key Provider in Production (Blocker B2)**:
   - Update `apps/workers/src/daemon.ts` so `NODE_ENV=production` succeeds when explicit, non-default 64-char hex keys (`PHANTOM_ENVELOPE_KEY_HEX` and `PHANTOM_HMAC_KEY_HEX`) are provided (while still rejecting hardcoded dev fallback keys).
3. **Demo Mode & Auth Parity for Hackathon Deployment (Blockers B3 & B5)**:
   - Mount `POST /dev/demo-session` (or `/api/v1/auth/demo-session`) inside `apps/api/src/app.ts` **strictly gated** by `PHANTOM_ENV === "demo"` and `PHANTOM_DEMO_OTP_STUB === "true"`.
   - Update `scripts/seed-demo.ts` to seal seeded demo anchors with `EnvelopeCipher` and align consent connector IDs so real scans run on PostgreSQL demo workspaces.
4. **Container Readiness & Graceful Shutdown (Blockers B6 & B9)**:
   - Add `SIGINT`/`SIGTERM` handlers in `apps/api/src/server.ts` (`app.close()` + `pool.end()`).
   - Add `GET /ready` in `apps/api/src/app.ts` executing `SELECT 1` against PostgreSQL when `DATABASE_URL` is configured.
   - Add optional SSL config in `packages/db/src/client.ts` (`DATABASE_SSL=true` / `sslmode=require`) for RDS compatibility if Variant D1 is used.

### Phase 2: Containerisation & Local End-to-End Verification
1. Add `.dockerignore`, `Dockerfile.backend`, `Dockerfile.web`, `docker/nginx.conf`, `docker-compose.yml`, `docker-compose.prod.yml`, `.env.example`, `scripts/migrate.sh`, and `scripts/backup-db.sh`.
2. Bring up the full 4-container stack locally (`postgres`, `api`, `worker`, `web`).
3. Run `0001`–`0004` migrations, verify `phantom_app` RLS enforcement, run `npm test` (including live-PG `AT-073`), `npm run verify:privacy`, and `npm run verify:release`.

### Phase 3: AWS Provisioning (`ap-south-1` Mumbai)
1. Verify AWS Free account plan eligibility for EC2 (`t3.small` or `t3.micro`/`t4g.micro`), EBS `gp3`, CloudFront, SSM, and S3.
2. Launch EC2 instance in `ap-south-1` with:
   - Encrypted `20–30 GB` `gp3` root EBS volume.
   - **IMDSv2 required** (`HttpTokens: required`).
   - IAM instance profile with SSM Session Manager + SSM Parameter Store read + S3 backup bucket write (least privilege).
   - Security Group allowing inbound `80`/`443` only (no public `5432`, `4000`, or open `22`).
3. Create CloudFront distribution pointing to the EC2 origin (free `*.cloudfront.net` HTTPS) or configure Caddy with a custom domain.
4. Store generated secrets (`PHANTOM_COOKIE_SECRET`, `PHANTOM_ENVELOPE_KEY_HEX`, `PHANTOM_HMAC_KEY_HEX`, PostgreSQL passwords) in SSM Parameter Store (Standard).

### Phase 4: Database Migration & Demo Seeding on AWS
1. Start `postgres` container and initialize `phantom_app` (`NOSUPERUSER NOBYPASSRLS`) role.
2. Run `scripts/migrate.sh` (`0001` through `0004`) with `ON_ERROR_STOP=1`.
3. Verify RLS policies across all 24 tenant tables.
4. Optionally run `npm run seed:demo` (with `DATABASE_URL` set) for the hackathon "Aarav Mehta" demo workspace.

### Phase 5: Deployment, TLS & Smoke Validation
1. Pull/build `api`, `worker`, and `web` containers and run `docker compose -f docker-compose.prod.yml up -d`.
2. Verify `/health` and `/ready` via HTTPS.
3. Configure daily cron job (`scripts/backup-db.sh`) piping `pg_dump` to encrypted S3 (or local EBS snapshot).
4. Execute the full Validation Checklist (§6).

### Phase 6: Optional Post-Hackathon Hardening
- Implement `KmsKeyProvider` using AWS KMS (`@aws-sdk/client-kms`).
- Implement Amazon SES email delivery in `apps/api/src/routes/auth.ts` (after exiting SES sandbox).
- Move `pendingChallenges` from in-memory `Map` to PostgreSQL to support multi-replica API scaling.
- Reconcile or retire `infrastructure/lib/phantom-stack.ts` if moving to ECS Fargate + RDS.

---

## 2. Files to Modify & Add

### Existing Files to Modify (Minimal Scope)
| File | Change | Reason |
|---|---|---|
| `packages/db/src/pg-repositories.ts` | Update `sessions.findByTokenHash`, `updateLastReauth`, `revoke` to use `0004` RLS-safe lookup / `withWorkspaceContext` | Fixes Blocker **B1** under non-superuser DB role |
| `packages/db/src/client.ts` | Add optional TLS (`PGSSLMODE` / `DATABASE_SSL`) support in `createPgPool` | Fixes Blocker **B9** for RDS hybrid option |
| `apps/api/src/server.ts` | Add `SIGINT`/`SIGTERM` graceful shutdown (`app.close()`, `pool.end()`) | Fixes Blocker **B6** |
| `apps/api/src/app.ts` | Add `GET /ready` DB check; mount demo-session route only when `PHANTOM_ENV === "demo"` & `PHANTOM_DEMO_OTP_STUB === "true"` | Fixes Blockers **B5** & **B6** |
| `apps/workers/src/daemon.ts` | Allow `NODE_ENV=production` when explicit non-default 64-hex `PHANTOM_ENVELOPE_KEY_HEX` & `PHANTOM_HMAC_KEY_HEX` are set | Fixes Blocker **B2** |
| `scripts/seed-demo.ts` | Seal seeded demo anchors with `EnvelopeCipher` instead of placeholder text | Fixes Blocker **B5** for PG demo scans |

### New Files to Add
- `migrations/0004_session_rls_lookup.sql`
- `.dockerignore`
- `Dockerfile.backend` (shared image for `api` and `worker`)
- `Dockerfile.web` (multi-stage Vite build + Nginx/Caddy proxy)
- `docker/nginx.conf`
- `docker-compose.yml` & `docker-compose.prod.yml`
- `.env.example` (variable names only)
- `scripts/migrate.sh` & `scripts/backup-db.sh`

---

## 3. Dockerisation Plan

- **`.dockerignore`**: Exclude `node_modules`, `apps/web/node_modules`, `apps/web/dist`, `.git`, `video`, `tests`, `.env*`, `.DS_Store`, `*.log`.
- **`Dockerfile.backend` (`node:22-slim`)**:
  - Copy root `package.json`, `package-lock.json`, and `package.json` for `apps/api`, `apps/workers`, and all `packages/*`.
  - Run `npm ci --ignore-scripts` (or `npm ci`), then copy `apps/api`, `apps/workers`, `packages`, `fixtures`, `migrations`, `scripts`, `tsconfig*.json`.
  - Run as non-root `node` user.
  - Shared by `api` (`HOST=0.0.0.0`, `npx tsx apps/api/src/server.ts`) and `worker` (`node --import tsx/esm apps/workers/src/daemon.ts`) so the cross-app import (`apps/workers` -> `apps/api/src/services/analysis-pipeline.ts`) and YAML/JSON disk paths (`packages/rfm/models`, `packages/controls/catalogue`, `packages/threat-scenarios/catalogue`, `fixtures/`) resolve identically.
- **`Dockerfile.web` (Multi-stage)**:
  - **Stage 1 (`node:22-slim`)**: Copy `apps/web/package.json` and `apps/web/package-lock.json`, run `npm ci --workspaces=false` (installs Linux native binaries for Vite 8 and TypeScript 7), copy `apps/web/`, and run `npm run build`.
  - **Stage 2 (`nginx:1.27-alpine`)**: Serve `apps/web/dist` on port `80` with SPA `try_files $uri $uri/ /index.html;`, proxy `/api/`, `/health`, `/ready` (and `/dev/` when demo enabled) to `http://api:4000`, and forward `Host`, `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto`.
- **`postgres` (`postgres:16-alpine`)**:
  - Named volume `pgdata` mounted on encrypted EBS; bound strictly to internal Docker bridge network; initialized with `phantom_app` (`NOSUPERUSER NOBYPASSRLS`).

---

## 4. Database Migration Plan

1. **Apply Ordered DDL**:
   ```bash
   for f in migrations/0001_initial_schema.sql migrations/0002_phase_i_j_intelligence_defence.sql migrations/0003_worker_runtime.sql migrations/0004_session_rls_lookup.sql; do
     psql "$DATABASE_ADMIN_URL" -v ON_ERROR_STOP=1 -f "$f"
   done
   ```
2. **Enforce Least Privilege (N3)**:
   - Grant `USAGE` on schema `public` and `SELECT, INSERT, UPDATE, DELETE` on all tables to `phantom_app` (`NOSUPERUSER NOBYPASSRLS`).
   - `DATABASE_URL` used by `api` and `worker` connects as `phantom_app`.
3. **Verify RLS & Tables**:
   - Confirm all 33 tables exist and `pg_class.relrowsecurity = true` + `relforcerowsecurity = true` on all 24 tenant tables.
   - Run `AT-073` live PostgreSQL tests against the local containerized DB before AWS deploy.
4. **Demo Seeding / Reset**:
   - Seed: `npm run seed:demo` (uses `DATABASE_URL`).
   - Reset: `npm run reset:demo` (exercises `executeWorkspaceDeletion` and writes `workspace_deletion_ledger`).

---

## 5. Deployment & Rollback Plan

### Initial Deployment
1. Provision EC2 (`ap-south-1`), attach encrypted EBS `gp3`, configure Security Group & CloudFront.
2. Install Docker + Docker Compose plugin on EC2; pull repository.
3. Populate `.env` (`chmod 600`) from SSM Parameter Store.
4. Start `postgres`, run `scripts/migrate.sh` (`0001`–`0004`), optionally run `seed:demo`.
5. Build/pull images and run `docker compose -f docker-compose.prod.yml up -d`.

### Updates & Rollback
- **Update**: Run `scripts/backup-db.sh` -> tag current images `:prev` -> build new images -> apply additive SQL migrations -> `docker compose -f docker-compose.prod.yml up -d --no-deps api worker web` -> verify `GET /ready`.
- **Rollback**:
  - **App-only regression**: Re-tag `:prev` images and `docker compose up -d --no-deps api worker web`.
  - **Database migration issue**: Stop `api` and `worker`, restore pre-deploy `pg_dump` backup, and restart `:prev` containers.

---

## 6. Validation Checklist

- [ ] **Infra & Network**: EC2 IMDSv2 enforced; ports `5432` and `4000` unreachable from public internet; HTTPS active with valid TLS certificate.
- [ ] **Database & RLS (N3)**: `api` and `worker` connect as `phantom_app` (`NOSUPERUSER NOBYPASSRLS`); `AT-073` live-PG RLS isolation test passes.
- [ ] **Privacy & Release Gates (N1, N2, N6, N10, N16)**: `npm run verify:privacy`, `npm run verify:release`, `npm test`, and `npm --prefix apps/web test` all pass.
- [ ] **Health & Readiness**: `GET /health` returns `200` and `GET /ready` confirms PostgreSQL connectivity.
- [ ] **Auth & Cookies**: Sign-in (demo session and/or OTP stub) sets `phantom_session` (`HttpOnly; Secure; SameSite=Lax`) over HTTPS and persists across page reloads.
- [ ] **Async Worker Pipeline**: Creating a scan via `POST /api/v1/me/scans` enqueues a row in `scan_connector_jobs`; `worker` container claims, executes, and runs `runWorkspaceAnalysisPipeline` to completion.
- [ ] **Frontend Flows**: Landing `/`, Overview, Identity Map + Copilot Q&A, Correlation & Threats, Defence Centre, and Timeline load with zero console/5xx errors.
- [ ] **Deletion & Logs**: Workspace deletion records a `workspace_deletion_ledger` entry; container logs contain zero Aadhaar, PAN, tokens, OTPs, or request/response bodies.
