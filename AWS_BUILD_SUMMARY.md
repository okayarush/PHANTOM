# PHANTOM — AWS Build Summary (Techfest 2026–27)

## Strategy
PHANTOM integrates **AWS SDK v3** services directly into the existing working application (`apps/api` + `apps/web`) via IAM credentials/roles, keeping local development and offline/synthetic modes fully functional while enforcing **N1–N16** privacy invariants (all PII/Aadhaar/PAN/tokens are redacted via `redactForAwsExport` before any AWS API call).

## Implemented Services vs Live-Verified Status

| AWS Service | SDK Package | Implemented Capabilities | Implementation Status | Live AWS Verification Status |
|---|---|---|---|---|
| **Amazon S3** | `@aws-sdk/client-s3` | Archive redacted assessment JSON (`PutObject`, `SSE: AES256`), list workspace-scoped reports (`ListObjectsV2`), retrieve (`GetObject` with cross-workspace `403` guard), UI controls in Profile | **Implemented & unit-tested** (`tests/integration/aws-services.test.ts`) | **Pending IAM credentials** (`CredentialsProviderError` in `scripts/verify-aws-integrations.ts`) |
| **Amazon CloudWatch Logs** | `@aws-sdk/client-cloudwatch-logs` | Auto-create log group/stream, emit sanitized structured JSON events (`PutLogEvents`), fetch recent events (`GetLogEvents`), UI controls in Profile | **Implemented & unit-tested** (`tests/integration/aws-services.test.ts`) | **Pending IAM credentials** |
| **Amazon Bedrock** | `@aws-sdk/client-bedrock-runtime` | Optional `BedrockLlmAdapter` (`ConverseCommand`) wired into `DefensiveReasoningService` / Copilot with consent gating & verbatim span grounding | **Implemented & unit-tested** (`tests/integration/aws-services.test.ts`) | **Pending IAM credentials & model access** |
| **AWS STS** | `@aws-sdk/client-sts` | `GetCallerIdentity` live status probe (`GET /api/v1/me/aws/status?probe=true`) with masked account ID | **Implemented** | **Pending IAM credentials** |

## Verification Evidence (2026-11-30)
- `npm test`: **10 test files passed, 73 passed, 1 skipped** (`AT-073` live Postgres).
- `npm --prefix apps/web test`: **2 test files passed, 20/20 passed**.
- `npm --prefix apps/web run build`: **PASSED** (`tsc --noEmit` + `vite build`).
- `npm run verify:privacy` & `npm run verify:release`: **PASSED**.
- `npx tsx scripts/verify-aws-integrations.ts`: Executed and honestly reported `CredentialsProviderError` (no `~/.aws/credentials` or `AWS_*` IAM credentials configured on this host).
