# PHANTOM v3.1 — Local Setup & AWS Deployment Guide

## 1. Prerequisites

- Node.js 22+ and npm
- PostgreSQL 16 (for local database mode; optional for in-memory test/demo validation)
- AWS CLI + AWS CDK v2 (for cloud deployment)

## 2. Local PostgreSQL 16 Setup

1. Create a local PostgreSQL 16 database:
   ```bash
   createdb phantom
   ```
2. Apply the schema migrations in numeric order (stop on the first SQL error):
   ```bash
   for migration in migrations/0001_initial_schema.sql migrations/0002_phase_i_j_intelligence_defence.sql migrations/0003_worker_runtime.sql; do
     psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration"
   done
   ```
3. Set local environment variables (example for local/demo):
   ```bash
   export DATABASE_URL="postgres://postgres:postgres@localhost:5432/phantom"
   export NODE_ENV="development"
   export PHANTOM_ENV="local"
   export PHANTOM_DEMO_OTP_STUB="true"
   export PHANTOM_ENVELOPE_KEY_HEX="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
   export PHANTOM_HMAC_KEY_HEX="fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210"
   export LOG_LEVEL="info"
   ```

## 3. Environment Variables Reference

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | For PG mode | PostgreSQL 16 connection string. When unset, CLI demo scripts and guarded DB tests run in-memory / report skipped live-PG checks. |
| `NODE_ENV` | Recommended | `development`, `test`, or `production`. Enables secure cookies and strict key requirements in `production`. |
| `PHANTOM_ENV` | Recommended | `local`, `preview`, `demo`, or `production` (§21.2). |
| `PHANTOM_DEMO_OTP_STUB` | Demo/Local | Set `"true"` to allow stubbed OTP verification in local/demo environments. Never log OTP codes. |
| `GITHUB_PUBLIC_TOKEN` | Optional | GitHub token for higher rate limits on `github_public` live connector. |
| `HIBP_API_KEY` / `HIBP_TEST_API_KEY` | Optional | API key for `hibp_email` live breach catalogue connector. |
| `LOG_LEVEL` | Optional | Pino log level (`info` default). Request/response body logging is always disabled. |
| `PHANTOM_ENVELOPE_KEY_HEX` / `PHANTOM_HMAC_KEY_HEX` | Local worker/API | Matching 64-character hex keys for local anchor encryption and lookup. Defaults are development-only; production requires a KMS-backed provider. |
| `PHANTOM_WORKER_POLL_MS` | Optional | Idle PostgreSQL worker poll delay (default 1,000 ms; clamped to 250–60,000 ms). |
| `PHANTOM_WORKER_BATCH_SIZE` | Optional | Maximum connector jobs claimed per worker poll (default 10; maximum 100). |

## 4. Standalone Worker & Recurring Scans

With PostgreSQL configured and migrations `0001`–`0003` applied, start the API and worker as separate processes:

```bash
npm run start --workspace @phantom/api
npm run worker
```

In PostgreSQL mode, the API persists connector work to `scan_connector_jobs` and returns the scan while it is queued. The worker claims jobs with `FOR UPDATE SKIP LOCKED`, uses a five-minute lease, retries safe failures up to five attempts with bounded backoff, and runs the analysis pipeline after the final connector job. An expired worker lease makes the job claimable after a process restart. Repeating a scan request repairs the persistence/enqueue crash window using the scan idempotency key.

Recurring scanning requires an authenticated, explicit schedule request after consent and anchor verification:

```http
POST /api/v1/me/schedule
Content-Type: application/json

{"anchor_ids":["<verified-anchor-id>"],"connector_ids":["planted_demo"],"mode":"synthetic"}
```

`GET /api/v1/me/schedule` reports calculated connector intervals and this workspace's recurring schedule definitions. `DELETE /api/v1/me/schedule/{schedule_id}` disables a schedule. Every dispatched run rechecks the active workspace, current consent, verified anchors and connector allowlist. Withdrawing consent disables all workspace schedules; deleting an anchor disables them; workspace deletion removes the schedule rows. The standalone worker currently supports the repository's local development key provider only and exits in `NODE_ENV=production` until a KMS-backed provider is wired in.

## 5. Demo Seed & Reset ("Aarav Demo")

All demo records carry `PLANTED` or `SYNTHETIC` provenance and the banner:
`DEMO DATA — NOT A REAL PERSON OR LIVE EXPOSURE`

- Seed demo workspace (uses PostgreSQL if `DATABASE_URL` is set, otherwise validates in-memory):
  ```bash
  npm run seed:demo
  ```
- Reset demo workspace via `executeWorkspaceDeletion` (revokes sessions, withdraws consents, cancels scans, deletes anchors/accounts, writes deletion ledger receipt):
  ```bash
  npm run reset:demo
  ```

## 6. Verification & Release Gates

```bash
npm run typecheck
npm run verify:privacy
npm run verify:release
npm test
```

## 7. AWS CDK Deployment (`infrastructure/`)

The `infrastructure/` package defines `PhantomStack` per PRD §21.1:
- **VPC**: Public subnets (ALB), private-egress subnets (ECS Fargate + Lambdas), private-isolated subnets (RDS).
- **RDS PostgreSQL 16**: Encrypted with dedicated KMS CMK, daily automated backups, `publiclyAccessible: false`, IAM auth enabled.
- **ECS Fargate**: `apps/api` modular monolith behind an Application Load Balancer.
- **Isolated Lambda Workers**: Separate Lambda function and least-privilege IAM role per connector family (`public-archive`, `domain-ct`, `code-forge`, `breach-catalogue`).
- **SQS + DLQ**: KMS-encrypted scan job queue with 14-day dead-letter queue.
- **S3 Artifact Bucket**: Private bucket with `BLOCK_ALL` public access, SSE-KMS, SSL enforcement, and 1-day lifecycle expiry.
- **Secrets Manager + KMS CMK**: Encrypted DB credentials and app/connector secrets.
- **EventBridge Scheduler**: Periodic scan rule, **disabled by default in demo** (`enableScheduledScans=false`).
- **CloudWatch Log Groups**: KMS-encrypted; **request/response body logging is disabled** (`LOG_BODY_CAPTURE=false`).
- **SES Identity**: Configured for transactional verification emails.

### Commands

```bash
cd infrastructure
npx tsc --noEmit
npx cdk synth -c env=demo
npx cdk deploy -c env=demo
```

For production, set `-c env=production` and supply `CDK_DEFAULT_ACCOUNT`, `CDK_DEFAULT_REGION`, `PHANTOM_API_IMAGE_URI`, and `PHANTOM_SES_SENDER_EMAIL`.
