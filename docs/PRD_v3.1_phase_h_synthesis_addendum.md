# PHANTOM PRD v3.1 — Phase H: Intelligence Synthesis Engine Addendum (v3.1.2)

This addendum documents the **Phase H: Intelligence Synthesis Engine** (`@phantom/synthesis` and `@phantom/recommendations` posture counterfactuals), built on top of [PHANTOM_PRD_v3.1_India_Threat_Coverage.md](../PHANTOM_PRD_v3.1_India_Threat_Coverage.md) and [PRD_v3.1_expansion_addendum.md](./PRD_v3.1_expansion_addendum.md) without modifying the canonical PRD or weakening N1–N16.

## 1. Unified Intelligence Pipeline (`packages/synthesis/src/pipeline.ts`)
- `runUnifiedIntelligencePipeline(repos, workspaceId, options?)` orchestrates:
  `Identity Anchors -> Evidence Collection -> Evidence Normalisation -> Identity Attribution (T0–T4) -> Identity Graph Construction -> Cross-Exposure Relationship Analysis -> ALA & RFM Evaluation -> ITSL v2 Scenario Synthesis -> Composite Risk Intelligence -> Defensive Recommendations & Counterfactuals -> 6-Question Explainability -> Versioned Assessment Report`.
- Preserves evidence lineage (`evidenceIds`), `provenanceClass`, and `basisClass` at every stage.

## 2. Cross-Exposure Relationship Intelligence (`packages/synthesis/src/relationships.ts`)
- Identifies relationships across all 7 required domains:
  - `email_account_dependency`
  - `phone_identity_relationship`
  - `public_document_attribute`
  - `domain_public_infrastructure`
  - `username_verified_alias`
  - `historical_current_continuity`
  - `auth_recovery_weakness`
- Classifies every relationship as `confirmed`, `plausible`, or `unsupported_hypothesis` (`cannotBePromotedToVerifiedFact: true` for all non-confirmed items).

## 3. Composite Identity Risk Intelligence (`packages/synthesis/src/composite-risk.ts`)
- Deduplicates correlated signals into connected clusters by shared `evidenceIds`, entity `normalisedValueRef`, and `accountId` so correlated findings are never double-counted.
- Separates `exposureSeverity`, `exploitability`, `defensiveResilience`, `confidence`, and `verifiedDefenceFraction` with traceable `factors[]` across all 9 required dimensions — never collapsing posture into a 0–100 score.

## 4. Threat Scenario Synthesis (`packages/synthesis/src/scenario-synthesis.ts`)
- Maps ITSL v2 evaluation outputs to `SynthesisedThreatScenario` records containing `scenarioKey`, `whyRelevant`, `supportingEvidenceIds`, `missingEvidence`, `observableSignals`, `inferableSignals`, `integrationDependentSignals`, `confidenceLevel`, `defensiveControls`, and `whatSystemCannotEstablish`.

## 5. Defensive Posture Counterfactuals (`packages/recommendations/src/posture-counterfactuals.ts`)
- `simulatePostureCounterfactuals` models:
  - `secure_exposed_account`
  - `strengthen_recovery_dependency`
  - `decouple_public_identifier`
- Every outcome is explicitly labelled `outcomeBasis: "MODELLED_OUTCOME"` and `verifiedRealWorldChange: false`.

## 6. 6-Question Intelligence Explainability (`packages/synthesis/src/explainability.ts`)
- Produces structured `IntelligenceExplanation` records answering: `whatObserved`, `supportingEvidenceIds`, `whyItMatters`, `confidence`, `whatRemainsUnknown`, and `whatUserCanDo`.
- Optional phrasing via `DefensiveReasoningService` (disabled by default) cannot invent findings, override deterministic scores, or bypass `validateDefensiveOutput` (N5/N7/N15).

## 7. Assessment API Endpoints (`apps/api/src/routes/assessments.ts`)
- `POST /api/v1/me/assessments` — Generate a versioned Digital Identity Intelligence Assessment
- `GET /api/v1/me/assessments` — List workspace assessment history
- `GET /api/v1/me/assessments/latest` — Retrieve latest assessment
- `GET /api/v1/me/assessments/compare` — Compare baseline and current assessments (`compareAssessments`)
- `GET /api/v1/me/assessments/:id` — Retrieve a specific assessment
- `GET /api/v1/me/assessments/:id/relationships` — Finding relationship explanations
- `GET /api/v1/me/assessments/:id/scenarios` — Scenario relevance explanations
- `GET /api/v1/me/assessments/:id/risk-breakdown` — Composite risk factor breakdown
- `POST /api/v1/me/assessments/:id/counterfactuals` — Defensive counterfactuals
