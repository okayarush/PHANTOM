# PHANTOM — AWS Deployment Report

- **Region**: `ap-south-1` (Asia Pacific — Mumbai)
- **Account Plan**: AWS Free account plan
- **Public Application URL**: *Not yet provisioned — blocked on local host missing `aws` CLI and `docker` (see §5).*

## 1. Final Architecture & Services
- **Compute**: Single Amazon EC2 instance (`t3.small` or `t3.micro` with 2 GB swap) running Docker Compose (`docker-compose.prod.yml`).
- **Storage**: Encrypted `25 GB` EBS `gp3` volume for PostgreSQL 16 (`postgres_data`).
- **Backups**: Private Amazon S3 bucket (`AES256` server-side encryption) for gzipped `pg_dump` snapshots (`scripts/backup-db.sh`).
- **Reverse Proxy & TLS**: Nginx (`docker/nginx.conf`) for same-origin SPA + `/api/*` routing, fronted by Amazon CloudFront (`*.cloudfront.net`) or Caddy (`docker/Caddyfile`).
- **IAM & Secrets**: EC2 instance profile with least-privilege SSM Session Manager + scoped S3 backup write (`scripts/aws/provision-free-tier.sh`); runtime secrets injected via `.env` (`chmod 600`) or SSM Parameter Store.

## 2. Security Controls Preserved (N1–N16)
- **N3 Tenant Isolation**: `phantom_app` (`NOSUPERUSER NOBYPASSRLS`) connects to PostgreSQL 16 with `FORCE ROW LEVEL SECURITY` on all 24 tenant tables; `migrations/0004_session_rls_lookup.sql` provides narrowly scoped `SECURITY DEFINER` session lookup/reauth/revoke functions.
- **N2 / N10 Key & Log Hygiene**: `EnvKeyProvider` (`packages/privacy/src/crypto.ts`) rejects missing, malformed, and dev-fallback keys in `NODE_ENV=production`. Pino `createSafeLogger` strips Aadhaar/PAN patterns and redacts tokens/OTPs/cookies; Nginx disables request-body logging.
- **Network**: Ports `5432` and `4000` are internal to `phantom_internal` only; EC2 Security Group allows `80`/`443` only; IMDSv2 (`HttpTokens=required`) is enforced.

## 3. Verified Checks (Local Host — 2026-11-30)
- `npm test`: **9 test files passed, 68 tests passed, 1 skipped** (`AT-073` requires live PostgreSQL `DATABASE_URL`).
- `npm --prefix apps/web test`: **2 test files passed, 20/20 tests passed**.
- `npm --prefix apps/web run build`: **PASSED** (`tsc --noEmit` + `vite build`, 142ms).
- `npm run verify:privacy`: **PASSED** (N2, N10, N16).
- `npm run verify:release`: **PASSED** (N1, N6, YAML models).
- `npm run demo:stage3`: **PASSED** (`providerNetworkCalls: 0`, `aadhaarPersisted: false`).
- `npx tsx scripts/smoke-test.ts http://127.0.0.1:4199` against live `dev-demo-server.ts`: **11/11 checks passed** (`/health`, `/ready`, `/dev/demo-session` `HttpOnly`+`SameSite=Lax`, consent, anchors, identity map, correlation, copilot, synthetic scan, logout, `401` after revoke).
- `bash -n` on all 8 `.sh` scripts: **PASSED**.

## 4. Estimated Monthly Cost (`ap-south-1`, Free Plan)
- **EC2 (`t3.micro` / `t4g.micro`) + 25 GB `gp3` EBS + S3 backups (<1 GB) + CloudFront (<1 TB)**: Covered within AWS Free Tier / Free-plan credits when eligible (typically **\$0–\$3/mo** if `t3.micro` is Free Tier eligible, or **~\$15–\$18/mo** against credits if `t3.small` is used). Verify exact Free-plan credit coverage in the AWS Billing console before `--execute`.

## 5. Remaining Limitations & Blockers
- **Host Tooling Missing**: `docker`, `aws` CLI, and `psql` are not installed on this Mac (`command not found`), so live Docker builds, live PostgreSQL `AT-073` execution, and live AWS provisioning (`scripts/aws/provision-free-tier.sh --execute`) could not be run from this environment.
- **SES Email OTP**: `apps/api/src/routes/auth.ts` returns `503 OTP_DELIVERY_NOT_CONFIGURED` when `PHANTOM_DEMO_OTP_STUB` is false and no `otpDelivery` provider is wired; demo mode uses `PHANTOM_DEMO_OTP_STUB=true` + gated `POST /dev/demo-session`.
