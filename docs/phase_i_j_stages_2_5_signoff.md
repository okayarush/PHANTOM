# PHANTOM Phase I/J — Stages 2–5 Evidence Sign-off

**Review basis:** repository contents and executable checks on 30 Nov 2026. The checkout was `main` with no commit and every source file reported by Git as untracked; the report therefore cites paths and named checks rather than commit hashes. This sign-off does not rely on the earlier completion claims as proof.

The checkout contains the canonical PRD and expansion, Phase H, and Phase I/J addenda, but no separate Phase H/I/J completion reports. The latest Stage 1 summary was available in the referenced conversation; its changed files are present, and the Stage 1 execution claims are treated as reported history unless repeated in the checks below.

## Stage 2 — Worker and recurring scans

| Requirement | Status | Implementation / evidence |
|---|---|---|
| Standalone worker process | Partial | `apps/workers/src/daemon.ts`; `npm run worker`; TypeScript typecheck passes. It requires a reachable PostgreSQL database and currently refuses production until KMS key-provider wiring exists. |
| PostgreSQL-backed durable queue | Partial | `apps/workers/src/queue.ts` claims with `FOR UPDATE SKIP LOCKED`, leases expired `processing` rows, uses bounded retries and safe error codes. Migration: `migrations/0003_worker_runtime.sql`. No live PostgreSQL execution was available. |
| API enqueues persistent work | Partial | `apps/api/src/server.ts` injects `PostgresJobQueue`; `apps/api/src/routes/scans.ts` keeps inline execution only for in-memory mode. Typecheck passes; PostgreSQL request/worker handoff unexecuted. |
| Restart recovery | Partial | Queue lease recovery plus idempotency repair in `ScanOrchestrator.requestScan`; only source/typechecked, not exercised across process restarts because PostgreSQL was unavailable. |
| Recurring scheduling | Partial | Explicit `POST/GET/DELETE /api/v1/me/schedule`; `PostgresRecurringScanScheduler` uses leased due records and deterministic idempotency. Consent withdrawal disables schedules; anchor removal disables them; workspace deletion deletes them. PostgreSQL dispatch not executed. |
| Migrations 0001 and 0002 on PostgreSQL 16 | Blocked | No `DATABASE_URL`, `psql`, Docker/Podman, or local PostgreSQL executable was available. Neither migration is claimed as live-verified. Migration 0003 was added but was also not applied. |

## Stage 3 — Synthetic end-to-end demonstration

| Requirement | Status | Execution evidence |
|---|---|---|
| Registration/authentication and verified anchors | Complete (synthetic) | `scripts/stage-3-demo.ts` uses local OTP stubs and synthetic email/phone anchors. |
| Consent, declared accounts and scan | Complete (synthetic) | Two verified synthetic anchors and three declared account dependencies; three cached/synthetic connectors; two sequential scans both `succeeded`. |
| Discovery, evidence and identity resolution | Complete (synthetic) | First run produced 6 evidence records, 6 typed claims, 1 cross-source discovery, 3 findings and 12 relationships. Evidence is PLANTED/SYNTHETIC. |
| Assessment, ALA/RFM, ITSL and composite risk | Complete (synthetic) | Assessment returned 3 recovery weaknesses, 32 scenario records and 9 composite-risk factors; weakness, advisory and scenario routes executed. |
| Counterfactuals and intervention loop | Complete (synthetic) | Three assessment counterfactuals plus true ALA-backed simulation route; V1 defence was recorded, followed by reassessment, comparison and effectiveness lookup. V1 was not reported as independently verified. |
| Longitudinal posture | Complete (synthetic) | Second scan completed; lifecycle route returned 6 persisted lifecycle records; posture evolution and drift routes executed. |
| Live provider behavior | Not verified / out of scope for demo | Cached and synthetic connectors only; zero provider network calls. No provider recovery flows were probed. |

Command: `npm run demo:stage3` — passed using Node's `tsx/esm` loader. The direct `tsx` CLI could not create its IPC socket under sandbox restrictions, so the package script uses the loader invocation.

## Stage 4 — Focused quality validation

| Area | Status | Evidence |
|---|---|---|
| Namesake and false attribution | Complete for focused suite | `tests/unit/resolution-ala.test.ts`: AT-030 to AT-032; 8 tests passed. |
| Provenance and evidence lineage | Complete for focused suite | `tests/integration/provenance-monitoring.test.ts`: AT-020 to AT-025 and lifecycle/counterfactual cases; 11 passed, 1 live-PG test skipped. |
| RFM/ALA uncertainty and severity | Complete for focused suite | `tests/unit/resolution-ala.test.ts`: AT-033 to AT-037; unknown remains unknown, low confidence caps severity, deterministic recomputation. |
| ITSL classifications and honest visibility | Complete for focused suite | `tests/unit/itsl.test.ts`: 14 tests passed, including observable/inferable/integration-dependent separation and unsupported integration disclosure. |
| Counterfactual and intervention tracking | Complete for synthetic route flow | Stage 3 asserted model-only counterfactual labels and rejected a V1-to-verified upgrade; integration tests cover counterfactual lineage and V1 handling. |
| Consent, self-scan and connector allowlisting | Complete for focused suite | `tests/security/consent-ownership.test.ts`: 6 passed, including other-person and unsupported-connector rejection. |
| Defensive language, prompt safety, N1/N3/N5/N6/N7/N11/N15 | Complete for focused suite | `tests/security/llm-safety.test.ts`: 9 passed. `scripts/verify-release-gates.ts` passed N1, N6 and YAML gates. |
| N2/N10/N16 privacy checks | Complete for repository gate | `scripts/verify-privacy-invariants.ts` passed; redaction suite: 6 passed. |
| PostgreSQL RLS / repository behavior | Blocked | The guarded live PostgreSQL test was skipped because `DATABASE_URL` was unset. |

Focused test command: `node_modules/.bin/vitest run tests/unit/resolution-ala.test.ts tests/unit/itsl.test.ts tests/integration/provenance-monitoring.test.ts tests/privacy/redaction-gate.test.ts tests/security/consent-ownership.test.ts tests/security/llm-safety.test.ts` — 53 passed, 1 skipped across 6 files.

## Stage 5 — Phase I/J requirement matrix

| Requirement | Status | Source references and execution evidence |
|---|---|---|
| I.1 Structured claim extraction and redacted metadata | Complete (cached synthetic path) | `packages/evidence/src/claim-extractor.ts`, `apps/workers/src/orchestrator.ts`; Stage 3 emitted 6 claims from 6 persisted evidence records. Live connector extraction remains unverified. |
| I.2 Historical exposure lifecycle and bitemporal graph | Complete (synthetic path) | `packages/graph/src/edge-builder.ts`, `packages/graph/src/exposure-lifecycle.ts`, `apps/api/src/services/analysis-pipeline.ts`; Stage 3's second scan produced 6 lifecycle records. Live PostgreSQL persistence remains unverified. |
| I.3 Precision attribution, namesake handling and cross-source discovery | Complete for exercised synthetic behavior | `packages/resolution/src/resolver.ts`, `packages/synthesis/src/pipeline.ts`, `packages/synthesis/src/cross-source-discovery.ts`; Stage 3 produced 1 compound discovery and 12 relationships; AT-030–032 passed. |
| I.4 Advisory-aware ITSL and KFD | Complete for bundled catalogue | `packages/threat-scenarios/src/advisory-matcher.ts`, `packages/threat-scenarios/src/evaluator.ts`, `packages/rfm/kfd/kfd-india-v1.yaml`; Stage 3 returned 32 scenarios; 14 focused ITSL tests passed. External advisory freshness is not live-verified. |
| I persistence and API surfaces | Partial | `migrations/0002_phase_i_j_intelligence_defence.sql`, `apps/api/src/routes/intelligence.ts`, `apps/api/src/routes/assessments.ts`; in-memory endpoints exercised, PostgreSQL migration/RLS not. |
| J.1 Multi-hop weakness and correlated barriers | Complete for synthetic behavior | `packages/graph/src/weakness-model.ts`; `/api/v1/me/weaknesses` executed and 3 ALA/RFM weakness records were present in assessment. |
| J.2 ALA-backed predictive counterfactuals | Complete for synthetic behavior | `packages/recommendations/src/predictive-counterfactuals.ts`; simulation route executed and every output remained `MODELLED_OUTCOME` with `verifiedRealWorldChange=false`. |
| J.3 Posture drift and cadence calculation | Partial | `packages/recommendations/src/posture-drift.ts`, `apps/workers/src/scheduler.ts`; drift/evolution endpoints executed; recurring durable dispatch is implemented but not run on PostgreSQL. |
| J.4 Risk-adjusted preventive prioritisation | Complete for synthetic behavior | `packages/recommendations/src/prioritiser.ts`; `/api/v1/me/preventive-plan` executed in Stage 3. |
| J.5 Intervention effectiveness and verification levels | Complete for synthetic behavior | `packages/recommendations/src/intervention-tracker.ts`; V1 action followed by reassessment/comparison; no false independent verification. |
| Worker/database operational completion | Blocked on infrastructure validation | `apps/workers/src/daemon.ts`, `apps/workers/src/queue.ts`, migration 0003; local PostgreSQL 16 was unavailable. |

## Safeguard disposition

- **N1 and N6:** release-gate scan passed; focused security tests passed.
- **N2, N10, N16:** repository privacy gate passed; redaction suite passed. No Aadhaar or sensitive incident value was used in the synthetic demo.
- **N3, N9, N11:** verified-anchor, consent ownership/withdrawal and connector allowlist tests passed; scheduled execution re-enters `ScanOrchestrator` validation. No live recovery probe was made.
- **N4, N8:** evidence/provenance tests passed; the demo preserved PLANTED/SYNTHETIC labels and evidence IDs.
- **N5, N7, N15:** defensive-output and accusation-gate tests passed; no attack playbooks or unverified accusation claims were emitted.
- **N12:** changes remain within the existing modular monolith and PostgreSQL worker model.
- **N13, N14:** scenario tests and demo output distinguish evidence/modelled state; no compromise, provider weakness, device state or transaction visibility was claimed.

## Remaining blockers and readiness

The backend synthetic demonstration and focused quality checks pass. Phase I/J implementation has substantial local evidence, but live PostgreSQL 16 execution, migration application, RLS/repository verification, persistent worker restart recovery, recurring schedule dispatch, live connectors and production KMS key-provider integration remain unverified. Therefore this is a **synthetic backend demonstration ready**, not a production or live-connector sign-off.
