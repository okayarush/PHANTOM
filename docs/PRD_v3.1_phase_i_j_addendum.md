# PHANTOM PRD v3.1 — Phase I (Intelligence Depth) & Phase J (Predictive Defence) Addendum (v3.1.3)

This addendum documents **Phase I: Intelligence Depth** and **Phase J: Predictive Defence**, implemented on top of [PHANTOM_PRD_v3.1_India_Threat_Coverage.md](../PHANTOM_PRD_v3.1_India_Threat_Coverage.md), [PRD_v3.1_expansion_addendum.md](./PRD_v3.1_expansion_addendum.md), and [PRD_v3.1_phase_h_synthesis_addendum.md](./PRD_v3.1_phase_h_synthesis_addendum.md) without relaxing any N1–N16 invariant.

## Phase I — Intelligence Depth
- **I.1 Structured Claim Extraction (`@phantom/evidence`, `@phantom/workers`, `@phantom/connectors`):**
  - `EvidenceItemRecord.structuredMetadata` preserves redacted connector metadata across the worker boundary (`apps/workers/src/orchestrator.ts`).
  - `extractTypedClaimsFromEvidence` (`packages/evidence/src/claim-extractor.ts`) extracts KFD-aligned typed claims (`breach_attribute_class`, `email_exposure`, `handle_profile_signal`, `domain_spf_gap`, `domain_dmarc_gap`, `lookalike_domain_candidate`, `archive_historical_snapshot`, `public_document_role`).
  - Deepened `public_document_index` (India document classification & role extraction) and `archive_cdx` (earliest/latest capture bounds & status transitions).
- **I.2 Historical Exposure Lifecycle & Bitemporal Graph (`@phantom/graph`):**
  - `buildGraphEdges` (`packages/graph/src/edge-builder.ts`) synthesises N4-compliant bitemporal edges and supersedes disappeared edges.
  - `reconcileExposureLifecycle` (`packages/graph/src/exposure-lifecycle.ts`) tracks `active`, `dormant`, `disappeared_checked`, and `reappeared` exposures with persistence duration and archive-to-live continuity.
- **I.3 Precision Attribution v2 & Cross-Source Discovery (`@phantom/resolution`, `@phantom/synthesis`):**
  - `RESOLVER_MODEL_VERSION` `"phantom-resolver-v2.1.0"` strictly decouples **Search Discovery** (anchor-first, name-frequency-blind) from **Identity Resolution** (evidence-based `T0–T4` attribution).
  - Removed hardcoded name-frequency dictionaries (`COMMON_INDIAN_NAME_TOKENS`); name-only matches are retained uniformly as low-confidence `T3 candidate` records (`allowsHighSeverity: false`) regardless of surname, while `T4` separates `candidate` (insufficient evidence), `contradicted` (conflicting context), `rejected_namesake` (observed multi-candidate collision), and `rejected_by_user` (explicit workspace rejection, propagated canonically via `buildWorkspaceRejectionsFromHypotheses`).
  - Stage 10 synthesis (`packages/synthesis/src/pipeline.ts`) enforces status precedence (`rejected_by_user`, `contradicted`, `rejected_namesake` always route to `unresolvedHypotheses`, never `probableExposure` or `confirmedExposure`) and exposes `ExposureSummaryItem.hypothesisStatus`.
  - Integrates `normaliseEmailAlias` (`+tag`, Gmail dot-folding), `compareHandles`, 9 Indic scripts (adding Bengali, Gujarati, Gurmukhi, Malayalam, Odia), and kinship clause parsing.
  - `discoverCrossSourcePatterns` (`packages/synthesis/src/cross-source-discovery.ts`) surfaces compound multi-source discoveries (`breach_meets_active_recovery`, `public_doc_meets_mobile_hub`, `dev_metadata_meets_domain_posture`, `archive_continuity_exposure`, `canary_or_alias_propagation`).
- **I.4 Advisory-Aware ITSL v2.1 & KFD v1.1 (`@phantom/threat-scenarios`, `@phantom/rfm`, `@phantom/controls`):**
  - `normaliseAdvisoriesFromEvidence` and `matchAdvisoriesToScenarios` (`packages/threat-scenarios/src/advisory-matcher.ts`) link official India advisories strictly as `ADVISORY_CONTEXT` (N13).
  - Data-driven `evaluateThreatScenarios` + 5 new reviewed India scenarios (`IN-TEL-004`, `IN-PAY-007`, `IN-IDN-003`, `IN-ACC-003`, `IN-BIZ-003`) + KFD `1.1.0`.

## Phase J — Predictive Defence
- **J.1 Multi-Hop Weakness & Correlated-Barrier Model (`@phantom/graph`):**
  - `computeWeaknessModel` (`packages/graph/src/weakness-model.ts`) computes transitive blast radius, SPOF choke points, correlated-barrier collapse ("false R4" detection), and tier-proximity margins.
- **J.2 True ALA-Backed Counterfactuals (`@phantom/recommendations`, `@phantom/controls`):**
  - `simulatePredictiveCounterfactuals` (`packages/recommendations/src/predictive-counterfactuals.ts`) clones state in memory, applies single or bundled `model_effect`s, re-runs `evaluateAla` + `computeWeaknessModel`, and labels all outputs `MODELLED_OUTCOME` (`verifiedRealWorldChange: false`).
- **J.3 Posture Drift Detection (`@phantom/recommendations`, `@phantom/workers`):**
  - `detectPostureDrift` (`packages/recommendations/src/posture-drift.ts`) evaluates 6 deterministic deterioration signals across `posture_snapshots` and assigns ordinal `PostureTrajectory`. `computeNextScanSchedule` tightens cadence on `deteriorating`/`watch` trajectories.
- **J.4 Risk-Adjusted Preventive Prioritisation (`@phantom/recommendations`):**
  - `prioritisePreventiveActions` (`packages/recommendations/src/prioritiser.ts`) ranks actions across transparent lexicographic dimensions into `immediateHighLeverage`, `structuralDecoupling`, and `hygieneAndReconfirmation`.
- **J.5 Closed-Loop Intervention Effectiveness (`@phantom/ala`, `@phantom/recommendations`):**
  - `evaluateAla` strictly separates `V2`/`V3` verified defences (`verifiedEffectiveResilience`) from `V1` self-attested projections (`selfAttestedProjectedResilience`).
  - `evaluateInterventionOutcomes` (`packages/recommendations/src/intervention-tracker.ts`) tracks predicted vs. measured deltas and durability across reassessments.

## Persistence & API (`migrations/0002_phase_i_j_intelligence_defence.sql`, `apps/api`)
- Persists `intelligence_assessments`, `exposure_lifecycle_records`, `posture_snapshots`, and `intervention_outcomes` with PostgreSQL RLS, plus `advisory_intelligence_records`.
- New routes: `GET /api/v1/me/exposures/lifecycle`, `GET /api/v1/me/discoveries`, `GET /api/v1/advisories/india`, `GET /api/v1/me/weaknesses`, `POST /api/v1/me/counterfactuals/simulate`, `GET /api/v1/me/posture/drift`, `GET /api/v1/me/preventive-plan`, `GET /api/v1/me/interventions/effectiveness`.
