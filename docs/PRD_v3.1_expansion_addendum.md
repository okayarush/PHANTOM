# PHANTOM PRD v3.1 — Feature Expansion Addendum (v3.1.1)

This addendum documents the backend intelligence expansions implemented on top of the canonical [PHANTOM_PRD_v3.1_India_Threat_Coverage.md](../PHANTOM_PRD_v3.1_India_Threat_Coverage.md) specification without modifying the original canonical PRD or relaxing any N1–N16 invariant.

## A. Indian OSINT Expansion (`@phantom/connectors`, `@phantom/workers`)
- **New Permitted Connectors:**
  - `dns_security_posture`: Domain-anchor DNS/SPF/DMARC/CAA and lookalike-subdomain posture metadata via allowlisted public DNS-over-HTTPS (`dns.google`, `cloudflare-dns.com`).
  - `public_document_index`: Lawful public PDF/HTML metadata and Indian public-directory/merit-list exposure processed strictly through `redactInMemory` with zero arbitrary-person lookup.
  - `official_india_advisories`: Official advisory freshness feed metadata (CERT-In, I4C/NCRP, RBI, NPCI, UIDAI, DoT/Sanchar Saathi) — advisory metadata only, never person search.
- **Source Reliability & Correlation:** `CONNECTOR_RELIABILITY_PROFILES` and `correlateObservations` deduplicate across sources by canonical URI, content hash, and 24-hour observation window while strictly partitioning `REAL`, `PLANTED`, and `SYNTHETIC` provenance.
- **API:** `GET /api/v1/connectors/reliability`.

## B. Indian Threat Intelligence (`@phantom/threat-scenarios`, `@phantom/controls`)
- **Expanded Catalogue (27 Scenarios):** Preserves all 22 Appendix D.4 keys, promotes `IN-EMP-001` (job/task-work scams) to `reviewed`, and adds reviewed scenarios for investment/trading fraud (`IN-PAY-005`), predatory loan apps (`IN-PAY-006`), phishing (`IN-SOC-004`), vishing (`IN-SOC-005`), and deepfake impersonation (`IN-SOC-006` — explicitly forbidding biometric deepfake verdicts).
- **Signal Classification:** Every `EvaluatedScenarioResult` includes `signalClassification: { observable, inferable, integrationDependent }` so consumers can distinguish direct observations from modelled inferences and unavailable integrations.
- **Controls:** Added SEBI/RBI investment verification, RBI digital-lending app verification, NPCI UPI limits/Circle, and out-of-band deepfake verification controls.

## C. Identity Intelligence (`@phantom/resolution`, `@phantom/graph`)
- **Alias & Canary Attribution:** `normaliseEmailAlias` (`+tag` and Gmail dot normalisation), `compareHandles`, and `attributeCanaryAliasSignal` using PRD §6.2 cautious wording.
- **Expanded Indic Support:** `transliterateIndicToLatin` and `normaliseIndianName` now cover Devanagari, Kannada, Tamil, and Telugu script ranges, Hindi/Marathi phonetic folding, and South Indian initial-first/initial-last patterns, capped at `T2` without a verified anchor.
- **Cross-Source Correlation & Timeline:** `correlateCrossSourceClaims` and `buildExposurePropagationTimeline` track temporal consistency and historical observation windows.

## D. Optional Disabled-by-Default LLM Reasoning (`@phantom/safety`)
- **`HttpJsonLlmAdapter` & `DefensiveReasoningService`:** Model-agnostic adapter supporting OpenAI-compatible and Gemini JSON endpoints, strictly disabled unless `PHANTOM_LLM_ENABLED=true` and endpoint/model config are set (`NoopLlmAdapter` default).
- **Safety:** Wraps untrusted text, enforces strict Zod output, validates claim spans via `validateClaimSpansGroundedInInput`, runs `validateDefensiveOutput` and `redactInMemory`, and falls back deterministically on any failure. Never overrides deterministic scores or classes.
- **API:** `GET /api/v1/me/threat-scenarios/:scenario_key?explain=true`.

## E. Continuous Intelligence (`@phantom/workers`, `@phantom/recommendations`)
- **Adaptive Refresh Scheduler:** `computeNextScanSchedule` computes deterministic refresh intervals respecting `minIntervalSeconds`, default 30-day cadence, source volatility, prior change rate, and quota (`GET /api/v1/me/schedule`).
- **Posture Evolution:** `computePostureEvolution` computes comparable-scan exposure deltas, verified-fraction trends, 90-day stale-defence alerts, and resilience-lowering events (`GET /api/v1/me/posture/evolution`).

## F. Safe Incident Artifact Analysis (`@phantom/incident-signals`)
- **Ephemeral URL & Message Inspection:** `analyzeSuspiciousUrl` (pure static analysis, never fetches URLs) and `analyzeSuspiciousMessage` (runs `redactInMemory` first and immediately throws `SENSITIVE_DATA_REJECTED` if Aadhaar, PAN, OTP, UPI PIN, payment card, password, or token is present; zero raw persistence).
- **API:** `POST /api/v1/me/incident-signals/analyze-artifact`.

## G. Ecosystem Integration Readiness (`@phantom/integrations`)
- **Read-Only Contracts & Registry:** Defines typed interfaces for future authorised Indian telecom, payment/UPI, identity (UIDAI/DigiLocker), and endpoint integrations. `INTEGRATION_READINESS_REGISTRY` honestly reports `available: false` and `status: "UNSUPPORTED_INTEGRATION"` (`GET /api/v1/integrations/readiness`).
