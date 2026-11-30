# PHANTOM — AWS Migration Phase Report

| Phase | Scope | Status | Evidence / Notes |
|---|---|---|---|
| **Phase 0** | Repository Audit & Migration Plan | **Completed** | [AWS_MIGRATION_AUDIT.md](AWS_MIGRATION_AUDIT.md), [AWS_MIGRATION_PLAN.md](AWS_MIGRATION_PLAN.md) |
| **Phase 1** | Production Blockers (`B1`, `B2`, `B3`, `B5`, `B6`, `B9`) | **Completed & Verified** | `migrations/0004_session_rls_lookup.sql`, `pg-repositories.ts`, `client.ts`, `crypto.ts`, `daemon.ts`, `auth.ts`, `app.ts`, `server.ts`, `seed-demo.ts`; `tests/security/auth-rls-demo.test.ts` (5/5), `tests/privacy/key-provider.test.ts` (7/7) |
| **Phase 2** | Production Containerisation | **Artifacts Created (Build Pending Docker)** | `Dockerfile.backend`, `Dockerfile.web`, `docker-compose.yml`, `docker-compose.prod.yml`, `docker/nginx.conf`, `docker/Caddyfile`, `docker/postgres-init/01-init-roles.sh`, `.dockerignore`, `.env.example`; `apps/web` build + `bash -n` passed; live `docker compose build` blocked (`docker` not installed) |
| **Phase 3** | AWS Architecture & Cost/Provisioning Scripts | **Scripts Ready (Dry-Run)** | `scripts/aws/provision-free-tier.sh`, `ec2-bootstrap.sh`, `deploy-ec2.sh`, `rollback-ec2.sh`, `scripts/migrate.sh`, `backup-db.sh`, `restore-db.sh`; `bash -n` passed |
| **Phase 4–6** | Live AWS Provisioning, PG16 Migration & Public HTTPS Deploy | **Blocked on Host Tooling** | `aws` CLI, `docker`, and `psql` are not installed on this Mac |
| **Phase 7** | End-to-End & Live Smoke Verification | **Local Verified / Live AWS Pending** | `npm test` (68 passed, 1 skipped PG), `apps/web` tests (20/20), `verify:privacy`, `verify:release`, `demo:stage3`, `scripts/smoke-test.ts` (11/11 against live Fastify) |
| **Phase 8** | Hackathon Documentation Package | **Completed** | `AWS_ARCHITECTURE.md`, `AWS_BUILD_SUMMARY.md`, `AWS_OPERATIONS.md`, `AWS_DEPLOYMENT_REPORT.md`, `AWS_PHASE_REPORT.md` |

## Outstanding Actions to Go Live
1. Install Docker Desktop, AWS CLI v2, and `postgresql` client (`brew install awscli libpq` / Docker Desktop) and authenticate (`aws configure` or `aws sso login` for `ap-south-1`).
2. Run `docker compose up -d --build` locally to verify containers + live PostgreSQL 16 `AT-073`, then run `./scripts/aws/provision-free-tier.sh --execute` and `./scripts/aws/deploy-ec2.sh`.
