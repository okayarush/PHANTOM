# PHANTOM — AWS Integration Architecture (`ap-south-1` / Mumbai)

## 1. Architectural Overview

PHANTOM v3.1 integrates **AWS SDK v3** directly into the existing Fastify modular monolith (`apps/api`) and React UI (`apps/web`), using the AWS SDK default IAM credential chain (no hardcoded credentials) while preserving all **N1–N16** privacy and security invariants.

- **Local / Self-Hosted Application Core**:
  - **Frontend (`apps/web`)**: React 19 + Vite 8 UI, including the **AWS cloud integrations** panel in `ProfileScreen` (`/app/profile#aws`) to verify IAM connectivity, archive/retrieve S3 reports, emit/inspect CloudWatch telemetry, and inspect Bedrock Copilot status.
  - **Backend (`apps/api`)**: Fastify 5 API (`apps/api/src/services/aws-services.ts` + `apps/api/src/routes/aws.ts`), enforcing `redactForAwsExport` (stripping Aadhaar, PAN, emails, phones, tokens, and raw fields) before any payload leaves PHANTOM for AWS.
- **AWS Services Integrated (`ap-south-1`)**:
  1. **Amazon S3 (`@aws-sdk/client-s3`)**: Workspace-isolated (`<prefix><workspaceId>/`) storage and retrieval of redacted PHANTOM intelligence assessment reports with `ServerSideEncryption: "AES256"`.
  2. **Amazon CloudWatch Logs (`@aws-sdk/client-cloudwatch-logs`)**: Structured, PII-free application telemetry (`PutLogEvents` / `GetLogEvents` in `/phantom/application-events`).
  3. **Amazon Bedrock (`@aws-sdk/client-bedrock-runtime`)**: Optional `BedrockLlmAdapter` (`ConverseCommand`, default `amazon.nova-micro-v1:0`) wired into `DefensiveReasoningService` for Copilot explanations, strictly gated by user consent (`allowHostedLlmReasoning`) and verbatim `sourceSpan` grounding.
  4. **AWS STS (`@aws-sdk/client-sts`)**: Live IAM credential verification (`GetCallerIdentity`, masking account ID to last 4 digits).

```mermaid
flowchart LR
  UI["PHANTOM Web UI (apps/web)<br/>Profile -> AWS Services"] -->|"Same-origin /api/v1/me/aws/*"| API["Fastify API (apps/api)<br/>aws.ts + intelligence.ts"]
  API --> Redact["N2/N10 Redaction Gate<br/>redactForAwsExport()"]
  Redact -->|"PutObject / ListObjectsV2 / GetObject<br/>SSE-AES256, workspace prefix"| S3[("Amazon S3<br/>PHANTOM_S3_REPORTS_BUCKET")]
  Redact -->|"PutLogEvents / GetLogEvents<br/>Structured PII-free JSON"| CW["Amazon CloudWatch Logs<br/>/phantom/application-events"]
  API -->|"ConverseCommand (consent-gated,<br/>verbatim span grounding)"| Bedrock["Amazon Bedrock<br/>(Optional Copilot Adapter)"]
  API -->|"GetCallerIdentity (masked)"| STS["AWS STS<br/>IAM Credential Chain"]
```
