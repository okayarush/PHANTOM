# PHANTOM v3.1 — Architecture Overview

PHANTOM v3.1 is a modular-monolith personal digital exposure and threat-coverage platform with India threat coverage, governed by non-negotiable safety and privacy invariants **N1–N16**.

## 1. Modular Monolith & Package Boundaries

```
apps/
  api/          Fastify HTTP API (auth, consent, anchors, scans, graph, findings, ALA, scenarios, defences)
  workers/      Isolated scan worker & job queues (InMemoryJobQueue, PostgresJobQueue, SqsJobQueue)
packages/
  domain/       Canonical contracts, IDs, enums, state machines, SafeApiError, repository interfaces
  db/           PostgreSQL 16 DDL mapping (Drizzle ORM), RLS context helper, pg & in-memory repos, deletion
  privacy/      AES-256-GCM field encryption, HMAC lookup tokens, PII redactor, SafeApiError mapper
  evidence/     Evidence item creation, redaction gate, source URI sanitisation
  safety/       Accusation gate, safe copy / banned phrase enforcement, optional LLM adapter
  connectors/   Compile-time frozen CONNECTOR_REGISTRY, SSRF-hardened safeFetchJson, P0 adapters (name-frequency-blind discovery)
  resolution/   Evidence-based T0–T4 entity/claim resolution (Search Discovery decoupled from Identity Confidence; no hardcoded name-frequency rejection)
  graph/        Temporal identity & exposure graph edges
  rfm/          Recovery Failure Model (RFM) barrier & resilience scoring
  ala/          Assume-Leak Analysis (ALA) break-tier (K0–K3) & resilience class (R0–R3) engine
  controls/     Defence action templates & verification levels (V0–V3)
  incident-signals/  User-attested India threat signal recording (CERT-In / UIDAI / APP / SIM-swap)
  threat-scenarios/  Threat scenario assessments (ITSL)
  recommendations/   Prioritised defensive recommendations & ALA route state
  observability/     PII-free Pino logger & counters/histograms
infrastructure/
  AWS CDK TypeScript app provisioning VPC, RDS PostgreSQL 16, ECS Fargate, isolated Lambdas, SQS/DLQ, S3, KMS, Secrets Manager, EventBridge, SES, and CloudWatch.
```

## 2. Database & Row-Level Security (RLS)

- **Schema**: `migrations/0001_initial_schema.sql` defines 26 PostgreSQL 16 tables.
- **Tenant Isolation**: All 20 user-owned tables enforce PostgreSQL Row-Level Security (`workspace_isolation`) bound via `withWorkspaceContext(pool, workspaceId, fn)` using `set_config('app.workspace_id', workspaceId, true)` inside a transaction.
- **Deletion Ledger (N9)**: `executeWorkspaceDeletion` revokes sessions, withdraws consents, cancels active scans, deletes anchors and account declarations, marks the workspace `deleting`, and records an immutable `workspace_deletion_ledger` receipt.

## 3. Connector & Worker Isolation

- **Compile-Time Registry (N3, N11)**: `CONNECTOR_REGISTRY` in `packages/connectors/src/registry.ts` is `Object.freeze`d at module load; connectors cannot self-register or escalate permissions at runtime.
- **SSRF Guard**: Outbound HTTP fetches use `safeFetchJson` with DNS/IPv4/IPv6 private-range blocking and `allowedHosts` enforcement.
- **P0 Connectors**:
  - `planted_demo`: Offline deterministic fixture (`fixtures/planted/aarav-demo.json`)
  - `synthetic_dossier`: Offline deterministic synthetic dossier (`fixtures/planted/synthetic-dossier.json`)
  - `github_public`: Public GitHub search/profile metadata
  - `crtsh_rdap`: Certificate Transparency (`crt.sh`) & RDAP domain metadata
  - `archive_cdx`: Public web archive CDX index
  - `hibp_email`: Have I Been Pwned breach catalogue lookup (requires API key in live mode)
- **Live vs Cached Demo Modes**:
  - **Cached / Demo Mode**: Uses `planted_demo`, `synthetic_dossier`, and recorded `fixtures/connector-cassettes/` without live external calls.
  - **Live Mode**: Executes external connectors only for verified anchors with active workspace consent (`scope_json.allowedAnchorIds` and `allowedConnectorIds`).

## 4. Non-Negotiable Invariants (N1–N16) & Known Limitations

- **N1**: No takedown, removal, or de-index automation routes, columns, or handlers.
- **N2**: Zero Aadhaar number persistence (no raw, hashed, encrypted, or last-4 Aadhaar columns or helpers).
- **N3 / N11**: Compile-time frozen connector allowlist; no unapproved host access.
- **N6**: No criminal forums, dark-web `.onion` sources, or Telegram bot integrations.
- **N8 / N12**: PII-free structured logging only; request/response body capture is disabled in CloudWatch and Pino.
- **N10**: No third-party password, session cookie, long-lived token, or payment card storage.
- **N16**: No sensitive incident uploads (OTPs, UPI/bank PINs, recovery codes, or raw identity documents).
- **Unsupported Visibility**: PHANTOM has **no** live visibility into bank accounts, UPI transaction feeds, telecom CDR/SIM state, or device internals. Banking, UPI, telecom, and messaging dependencies are modelled strictly from user-declared accounts, dossier baseline assumptions, and user-attested incident signals.
