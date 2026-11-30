# PHANTOM v3.1 — Personal Digital Exposure & Threat-Coverage Platform

PHANTOM v3.1 is a privacy-first modular monolith for mapping personal digital exposure, modelling recovery failure & assume-leak resilience (RFM/ALA), and tracking India-focused threat coverage (`CERT-In`, `UIDAI`, `APP`, `SIM-swap`) under strict non-negotiable safety invariants (**N1–N16**).

> **Demo Banner**: `DEMO DATA — NOT A REAL PERSON OR LIVE EXPOSURE`

## Quick Start

```bash
npm install
npm run typecheck
npm run verify:privacy
npm run verify:release
npm test
```

## Local PostgreSQL 16 & Demo Scripts

```bash
# Apply schema to PostgreSQL 16 in order
for migration in migrations/0001_initial_schema.sql migrations/0002_phase_i_j_intelligence_defence.sql migrations/0003_worker_runtime.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration"
done

# Seed deterministic "Aarav Demo" workspace (falls back to in-memory validation if DATABASE_URL is unset)
npm run seed:demo

# Reset demo workspace via deletion workflow & deletion ledger
npm run reset:demo

# Run the synthetic API-to-assessment demonstration (no provider calls)
npm run demo:stage3

# Run the standalone PostgreSQL worker in a separate process
npm run worker
```

## Live vs Cached Demo Modes & Known Limitations

- **Cached / Demo Mode**: Uses `planted_demo` (`fixtures/planted/aarav-demo.json`), `synthetic_dossier`, and recorded `fixtures/connector-cassettes/` with zero live external requests.
- **Live Mode**: Supports `github_public`, `crtsh_rdap`, `archive_cdx`, and `hibp_email` (requires `HIBP_API_KEY`) strictly for verified anchors with active consent.
- **Known Limitations (N1–N16)**:
  - **No takedown/removal automation (N1)**: PHANTOM provides defensive hardening guidance only.
  - **No Aadhaar persistence (N2)**: Aadhaar numbers are never stored, hashed, or encrypted.
  - **No bank/UPI/telecom/device visibility**: PHANTOM has no access to bank feeds, UPI transactions, telecom CDR/SIM state, or device internals; these are modelled from user-declared accounts and user-attested incident signals.
  - **No criminal/dark-web/Telegram sources (N6)** and **no credential/cookie/card storage (N10)**.

## Documentation & Infrastructure

- Architecture & invariants: [docs/architecture.md](docs/architecture.md)
- Local setup, env vars & AWS CDK deployment: [docs/deployment.md](docs/deployment.md)
- AWS CDK stack: [infrastructure/lib/phantom-stack.ts](infrastructure/lib/phantom-stack.ts)

```bash
cd infrastructure && npx tsc --noEmit
```
