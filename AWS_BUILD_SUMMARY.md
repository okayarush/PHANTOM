# PHANTOM — AWS Build Summary (Techfest 2026–27)

## Strategy
PHANTOM integrates **AWS SDK v3** services directly into the existing working application (`apps/api` + `apps/web`) via IAM credentials/roles, keeping local development and offline/synthetic modes fully functional while enforcing **N1–N16** privacy invariants (all PII/Aadhaar/PAN/tokens are redacted via `redactForAwsExport` before any AWS API call).

## Live AWS Environment

| Item | Value |
|---|---|
| AWS account | `****6856` (AWS project, new AWS experience, Free plan) |
| Caller identity | `assumed-role/AccountFullAccessRole` via `aws login` (CLI profile `phantom`) |
| Region | **`ap-southeast-2`** (Sydney) — see note below |
| S3 bucket | `phantom-reports-0f542e5a` — private, all 4 Block Public Access settings on, default SSE-S3 (`AES256`), ACLs disabled (`BucketOwnerEnforced`) |
| S3 key layout | `phantom-reports/<workspaceId>/<assessmentId>-<timestamp>.json` |
| CloudWatch log group | `/phantom/application-events` (14-day retention), stream `phantom-api` |
| Bedrock model | `amazon.nova-micro-v1:0` (on-demand, `ap-southeast-2`) |

> **Region note:** The original target was `ap-south-1` (Mumbai). This AWS project is pinned to `ap-southeast-2`; calls to `ap-south-1` are rejected with an explicit deny from the project's service control policy (`AccessDeniedException ... explicit deny in a service control policy`). All resources were therefore provisioned in `ap-southeast-2`. The code is region-agnostic (`AWS_REGION`), so moving to `ap-south-1` later only requires new resources and an env change.

## Implemented Services vs Live-Verified Status

| AWS Service | SDK Package | Implemented Capabilities | Implementation Status | Live AWS Verification Status |
|---|---|---|---|---|
| **Amazon S3** | `@aws-sdk/client-s3` | Archive redacted assessment JSON (`PutObject`, `SSE: AES256`), list workspace-scoped reports (`ListObjectsV2`), retrieve (`GetObject` with cross-workspace `403` guard), UI controls in Profile | **Implemented & unit-tested** | **LIVE-VERIFIED 2026-11-30** — PutObject, ListObjectsV2, GetObject, DeleteObject, HeadBucket; API archive + retrieve end-to-end |
| **Amazon CloudWatch Logs** | `@aws-sdk/client-cloudwatch-logs` | Emit sanitized structured JSON events (`PutLogEvents`), fetch recent events (`GetLogEvents`), UI controls in Profile | **Implemented & unit-tested** | **LIVE-VERIFIED 2026-11-30** — PutLogEvents, GetLogEvents, DescribeLogGroups; Aadhaar redaction confirmed in stored events |
| **Amazon Bedrock** | `@aws-sdk/client-bedrock-runtime` | Optional `BedrockLlmAdapter` (`ConverseCommand`) wired into `DefensiveReasoningService` / Copilot with consent gating & verbatim span grounding | **Implemented & unit-tested** | **LIVE-VERIFIED 2026-11-30** — Converse with `amazon.nova-micro-v1:0` returns schema-valid JSON |
| **AWS STS** | `@aws-sdk/client-sts` | `GetCallerIdentity` live status probe (`GET /api/v1/me/aws/status?probe=true`) with masked account ID | **Implemented** | **LIVE-VERIFIED 2026-11-30** |

## Live Verification Evidence (2026-11-30)

### 1. `npx tsx --env-file=.env scripts/verify-aws-integrations.ts`

```text
[verify-aws] Region: ap-southeast-2
[verify-aws] Status: { identity: { verified: true, accountMasked: "****6856" },
                       s3: { bucket: "phantom-reports-0f542e5a", verified: true },
                       cloudwatch: { logGroup: "/phantom/application-events", verified: true } }
[verify-aws] PASS S3 PutObject: phantom-reports/ws_aws_verify/asm_verify_01-2026-11-30T15-13-06-390Z.json (AES256)
[verify-aws] PASS S3 ListObjectsV2: 1 object(s)
[verify-aws] PASS S3 GetObject + redaction verified
[verify-aws] PASS S3 DeleteObject cleanup
[verify-aws] PASS CloudWatch PutLogEvents: 2026-11-30T15:13:10.874Z
[verify-aws] PASS CloudWatch GetLogEvents: 2 event(s)
[verify-aws] Bedrock Converse (amazon.nova-micro-v1:0): PASS
[verify-aws] Verification complete.
```

### 2. End-to-end through the demo backend (`npm run dev:demo`, synthetic "Aarav" workspace)

```text
$ GET /api/v1/me/aws/status?probe=true                                   HTTP 200
{"region":"ap-southeast-2","liveProbed":true,
 "identity":{"verified":true,"accountMasked":"****6856"},
 "s3":{"configured":true,"bucket":"phantom-reports-0f542e5a","verified":true},
 "cloudwatch":{"configured":true,"logGroup":"/phantom/application-events","verified":true}, ...}

$ POST /api/v1/me/aws/reports/archive                                    HTTP 201
{"archived":{"key":"phantom-reports/ws_c342511a14e295dbc1f04c3b/asm_a601bd99279c450b96bb-2026-11-30T15-13-40-788Z.json",
 "bucket":"phantom-reports-0f542e5a","sizeBytes":279994,"etag":"5de06b006cfeaa0eae15e6b0adf96be8","serverSideEncryption":"AES256"}}

$ GET /api/v1/me/aws/reports                                             HTTP 200   (1 report listed)
$ GET /api/v1/me/aws/reports/retrieve?key=...                            HTTP 200   (SSE AES256, 228 KB redacted payload)

$ POST /api/v1/me/aws/telemetry/emit                                     HTTP 201
{"emitted":{"accepted":true,"timestamp":"2026-11-30T15:14:00.053Z"}}

$ GET /api/v1/me/aws/telemetry/logs?limit=3                              HTTP 200
  hackathon_live_verification · aws.s3_report_archived · aws.verify_script ("aadhaar":"[REDACTED]")
```

### 3. Independent AWS CLI cross-check

```text
$ aws s3api head-object --bucket phantom-reports-0f542e5a --key phantom-reports/ws_c342511a14e295dbc1f04c3b/asm_a601bd99279c450b96bb-...json
{ "Size": 279994, "SSE": "AES256", "LastModified": "2026-11-30T15:13:43+00:00", "ETag": "\"5de06b006cfeaa0eae15e6b0adf96be8\"" }

$ aws logs get-log-events --log-group-name /phantom/application-events --log-stream-name phantom-api --limit 3
{"service":"phantom-api","eventType":"aws.verify_script",...,"metadata":{"workspaceId":"ws_aws_verify","aadhaar":"[REDACTED]"}}
{"service":"phantom-api","eventType":"aws.s3_report_archived",...,"sizeBytes":279994}}
{"service":"phantom-api","eventType":"hackathon_live_verification",...,"note":"End-to-end proof from demo backend"}}
```

### Test suites
- `npm test`: **10 test files passed, 74 passed, 1 skipped** (`AT-073` live Postgres).
- Includes a new regression test for `extractJsonObject` (Bedrock replies wrapped in prose / ```` ```json ```` fences).

## Running locally against live AWS

```bash
aws login --profile phantom                    # credentials last 12h, renewable for 90 days
npx tsx --env-file=.env scripts/verify-aws-integrations.ts
PORT=4000 npx tsx --env-file=.env scripts/dev-demo-server.ts
```

`.env` (git-ignored) sets `AWS_PROFILE=phantom`, `AWS_REGION=ap-southeast-2`, `PHANTOM_S3_REPORTS_BUCKET`, `PHANTOM_CLOUDWATCH_*` and `PHANTOM_BEDROCK_*`.

## Production credentials (Vercel → AWS via OIDC, no access keys)

Vercel Production assumes an IAM role with short-lived STS credentials through OIDC federation. No long-lived AWS access keys exist for PHANTOM.

| Item | Value |
|---|---|
| OIDC provider | `oidc.vercel.com/kletech` (audience `https://vercel.com/kletech`; Vercel project OIDC enabled, team issuer mode) |
| Role | `phantom-vercel-production` — trust limited to `sub = owner:kletech:project:phantom:environment:production`, 1h max session |
| Policy | `PhantomVercelProductionAccess` (v2) — [infrastructure/iam/](infrastructure/iam/) |
| Vercel Production env | `AWS_ROLE_ARN`, `PHANTOM_AWS_REGION=ap-southeast-2` (Vercel reserves `AWS_REGION`) |
| Code path | `getAwsClientConfig()` uses `@vercel/oidc-aws-credentials-provider` only when `VERCEL=1` and `AWS_ROLE_ARN` are set; local dev keeps the default credential chain |

Permissions granted (everything else implicitly denied):
- S3 `ListBucket` on `phantom-reports-0f542e5a`; `PutObject` / `GetObject` on `phantom-reports-0f542e5a/phantom-reports/*` (no delete, no bucket config)
- CloudWatch Logs `CreateLogGroup`, `CreateLogStream`, `PutLogEvents`, `GetLogEvents` on `/phantom/application-events` only; `DescribeLogGroups` on `*` (no resource-level support) restricted to `ap-southeast-2`
- Bedrock `InvokeModel` on `foundation-model/amazon.nova-micro-v1:0` in `ap-southeast-2` only

Pre-deployment verification (2026-11-30):
- IAM Access Analyzer `validate-policy`: no errors or warnings on either policy.
- IAM policy simulator against the role: all 9 required actions `allowed`; out-of-scope probes (`s3:DeleteObject`, other prefix/bucket, `s3:PutBucketPolicy`, other log group, `logs:DeleteLogGroup`, other Bedrock model, `iam:CreateUser`, `DescribeLogGroups` in `us-east-1`) all denied.
- Real Vercel OIDC token (Development environment) → `AssumeRoleWithWebIdentity` returns `AccessDenied`: issuer, signature and audience are accepted, and non-Production environments are rejected by the `sub` condition.

## Production deployment (Vercel, 2026-11-30)

- URL: https://phantom-five-rosy.vercel.app (deployment `dpl_DkJcxqaKFinRfPqCSApKmQecrmXd`, function region `bom1`)
- API function: `api/index.ts` re-exports `api/_phantom-api.mjs`, an esbuild bundle of `apps/api/src/vercel-handler.ts` + `@phantom/*` workspace packages (`npm run build:api`, `scripts/build-vercel-api.mjs`). Workspace packages ship TypeScript source, which the Vercel Node builder cannot load directly.
- PostgreSQL: bootstrapped with `npm run db:bootstrap` (migrations 0001–0004, synthetic Aarav demo workspace, initial scan).

Verified on production:
- `/health` 200, `/ready` 200 (`database: ok`), `/dev/demo-session` 200.
- `/api/v1/me/aws/status?probe=true`: region `ap-southeast-2`, identity / S3 / CloudWatch all `verified: true` via the OIDC role.
- CloudTrail: `AssumeRoleWithWebIdentity` succeeded for `phantom-vercel-production` with `sub = owner:kletech:project:phantom:environment:production`; a Development-environment token was denied.
- S3 archive 201 / list 200 / retrieve 200 (AES256); CloudWatch emit 201 / read 200.
- Main workflow: two consecutive synthetic scans 201 `succeeded`; assessments/latest, identity-map, correlation-intelligence, copilot/answer all 200.
- Function logs for the deployment: no application errors.

## Known follow-ups
- `getAwsIntegrationStatus` does not probe Bedrock, so `bedrock.verified` stays `false` in the status endpoint even though Converse is live-verified by the script.
- `tsc --noEmit` reports pre-existing errors: `AWS_S3_NOT_CONFIGURED` / `AWS_CLOUDWATCH_NOT_CONFIGURED` are not members of `SafeErrorCode`, plus unrelated errors in `identity-map-copilot.ts`.
