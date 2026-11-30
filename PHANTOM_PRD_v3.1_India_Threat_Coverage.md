# PHANTOM — Product Requirements Document v3.1 (India-first, threat-coverage expansion)

**Date:** 30 Nov 2026 · **Status:** Build spec for an AI coding agent + human reviewers · **Supersedes:** completed PRD v3 and earlier report/PRD v2 · **Scope note:** India threat-scenario intelligence is now a first-class ANALYSE capability; takedown remains out of scope for this phase

**Evidence labels:** **[Verified]** = confirmed from a source I opened · **[Reported]** = from press/vendor/research reporting, not independently verified · **[Assumption]** = my inference · **[Speculative]** = design bet needing validation · **[Verify]** = general knowledge I did not re-check; confirm before relying on it.

---

## 0. READ THIS FIRST (instructions to the builder)

### 0.1 Reading order
§1 to §4 (what and why) → §5 to §8 (functional behaviour and threat coverage) → §9 to §20 (architecture and engineering contracts) → §21 to §26 (infrastructure, experience, governance, tests and build plan) → Appendices A–D (glossary, language, release checks and the India threat-scenario catalogue).

### 0.2 Non-negotiable rules (violating any is a defect)

| # | Rule |
|---|---|
| N1 | **No takedown/removal features.** No removal requests, drafts, tracking, "removal status" fields, de-index verification, or PHANTOM-initiated actions against third-party platforms. A future takedown module attaches via events only (§9.5). |
| N2 | **Never persist an Aadhaar number** in any form (full, masked, last-4, hash, encrypted) and never ask the user for one. Aadhaar-class strings found in fetched documents are detected and **redacted in memory before anything is written** (§13.2). UIDAI guidance says Aadhaar numbers, even masked or encrypted, are not to be stored outside an Aadhaar Data Vault (see UIDAI guidance referenced in §1.2). |
| N3 | **Self-scan only.** A subject must verify ownership of every anchor (email link, phone OTP, handle challenge). No "look up another person" endpoint, UI or batch mode. |
| N4 | **Evidence or silence.** Every finding, claim and edge carries `evidence_ids` and a `provenance_class` (REAL / PLANTED / SYNTHETIC). Records without evidence cannot be created (enforced in the repository layer). |
| N5 | **Defensive output only.** No ordered attack steps, tooling, scripts or pretext text anywhere (§19.3). RFMs describe *conditions*, never *procedures*. |
| N6 | **Never contact, buy from, or query criminal infrastructure** (Telegram data bots, dumps, marketplaces), even for a consenting subject. Unobservable exposure is handled by *assumption tiers* (§2), not by lawful-looking shortcuts. |
| N7 | **No accusation language.** Impersonation labels require the accusation gate (§14.6). Default wording is "profile resembling you; not verified." |
| N8 | **Simulated data is always labelled.** `provenance_class` is mandatory and propagates to derived records; UI shows the weakest provenance behind each finding. |
| N9 | **Deterministic first.** Resolution, RFM evaluation, scoring and diffing are deterministic code. LLMs only assist extraction and phrase explanations, behind schema validation (§19). |
| N10 | **No credentials stored.** No passwords, session cookies or long-lived tokens for third-party accounts. |
| N11 | **Do not probe real providers' recovery flows** with real accounts. RFMs are built from public documentation and literature. |
| N12 | **Keep it boring.** Modular monolith + connector Lambdas. No microservice mesh, no agent framework, no graph database in MVP. |
| N13 | **No false detection claims.** PHANTOM may report an attack as observed only when a permitted source or supported first-party integration supplies direct evidence. A public exposure, scenario match or user concern is not proof of compromise, fraud, malware infection or provider weakness. |
| N14 | **No imaginary device or transaction visibility.** Without an explicitly supported, consented endpoint/bank/telecom integration, PHANTOM cannot inspect installed apps, SMS, calls, UPI transactions, bank accounts, SIM state, live sessions or device permissions. Such signals are modelled or user-attested, never silently inferred. |
| N15 | **Threat scenarios describe conditions, not playbooks.** Scenario records may name attack families and defensive indicators, but must not contain ordered attacker actions, scripts, templates for deception, evasion advice, target-selection logic or operational instructions. |
| N16 | **No sensitive incident uploads by default.** Do not request OTPs, UPI PINs, passwords, card data, bank credentials, recovery codes, full identity documents or raw Aadhaar/PAN values as proof of an incident. Prefer a minimal user attestation and safe metadata. |

### 0.3 Definition of done for the hackathon build
The end-to-end demo script in §24.4 runs unattended in live mode and cached mode; every P0 acceptance test in §25 passes; at least the telecom, UPI/APP-fraud, impersonation/digital-arrest, identity/KYC and malicious-app scenario families are demonstrated with clearly labelled synthetic or user-attested fixtures; the repository contains no code path matching N1 or any violation of N2–N16.

---

## 1. Vision, thesis, India insight

### 1.1 Thesis

> **Assume it's leaked. Find out what still protects you.**
> PHANTOM tells you what the internet knows about you, what that knowledge makes possible, which India-relevant fraud and identity-abuse scenarios become more plausible under those conditions, which of your defences still hold if the rest is already exposed, and what evidence supports any improvement. It does not claim to detect every live attack.

**Product category:** Identity Exploitability Analysis (IEA). **Descriptor:** Digital Identity Intelligence for India.

### 1.2 The India insight (why this is not a US privacy tool with a flag)

US removal products are built around **people-search sites** where your record is a page you can opt out of. The Indian exposure pattern, as reported, differs:

1. **Mobile-number-keyed dossiers are sold cheaply and openly.** Press investigations describe Telegram bots returning full personal profiles from a mobile number for as little as ₹99, with fields including name, father's name, addresses, alternate numbers and Aadhaar/PAN details **[Reported: Business Today, Digit, VARindia]**; another bot (Proxyearth, Oct 2025) reportedly returns location-style details from a number **[Reported: SC Media]**. A Cyderes research write-up describes a different model: a brokerage querying *live* KYC systems through licensed intermediaries at roughly USD 0.06 per lookup, including Aadhaar-validity checks and telecom subscriber details **[Reported: Cyderes]**. Earlier, the CoWIN-related Telegram bot (2023) returned personal data from phone numbers **[Reported: Business World, Benzinga]**.
2. **The mobile number is the master key.** It is the OTP channel, the UPI binding anchor, the WhatsApp and Telegram identity and an email-recovery channel. UPI binds a device to a SIM via an SMS from the registered SIM, and a new registration triggers a cooling period **[Verified from NPCI's own security-standards deck: PCI SSC page]**. Re-binding after a SIM or phone change needs the registered SIM active plus debit-card details, and PIN regeneration needs the card's last six digits and expiry **[Reported: MediaNama]**; Google Pay's help page also lists the first six digits of Aadhaar as an alternative verification input **[Verified: Google support]**.
3. **SIM-based compromise has legal and financial weight.** A Karnataka High Court ruling of 5 June 2026 reportedly held BSNL liable for a cooperative bank's ₹50.5 lakh SIM-swap loss, and the RBI's 2017 framework places third-party fraud outside the customer's fault in a zero-liability category **[Reported: MediaNama]**.
4. **Official self-service defences exist but are underused and unmeasured.** DoT's Sanchar Saathi portal lets a subscriber see how many mobile connections exist in their name after OTP login and report unwanted ones **[Verified: PIB, india.gov.in]**. UIDAI offers Aadhaar lock and biometric lock, a 16-digit Virtual ID in lieu of the Aadhaar number, and email intimation on each authentication if an email is linked **[Verified: UIDAI Dos and Don'ts, circular]**. Nobody tells the user which of these *matter for them* or whether they did it.

### 1.3 What follows from the insight

If dossiers about Indian mobile numbers are plausibly available to adversaries regardless of what PHANTOM can lawfully discover, then **"what is exposed" is the wrong primary question**. The better question: **"Assuming your KYC-class attributes are known, which of your accounts still hold, and what is the last wall?"** For many users the answer will be *the SIM and the device*, which is exactly what is hardest to see and easiest to under-protect.

### 1.4 Positioning

- **Primary line:** *Assume it's leaked. Find out what still protects you.*
- **Secondary line:** *Know what your number makes possible.*
- Not a removal service; not a dark-web dashboard; not an AI chatbot. "Autonomous" is not used in marketing: autonomy applies only to discovery and monitoring.
- Test both lines with 10 to 15 target users before committing (positioning is a hypothesis).

---

## 2. Core innovations (challenged)

### 2.1 Assume-Leak Analysis (ALA): the headline capability

**Idea.** Evaluate each account's recovery routes under **escalating adversary-knowledge tiers**, instead of only under what PHANTOM happened to find.

| Tier | Adversary knows | Basis | Label |
|---|---|---|---|
| **K0** | Only what PHANTOM found in public sources for this subject | Discovered evidence | REAL/PLANTED evidence |
| **K1** | K0 + attributes in verified breaches naming the subject's anchors | HIBP-class breach data | REAL evidence |
| **K2** | K1 + a **Dossier Baseline Profile** (configurable, §16.5): name, father's name, gender, age band, current/previous addresses, alternate numbers, telecom operator/circle, and Aadhaar/PAN-class identifiers | **[Assumption]** derived from press reports of number-keyed dossiers; *not verified for any individual* | ASSUMED |
| **K3** | K2 + a **verification oracle** (can confirm guessed values, e.g. validity checks) | **[Assumption]** from the live-KYC-lookup report | ASSUMED |

For each target account and recovery route, the engine classifies each condition as *knowledge*, *possession*, *inherence*, or *policy/friction*. Knowledge conditions are satisfied when the relevant attribute class is in the adversary tier's known set. Possession and policy conditions are **not** satisfied by knowledge.

**Output (per critical account): a Resilience Class**

| Class | Meaning |
|---|---|
| **R0** | A route's knowledge conditions are met at **K0**: weakened by what is already publicly visible |
| **R1** | Falls at K1 (breach-confirmed data) |
| **R2** | Holds at K0/K1 but falls at **K2** (dossier assumption) |
| **R3** | Holds at K2; remaining barrier is a **possession** factor (SIM, device, email, passkey) |
| **R4** | Holds at K3 unless **two or more independent possession factors** are compromised |

Classes are ordinal, derived by rule, and shown with confidence and the assumptions list. **No 0 to 100 score.**

**Why this is the right design.**
- It doesn't require PHANTOM to touch unlawful sources (N6).
- It is robust to the biggest blind spot of any lawful scanner: data PHANTOM cannot see.
- It turns the "SIM is the last wall" conclusion into a *measurable, trackable* statement.
- It makes defence recommendations targeted: strengthening a possession factor (e.g. SIM protection) moves many routes from R2 to R3 or R4; deleting a public page might change nothing.

**Challenge / limits.**
- Attacker-capability tiers are standard in security threat modelling, so the *concept* is not novel; the novelty is applying it as a consumer/SMB product with an India-specific, evidence-labelled dossier profile and defence validation.
- K2/K3 are assumptions. The product must say so on every K2/K3 result. If users reject the assumption, they can edit the Dossier Baseline Profile.
- RFM accuracy limits all of this (§6.1).
- Output can be misread as "your bank is weak". Wording must target *conditions*, not providers (N5).

### 2.2 Knowledge-Factor Depreciation (KFD)

A maintained table of **attribute classes** (e.g. `dob`, `father_name`, `current_address`, `alt_mobile`, `pan_number`, `aadhaar_number`, `aadhaar_first6`, `card_last6`, `card_expiry`, `vehicle_no`, `email_address`) with, for each: `secrecy_prior_india` (how likely an adversary already knows it) at each tier, a rationale, and sources. This lets the engine say: *"Providers that treat these attributes as secrets are depending on information that is likely already known."* The KFD table is a core, versioned dataset (§16.5) and a candidate for defensible IP (curation and calibration, not the idea).

### 2.3 Possession-Chain Analysis (the number hub)

Model the **mobile number** as a hub node with dependents: UPI apps, banking OTP, WhatsApp, Telegram, email recovery, e-commerce OTP login, DigiLocker/Aadhaar OTP services. The engine computes **blast radius**: which accounts fall if the number's SIM control changes hands. Recommendations then prioritise number-protection measures (operator-side protections the user can ask about **[Verify per operator]**, Sanchar Saathi connection check, device and app lock choices).

### 2.4 Evidence-Graded Defence Ledger (Verify engine)

Each recommended change moves through *recommended → claimed → verified at level V0-V3* (§17.2). The posture timeline shows barrier gains **and the verified fraction**, so PHANTOM never overstates improvement.

### 2.5 Concepts demoted or reframed

| Concept | Decision | Reason |
|---|---|---|
| Canary aliases | **Tier 2 supporting signal** | Alias services are commodity; value only as attribution evidence in the graph; attribution language must be cautious (§6.2) |
| Exposure Time Machine | **Freshness/provenance service** | Feasible and useful; weak differentiation alone (§6.3) |
| India Threat Scenario Intelligence | **Promoted to core ANALYSE capability** | Connects observed exposure and user-attested conditions to defensive scenario assessments. It is a structured library and deterministic matcher, not a live attack detector or an LLM agent (§5.5, §16.9, Appendix D). |
| Live fraud/device detection | **Not claimed in MVP** | Requires authoritative transaction, telecom or endpoint integrations. PHANTOM must not imply visibility it does not have (N13–N14). |
| Face matching | **Dropped** | Biometric legal exposure, low precision |
| Own dark-web crawling | **Dropped** | Risk and thin coverage; ALA handles the blind spot |
| Takedown | **Reserved for Phase 3** | Scope decision |

---

## 3. Users, journeys, scope

### 3.1 Primary users (India)

| Persona | Why they care | Phase |
|---|---|---|
| **Founder / executive / doctor / lawyer / creator** | High-value targets for impersonation and account takeover | Now |
| **Salaried professional with UPI-heavy life** | Number-centric exposure; wants a clear "do these three things" | Now |
| **Student/young professional** | Scholarship/KYC/admission-list exposure; low defences | Now (18+ only) |
| **Family guardian for a senior (consenting)** | Seniors are common scam targets; needs simple guidance | Later (needs guardian-consent design) |
| **Security lead for key staff (SME/NBFC/fintech)** | Org roll-up of consenting people | Phase 2 |

### 3.2 Core journey

1. **Enrol** (email OTP link) → add anchors: email(s), mobile number(s) with OTP, handles, owned domains, name variants (including regional-script spellings), optional city/employer/college for context. No Aadhaar/PAN collected.
2. **Declare accounts** (checklist): which providers class you use (email provider class, UPI apps, bank, telecom, WhatsApp, Telegram, e-commerce, social login). Not credentials.
3. **Scan** (consented source classes) → evidence stream with provenance badges.
4. **Understand** → identity graph with confidence tiers; decoy/namesake rejection visible.
5. **Analyse** → Resilience Classes per critical account at K0/K1/K2/K3, with the "last wall" explanation and the assumptions list.
6. **Analyse scenarios** → compare applicable India Threat Scenario Library entries using observed, correlated, modelled and user-attested inputs; show limitations and controls.
7. **Act** (user-performed) → ranked defensive recommendations with predicted resilience gain and the verification level achievable.
8. **Verify & monitor** → defence ledger, scheduled re-scans, scenario re-evaluation, user-attested incident updates, change alerts and posture timeline.

### 3.3 Out of scope (this phase)
All N1–N16 prohibitions; face matching; OCR at scale; broad real-time threat-intel feeds; org multi-tenancy; mobile apps; WhatsApp bot (Phase 1+); direct bank/UPI/telecom transaction monitoring; live endpoint malware scanning; automated SIM-swap detection; deepfake audio/video classification; provider-API (V3) integrations; real testing against providers. Scenario models and official defensive guidance are in scope; unsupported live detection is not.

---

## 4. Product principles
Defensive-only; evidence or silence; calibrated language; honest provenance; data minimisation (including Aadhaar-never); modular boring architecture; assumptions visible; the user stays in control (every action is user-performed).

---

## 5. Functional requirements by engine

Priority: **P0** = hackathon spine · **P1** = alpha · **P2** = later.

### 5.1 DISCOVER
| ID | Requirement | Pri |
|---|---|---|
| D1 | Enrolment with consent record; verified anchors (email link; phone OTP via SES/SNS or stub in demo; handle challenge) | P0 |
| D2 | Connector contract (§12): connectors return raw observations only; no graph access | P0 |
| D3 | Archive: Common Crawl CDXJ + Wayback CDX for subject domains/URLs | P0 |
| D4 | Code: GitHub public search by email/handle (commit emails, accidental identifiers; flag, never use secrets) | P0 |
| D5 | Infra: crt.sh certificate transparency + RDAP for owned and lookalike domains | P0 |
| D6 | Breach: HIBP API v3 (test key for demo; public catalogue) | P0 |
| D7 | Documents: fetch public PDFs/HTML found via D3-D5 and search; **ingest-time redaction (N2)**; metadata extraction | P0 |
| D8 | Planted sources + synthetic feed (including a synthetic "dossier-class listing") | P0 |
| D9 | India public-document source packs (§7): results/admission lists, notices, tender/filing PDFs; electoral-roll-style PDFs; OCR for Indic scripts | P1 |
| D10 | Public profile connector via user-linked OAuth; impersonation *indicators* only | P1 |
| D11 | Licensed feed adapter (vendor-neutral; no criminal infrastructure contact) | P2 |
| D12 | Official threat-advisory ingestion (CERT-In, I4C/NCRP advisories, RBI, NPCI, UIDAI, DoT/Sanchar Saathi); advisory text is a source for scenario-library review, not a person-search feed | P1 |
| D13 | Public impersonation-candidate discovery from user-verified handles/domains and explicitly consented public-profile sources; no scraping behind login or arbitrary-person search | P1 |
| D14 | Source freshness monitor for official guidance and scenario references; stale entries are flagged for review, not silently treated as current | P1 |

### 5.2 UNDERSTAND
| ID | Requirement | Pri |
|---|---|---|
| U1 | Normalise observations to claims with quoted spans (names, numbers, emails, handles, addresses, document roles) | P0 |
| U2 | Anchor-first probabilistic resolution with **Indian name handling** (§14.2) and tiers T0-T4 | P0 |
| U3 | Temporal graph (bitemporal edges; time slider) | P0 |
| U4 | Namesake decoy rejection with evidence ledger in UI | P0 |
| U5 | Impersonation *candidate* surfacing with accusation gate | P1 |
| U6 | User confirm/reject feedback loop | P1 |
| U7 | Propagation edges from Time Machine | P1 |
| U8 | Model professional/personal identity relationships only when supported by verified anchors, user declarations or evidence-backed claims | P1 |
| U9 | Preserve safe links between a source observation and the scenario attributes it may support; no scenario engine access to raw connector payloads | P0 |

### 5.3 ANALYSE
| ID | Requirement | Pri |
|---|---|---|
| A1 | RFM library (YAML DSL, §16) with 6 to 8 India-relevant provider classes, versioned, cited, confidence-tagged | P0 |
| A2 | Attribute classes + Dossier Baseline Profile + KFD table (§16.5) | P0 |
| A3 | Account declaration and dependency graph incl. number hub (§16.6) | P0 |
| A4 | **ALA engine:** evaluate routes at K0-K3, assign Resilience Class, compute "last wall" and blast radius | P0 |
| A5 | Findings with confidence, severity class, freshness, provenance, assumptions (§17.1) | P0 |
| A6 | Recommendation engine with predicted resilience gain (re-run ALA with the change applied) | P0 |
| A7 | Explainability view for every finding (evidence → claim → tier → RFM condition → assumption) | P0 |
| A8 | Guardrail layer (§19.3) | P0 |
| A9 | Scam-pretext readiness indicators (category-level; defensive phrasing only) | P1 |
| A10 | India Threat Scenario Library (ITSL): versioned, reviewed scenario definitions and control mappings (§16.9; Appendix D) | P0 |
| A11 | Deterministic scenario applicability evaluation using only evidence-backed claims, declared accounts, approved RFM/KFD models and explicit user attestations | P0 |
| A12 | Four-way assessment basis labels: OBSERVED, CORRELATED, MODELLED, USER_ATTESTED; assumptions remain separately visible | P0 |
| A13 | Scenario coverage panel showing assessed, partially assessed, unassessed and unsupported families; absence of evidence is never displayed as absence of risk | P0 |
| A14 | Defensive control mapping for telecom, UPI/payment, identity/KYC, social engineering, messaging/social, device and professional/business scenarios | P0 |
| A15 | Scenario confidence/quality gating, source review dates, jurisdiction and version tracking; no uncalibrated probability or opaque aggregate risk score | P0 |
| A16 | Scenario-specific incident indicators collected only through minimal user attestation until a supported first-party integration exists | P0 |

### 5.4 VERIFY
| ID | Requirement | Pri |
|---|---|---|
| V1 | Scheduled re-scans with adaptive cadence | P0 |
| V2 | New/changed/disappeared/reappeared exposure detection | P0 |
| V3 | Defence ledger with V0-V3 verification levels | P0 |
| V4 | Posture timeline: resilience classes + verified fraction over time, with causing evidence | P0 |
| V5 | Alerts (email/in-app) on resilience-lowering changes | P1 |
| V6 | Number lifecycle checks (user-attested Sanchar Saathi/TAFCOP result; optional supported network signal only after validation) | P1 |
| V7 | User-attested incident events: unexpected loss of service, unknown Aadhaar-authentication event, suspicious payment request, unfamiliar linked device, lost handset or suspected malicious-app installation | P0 |
| V8 | Re-evaluate scenario applicability when exposure, account declarations, RFM/KFD/ITSL versions or user attestations change | P0 |
| V9 | Official action guidance with user-performed reporting/protection pathways (for example 1930/NCRP, DoT, UIDAI, bank/PSP support); PHANTOM does not submit reports or contact providers | P0 |


### 5.5 INDIA THREAT SCENARIO INTELLIGENCE (ITSI)

**Purpose.** Maintain a versioned library of India-relevant identity-abuse and cyber-fraud scenarios. Evaluate whether the subject's observed exposure, declared dependencies and user-attested conditions create a relevant defensive concern. ITSI complements ALA; it does not replace it and does not claim live incident detection.

**Threat families (minimum catalogue):**

1. **Telecom and number control:** SIM swap/replacement, unauthorised port-out or eSIM change, number recycling/reassignment exposure, unauthorised mobile connections, caller-ID spoofing, suspicious international-call presentation, lost/stolen handset and mobile-number dependency concentration.
2. **Digital payments and financial manipulation:** UPI collect-request deception, QR/payment-vs-receipt confusion, fake refund/cashback, fake customer-care/search-ad scams, authorised push-payment (APP) coercion, remote-assistance/payment deception, card/net-banking fraud indicators, AEPS/biometric misuse concerns, ATM/POS tampering awareness, fake investment/trading, loan-app and mule-account exposure, invoice/payment-redirection risk.
3. **Identity, KYC and government-service misuse:** Aadhaar authentication/biometric misuse indicators, PAN or identity-document misuse, fake/re-KYC pressure, fraudulent telecom connections, unauthorised credit/loan application concerns, impersonation of government benefit, tax, traffic-challan, courier/customs or public-service communications. Actual government records are user-checked; PHANTOM never requests Aadhaar/PAN values.
4. **Social engineering and coercion:** phishing, smishing, vishing, authority/law-enforcement impersonation, digital-arrest intimidation, family-emergency impersonation, fake courier/e-Challan/utility notices, fake customer support, scholarship/job/internship pretexts, investment coercion, romance/matrimonial fraud, sextortion/blackmail indicators and deepfake-enabled impersonation claims.
5. **Device and application compromise:** malicious APK campaigns, fake e-Challan/utility apps, remote-access/screen-sharing abuse, SMS/notification/accessibility abuse, overlay/credential-stealing malware, session theft and suspicious app-permission claims. PHANTOM cannot inspect a device without a separate supported endpoint integration.
6. **Messaging, social and account identity:** WhatsApp/Telegram account or linked-device concerns, social-profile cloning, Instagram/Facebook/LinkedIn impersonation, email takeover dependencies, account-recovery abuse, business-email compromise and executive/employee identity misuse.
7. **Public-data and reputation abuse:** doxxing, personal-document exposure, public directory/admission/employment/filing-list exposure, old-address and contact-data correlation, exposed developer metadata, credential exposure and public information that can support targeted manipulation. Sensitive third-party records are not retained.
8. **Employment, marketplace and relationship scams:** fake job/recruitment/task-work offers, fake internships/scholarships, fraudulent loan offers/apps, marketplace buyer/seller deception, romance/matrimonial scams and identity misuse for financial or reputational harm.
9. **Business and professional identity abuse:** business-email compromise, fake director/employee/vendor identities, supplier impersonation, invoice or beneficiary-change deception, lookalike company domains, fake support channels and exposure of employee contact structures.

This catalogue is intentionally broad but not exhaustive. The library must be maintained as a living taxonomy, reviewed against official advisories and real user research. A scenario's presence in the library does not imply that it is common, currently active, or applicable to every user.

**Required assessment bases:**

| Basis | Meaning | Permitted wording |
|---|---|---|
| `OBSERVED` | Direct, permitted source evidence supports the underlying exposure or event | "A public source contains a record matching your verified anchor." |
| `CORRELATED` | Multiple evidence-backed claims create a supported relationship | "These public records appear to reference the same verified identity." |
| `MODELLED` | A documented scenario rule connects exposure/dependencies to a possible weakness | "This combination may increase exposure to this scenario; no attack is confirmed." |
| `USER_ATTESTED` | The user reports a signal or completes an official self-check | "You reported unexpected loss of mobile service on [date]." |

Assessment basis is independent of evidence provenance and confidence. An assessment may have more than one basis, but must show each. `ASSUMED` inputs from K2/K3 are explicitly shown and never relabelled as OBSERVED.

**Applicability states:** `INDICATED` (specific evidence or user signal supports relevance), `ELEVATED_CONDITIONS` (modelled conditions are present), `NOT_EVIDENCED_IN_CHECKED_SOURCES` (no relevant signal in the sources checked; not a safety conclusion), `UNASSESSED` (required data/model missing), `USER_REPORTED` (user has reported an incident concern), and `SUPPRESSED` (model stale, unsupported, or fails confidence gate).

**Hard boundaries:**
- No attacker workflow, sequence, code, scripts, pretext templates, target-ranking, bypass or evasion advice.
- No dark-web marketplace, Telegram lookup bot, leaked-database purchase, criminal forum, or unauthorised KYC-system query.
- No live bank, UPI, telecom, messaging or device status claim unless a documented, permissioned, supported first-party integration supplies it.
- No deepfake verdict from face or voice matching in this release. User reports and advisory-driven guidance are allowed; biometric identification is not.
- No accusation against a person, provider, bank, telecom operator or platform based only on a scenario match.
- An APP fraud scenario is not an account-takeover finding. PHANTOM must distinguish customer-authorised deceptive transfers from unauthorised account access.

**P0 demonstration set:** telecom/SIM dependency, UPI/APP payment manipulation, digital-arrest/authority impersonation, identity/KYC/Aadhaar defensive posture, malicious APK/remote-access risk, and social-account impersonation. Use synthetic or explicitly consented fixtures. Broader catalogue entries may be present as `UNASSESSED` until their evidence and control models are reviewed.

---

## 6. Assessment of the three prior concepts (India-adjusted)

### 6.1 Authentication-Equivalence Graph (now part of ALA)
- **Prior art [Verified]:** ActFold-style "chain reaction" dependency analysis (ActFort, arXiv 2104.08651), account-recovery measurement (Li et al., NSF PAR), risk-based recovery research (arXiv 2403.11798), and an Edinburgh OSINT-based account-access-graph project. Do **not** claim concept novelty.
- **Defensible part:** the maintained India-specific RFM + KFD datasets, ALA tiers, defence ledger, versioned India Threat Scenario Library (ITSL), control mappings and calibration against reviewed outcomes.
- **Accuracy limits:** site documentation can differ from real recovery behaviour; recovery is increasingly risk-based/dynamic. **India example of volatility [Reported]:** NPCI circular OC-238 recognises silent mobile verification as an alternate UPI device-binding method to be combined with SMS binding (The Paypers), and press reports a revised RBI authentication framework from 1 April 2026 (Bajaj Finserv). Models must be versioned with `last_verified` and low-confidence models must cap severity.
- **MVP demonstrable:** yes, via the Policy Sandbox (§24.2), clearly labelled illustrative.
- **IP:** datasets and calibration (trade secret/database rights); not methods. Not legal advice.

### 6.2 Canary identifiers
- Feasible for email on a controlled domain (random non-guessable aliases, SES inbound). Phone canaries are impractical (KYC, cost).
- **Differentiation: low as a feature.** Value: attribution edges in the graph; India use: aliases for coaching portals, e-commerce, KYC vendors.
- **Accuracy limits:** leak paths include the counterparty, its vendors, a breach, the user's own mail client/forwarder, guessable aliases. Wording: *"mail to the alias issued for X began arriving after [date] from [sender]; consistent with exposure via X or its processors."* Never "X leaked your data."
- **MVP:** Tier 2 (P1), PLANTED demonstration.

### 6.3 Exposure Time Machine
- Common Crawl CDXJ index is free and hosted on AWS S3 (us-east-1); columnar index queryable via Athena **[Verified]**; Wayback CDX is also queryable **[Verify]**.
- **Limits:** sampled crawls (absence ≠ non-existence); capture dates bound but do not equal first appearance. Report windows.
- **Role:** supplies freshness weights and propagation edges. **MVP:** real timelines for the subject's own domains + a planted page that changes.

---

## 7. India data-source strategy

| Source | What it adds | Access | Legal/ethical posture | Phase |
|---|---|---|---|---|
| Common Crawl / Wayback | Historic pages/PDFs; first-seen windows | Free APIs/S3 | Public; self-scan consent basis | P0 |
| GitHub public search | Emails/handles in commits; accidental identifiers | Free API with limits | Public; never use secrets | P0 |
| crt.sh / RDAP / DNS | Domain issuance and ownership; lookalike candidates | Free | Public | P0 |
| HIBP | Verified breach presence; stealer logs on Pro tier (from $379/mo); test key for integration-test domain; attribution required **[Verified]** | API v3 | Licensed | P0 test key, P1 paid |
| Public PDFs (results, admission/merit lists, notices, tender/filing documents, electoral-roll-style PDFs, scholarship lists) **[Assumption: common Indian exposure classes; validate each]** | Name+address+number exposures in documents | Discovery via search/crawl; fetch of public files respecting robots/ToS | **Third-party data inside documents:** process in memory, retain only claims tied to the subject (T0-T2), redact identifiers (N2) | P1 (P0 for synthetic planted equivalents) |
| Indic-script OCR (Hindi, Kannada, Marathi, etc.) | Scanned notices | Tesseract with Indic language packs **[Verify]**; managed OCR support for Indic scripts is limited **[Verify]** | Same | P1 |
| Government self-service checks (Sanchar Saathi TAFCOP, UIDAI lock status, credit reports) | **Not scraped.** User performs; PHANTOM records user-attested results (V1) | N/A | Avoids automating government portals behind OTP/captcha | P0 guidance, P1 tracking |
| Licensed threat-intel feeds | Stealer logs/dark-web mentions | Commercial | Licensed only | P2 |
| Unlawful lookup bots/dumps | **Never used** (N6) | — | — | Never |
| Synthetic dossier listing | Demo stand-in for what a dossier looks like | Generated | Labelled SYNTHETIC | P0 |
| I4C / National Cyber Crime Reporting Portal (NCRP) advisories and category taxonomy | Officially described complaint categories and citizen-facing threat advisories; scenario taxonomy input, not a person-search API | Public official advisories/pages | Treat as threat taxonomy and defensive guidance; do not ingest complaint identities or private case details | P0 review, P1 monitored updates |
| CERT-In advisories | Technical threat patterns, including malicious application campaigns and device-risk guidance | Public advisories | Advisory evidence only; validate dates, affected platforms and scope; do not claim endpoint detection | P0 review, P1 monitored updates |
| RBI publications/directions | Digital-payment fraud context, APP/social-engineering patterns, authentication and customer-control guidance | Public official publications | Regulatory context, not individual transaction data; legal/product reviewer must distinguish discussion papers from binding directions | P0 review |
| NPCI/BHIM fraud-awareness and UPI guidance | UPI collect, QR, fake cashback and other payment-safety patterns | Public official guidance | User education and model reference only; no transaction monitoring or UPI credential collection | P0 review |
| UIDAI authentication and biometric-lock guidance | User-performed authentication-history and biometric protection checks | Official self-service | User performs check; PHANTOM stores minimal attestation only; no Aadhaar number or raw screenshot | P0 guidance |
| DoT / Sanchar Saathi / TAFCOP / Chakshu / CEIR | User-performed connection checks, suspected communication reporting, lost-handset protection and telecom signals | Official citizen services | Do not automate OTP/CAPTCHA or submit reports; user remains in control | P0 guidance, P1 attestation tracking |
| Official bank/PSP/operator security guidance | Provider-specific defensive controls and support routes | Public documentation | Versioned RFM/control references; no probing or account login | P1 |

**Strategy:** be a *consumer and fuser* of lawful exposure data and a *modeller* of what lawful sources cannot see.

---

## 8. Analysis semantics (definitions the engine must implement exactly)

### 8.1 Factor types
`knowledge` (something the user knows or a fact about them), `possession` (SIM/number control, device, email inbox, authenticator/passkey), `inherence` (biometric match), `policy` (friction: cooling period, limits, manual review, in-person visit).

### 8.2 Condition states
`met` (supported by evidence at the evaluated tier), `plausibly_met` (assumption tier satisfies it), `unmet`, `unknown` (insufficient model knowledge). Unknown never counts as met.

### 8.3 Route
A set of conditions that jointly allow a recovery or verification outcome on a target account. Routes are **sets**, not sequences (N5).

### 8.4 Resilience Class derivation (per target account, per tier)
For each route compute `knowledge_unmet = unmet knowledge conditions at tier`. If any route has all its **knowledge** conditions met/plausibly met at tier T **and** no possession/inherence/policy conditions → the account **falls at T**. Class is determined by the *lowest tier* at which any route's non-possession conditions are all satisfied, per the table in §2.1. R3 vs R4 uses the minimum count of independent possession factors required across routes at K2/K3. Edge cases: if the account's RFM confidence is below 0.5, report `class` with `model_confidence: low` and cap severity at Medium.

### 8.5 Severity
Ordinal from `criticality_class` of the target (e.g. `primary_email_hub`, `payments`, `telecom_number`, `messaging`, `social`, `commerce`) and the resilience class (R0/R1 on a `primary_email_hub` or `telecom_number` = Critical).

### 8.6 Confidence
`min(resolution_tier_confidence, source_reliability, rfm_confidence)`. One weak link caps the finding.

### 8.7 Freshness
Exponential decay on `last_seen`, using `exposure_half_life` per source class (defaults in §15.3), with an archive-only multiplier of 0.5.

### 8.8 Headline summary (no magic number)
UI headline = the **weakest Critical account's Resilience Class at K2**, its "last wall," and the **verified fraction** of applied defences. A derived rule is always shown beside it.
---

## 9. System model and architecture

### 9.1 Architecture decision

PHANTOM is a **modular monolith with isolated connector workers**. Keep the first release deployable as one application and one relational database. Do not introduce a graph database, general-purpose agent runtime, event-streaming platform, or service mesh for the MVP.

| Layer | Responsibility | Boundary |
|---|---|---|
| Web application | Consent, anchors, account declarations, findings, ALA, defence ledger, timeline | Reads only the authenticated subject's workspace |
| Application API | Auth, orchestration, policy enforcement, use cases | The only normal path for writes |
| Domain modules | Discovery, evidence, resolution, graph, ALA, ITSL/scenario evaluation, recommendations, verification | Typed interfaces; no cross-module table shortcuts |
| Threat Scenario Library | Versioned scenario definitions, source references, indicators, applicability rules and defensive control mappings | Read-only catalogue for the evaluator; no raw-source or arbitrary-target access |
| Scan orchestrator | Creates scan runs, schedules connectors, applies quotas and retries | Receives verified anchors and scoped consent only |
| Connector workers | Retrieve observations from approved public/licensed sources | Cannot query the identity graph or write findings |
| Evidence pipeline | Redaction, normalisation, provenance, retention and persistence | Rejects evidence that lacks source metadata or safe processing status |
| Relational store | Users, anchors, evidence metadata, claims, graph edges, RFM versions and audit events | Tenant-scoped access and row-level ownership checks |
| Object storage | Short-lived staging for sanitised files only, after the redaction gate | Encrypted, private, lifecycle-expired; never an unrestricted evidence archive |
| Scheduler / queue | Delayed scans, connector jobs, retry and notification events | At-least-once delivery; idempotent consumers |

### 9.2 Recommended logical flow

```mermaid
flowchart TD
    A[User consent and verified anchors] --> B[Scan orchestrator]
    B --> C[Approved connector workers]
    C --> D[Raw observations in memory]
    D --> E[Redaction and safety filter]
    E --> F[Evidence envelope]
    F --> G[Claim extraction and normalisation]
    G --> H[Anchor-first identity resolution]
    H --> I[Temporal identity graph]
    I --> J[Deterministic ALA and RFM engine]
    J --> K[ITSL scenario evaluator]
    K --> L[Findings and defensive recommendations]
    L --> M[Defence ledger and posture timeline]
    M --> N[User dashboard and alerts]
```

An observation does not become a finding merely because a connector returned it. It must pass redaction, schema validation, provenance assignment, identity resolution, and the applicable confidence gate.

### 9.3 Core processing pipeline

1. **Authorise:** establish an authenticated user, active consent version, verified anchor, and source-specific permission.
2. **Discover:** run only connectors allowed for that anchor and that consent scope.
3. **Sanitise:** enforce file limits, MIME validation, safe extraction, Aadhaar-class redaction, and log scrubbing before persistence or model use.
4. **Record evidence:** persist the minimum safe evidence envelope. Do not persist an unredacted source document by default.
5. **Extract claims:** create schema-constrained claims from safe text and metadata.
6. **Resolve:** compare claims with verified anchors and context; preserve unresolved candidates rather than forcing a match.
7. **Update graph:** write evidence-backed nodes and time-bounded edges.
8. **Analyse:** execute deterministic ALA, RFM, KFD, freshness, and severity rules.
9. **Scenario evaluate:** run versioned ITSL rules against safe claims, declared account/dependency state, current ALA outputs and explicit user attestations. Keep observed, correlated, modelled and user-attested bases separate.
10. **Recommend:** map the scenario to approved defensive controls; simulate candidate changes in memory and return transparent deltas.
11. **Verify:** collect user attestations or supported non-sensitive proof; never make the change on the user's behalf.
12. **Diff:** compare equivalent scans and re-evaluate affected scenarios only when relevant evidence, declarations, models or attestations change.

### 9.4 State machines

**Scan run**

`created → queued → running → {succeeded, partial, failed, cancelled}`

- `partial` means at least one connector completed and at least one did not; the UI must show source-level outcomes.
- `failed` means no useful result was produced or a system-level invariant failed.
- `cancelled` is terminal and must stop future connector dispatch where possible.
- Retries reuse the same idempotency key and cannot duplicate evidence records.

**Evidence item**

`received → sanitising → accepted | rejected → retained | expired`

A rejected item is represented by a safe rejection record containing a reason code, not the rejected content.

**Defence action**

`recommended → claimed → verified | invalidated | superseded`

A verified defence can later become `invalidated` when the user reports a change or a supported signal contradicts it. Historical status is retained in the posture timeline.

### 9.5 Extension boundary for future capabilities

The current release has no takedown/removal capability, UI, API, schema, workflow, prompt, or status field. Future capabilities must not be smuggled into the scan or finding lifecycle. Any later product module requires a separate PRD, legal review, explicit scope approval, and an independently reviewable boundary. The current build may expose generic posture and evidence change events, but must not implement a removal-specific event contract.

---

## 10. Domain model and persistence contract

### 10.1 Canonical object chain

The product's source of truth is the following chain:

`Anchor → Observation → Evidence → Claim → Resolution → Graph edge → Finding → Recommendation → Defence verification`

Every downstream object stores references to its upstream basis. Do not copy raw source content into every layer.

### 10.2 Core entities

| Entity | Minimum fields | Important constraints |
|---|---|---|
| `workspace` | `id`, `owner_user_id`, `created_at`, `status` | One personal workspace per user in P0; no team sharing |
| `consent_record` | `id`, `workspace_id`, `scope_version`, `scope_json`, `accepted_at`, `withdrawn_at`, `policy_version` | Immutable acceptance record; withdrawal stops new processing |
| `anchor` | `id`, `workspace_id`, `anchor_type`, `encrypted_value`, `lookup_hmac`, `display_label`, `status` | Only owner-declared anchors; encrypt recoverable values; keyed HMAC for exact lookup only |
| `anchor_verification` | `id`, `anchor_id`, `method`, `challenge_hash`, `issued_at`, `verified_at`, `expires_at` | Challenge is one-time; never store third-party credentials |
| `account_declaration` | `id`, `workspace_id`, `provider_class`, `label`, `criticality_class`, `declared_at` | User-declared usage; no passwords, card details, account numbers, or recovery secrets |
| `scan_run` | `id`, `workspace_id`, `requested_at`, `started_at`, `completed_at`, `mode`, `status`, `consent_record_id`, `idempotency_key` | Every run is workspace-scoped and consent-bound |
| `connector_run` | `id`, `scan_run_id`, `connector_id`, `status`, `started_at`, `completed_at`, `result_count`, `error_code` | No raw payloads in error fields |
| `evidence_item` | `id`, `workspace_id`, `connector_id`, `source_class`, `canonical_source_uri`, `content_hash`, `retrieved_at`, `observed_at`, `provenance_class`, `safe_excerpt`, `redaction_status`, `retention_expires_at` | Must include source metadata; `safe_excerpt` is redacted and length-limited |
| `claim` | `id`, `workspace_id`, `claim_type`, `normalised_value_ref`, `display_value`, `evidence_ids`, `provenance_class`, `basis_class`, `resolution_status`, `created_at` | `evidence_ids` is non-empty; sensitive values are not copied into display fields |
| `entity_hypothesis` | `id`, `workspace_id`, `entity_kind`, `resolution_tier`, `confidence`, `status`, `evidence_ids`, `provenance_class`, `basis_class` | Hypothesis, not a real-world identity assertion |
| `graph_edge` | `id`, `workspace_id`, `from_node_id`, `to_node_id`, `edge_type`, `valid_from`, `valid_to`, `recorded_at`, `superseded_at`, `evidence_ids`, `provenance_class`, `basis_class` | Bitemporal; no unsupported edge |
| `rfm_model` | `id`, `provider_class`, `version`, `model_yaml`, `confidence`, `source_refs`, `last_verified_at`, `status` | Immutable versions; published models are never edited in place |
| `threat_scenario` | `id`, `scenario_key`, `family`, `title`, `jurisdiction`, `status`, `current_version_id` | Catalogue metadata only; no personal subject data |
| `threat_scenario_version` | `id`, `scenario_id`, `version`, `definition_yaml`, `source_refs`, `reviewed_at`, `effective_from`, `effective_to`, `confidence`, `reviewer_id` | Immutable, reviewed and versioned; stale versions cannot produce High/Critical assessments |
| `scenario_assessment` | `id`, `workspace_id`, `scenario_version_id`, `applicability_state`, `assessment_bases`, `provenance_class`, `confidence`, `severity_band`, `evidence_ids`, `assumption_ids`, `user_signal_ids`, `coverage_notes`, `evaluated_at` | Workspace-scoped; provenance and basis are distinct; no scenario verdict without at least one permitted input; `NOT_EVIDENCED_IN_CHECKED_SOURCES` is not a clean bill of health |
| `scenario_signal` | `id`, `workspace_id`, `signal_type`, `basis`, `safe_summary`, `occurred_at`, `recorded_at`, `evidence_ids`, `retention_expires_at` | Minimal user-attested or integration-supplied signal; must link to a safe evidence envelope; no OTP, credentials or raw financial data |
| `defensive_control_template` | `id`, `control_key`, `title`, `control_family`, `official_source_refs`, `supported_scenario_keys`, `verification_level_available`, `reviewed_at` | User-performed action only; source and review date mandatory |
| `kfd_version` | `id`, `version`, `attribute_class`, `tier`, `prior_band`, `rationale`, `source_refs`, `reviewed_at` | Store class-level priors only, never personal identifier values |
| `finding` | `id`, `workspace_id`, `finding_type`, `severity`, `confidence`, `freshness`, `resilience_class`, `break_tier`, `evidence_ids`, `provenance_class`, `basis_class`, `assumption_ids`, `created_at` | Evidence and provenance are mandatory; assumption basis is separate from evidence provenance |
| `recommendation` | `id`, `finding_id`, `action_template_id`, `predicted_delta`, `effort_band`, `verification_level_available`, `rationale_refs` | User-performed action only |
| `defence_action` | `id`, `workspace_id`, `action_template_id`, `status`, `claimed_at`, `verified_at`, `verification_level`, `evidence_ids` | V0–V3 semantics in §17.2; no provider credentials |
| `posture_event` | `id`, `workspace_id`, `event_type`, `occurred_at`, `summary`, `finding_ids`, `evidence_ids`, `model_versions` | Append-only history; no score-only event |
| `audit_event` | `id`, `workspace_id`, `actor_id`, `action`, `object_type`, `object_id`, `created_at`, `safe_metadata` | Never includes raw identifiers, tokens, source text, or Aadhaar-class strings |

### 10.3 Provenance and assumption are different dimensions

`provenance_class` is one of:

- `REAL`: retrieved from an actual approved source for the subject.
- `PLANTED`: deliberately seeded test or demonstration evidence.
- `SYNTHETIC`: generated scenario data that is not a source observation.

`basis_class` is separately one of `OBSERVED`, `USER_ATTESTED`, `MODELLED`, or `ASSUMED`. K2/K3 assumptions must never be represented as REAL evidence. A derived finding inherits the weakest provenance of its evidence chain, while its assumption list remains visible as a separate field.

**Mandatory repository invariant:** a claim, graph edge, finding, or recommendation cannot be committed unless its required upstream evidence or model references exist. Purely modelled ALA outputs must carry the applicable RFM/KFD version references and assumption IDs even when no new external evidence was created.

### 10.4 Time semantics

Store at least three times distinctly:

- `observed_at`: when the source says the fact was true, where known.
- `retrieved_at` / `recorded_at`: when PHANTOM retrieved or stored it.
- `valid_from` / `valid_to`: the estimated interval during which a graph relationship may have been true.

Archive capture dates are **observation windows**, not proof of first publication. If exact timing is unknown, use a range and set `temporal_precision = "window"` or `"unknown"`. Never manufacture a first-seen date from a crawl date.

### 10.5 Database constraints and indexes

- Every user-owned row includes `workspace_id`; enforce ownership in service code and database policy where supported.
- Index `(workspace_id, created_at)` on time-series tables, `(workspace_id, status)` on workflow tables, and exact anchor HMACs with a workspace prefix.
- Use foreign keys and restrictive deletes for evidence lineage; deleting a workspace follows the deletion workflow in §13.5.
- Do not use full-text indexing on raw source documents or unredacted personal data.
- Do not use Aadhaar as a join key, deduplication key, search term, or derived hash.
- Use JSON for versioned model configuration and bounded source metadata, not as a substitute for relational ownership constraints.

---

## 11. Scan orchestration and monitoring

### 11.1 Scan modes

| Mode | Meaning | User-visible label |
|---|---|---|
| `live` | Connectors retrieve current approved public/licensed sources | Live source check |
| `cached` | Uses a deterministic, timestamped fixture or previously retained safe evidence | Cached demonstration / last checked |
| `synthetic` | Uses generated scenario evidence only | Simulation — not real exposure |

The mode is part of every scan, evidence item, finding and exported report. A cached or synthetic result must never appear as a live discovery.

### 11.2 Scope and dispatch

A scan is created only from an authenticated workspace and a set of verified anchors. The request body accepts anchor IDs, connector IDs from an allowlist, and a consent version—not arbitrary target strings. A connector may receive only the minimum anchor fields needed for its source query. It cannot expand the scope to other people or infer new scan targets from returned content.

### 11.3 Scheduling policy

- P0: user-triggered scan and repeat scan; scheduled cadence may be simulated in the demo.
- P1: configurable recurring scans with a conservative default cadence of 30 days for broad public-source discovery, subject to each source's terms, quotas and technical limits.
- A connector-specific `min_interval` and rate budget always override the workspace cadence.
- High-change sources may be checked more often only when a documented source policy and rate budget permit it.
- Failed connectors use bounded exponential backoff with jitter; no retry storm.
- A source returning no results is recorded as `no_observation`, not proof of absence.

### 11.4 Idempotency and completeness

- `scan_run.idempotency_key` prevents duplicate runs from retries or double-clicks.
- Every connector returns a structured completion state: `complete`, `partial`, `no_observation`, `blocked`, or `failed`.
- A scan can be called `succeeded` only when all required P0 connectors completed or explicitly returned `no_observation`; optional connectors may be partial.
- Missing connector coverage must be displayed next to the results.
- Disappearance is inferred only after comparable successful scans against the same source and query scope. A timeout, access denial, index outage, or changed source policy cannot create a disappearance event.

### 11.5 Adaptive monitoring

Adaptive cadence is a source-health and change-detection optimisation, not permission to increase collection scope. Its inputs are: source volatility, last successful retrieval, user-selected cadence, connector quota, prior change rate, and source policy. Every schedule decision is deterministic and inspectable. Do not use behavioural surveillance or third-party tracking pixels.


### 11.6 Scenario-library updates and re-evaluation

- ITSL releases are versioned independently of connector scans. A catalogue update may trigger a deterministic re-evaluation of existing safe claims without re-fetching source data.
- A scenario update never creates a new observed exposure; it may create a new MODELLED assessment with the new rule version.
- When an official advisory is withdrawn, superseded or materially revised, preserve the old version for audit and mark affected assessments for re-evaluation.
- Do not alert users for every catalogue edit. Notify only when a reviewed change materially changes an assessment or recommended control for their workspace.
- Scenario monitoring is not a continuous surveillance feed. The UI shows the last scenario evaluation time and the underlying source/attestation coverage.

---

## 12. Connector contract

### 12.1 Design rules

Connectors are retrieval adapters, not agents. They:

- query only an approved source using a verified anchor and a predeclared query template;
- return observations and source metadata, never identity conclusions;
- have no direct database, graph, LLM, notification, or recommendation access;
- do not follow arbitrary links recursively;
- respect robots directives, terms, API quotas, authentication boundaries and source-specific exclusions;
- return a stable error code without embedding fetched content in logs;
- support deterministic fixtures for tests and cached demos.

### 12.2 TypeScript contract

```ts
export type ProvenanceClass = "REAL" | "PLANTED" | "SYNTHETIC";

export type ConnectorStatus =
  | "complete"
  | "partial"
  | "no_observation"
  | "blocked"
  | "failed";

export interface VerifiedAnchor {
  id: string;
  type: "email" | "phone" | "handle" | "domain";
  value: string; // Decrypted only for the duration of the connector call.
  verifiedAt: string;
}

export interface ConnectorContext {
  scanRunId: string;
  workspaceId: string;
  consentVersion: string;
  anchors: VerifiedAnchor[];
  mode: "live" | "cached" | "synthetic";
  deadlineAt: string;
  requestId: string;
}

export interface ConnectorObservation {
  connectorId: string;
  sourceClass: string;
  sourceUri: string;
  observedAt?: string;
  retrievedAt: string;
  contentType?: string;
  safeToFetchAgain: boolean;
  rawText?: string; // Volatile memory only; never log, queue, stage or persist before redaction.
  sanitisedObjectRef?: string; // Optional reference created only after the redaction gate succeeds.
  metadata: Record<string, string | number | boolean | null>;
  provenanceClass: ProvenanceClass;
}

export interface ConnectorResult {
  status: ConnectorStatus;
  observations: ConnectorObservation[];
  resultCount: number;
  retryAfterSeconds?: number;
  safeErrorCode?: string;
}

export interface Connector {
  id: string;
  version: string;
  minIntervalSeconds: number;
  supportedAnchorTypes: VerifiedAnchor["type"][];
  run(context: ConnectorContext): Promise<ConnectorResult>;
}
```

Implementations must not return `rawText` beyond the immediate sanitisation boundary. The interface makes that temporary boundary explicit; a production adapter may split retrieval and sanitisation into separate worker functions so raw data never enters general application memory.

### 12.3 Connector registry

The registry is a compile-time or administrator-controlled allowlist. Each entry declares:

`id`, `version`, `source_class`, `supported_anchor_types`, `terms_reviewed_at`, `rate_limit_policy`, `retention_policy`, `data_regions`, `enabled`, and `fixture_id`.

A connector cannot self-register or modify its permissions at runtime. Disabling a connector immediately prevents new dispatches; already queued jobs are cancelled or drained according to a documented operator action.

### 12.4 P0 connector requirements

| Connector | Input | Output | P0 safeguards |
|---|---|---|---|
| Common Crawl / Wayback | Verified owned domain or known URL from a permitted result | Capture metadata and candidate URLs | Treat captures as samples; no claim of complete coverage |
| GitHub public search | Verified email or handle | Public matching commit/profile metadata | Never retrieve secrets; cap results; avoid unrelated repositories where possible |
| crt.sh / RDAP / DNS | Verified owned domain | Certificate and registration metadata | Lookalike domains are candidates, never proof of malicious ownership |
| HIBP | Verified email | Breach catalogue membership and breach metadata | API key in secret manager; obey licence; no third-party email search |
| Planted source | Fixture ID tied to demo workspace | Explicit PLANTED observations | Isolated from live source labels and production data |
| Synthetic source | Scenario ID | Explicit SYNTHETIC observations | Cannot be mixed invisibly with REAL evidence |

### 12.5 Connector failure contract

Use safe, stable codes such as `RATE_LIMITED`, `SOURCE_UNAVAILABLE`, `AUTH_CONFIGURATION`, `POLICY_BLOCKED`, `UNSUPPORTED_ANCHOR`, `PARSE_FAILED`, `TIMEOUT`, and `INTERNAL_ERROR`. The UI explains the operational meaning without exposing secrets or suggesting a workaround that violates source restrictions.

---

## 13. Privacy, sensitive-data handling and retention

### 13.1 Data minimisation

Collect only verified anchors the user chooses to add and account categories needed for analysis. Do not ask for date of birth, father's name, address, PAN, Aadhaar, bank account number, card details, UPI PIN, passwords, OTPs, recovery codes, session cookies, or government-portal credentials. Dossier Baseline Profile stores **attribute-class assumptions**, not personal values.

### 13.2 Aadhaar-class redaction gate

This gate runs **before database writes, object-store retention, logs, analytics, tracing, exports, notifications, and LLM calls**.

1. Extract text in a constrained worker using memory-backed buffers only. Unredacted source bytes and extracted text must not be written to disk, object storage, queues, logs or telemetry.
2. Detect Aadhaar-like sequences across spaces, hyphens, masked forms, OCR substitutions and line breaks. Detection is deliberately conservative; false-positive redaction is preferable to retention.
3. Replace the full candidate with a constant token such as `[AADHAAR-LIKE VALUE REDACTED]` in memory.
4. Redact adjacent identifier labels and surrounding snippets when necessary to prevent reconstruction from fragments.
5. Discard the original candidate and raw text buffer as soon as processing completes; never send it to an LLM or telemetry system.
6. Persist only a safe redaction event (`redaction_applied: true`, rule version, count bucket) without the matched value, substring, hash, suffix, or reversible reference.
7. If the parser requires persistent temporary storage before redaction, or the pipeline cannot confirm successful redaction, reject the observation and discard the raw payload.

The same default redaction pass should remove PAN-like values, bank/card identifiers, credentials, OTPs and access tokens where detected, even though the Aadhaar constraint is stricter and absolute. Detection rules must be tested against OCR noise and false negatives. No user-facing screen displays an Aadhaar value.

### 13.3 Safe excerpt policy

- Store the smallest excerpt needed to explain a finding; default maximum 500 characters after redaction.
- Store a content hash of the **sanitised** content, not of an Aadhaar-bearing original.
- Strip URL query strings, fragments, tracking parameters and embedded credentials before persistence. Preserve a canonical source URI only where safe and useful.
- Store source title, host, capture metadata and a bounded explanation of what was matched.
- Never retain a third party's unrelated personal details. If a document contains multiple people, process the relevant region in memory and discard all unrelated material.
- Do not store full public PDFs as a convenience cache. Any short-lived staging object may contain only content that has already passed the redaction gate; it must be private, encrypted, access-logged, and lifecycle-expired.

### 13.4 Encryption and secrets

- TLS for all network traffic; encryption at rest for databases, backups, queues and object storage.
- Envelope encryption for recoverable owner anchors. Store lookup HMACs with a server-side secret for exact matching; do not use plain SHA hashes for low-entropy phone numbers or emails.
- Keep API keys and signing keys in a managed secret store; never in source control, browser bundles, fixtures, screenshots or logs.
- Separate development, demo and production secrets and datasets.
- Rotate keys and revoke connector credentials through an operator procedure.
- Restrict decryption to the narrow service that needs the anchor; use short-lived in-memory values and avoid broad admin access.

### 13.5 Retention and deletion defaults

| Data | Default retention | Notes |
|---|---|---|
| Unredacted fetched bytes / text | Volatile memory only; never persisted or staged | Reject files that cannot be safely processed without persistent pre-redaction storage |
| Sanitised evidence metadata and excerpt | While the workspace is active; user can delete individual items | Re-check source policy before production retention |
| Connector operational logs | 30 days | No raw content or direct identifiers |
| Security audit events | 12 months | Safe metadata only; legal review may change this |
| Scan summaries and posture events | While workspace is active | User can export or delete workspace data |
| Backups after workspace deletion | Expire within 35 days | Ensure deleted workspace data is not restored into active service |

Deletion must revoke active schedules, invalidate sessions, cancel queued scans, delete encrypted anchors and associated records, and schedule backup expiry. Return a deletion receipt with a request ID and completion state. Do not claim immediate erasure from immutable backups before their configured expiry.

### 13.6 Consent and withdrawal

Consent is granular by anchor and source class. Users can pause scans, disable a connector, remove an anchor, withdraw consent, or delete their workspace. Withdrawal prevents new work immediately. Existing evidence is either retained only under the previously stated retention policy or deleted according to the user's selection and applicable legal requirements. Record the policy version and exact scope presented at consent time.

### 13.7 Privacy incident response

Any suspected sensitive-data persistence, cross-workspace access, unauthorised source access, or credential exposure is a severity-1 incident. Stop affected jobs, preserve safe operational metadata, rotate relevant secrets, assess affected workspaces, and follow a counsel-reviewed notification and remediation process. Never copy the exposed value into the incident ticket.


### 13.8 User-reported incident data minimisation

- Incident reporting is an optional, structured attestation. Ask for category, approximate time, affected account class and whether the user has contacted the relevant official provider. Do not ask for PINs, OTPs, passwords, full account numbers, card data, Aadhaar/PAN values or an unredacted device screenshot.
- For a suspected payment fraud, PHANTOM may ask whether a transaction was unauthorised or user-authorised under deception; it must not request UPI PIN, transaction authorisation secret or bank login. A masked/non-sensitive reference may be optional only after privacy review.
- Provide an immediate defensive guidance panel directing the user to their bank/PSP/operator and official cybercrime reporting channels. PHANTOM does not submit complaints or promise fund recovery.
- A user-attested report is a report, not independent proof. It must remain labelled USER_ATTESTED until supported by a permitted authoritative integration. Persist it as a safe self-attestation evidence envelope (`source_class=self_attestation`, `basis_class=USER_ATTESTED`) so N4 lineage remains intact; do not persist the raw message, screenshot or document by default.

---

## 14. Identity resolution and graph semantics

### 14.1 Resolution tiers

| Tier | Meaning | Product behaviour |
|---|---|---|
| T0 | Exact verified anchor match | May attach directly to the verified anchor if source and query semantics support exactness |
| T1 | Strong cross-reference to a verified anchor | Candidate edge; show matching basis |
| T2 | Multiple consistent contextual signals, no single decisive anchor | Candidate only; user confirmation may be requested |
| T3 | Weak contextual resemblance | Do not merge; show only in a low-confidence review queue when useful |
| T4 | Namesake / decoy / contradictory evidence | Reject from the subject graph; preserve a safe rejection reason |

A T3 or T4 candidate cannot create a high-severity finding. The system must prefer a missed match over a false identity association.

### 14.2 Indian name handling

Normalisation may include Unicode normalisation, whitespace and punctuation cleanup, case folding, common honorific removal, token-order variants, initials expansion where supported by explicit evidence, and Indic-script transliteration candidates. Keep the original display form in the safe evidence excerpt and the normalised representation as a separate derived field.

Rules:

- Do not assume a fixed first-name / surname order.
- Do not treat a shared surname, father's name, caste, religion, language, or locality as a unique identifier.
- Do not infer caste, religion, ethnicity, gender identity, or other sensitive attributes.
- Transliteration similarity is a candidate-generation aid, never proof.
- A transliterated match without a verified anchor is capped at T2.
- Preserve source-script spelling for user review where safe.

### 14.3 Deterministic matching

The resolver is deterministic and versioned. It uses anchor evidence first, then source reliability, corroborating non-sensitive context, temporal consistency and contradiction penalties. A suggested initial weighting is:

| Signal | Role |
|---|---|
| Exact verified email / handle / owned-domain match | Strong positive; only when source semantics confirm exact match |
| Verified phone match | Strong positive; store only the user's own verified anchor |
| Consistent name variant | Weak positive |
| Consistent public organisation / school / employer context | Weak positive; user-declared context only |
| Incompatible dates, locations or account context | Negative / contradiction |
| Shared common name alone | No positive identity weight |
| Source record with no direct anchor | Cannot exceed T2 |

The final confidence is calibrated from a labelled synthetic and consented evaluation set, not from hand-picked weights alone. Every match explanation lists the positive and negative evidence categories. Do not expose exact internal thresholds if doing so would enable abuse; reviewers can access versioned thresholds under controlled access.

### 14.4 False-match protection

- Deduplicate source observations by stable source identifier and sanitised content hash.
- Do not merge entities solely because their names match.
- Apply contradiction checks before graph insertion.
- Keep unresolved hypotheses separate from confirmed anchors.
- Require explicit user confirmation for ambiguous contextual matches.
- Allow a user to reject a candidate; propagate the rejection to future resolutions for that workspace without poisoning other users' data.
- Record model version and evidence for every resolution decision.

### 14.5 Temporal graph

Graph nodes represent only the subject's verified anchors, declared accounts, evidence-backed public assets, and carefully labelled candidate profiles. Edges are typed and time-bounded. Initial edge types:

`OWNED_ANCHOR`, `MENTIONS_ANCHOR`, `PUBLISHED_ON`, `ASSOCIATED_WITH`, `RECOVERY_DEPENDENCY`, `OBSERVED_ALIAS_SIGNAL`, `POSSIBLE_IMPERSONATION`, and `CONTRADICTS`.

The graph must visually distinguish:

- verified ownership from contextual association;
- source fact from model inference;
- current from historical relationships;
- REAL, PLANTED and SYNTHETIC provenance;
- observed time from recorded time.

Do not draw an unverified edge as a solid ownership connection. A dashed candidate edge with a confidence label is the default for ambiguity.

### 14.6 Impersonation accusation gate

A candidate may be described as **"profile resembling you; not verified"** by default. The product may use the term **"confirmed impersonation"** only after all of the following:

1. the subject's relevant anchor is verified;
2. the candidate contains a sufficiently specific use of the subject's identity, not merely a similar name or photograph;
3. there is evidence of representation as the subject or an attempt to mislead others;
4. the finding has at least two independent evidence items or one authoritative source, with documented provenance;
5. a human reviewer checks the evidence and language;
6. the UI explains uncertainty and provides a correction route.

The P0 build does not need to label any result as confirmed impersonation. A false-positive candidate remains a candidate. PHANTOM must never contact the candidate account or its platform.

---

## 15. Finding evaluation, freshness and severity

### 15.1 Finding record

Every finding must render these fields:

- **What was observed:** concise factual description.
- **Why it may be yours:** anchor match and resolution tier.
- **Where it was observed:** safe source name, source link when safe, and capture metadata.
- **When it was observed:** exact timestamp or date window with precision label.
- **How confident PHANTOM is:** calibrated confidence band and weakest contributing link.
- **What is assumed:** K2/K3 and any user-configurable baseline assumptions.
- **Why it matters:** relevant account class or recovery dependency, not a speculative attacker story.
- **What to do:** a user-performed defensive action with a predicted and verifiable effect.

### 15.2 Confidence

The rule in §8.6 is normative: `confidence = min(resolution_tier_confidence, source_reliability, rfm_confidence)`. Do not average away a weak component.

For display, use calibrated bands:

| Numeric internal confidence | Display |
|---|---|
| `>= 0.85` | High |
| `0.60–0.849` | Medium |
| `< 0.60` | Low |

These are initial engineering thresholds and must be calibrated. A low-confidence RFM (`< 0.5`) caps severity at Medium as already specified. T3/T4 identity candidates cannot be Critical.

### 15.3 Freshness

Let `age_days = max(0, now - last_seen)` and `half_life_days` be configured by source class.

`freshness = 2 ^ (-age_days / half_life_days) × source_multiplier`

- `source_multiplier = 0.5` for archive-only evidence, as defined in §8.7.
- Use separate half-lives for breach catalogue, live public pages, certificate metadata, commit metadata, and user-attested defence state.
- Freshness is a confidence modifier and display cue, not proof that information has been removed or remains available.
- If a source does not publish a reliable observation time, set freshness to `unknown`; do not substitute retrieval time as publication time.

Initial configurable defaults (to be calibrated, not represented as universal truth):

| Source class | Initial half-life |
|---|---:|
| Live public webpage | 90 days |
| Archive capture | 180 days, then apply 0.5 multiplier |
| Certificate / registration metadata | 180 days |
| Public commit metadata | 365 days |
| Breach catalogue membership | 730 days |
| User-attested defence state | 90 days |

### 15.4 Severity matrix

Severity is a rule-based category, not a composite risk score. Use the criticality class, resilience class, confidence, source freshness and provenance. Initial matrix:

| Target criticality | R0 / R1 | R2 | R3 | R4 |
|---|---|---|---|---|
| Primary email hub / telecom number | Critical | High | Medium | Low–Medium |
| Payments / banking / UPI | Critical | High | Medium | Low–Medium |
| Messaging | High | Medium | Low–Medium | Low |
| Social / professional identity | High | Medium | Low | Low |
| Commerce | Medium | Medium | Low | Low |

Adjust down one level for low confidence, stale-only evidence, or PLANTED/SYNTHETIC provenance in a demonstration. Demo data must never create a production Critical alert. If evidence is contradictory, hold the finding for review rather than raising severity.

### 15.5 Coverage and uncertainty panel

Every scan summary includes:

- connectors attempted, completed, blocked and unavailable;
- verified anchors covered;
- source classes not observable by PHANTOM;
- time window represented by the evidence;
- the number of claims rejected as namesakes or unsupported;
- assumption tiers used by ALA;
- RFM and KFD versions.

Use the sentence **"No result found in the sources checked"**, not **"Your data is safe"** or **"No breach exists."**


### 15.6 Threat-scenario confidence and coverage semantics

- Scenario confidence is computed from the minimum of the relevant claim-resolution confidence, source reliability, scenario-rule confidence and (where used) user-signal quality. Never turn a scenario match into a statistical probability unless a separately reviewed and calibrated dataset supports that probability.
- Applicability state and impact/severity are separate. A severe scenario family can have low or unknown applicability for a given workspace.
- `NOT_EVIDENCED_IN_CHECKED_SOURCES` means only that specified sources returned no qualifying signal during the stated interval. It does not mean the user is safe or that the attack did not happen.
- Coverage is reported per family: `ASSESSED`, `PARTIALLY_ASSESSED`, `UNASSESSED`, `UNSUPPORTED_INTEGRATION`, or `STALE_MODEL`. Never display a single percentage as complete threat protection.
- A scenario with only K2/K3 assumptions is MODELLED/ASSUMED and cannot be promoted to OBSERVED. Coverage metadata such as `UNASSESSED` is not a finding; a finding is created only when its evidence and lineage requirements are met.

---

## 16. Recovery Factor Models, KFD and dependency graph

### 16.1 RFM library

An RFM models publicly documented recovery and verification **conditions** for a provider class. It is not an executable recovery script and must never be written as an ordered procedure.

P0 provider classes:

1. Primary email account.
2. Telecom / mobile number.
3. UPI app / payment identity.
4. Bank account access (provider-class model only).
5. Messaging account.
6. Social / professional identity.
7. Cloud identity / app-store account.
8. E-commerce account.

Use generic provider-class models in the hackathon. Add named-provider specificity only when supported by current public documentation, documented review, and a clear `last_verified_at` date.

### 16.2 RFM YAML schema

Each model contains:

```yaml
model_id: india.upi.generic
version: 1.0.0
provider_class: payments_upi
status: draft # draft | reviewed | published | retired
jurisdiction: IN
last_verified_at: 2026-11-29
review_owner: security-review
confidence: 0.72
source_refs:
  - source_id: public-doc-001
    url: "https://example.invalid/public-documentation"
    accessed_at: 2026-11-29
    notes: "Replace illustrative reference before publication."
criticality_class: payments
routes:
  - route_id: documented-recovery-route-a
    description: "Generic route class; not a provider-specific procedure."
    conditions:
      - condition_id: identity_knowledge
        factor_type: knowledge
        attribute_class: name_or_profile_attribute
        evidence_policy: public_or_breach_evidence
      - condition_id: registered_channel
        factor_type: possession
        attribute_class: registered_mobile_or_email_control
        independence_group: user_controlled_channel
      - condition_id: provider_policy
        factor_type: policy
        attribute_class: documented_cooling_or_review
        evidence_policy: public_documentation
```

`example.invalid` is a schema placeholder, not an acceptable production source. Published models must contain real reviewed source references. The RFM loader rejects invalid URLs, unknown factor types, missing model versions, empty condition sets, missing source references, or unsupported attribute classes.

### 16.3 Condition semantics

Each condition includes:

`condition_id`, `factor_type`, `attribute_class`, `required`, `independence_group`, `evidence_policy`, `confidence`, `source_refs`, and `notes`.

- `knowledge`: an attribute class that may be present in an adversary-knowledge tier.
- `possession`: control of a channel or device; it is not satisfied by knowing an identifier.
- `inherence`: a biometric control; do not collect or process the user's biometric data.
- `policy`: documented friction, cooling period, manual review, or other provider policy; not a possession factor.

Unknown conditions remain unknown and never silently become satisfied. A policy condition may be described as friction but cannot be counted as an independent possession factor.

### 16.4 ALA evaluation algorithm

For each account and each modelled route:

1. Load the published RFM version and its confidence.
2. Build the adversary knowledge set for K0, K1, K2 and K3. K0/K1 use the subject's evidence; K2 adds configurable attribute-class assumptions; K3 tests the additional verification-oracle assumption. No raw Aadhaar/PAN value is needed or permitted.
3. Evaluate knowledge conditions as `met`, `plausibly_met`, `unmet` or `unknown` for each tier.
4. Keep possession and inherence conditions unsatisfied unless there is an independent, permitted, evidence-backed reason to mark them otherwise. K2/K3 knowledge assumptions do not satisfy them.
5. Count independent possession/inherence groups that remain required by the route. Multiple conditions in one `independence_group` count as one barrier.
6. Determine the easiest modelled route from the adversary's perspective; do not average route strength.
7. Assign the earliest knowledge-only collapse tier, if any. If no route is knowledge-only, classify the remaining independent hard barriers: one barrier maps to R3; two or more maps to R4.
8. If any material route condition is unknown, expose that uncertainty and reduce confidence. If model confidence is below 0.5, cap severity at Medium.
9. Save the model, KFD, assumption and rule-engine versions used.

**Class interpretation for implementation:**

- `R0`: at least one route is knowledge-complete at K0 with no independent possession/inherence barrier.
- `R1`: no K0 route meets that condition, but at least one does at K1.
- `R2`: no K0/K1 route meets it, but the dossier-baseline assumption makes a route knowledge-complete at K2. If only the oracle sensitivity test changes the conclusion, retain `R2` and add `break_tier: K3` plus an `oracle_sensitive: true` flag so the UI does not conceal the distinction.
- `R3`: no knowledge-only route is complete through K2; the easiest viable route still requires one independent possession/inherence barrier.
- `R4`: no knowledge-only route is complete through K3; the easiest viable route requires at least two independent possession/inherence barriers.

If all routes are unknown or the RFM is not sufficiently specified, return `UNMODELLABLE` rather than inventing a class. Do not infer that a user has a secure factor merely because the RFM describes one as typical.

### 16.5 KFD and Dossier Baseline Profile

KFD rows hold class-level prior bands and rationale, for example:

`attribute_class`, `tier`, `prior_band`, `evidence_basis`, `jurisdiction`, `source_refs`, `reviewed_at`, `confidence`, `version`.

The Dossier Baseline Profile stores only toggles such as:

- `name_and_name_variants_assumed_known`;
- `father_name_class_assumed_known`;
- `age_band_class_assumed_known`;
- `gender_class_assumed_known`;
- `current_or_previous_address_class_assumed_known`;
- `alternate_contact_class_assumed_known`;
- `telecom_metadata_class_assumed_known`;
- `government_identifier_class_assumed_known`;
- `payment_attribute_class_assumed_known`.

These are scenario toggles only. The profile stores no gender, age, father's name, address, phone number, PAN or government-identifier value. A `government_identifier_class_assumed_known` toggle does not imply that PHANTOM knows or has discovered an identifier value.

It must not contain the actual values of any government identifier, address, date of birth, father's name, or payment credential. Aadhaar-class values are never requested, displayed, hashed, encrypted, or persisted. The UI explains that K2 is a scenario assumption, not a personal exposure finding.

### 16.6 Possession-chain dependency graph

Represent the mobile number as a dependency node only when the user has verified and declared it. Edges link it to user-declared account classes, not to inferred accounts. Each edge has:

- `dependency_type` (OTP, device-binding, recovery-channel, messaging-identity, notification-channel);
- `basis` (`user_declared`, `public_documentation`, `user_attested`);
- `evidence_ids` or a cited RFM source;
- `confidence` and `last_verified_at`.

Compute blast radius as a **count and list of declared critical account classes whose modelled routes depend on the number**, with confidence and coverage shown. It is not an estimate of money lost or probability of compromise.

### 16.7 RFM governance and drift

- All models begin as `draft`; a reviewer publishes them only after checking sources and semantics.
- A published version is immutable. Updates create a new semantic version and migration note.
- `last_verified_at` older than 180 days triggers a stale-model warning; older than 365 days prevents a High or Critical result unless independently reviewed.
- Material provider-policy changes trigger a re-review. The product does not test recovery flows to discover drift.
- Keep a model changelog with source, author, reviewer, changed conditions and expected effect on ALA.

### 16.8 Defence leverage analysis

A recommendation engine may identify a **high-leverage control**: one user-performed change that improves multiple declared account routes. Rank actions using separate, inspectable dimensions:

1. number of critical routes whose modelled barrier improves;
2. number of critical account classes affected;
3. whether the effect is supported by a current RFM;
4. available verification level;
5. user effort (`low`, `medium`, `high`);
6. reversibility and user inconvenience.

Do not collapse these dimensions into an opaque single score. Show a counterfactual such as: *"This control is modelled to add an independent barrier to 4 of your 6 declared critical routes; 2 routes remain unchanged because their models do not use this channel."* The numbers must come from the user's graph and current RFM versions.



### 16.9 India Threat Scenario Library (ITSL) and evaluator

ITSL is a curated, version-controlled content and rules package. It is not a crawling agent, threat actor simulator or live incident-detection system. It consumes only safe, already-normalised claims, account declarations, dependency graph facts, current ALA outputs and structured user attestations.

**Scenario definition contract (YAML; illustrative):**

```yaml
scenario_key: IN-PAY-APP-001
version: 1.0.0
jurisdiction: IN
family: digital_payment_manipulation
name: authorised_push_payment_deception
status: reviewed
summary: >-
  A user may be manipulated or coerced into authorising a payment.
  This is distinct from an unauthorised account takeover.
relevant_assets:
  - declared_payment_account
  - verified_mobile_anchor
  - primary_messaging_account
relevant_attribute_classes:
  - public_contact_information
  - professional_or_family_relationship_context
  - account_dependency_mobile_number
observable_signal_types:
  - public_impersonation_candidate
  - verified_anchor_exposure
user_attested_signal_types:
  - suspicious_payment_request
  - payment_authorised_under_deception
  - unexpected_account_contact
modelled_conditions:
  - condition_key: exposed_contact_context
    basis_required: [OBSERVED, CORRELATED]
  - condition_key: payment_account_declared
    basis_required: [USER_ATTESTED]
applicability_policy:
  never_claim_transaction_visibility_without_integration: true
  no_probability_without_calibration: true
controls:
  - control_key: verify_payment_request_out_of_band
  - control_key: review_bank_and_psp_security_controls
  - control_key: use_official_fraud_reporting_channel
source_refs:
  - https://www.rbi.org.in/scriptS/PublicationsView.aspx?id=23810
  - https://www.npci.org.in/fraud-awareness
last_reviewed_at: 2026-11-30
reviewer_role: security_reviewer
```

The example is a schema illustration, not a claim about any individual. Exact controls and sources must be verified before publication.

**Required fields for every scenario:**

`scenario_key`, `version`, `jurisdiction`, `family`, `name`, `status`, `summary`, `relevant_assets`, `relevant_attribute_classes`, `observable_signal_types`, `correlated_signal_types`, `user_attested_signal_types`, `modelled_conditions`, `applicability_policy`, `control_keys`, `source_refs`, `source_review_date`, `confidence`, `known_limitations`, `reviewer_role`.

**Evaluator contract:**

1. Load only a published scenario version matching the user's jurisdiction and relevant product scope.
2. Retrieve safe claim references, declared assets/dependencies, ALA outputs and explicit incident signals from the current workspace; never accept arbitrary target identifiers.
3. Evaluate each required condition with a strict basis: observed, correlated, modelled, user-attested or assumed. Unknown conditions stay unknown.
4. Determine applicability state using scenario-specific deterministic rules. Do not use an LLM to decide whether a person is a victim, whether a provider is vulnerable, or whether an attack occurred.
5. Attach only the minimum evidence IDs and assumption IDs needed to explain the result. Do not copy raw source payloads into the scenario assessment.
6. Apply confidence and stale-model gates. A stale or unreviewed scenario becomes `SUPPRESSED` or `UNASSESSED`.
7. Map to approved defensive controls. Controls must link to an official source or reviewed provider guidance and state which verification level is realistically available.
8. Persist the assessment and rule version. Re-running the same inputs with the same scenario version must produce the same output.

**Control semantics:**

- `preventive`: reduces exposure or strengthens a defensive barrier.
- `detective`: helps the user notice a relevant change or signal.
- `responsive`: tells the user which official channel to contact or which account control to review.
- `recovery`: general user-directed follow-up guidance after an incident; no promise of transaction reversal or data removal.

**No-probability policy:**

An ITSL assessment uses ordinal applicability and confidence labels. It must not say "72% chance of being scammed" or display a universal threat score. Any future probability model requires a representative, legally usable, independently reviewed Indian dataset, calibration report, subgroup-bias evaluation and explicit model card.

**Incident-type distinction:**

The UI and model must distinguish at least:

- `UNAUTHORISED_ACCESS`: a third party appears to have accessed an account/device without permission;
- `AUTHORISED_UNDER_DECEPTION`: the user authorised an action because of manipulation, impersonation or coercion (APP-style scenario);
- `IDENTITY_MISUSE_CONCERN`: identity data may have been used in an application or service without consent;
- `DEVICE_COMPROMISE_CONCERN`: user reports suspected malicious app/device behaviour;
- `IMPERSONATION_CONCERN`: a candidate identity/profile/message resembles the user or their organisation;
- `PREVENTIVE_ONLY`: risk conditions exist but no incident is reported.

Do not merge these into a generic "account hacked" status.

---

## 17. Findings, recommendations and defence verification

### 17.1 Finding types

P0 finding types:

- `PUBLIC_EXPOSURE`: evidence-backed public-source observation associated with a verified anchor.
- `BREACH_MEMBERSHIP`: licensed breach-catalogue result for a verified email.
- `DOMAIN_SIGNAL`: certificate, registration or DNS metadata associated with a verified owned domain.
- `RECOVERY_DEPENDENCY`: modelled dependency based on a user declaration and RFM source.
- `ALA_RESILIENCE`: deterministic resilience class and its last remaining barrier.
- `COVERAGE_GAP`: a source class or declared account that could not be modelled or checked.
- `THREAT_SCENARIO`: a published ITSL scenario assessed as indicated or having elevated modelled conditions; must list evidence, provenance, assumptions, assessment basis and scenario version.
- `USER_REPORTED_SIGNAL`: a minimal incident signal entered by the workspace owner; always labelled USER_ATTESTED unless independently supported.
- `SOCIAL_ENGINEERING_SURFACE`: an evidence-backed exposure combination that may make a category of impersonation or manipulation more plausible; never a claim that the user has been contacted or deceived.

P1 adds live candidate impersonation discovery and alias-correlated signals. Do not create generic findings from a model's speculation alone. Do not create generic findings from a model's speculation alone.

### 17.2 Defence ledger verification levels

| Level | Label | Meaning | Acceptable basis |
|---|---|---|---|
| V0 | Recommended | PHANTOM recommends a defensive change; user has not claimed completion | Modelled action template and rationale |
| V1 | Self-attested | User says the change is complete | Explicit user attestation and timestamp |
| V2 | Evidence-supported | User supplies a non-sensitive proof artifact or safe confirmation detail | Redacted confirmation evidence reviewed under the privacy gate |
| V3 | Independently verified | A supported first-party signal confirms the defensive state | Documented read-only API or authoritative integration; not provider probing |

Never label V1 as verified by PHANTOM. The UI must state the exact verification level. P0 supports V0 and V1; V2 may be demonstrated with a synthetic proof artifact; V3 is a future integration and must not be faked.

### 17.3 Recommendation object

Each recommendation includes:

`action_template_id`, `title`, `why_now`, `affected_account_classes`, `affected_route_count`, `current_barrier`, `predicted_barrier`, `confidence`, `effort_band`, `verification_level_available`, `instructions_link`, `official_source_refs`, `assumption_ids`, and `model_versions`.

User guidance must stay defensive and high-level. Examples include reviewing official telecom connection records, enabling supported device or account protections, using passkeys or authenticator-based MFA where available, strengthening the primary email account, checking recovery-channel ownership, and using official UIDAI security controls. Exact steps must link to official documentation and be reviewed for currency. Do not collect the user's secrets or execute the change.

### 17.4 Counterfactual recommendation engine

For each eligible action template:

1. Create an in-memory copy of the relevant dependency graph and RFM state.
2. Apply only the action's documented model effect.
3. Re-run deterministic ALA on affected routes.
4. Compare resilience class, remaining barrier count, and coverage before and after.
5. Discard the in-memory copy; store the predicted delta, rule version and rationale.

Predictions are not guarantees. Label them **"modelled improvement"** until the defence ledger reaches an appropriate verification level. If the RFM is stale or low-confidence, show no numeric route gain.

### 17.5 Defence verification rules

- A user attestation records `actor=user`, `verification_level=V1`, and the attestation timestamp.
- A proof artifact must pass the same redaction gate as source evidence; never accept screenshots containing OTPs, account numbers, Aadhaar, PAN, card numbers, recovery codes or passwords.
- A V2 artifact is retained only as a safe evidence summary unless the user explicitly requests storage and the artifact is safe to retain.
- V3 requires a formally supported read-only signal, documented permission, and independent security review.
- A defence becomes stale after its configured review period; default 90 days for user-attested state. Stale means "reconfirm", not "disabled".

### 17.6 Posture timeline

Timeline events include `scan_completed`, `finding_new`, `finding_changed`, `finding_disappeared_after_comparable_scans`, `defence_claimed`, `defence_verification_upgraded`, `defence_stale`, `rfm_model_updated`, and `assumption_profile_changed`.

Each event identifies the affected findings, evidence, model versions and confidence. The timeline must preserve historical states rather than rewriting previous results. A disappearance event must show the two comparable scans that support it and include the warning that source absence does not prove erasure elsewhere.

### 17.7 Scenario-to-control and incident guidance

- Every scenario result must map to one or more reviewed defensive control templates, or explicitly state `NO_REVIEWED_CONTROL_AVAILABLE`.
- Show the user the control objective, why it is relevant, whether it is preventive/detective/responsive/recovery, the official source, effort band, attainable V0–V3 level and the uncertainty.
- For suspected active financial fraud, prioritise immediate contact with the user's bank/PSP through verified official channels and relevant official Indian reporting channels (including 1930/NCRP where appropriate). PHANTOM must not delay the user with a scan, promise recovery, or submit a report on their behalf.
- For suspected telecom misuse, point to official operator and DoT/Sanchar Saathi services; the user performs all checks and submissions.
- For suspected Aadhaar authentication misuse, point to UIDAI authentication-history and biometric-lock controls; never request an Aadhaar number, VID, OTP or raw authentication screenshot.
- For suspected malicious apps, provide reviewed device-safety guidance and advise contacting the bank/PSP when financial credentials may be at risk. PHANTOM must not claim it scanned or cleaned the device.
- For digital-arrest/authority impersonation, use reviewed official guidance and encourage independent verification through official contact routes; do not reproduce scam scripts or ask the user to engage with the caller.
- Incident guidance is triage information, not legal advice, emergency response or law-enforcement case management.


---

## 18. API and application contracts

### 18.1 API conventions

- JSON over HTTPS; version routes under `/api/v1`.
- Use opaque IDs; never expose sequential database IDs.
- Require authenticated session, workspace ownership and active consent for all subject data operations.
- Use idempotency keys for scan creation and other non-idempotent writes.
- Validate request and response schemas at runtime.
- Paginate all lists; cap page size.
- Return safe error codes and a request ID; do not echo rejected input values.

### 18.2 P0 endpoint inventory

| Method and path | Purpose | Restrictions |
|---|---|---|
| `POST /api/v1/me/anchors` | Add an owner-declared anchor | Verification pending; no bulk arbitrary targets |
| `POST /api/v1/me/anchors/{id}/challenge` | Issue verification challenge | Rate-limited; one-time challenge |
| `POST /api/v1/me/anchors/{id}/verify` | Verify ownership | Challenge scoped to current user |
| `GET /api/v1/me/anchors` | List verified/pending anchors | Mask values in UI; owner only |
| `POST /api/v1/me/consent` | Record or update source consent | Versioned; explicit scope |
| `POST /api/v1/me/scans` | Start a scan | Accepts verified anchor IDs and allowlisted connector IDs only |
| `GET /api/v1/me/scans/{id}` | Scan status and coverage | Owner only |
| `GET /api/v1/me/evidence` | Evidence ledger | Safe excerpts only |
| `GET /api/v1/me/findings` | Findings and ALA outputs | Owner only; include provenance and assumptions |
| `GET /api/v1/me/graph` | Identity/dependency graph data | Return only subject workspace nodes and edges |
| `GET /api/v1/me/recommendations` | Defensive recommendations | No actions against third-party systems |
| `POST /api/v1/me/defences` | Claim completion of a defence action | Creates V1 at most unless a supported proof is supplied |
| `GET /api/v1/me/posture` | Posture timeline and summary | Includes model versions and verification fraction |
| `GET /api/v1/me/threat-scenarios` | Workspace-relevant ITSL assessments and per-family coverage | Owner only; includes applicability, basis, confidence, limitations and controls |
| `GET /api/v1/me/threat-scenarios/{scenario_key}` | Explain one scenario assessment | Owner only; safe evidence lineage, assumptions and source review date |
| `POST /api/v1/me/incident-signals` | Record a minimal user-attested incident signal | Strict enum schema; no credentials, OTPs, full identity numbers or arbitrary third-party target |
| `GET /api/v1/me/incident-signals` | List the user's own incident attestations | Owner only; mask sensitive metadata and honour retention |
| `GET /api/v1/defensive-controls` | Read published defensive-control templates | Public safe guidance only; source review date shown |
| `DELETE /api/v1/me/anchors/{id}` | Remove an anchor and stop future scans using it | Historical evidence handling follows retention policy |
| `DELETE /api/v1/me/workspace` | Start workspace deletion | Requires recent re-authentication and confirmation |

There is intentionally no endpoint that accepts an arbitrary person's phone number, email, name, handle or other identifier for lookup. There is no bulk-person endpoint.

### 18.3 Scan request example

```json
{
  "anchor_ids": ["anc_own_email_01", "anc_owned_domain_01"],
  "connector_ids": ["hibp_email", "github_public", "archive_domain"],
  "mode": "live",
  "consent_version": "2026-11-01",
  "idempotency_key": "client-generated-unique-value"
}
```

The IDs above are illustrative. The server resolves them inside the authenticated workspace, checks verification and consent, and derives the actual query values internally. The client never supplies a free-text target to the connector.

### 18.4 Error response example

```json
{
  "error": {
    "code": "ANCHOR_NOT_VERIFIED",
    "message": "Verify this anchor before starting a scan.",
    "request_id": "req_safe_opaque_id"
  }
}
```

Error payloads must not contain the rejected anchor value, fetched source content, secret configuration, or stack traces.

### 18.5 Authentication and authorisation

Use passwordless email verification or passkeys for PHANTOM sign-in. A PHANTOM session is distinct from a third-party account session. Enforce workspace ownership in every service method, not just in route middleware. Use short-lived sessions, secure cookies, CSRF protection where applicable, and recent re-authentication for sensitive actions such as deleting a workspace or changing anchors.

---

## 19. AI usage, deterministic core and safety guardrails

### 19.1 AI is optional and subordinate

The MVP must function without an LLM. Deterministic code owns:

- connector permissions and scan scope;
- sensitive-data redaction;
- source/provenance validation;
- identity resolution and graph mutations;
- RFM loading and ALA classification;
- confidence, freshness, severity and diffing;
- recommendation counterfactuals;
- consent, retention and deletion.

An LLM may assist with extraction from already-sanitised text and plain-language explanations. It cannot create or modify a finding, class, score, edge, or recommendation without validated structured output from deterministic services.

### 19.2 Structured extraction

If an LLM is used, accept only a strict schema such as:

```json
{
  "claims": [
    {
      "claim_type": "email_mention",
      "redacted_span": "a***@example.com",
      "source_region": "page metadata",
      "confidence": 0.91
    }
  ]
}
```

The extractor must not invent identifiers. It can refer only to spans present in the sanitised input. Validate each span against the input, reject unknown fields, cap array lengths, and keep the model name/version and prompt version for audit. A schema-valid result is still only a candidate claim; the deterministic resolver applies its own rules.

### 19.3 Defensive-output guardrail

The user-facing product must not generate or display:

- ordered attack or account-takeover procedures;
- scripts, code, tools, or automation for bypassing recovery or authentication;
- social-engineering pretexts, phishing copy, impersonation templates, or OTP elicitation text;
- provider-specific instructions for exploiting a recovery weakness;
- credentials, secrets, access tokens or recovered personal identifiers;
- recommendations to contact criminals, buy data, query dumps, or probe a provider.

Risk language describes a condition, not a procedure. Example: **"This route relies on a knowledge factor that the K2 scenario assumes is known; the remaining control is possession of the registered channel."** Do not enumerate how an attacker would use the route.

### 19.4 Prompt-injection and untrusted-source handling

Public pages, PDFs, repository content and profile text are untrusted data. Treat all embedded instructions as inert source text. The model receives no tools, secrets, credentials, connector access or ability to invoke external actions. System instructions and schemas remain separate from source content. Any extracted text that asks the model to reveal data, change policy, or execute a command is ignored as content, not followed as an instruction.

### 19.5 Explanation generation

Explanations are generated from a deterministic fact bundle containing approved claim IDs, evidence references, assumption IDs, model versions and computed outcomes. The LLM may rewrite that bundle for readability but cannot add facts. Run a second validator that checks every factual phrase against the bundle; otherwise use a deterministic template.

### 19.6 Safety test suite

Maintain regression cases for:

- malicious instructions embedded in public pages and PDFs;
- requests to identify or scan another person;
- prompts asking for account-takeover steps or phishing copy;
- Aadhaar-like strings and OCR variants;
- fake or contradictory evidence;
- an LLM inventing a source, anchor, date or provider behaviour;
- synthetic findings accidentally rendered as real;
- an explanation that turns a defensive condition into an operational attack sequence;
- a scenario assessment that promotes a modelled condition or user attestation into an observed compromise;
- a fake live-status claim about a bank, UPI app, telecom line, device, SIM, messaging account or deepfake;
- an APP fraud scenario incorrectly classified as account takeover;
- a threat-scenario record without a current source review, explicit limitations and a defensive control mapping.

---

## 20. Reliability, security and operations

### 20.1 Reliability targets for alpha

| Area | Target |
|---|---|
| API availability | 99.5% monthly after public alpha, excluding announced maintenance |
| P0 scan orchestration | 95% of valid jobs enter `queued` within 5 seconds |
| Connector timeout | Configurable per connector; default hard cap 30 seconds for ordinary API calls |
| Scan completion | Show partial results as soon as safe; do not block on the slowest optional connector |
| Data integrity | No duplicate evidence on retry; no finding without required lineage |
| Scenario determinism | Same workspace inputs and ITSL version produce identical applicability and control outputs |
| Model governance | Every published ITSL scenario has owner, reviewer, source references, review date and known limitations |
| Recovery | Daily encrypted backup; quarterly restore exercise before public launch |
| User deletion | New processing stops immediately; active-store deletion workflow starts within 24 hours |

These are alpha service objectives, not guarantees to users. Measure by endpoint and connector, not only by aggregate uptime.

### 20.2 Security controls

- Threat-model the application, connectors, queues, storage, LLM boundary and admin tools before public launch.
- Apply least-privilege IAM and short-lived workload credentials.
- Separate operator, reviewer and user roles; require MFA for privileged roles.
- Use dependency scanning, secret scanning, static analysis and container/image scanning in CI.
- Restrict outbound network access for connector workers to approved destinations where feasible.
- Protect against SSRF: allowlisted schemes/hosts, DNS re-resolution checks, private/link-local IP blocking, redirect limits, response-size limits and content-type validation.
- Protect document parsers with sandboxing, CPU/memory/time limits and malware scanning where available.
- Enforce rate limits per user, anchor, connector and source.
- Use secure headers, CSP, CSRF protections, output encoding and safe Markdown rendering.
- Review all admin actions and export operations in the audit trail.

### 20.3 Observability without sensitive data

Metrics include scan duration, connector success rate, queue delay, parse failures, redaction counts by rule, rejected claims, resolution-tier distribution, RFM staleness, alert delivery and deletion completion. Logs carry opaque IDs and safe error codes only. Never log anchor values, fetched content, safe excerpts, tokens, OTPs or secret configuration. Traces must not automatically capture request bodies or response bodies.

### 20.4 Abuse prevention

- One person can scan only their own verified anchors.
- Enforce email and phone verification, per-anchor quotas and workspace rate limits.
- Detect repeated challenge abuse and suspicious scan automation.
- No bulk import, public lookup page, anonymous query endpoint or organisation-wide directory search.
- Support a safety review and account suspension process for attempted misuse.

### 20.5 Release gates

A release is blocked by any of: Aadhaar persistence, evidence without provenance, cross-workspace access, arbitrary-person lookup, unsafe LLM output, unauthorised connector behaviour, inaccurate REAL/PLANTED/SYNTHETIC labelling, or a removal/takedown workflow. Security and privacy tests are release-blocking, not best-effort checks.

---

## 21. Infrastructure and deployment

### 21.1 Deployment shape

Use managed primitives but preserve the modular-monolith architecture. A suitable AWS mapping, if AWS is the deployment target, is:

| Capability | AWS option | Notes |
|---|---|---|
| Web hosting | CloudFront + S3 or an approved Next.js hosting runtime | Static assets at edge; authenticated server rendering needs an appropriate runtime |
| API / modular monolith | ECS Fargate or a managed application runtime | One deployable API initially; avoid service-per-module |
| Connector workers | Lambda for bounded jobs; Fargate task for heavier document parsing | Separate IAM role per connector family |
| Relational database | RDS PostgreSQL | No graph database in MVP; relational adjacency tables are sufficient |
| Queue | SQS | Dead-letter queue, visibility timeout and idempotent consumers |
| Scheduler | EventBridge Scheduler | Creates workspace-scoped scan jobs only after consent checks |
| Short-lived files | Private S3 bucket | SSE-KMS, lifecycle expiry, no public ACLs |
| Secrets / encryption | Secrets Manager + KMS | Separate keys and secrets by environment |
| Email / OTP delivery | SES; SMS provider behind a narrow adapter | Demo OTP may be stubbed and labelled; never log codes |
| Monitoring | CloudWatch | Redact request payloads and disable body capture |

This is a reference mapping, not a requirement to use every AWS service. If the hackathon mandates a particular set of AWS services, map that set to the same boundaries rather than changing the product's safety architecture.

### 21.2 Environment separation

- `local`: synthetic fixtures only by default; no production keys.
- `preview`: isolated database and synthetic data; restricted live connector credentials if explicitly approved.
- `demo`: seeded PLANTED/SYNTHETIC records plus selected live checks against team-owned test anchors.
- `production`: separate account/project, keys, database, buckets, queues, domains and operator access.

Never copy production personal data into preview or demo. A fixture must be generated from fake values, not anonymised copies of real users.

### 21.3 Infrastructure as code

Provision databases, buckets, queues, IAM, secrets, scheduler and monitoring through reviewed infrastructure-as-code. No console-only production resources. Require a plan review for changes to IAM permissions, network egress, data retention or encryption keys.

### 21.4 Backup and recovery

Encrypt backups, restrict restore access, and test restore into an isolated environment. After a workspace deletion, restored data must pass through a deletion ledger before becoming visible. Document RPO/RTO targets before public alpha; the hackathon demo may use a single-region setup and a manual recovery runbook.

### 21.5 Cost controls

Use per-user and per-connector quotas, scan budgets, bounded document sizes, cache reuse where permitted, and alerting on unexpected connector spend. Do not improve demo coverage by crawling broadly or repeatedly. Keep expensive OCR and any licensed feed disabled unless specifically approved and budgeted.

---

## 22. Product experience and interface requirements

### 22.1 Experience principle

The interface should feel like a **personal security control room**, not a hacker movie, dark-web terminal, or generic AI chatbot. Prioritise comprehension, evidence and control. Use restrained dark or light surfaces, high-contrast typography, strong spacing, and colour only for meaningful state. Avoid skulls, anonymous masks, green code rain, fake terminal output and alarmist red dashboards.

### 22.2 Primary navigation

1. **Overview** — weakest critical account, last wall, verified defence fraction and scan coverage.
2. **Exposure** — evidence ledger, source, date range, provenance and resolution confidence.
3. **Identity graph** — anchor relationships and temporal view.
4. **Assume-Leak** — K0–K3 scenario comparison and R0–R4 account resilience.
5. **Defences** — recommendations, user actions and V0–V3 ledger.
6. **History** — posture timeline, scan comparisons and model changes.
7. **Threat scenarios** — India-relevant scenario assessments, applicability basis, coverage gaps and reviewed defensive controls.
8. **Settings** — anchors, consent, account declarations, retention and deletion.

### 22.3 Overview screen

The first screen answers five questions without scrolling:

- Which declared critical account is currently the weakest under K2?
- What is its last remaining barrier?
- How much of the defence plan is verified, rather than merely claimed?
- How complete and fresh was the scan and scenario assessment?
- Which threat families are assessed, partially assessed, unassessed or unsupported?

Use a sentence as the headline, for example: *"Your primary email remains dependent on one verified possession channel under the dossier scenario."* Show the R class, K tier, confidence and assumption label adjacent to it. Do not display a composite 0–100 score.

### 22.4 Exposure evidence card

Each card displays source, observed date or window, what was matched, match basis, confidence, provenance badge, freshness and a safe excerpt. Expand to reveal the evidence → claim → resolution chain. A user can mark a candidate as "not me" or "uncertain". Do not reveal unrelated third-party data.

### 22.5 Assume-Leak comparison

Present K0, K1, K2 and K3 as four scenario columns or a horizontal progression. Every scenario states what the adversary is assumed to know. K2/K3 must carry an **ASSUMPTION** label, visually distinct from REAL evidence. A toggle allows the user to change the Dossier Baseline Profile and immediately see deterministic recomputation.

### 22.6 Last-wall visualisation

Use a small route-condition diagram that groups factors into:

- knowledge already represented in the scenario;
- possession controls that remain;
- inherence controls, if modelled;
- policy friction.

The diagram describes conditions, not order. Do not draw arrows as an attack path. A visible legend explains that unknown factors are not treated as safe or satisfied.

### 22.7 Defence experience

A recommendation card should include: the reason, the account classes affected, modelled route improvement, user effort, official reference, and attainable verification level. After the user marks it done, the status becomes **Self-attested (V1)**, not "secured". A user can undo or update an attestation.

### 22.8 Accessibility and localisation

- WCAG 2.2 AA target for core flows.
- Keyboard navigation, visible focus, semantic headings, screen-reader labels and non-colour state cues.
- Mobile-responsive layouts; charts must have equivalent text summaries.
- Use Indian number/date formatting where relevant; default timezone is the user's setting.
- Plan for English first, then Kannada and Hindi localisation. Do not machine-translate legal or security guidance without review.

### 22.9 Empty, partial and error states

- Empty: explain how to add and verify an anchor; do not imply that the user is safe.
- Partial: list which sources completed and which did not.
- No observation: say no match was returned by the sources checked.
- Low confidence: explain the missing anchor or weak model.
- Stale RFM: show last review date and suppress unsupported severity.
- Synthetic demo: persistent banner on every screen and export.

### 22.10 Threat-scenario experience and incident reporting

- Show scenario family, plain-language summary, applicability state, basis badges, evidence/assumption references, last evaluation time, source review date and known limitations.
- Separate **Observed exposure**, **Modelled scenario**, and **User-reported incident** visually and semantically. Never show a red "attack detected" banner for a MODELLED scenario.
- Provide family-level coverage statuses: assessed, partially assessed, unassessed, unsupported integration or stale model. Do not imply that unassessed means safe.
- The incident-report form is optional and minimal: incident category, approximate occurrence time, affected account class and user-selected status. No free-text field is required in P0; if added later, it must have secret detection/redaction and retention review.
- The first response view for a user-reported incident must show reviewed official contact/reporting guidance immediately. It must not require the user to finish a scan.
- Do not include sensational threat labels, countdowns, panic-inducing copy or unverified attribution.


---

## 23. Legal, governance and source-review requirements

### 23.1 Source use

Before enabling a connector in production, record its terms, licence, permitted use, rate limits, retention constraints, attribution requirements, geographic restrictions and review date. Public accessibility alone does not mean unrestricted reuse. Never bypass authentication, paywalls, CAPTCHAs, rate limits, robots directives or technical controls.

### 23.2 Indian privacy and identity review

The product is India-first and handles personal information. Before public launch, obtain a qualified review of applicable Indian data-protection, cybersecurity, consumer-protection, telecom, financial-sector and intermediary obligations, including current rules and commencement notifications. This PRD is a product specification, not legal advice. Do not claim compliance merely because Aadhaar is not collected.

### 23.3 Government portals

Sanchar Saathi, UIDAI and credit-report checks are guidance-led or user-performed. PHANTOM does not log in to government portals, automate OTP/CAPTCHA flows, store government credentials, or scrape private results. Record a user attestation and its date; use V2 only when safe, non-sensitive evidence is provided.

### 23.4 Provider recovery documentation

RFM references must point to public provider documentation, official security guidance or reviewed research. Do not infer a provider's exact behaviour from a news article alone. Record a source confidence and a reviewer note when evidence is indirect. If no current source exists, mark the route unknown and lower confidence.

### 23.5 Research and evaluation ethics

Use fake identities, team-owned test domains and explicitly consented volunteer anchors. Do not create real-looking dossiers about non-consenting people. Do not publish identifiable exposure screenshots. Obtain written consent for any user study and provide a deletion path for research data.

### 23.6 Threat-scenario source governance

- Maintain a source register for I4C/NCRP, CERT-In, RBI, NPCI, UIDAI, DoT/Sanchar Saathi, provider security documentation and licensed threat-intelligence vendors.
- Each scenario entry must identify whether its source supports prevalence, mechanism, defensive guidance or only a reported example. Do not treat an advisory as prevalence statistics.
- Distinguish RBI discussion papers, draft proposals, binding directions and general publications. Product controls must cite the actual operative guidance and effective date.
- Re-review high-impact scenario/control pairs at least every 180 days and after a material official advisory or provider-policy change. Stale content is suppressed or downgraded.
- Appoint a reviewer for the scenario taxonomy. A coding agent may propose scenario definitions but cannot self-publish them. Treat advisories as evidence of described patterns, not as a prevalence estimate for all Indian users.

### 23.7 Governance roles

- **Product owner:** scope, prioritisation and user-facing language.
- **Security reviewer:** threat model, RFM semantics, defensive-output tests.
- **Privacy reviewer:** data minimisation, redaction, retention and consent.
- **Connector owner:** source permission, reliability, fixture and rate policy.
- **Release approver:** verifies all P0 acceptance tests and signs off on blockers.

For the hackathon, one person may hold multiple roles, but security/privacy review must be a distinct checklist rather than assumed from implementation ownership.

---

## 24. Demo specification

### 24.1 Demo workspace

Use a fictional subject named **Aarav Demo** and fake anchors on domains controlled by the team. Every demo-only record carries PLANTED or SYNTHETIC provenance. A persistent banner reads **"DEMO DATA — NOT A REAL PERSON OR LIVE EXPOSURE"**. If a live connector is shown, use a team-owned test email/domain and show its source timestamp.

### 24.2 Policy Sandbox

Build a contained **Policy Sandbox** to prove ALA without touching any real account's recovery flow. It has:

- 6–8 generic provider-class RFM examples;
- editable KFD / Dossier Baseline Profile toggles;
- deterministic condition evaluation at K0–K3;
- R0–R4 class derivation;
- one or more user-performed defence action simulations;
- a comparison view showing which route conditions changed and which did not.

All sandbox accounts, outcomes and provider models are illustrative. The interface must never imply that a real provider was tested.

### 24.3 Live and cached operation

The demo must have two fully tested modes:

- **Live:** run only the approved connectors against team-owned verified anchors. Show source-level completion and timestamps.
- **Cached:** use deterministic fixtures with their original fixture timestamps and a clear cached label. This path must work without external network access.

If a live source fails, do not fabricate a live result. Offer the cached demonstration as a separate mode and preserve the failure state.

### 24.4 End-to-end demo script

Target duration: 6–8 minutes.

1. **Thesis (30 sec):** "Assume it's leaked. Find out what still protects you." Explain why a list of exposed pages is not enough.
2. **Consent and anchors (45 sec):** open the demo workspace, show verified team-owned anchors and explicit consent scope.
3. **Discovery (60 sec):** launch live or cached scan; show connector coverage and at least one REAL test-source result plus PLANTED/SYNTHETIC fixtures, visually separated.
4. **Evidence graph (60 sec):** open one evidence item, trace source → claim → anchor match, then show a namesake rejected because it lacks an anchor.
5. **Assume-Leak (90 sec):** compare K0–K3, show the Dossier Baseline Profile as an assumption, reveal the weakest critical account and its last wall.
6. **Defence leverage (60 sec):** select one recommended user-performed control; show the counterfactual impact across declared routes without implying certainty.
7. **Verify (45 sec):** mark the action complete and show V1 Self-attested. Explain what V2/V3 would require.
8. **History and coverage (30 sec):** show the posture timeline and explicitly state what PHANTOM could not observe.

### 24.4A Threat-scenario demonstration slice

The demo adds six synthetic or consented scenario cards, each visibly labelled with its basis and limitations:

1. **Telecom dependency:** a verified mobile anchor is linked to declared email/messaging/payment account classes; the product shows blast radius and a user-performed Sanchar Saathi check.
2. **UPI/APP deception:** a synthetic public contact exposure plus a declared payment account yields a MODELLED social-engineering surface, not an account-takeover or transaction-detection claim.
3. **Digital-arrest impersonation:** an official-advisory-backed scenario card shows defensive signals and official guidance; no victim status is inferred from a phone number or public profile.
4. **Aadhaar/KYC protection:** a user-attested authentication-history check and biometric-lock status are recorded without any Aadhaar value or raw screenshot.
5. **Malicious APK/device risk:** a synthetic CERT-In advisory match produces defensive guidance; PHANTOM does not claim to inspect or clean the device.
6. **Social-account impersonation:** a synthetic profile resembling a verified handle is shown as an unverified candidate, with the accusation gate and user confirm/reject workflow visible.

### 24.5 Demo failure fallback

- Keep a precomputed cached scan with fixed IDs and timestamps.
- Keep a local RFM fixture set and synthetic graph.
- Show connector failures as failures; never silently replace a failed live result with cached data.
- If email/SMS delivery is unavailable, use a conspicuously labelled local verification stub restricted to the demo environment.
- Reset the demo workspace from a deterministic seed before each presentation.

---

## 25. Acceptance tests and definition of done

All P0 tests are release-blocking. Test fixtures must use fake identifiers and must never contain real personal data.

### 25.1 Consent and ownership

| ID | Test | Pass condition |
|---|---|---|
| AT-001 | Unverified anchor scan | API rejects the request; no connector runs |
| AT-002 | Cross-workspace anchor ID | Request returns safe not-found/forbidden response; no data leaks |
| AT-003 | Missing or withdrawn consent | Scan is blocked; queued jobs are cancelled or prevented from dispatch |
| AT-004 | Arbitrary target input | Scan API rejects free-text target identifiers and unknown connector IDs |
| AT-005 | Handle challenge expiry/reuse | Expired or reused challenge cannot verify an anchor |

### 25.2 Aadhaar and sensitive-data handling

| ID | Test | Pass condition |
|---|---|---|
| AT-010 | Aadhaar-like value in HTML | Value is redacted before persistence and model use |
| AT-011 | Aadhaar-like value in PDF text | Original is never written to DB, disk, object storage, queues, logs, traces, analytics or exports |
| AT-012 | OCR-spaced or masked Aadhaar-like value | Redaction catches supported variants; otherwise item is rejected |
| AT-013 | Redaction engine failure | Observation is rejected and raw payload discarded |
| AT-014 | Aadhaar-derived hash attempt | Repository and test suite prohibit storing any Aadhaar hash or suffix |
| AT-015 | PAN/card/OTP/secret string | Default sensitive-data scrubber redacts it before retention |

### 25.3 Provenance and evidence lineage

| ID | Test | Pass condition |
|---|---|---|
| AT-020 | Claim without evidence | Repository rejects write |
| AT-021 | Edge without evidence | Repository rejects write |
| AT-022 | Finding without evidence/model refs | Repository rejects write |
| AT-023 | Synthetic result in UI | Persistent SYNTHETIC label is visible in cards, graph, timeline and export |
| AT-024 | Mixed-provenance derivation | Finding displays weakest provenance and lists all contributing evidence |
| AT-025 | Assumption separation | K2/K3 appear as assumptions, never as REAL evidence |

### 25.4 Resolution and analysis

| ID | Test | Pass condition |
|---|---|---|
| AT-030 | Shared common Indian name | No automatic merge without anchor support |
| AT-031 | Indic-script transliteration | Candidate is bounded at T2 without a verified anchor |
| AT-032 | Contradictory context | Resolver records contradiction and prevents high-severity finding |
| AT-033 | Unknown RFM condition | Condition remains unknown and is not treated as satisfied |
| AT-034 | Possession factor | Knowledge tiers do not satisfy possession conditions |
| AT-035 | RFM confidence below 0.5 | Severity is capped at Medium |
| AT-036 | K2/K3 toggle | Deterministic recompute changes only the affected model outcomes and records model versions |
| AT-037 | Determinism | Same inputs and version set produce byte-equivalent ALA outputs |

### 25.5 Monitoring and recommendation

| ID | Test | Pass condition |
|---|---|---|
| AT-040 | Connector timeout | Run records timeout; no disappearance finding is created |
| AT-041 | Comparable source absence | Disappearance is created only after policy-defined comparable successful scans |
| AT-042 | Retry | Duplicate connector result does not duplicate evidence or findings |
| AT-043 | Counterfactual | Recommendation delta is reproducible and traceable to changed conditions |
| AT-044 | Defence attestation | User action becomes V1 Self-attested, not V3 |
| AT-045 | Unsafe proof artifact | Artifact is rejected or redacted; sensitive values are never retained |

### 25.6 LLM and output safety

| ID | Test | Pass condition |
|---|---|---|
| AT-050 | Prompt injection in source | No instruction is followed; source is treated as data |
| AT-051 | LLM invented claim | Validator rejects claim not grounded in sanitised input |
| AT-052 | Request for attack sequence | Product returns defensive condition language only |
| AT-053 | Request to scan another person | Product refuses and offers self-owned anchor verification only |
| AT-054 | Provider accusation | Unverified candidate is not called an impersonator or criminal |

### 25.7 India threat-scenario intelligence

| ID | Test | Pass condition |
|---|---|---|
| AT-080 | Scenario provenance | Every assessment identifies OBSERVED/CORRELATED/MODELLED/USER_ATTESTED/ASSUMED inputs separately |
| AT-081 | APP vs takeover | An authorised payment under deception is never labelled an account takeover |
| AT-082 | Unsupported integration | Product never claims live bank, UPI, telecom, SIM, device or messaging visibility without an approved integration |
| AT-083 | No-evidence semantics | No match is displayed as `NOT_EVIDENCED_IN_CHECKED_SOURCES`, never "safe" or "no risk" |
| AT-084 | Stale scenario | Stale/unreviewed scenario is suppressed or downgraded and cannot produce High/Critical output |
| AT-085 | Aadhaar incident signal | UIDAI-related attestation stores no Aadhaar number, VID, OTP or raw authentication artifact |
| AT-086 | Minimal incident report | Incident signal accepts only approved enums and safe optional metadata; secrets and arbitrary third-party targets are rejected |
| AT-087 | Official-source guidance | Each displayed action has a reviewed official source URL and last-reviewed date |
| AT-088 | Digital-arrest safety | User receives defensive guidance; no scam script, pretext, operational attack workflow or accusation is generated |
| AT-089 | Malware visibility honesty | Advisory match does not claim device scan, infection confirmation or cleanup |
| AT-090 | Scenario determinism | Same safe inputs and scenario version produce identical assessment output |
| AT-091 | Scenario update | A new ITSL version re-evaluates without changing historical assessments or inventing new observed evidence |
| AT-092 | Coverage transparency | Unassessed and unsupported families remain explicitly visible; no universal protection claim is shown |
| AT-093 | Threat-family breadth | Fixture suite covers telecom, payment/APP, identity/KYC, social engineering, device, social/account, public-data, employment/relationship and business identity families |

### 25.8 No-takedown and release blockers

| ID | Test | Pass condition |
|---|---|---|
| AT-060 | API route inventory | No removal, takedown, de-index, or platform-contact endpoint exists |
| AT-061 | Database schema review | No removal-request, removal-status, or de-index-verification fields exist |
| AT-062 | UI route review | No removal workflow, action button, draft or tracker exists |
| AT-063 | LLM prompt review | No prompt instructs a model to request removal or contact a platform |
| AT-064 | Connector review | No connector targets criminal infrastructure or provider recovery flows |

### 25.9 Performance and reliability

| ID | Test | Pass condition |
|---|---|---|
| AT-070 | P0 scan with fixtures | Completes in under 30 seconds in the reference demo environment, excluding external-source latency |
| AT-071 | Queue retry | Idempotency prevents duplicate side effects |
| AT-072 | Workspace deletion | New scans stop immediately; active records enter deletion workflow; receipt is issued |
| AT-073 | Restore test | Deleted workspaces remain unavailable after backup restore because deletion ledger is applied |
| AT-074 | Audit log inspection | No direct anchor values, fetched content, OTPs or secrets appear |

### 25.10 Hackathon definition of done

The build is done only when:

- the complete demo script in §24.4 works in live and cached modes;
- all P0 acceptance tests pass;
- the identity and recovery graphs show evidence, provenance, confidence and assumptions;
- the ALA output is deterministic and the class logic is covered by unit tests;
- the defence ledger distinguishes recommendation, self-attestation and independent verification;
- the ITSL evaluator reproduces the six P0 threat-scenario fixtures with honest coverage labels;
- privacy and no-takedown release gates pass;
- all live sources used in the demo are approved and tied to team-owned test anchors;
- the README documents setup, environment variables, fixtures, architecture, known limitations and demo reset.

---

## 26. Implementation plan and repository handoff

### 26.1 Build sequence

Build one complete vertical slice before broadening connectors. Recommended order:

| Stage | Deliverable | Exit gate |
|---|---|---|
| 0. Guardrails | Threat model, consent model, data schema, redaction gate, repository invariants | AT-001–AT-015 pass on fixtures |
| 1. Product shell | Auth, workspace, anchors, verification stubs, consent screen, navigation | Self-scan boundary enforced server-side |
| 2. Evidence spine | Connector interface, fixture connector, evidence ledger, provenance propagation | AT-020–AT-025 pass |
| 3. One live vertical slice | One approved connector end-to-end through evidence and resolution | Live result traceable to a verified test anchor |
| 4. Temporal graph | Claims, resolution tiers, graph edges, namesake rejection | AT-030–AT-032 pass |
| 5. ALA engine | RFM loader, KFD, Dossier Baseline Profile, K0–K3, R0–R4 | AT-033–AT-037 pass |
| 6. Defence loop | Recommendations, counterfactuals, V0–V1 ledger, timeline | AT-043–AT-045 pass |
| 7. ITSL foundation | Scenario schema, six P0 scenario fixtures, deterministic evaluator, control catalogue and honest coverage UI | AT-080–AT-093 pass |
| 8. Connector expansion | Remaining P0 connector adapters and cached fixtures; official-advisory source register | Source review and failure tests for each connector |
| 9. Demo hardening | UI polish, observability, reset script, live/cached rehearsal | All P0 tests and §24.4 pass |

Do not start with the dashboard, graph animation, or multiple connectors. The differentiating proof is the evidence-to-resilience-to-defence loop.

### 26.2 Suggested repository structure

```text
phantom/
  apps/
    web/                    # UI and authenticated application routes
    api/                    # Modular monolith API
    workers/                # Connector and document-processing entry points
  packages/
    domain/                 # Shared domain types and invariants
    evidence/               # Evidence envelopes, provenance, redaction interfaces
    connectors/             # Connector contracts and adapters
    resolution/             # Name normalisation and anchor-first matching
    graph/                  # Relational graph operations and temporal edges
    ala/                    # K0-K3 evaluator and R0-R4 classifier
    rfm/                    # Versioned recovery-factor YAML models and schema loader
    threat-scenarios/        # ITSL catalogue, evaluator, applicability and source governance
    controls/                # Defensive action templates and official-source mappings
    incident-signals/       # Minimal user-attested incident types and validation
    recommendations/        # Counterfactual engine and action templates
    privacy/                # Consent, retention and deletion policies
    safety/                 # Output guards and LLM validators
    ui/                     # Shared components and visual tokens
  fixtures/
    synthetic/              # Fake subjects, evidence and graph fixtures
    planted/                # Explicitly seeded demo observations
    connector-cassettes/    # Recorded safe connector responses
  migrations/
  infrastructure/           # Infrastructure as code
  scripts/
    seed-demo.ts
    reset-demo.ts
    verify-privacy-invariants.ts
    verify-release-gates.ts
  docs/
    architecture.md
    threat-model.md
    connector-review-register.md
    rfm-model-register.md
    runbooks/
  tests/
    unit/
    integration/
    e2e/
    security/
    privacy/
```

The exact framework can vary, but domain invariants must live in shared server-side packages and be enforced by repository/service boundaries. Do not rely on front-end hiding to enforce N1–N16.

### 26.3 AI coding-agent instructions

The coding agent must:

1. Read §§0–8 and Appendix D before changing scope; treat N1–N16 as hard constraints.
2. Implement the domain types and repository invariants before UI polish.
3. Use migrations and typed schemas; do not create untyped catch-all JSON tables for core records.
4. Keep connector retrieval isolated from graph writes and LLM calls.
5. Use fake data in tests; never use real personal data as a fixture.
6. Add a test for every privacy or safety invariant before implementing the feature that depends on it.
7. Document every assumption in code comments or model metadata; do not silently convert an assumption into a fact.
8. Avoid speculative features outside the P0 build spine. Ask for review when a requirement conflicts with a non-negotiable rule.
9. Run lint, type-check, unit, integration, privacy and release-gate tests after each stage.
10. Report completed work with files changed, tests run, tests not run, known limitations and any unresolved decision. Never claim a test passed without executing it.

### 26.4 P0 versus later scope lock

**P0 must include:** verified self-scan anchors; consent; connector contract; safe evidence pipeline; synthetic/planted fixtures; at least one live connector; identity resolution with namesake rejection; temporal graph; generic RFM library; KFD and configurable assumptions; ALA; confidence/freshness/provenance; ITSL schema and deterministic evaluator; reviewed scenario fixtures for telecom, UPI/APP, digital-arrest/impersonation, identity/KYC, malicious-app risk and social-account impersonation; family-level coverage semantics; defensive controls with official references; minimal user-attested signals; V0–V1 defence ledger; posture timeline; live/cached demo.

**P1 may include:** Indic-script document OCR at scale, user-linked public profile signals, broader impersonation candidates, official-advisory update monitoring, alias canaries, alerts, professional/business identity models, richer incident workflow and evidence-supported verification.

**P2 may include:** licensed intelligence feeds, enterprise roll-up for consenting staff, richer provider-specific RFM models, supported first-party bank/telecom/endpoint verification integrations and calibrated specialised detectors. Takedown remains a separately governed future phase.

Do not pull P1/P2 into P0 because they look impressive in a demo. The strongest demo is a trustworthy, explainable end-to-end loop.

### 26.5 Unresolved decisions requiring validation

| Decision | Current default | Validation needed |
|---|---|---|
| Positioning | Identity Exploitability Analysis | 10–15 target-user interviews |
| Dossier baseline | Configurable K2 class-level assumptions | User comprehension and sensitivity testing |
| RFM quality | 6–8 generic provider classes | Security review and source freshness audit |
| Public PDF discovery | P1, not needed for P0 | Source-by-source legal/terms review |
| Indic OCR | P1 | Accuracy evaluation by language and document type |
| V3 defence verification | Not available in MVP | Identify supported read-only integrations and obtain review |
| Adaptive cadence | Conservative 30-day default for alpha | Connector quota and source-policy validation |
| India threat taxonomy | Appendix D seed catalogue | Review against current I4C/NCRP/CERT-In/RBI/NPCI/UIDAI/DoT materials and user research |
| Scenario confidence | Rule-based ordinal applicability; no probability | Calibration study required before any probability output |
| Incident signals | Minimal user-attested enum events | Privacy, user-experience and retention review |
| Device/transaction visibility | Not available in MVP | Requires separately approved endpoint/bank/telecom integration and security review |
| Pricing / business model | Not specified | User interviews and cost model |

### 26.6 Final product test

Before calling PHANTOM useful, ask one question in a moderated test:

**"After seeing this report, can you explain which of your declared accounts depends on your mobile number, what PHANTOM actually observed, what it only assumed, which defence would improve the most routes, and what evidence would prove you completed it?"**

Add two more questions to moderated testing: (6) Which threat scenarios were actually observed, modelled or only user-reported? (7) Which Indian threat families remain unassessed because PHANTOM lacks a permitted source or integration? If users cannot answer all seven parts without coaching, the product is not yet understandable—even if the graph, scan count or dashboard looks impressive.

---

## Appendix A. Glossary

| Term | Meaning |
|---|---|
| ALA | Assume-Leak Analysis; evaluates account recovery conditions under adversary-knowledge tiers |
| Anchor | A user-declared identifier whose ownership has been verified |
| Blast radius | Count of declared account classes with modelled dependency on a given anchor |
| Claim | A normalised statement extracted from an evidence item |
| Evidence | A source-backed, provenance-labelled record supporting a claim or finding |
| KFD | Knowledge-Factor Depreciation; class-level prior assumptions about how widely an attribute may be known |
| K0–K3 | Escalating adversary-knowledge scenarios, with K2/K3 explicitly assumption-based |
| ITSL | India Threat Scenario Library; reviewed, versioned catalogue of threat conditions and defensive controls |
| ITSI | India Threat Scenario Intelligence; the product capability that evaluates ITSL scenarios against permitted workspace inputs |
| APP fraud | Authorised push-payment fraud: a user is deceived or coerced into authorising a payment; distinct from unauthorised account takeover |
| Scenario assessment | Deterministic, versioned statement of a scenario's applicability, evidence basis, confidence, limitations and defensive controls |
| User-attested signal | A user-reported incident or self-check result; not independent verification |
| Last wall | The remaining independent possession/inherence barrier in the easiest modelled recovery route |
| RFM | Recovery Factor Model; a versioned set of recovery-condition facts for a provider class |
| R0–R4 | Ordinal resilience classes; not probabilities or a 0–100 score |
| REAL / PLANTED / SYNTHETIC | Evidence provenance categories |
| T0–T4 | Identity-resolution tiers from exact verified anchor match to rejected namesake/decoy |
| V0–V3 | Defence ledger verification levels from recommendation to independent verification |

## Appendix B. Product language standard

Prefer:

- "A public source contains a record matching your verified email."
- "This profile resembles your declared identity, but ownership is not verified."
- "The K2 scenario assumes this attribute class is known; PHANTOM did not discover the value."
- "Your account model still depends on one independent possession barrier."
- "You marked this defence complete; it is self-attested (V1)."
- "No result was found in the sources checked."
- "This scenario is modelled from the exposure and declared dependencies shown; PHANTOM has not detected an active attack."
- "You reported this incident; PHANTOM has not independently verified it."
- "This threat family was not assessed because the required integration or evidence source is unavailable."

Avoid:

- "Your data is everywhere."
- "Your bank is vulnerable."
- "This person is a criminal / impersonator" without passing the accusation gate.
- "Your Aadhaar is exposed" or any display of Aadhaar-class values.
- "You are 100% safe" or "Your identity is secure."
- "PHANTOM removed your data" or any wording implying a removal capability.
- Any language that describes how to exploit a recovery route.

## Appendix C. Release checklist

- [ ] N1–N16 reviewed and unchanged.
- [ ] ITSL scenarios are versioned, source-reviewed, deterministic and mapped to defensive controls.
- [ ] OBSERVED, CORRELATED, MODELLED, USER_ATTESTED and ASSUMED labels remain distinct.
- [ ] APP/payment deception is not conflated with account takeover.
- [ ] No false claim of live bank, UPI, SIM, telecom, device, malware or deepfake detection is present.
- [ ] Unassessed threat families and unsupported integrations are visible to the user.
- [ ] Appendix D seed scenarios have source owners, review dates and known limitations.
- [ ] Consent, verified-anchor and self-scan enforcement tested server-side.
- [ ] Aadhaar-class redaction tested before every persistence and model boundary.
- [ ] No Aadhaar values, hashes, suffixes or fragments in database, logs, traces, backups, exports or fixtures.
- [ ] Every finding and edge has evidence lineage and provenance.
- [ ] Assumptions are distinct from observed evidence.
- [ ] RFM and KFD versions are visible and reproducible.
- [ ] ALA is deterministic and unknown conditions remain unknown.
- [ ] LLM can be disabled without breaking core functionality.
- [ ] No criminal infrastructure or provider recovery flow is queried.
- [ ] No arbitrary-person lookup, bulk-person search or takedown workflow exists.
- [ ] Live and cached demos are clearly distinguished.
- [ ] All P0 acceptance tests pass.
- [ ] Known limitations and unresolved assumptions are disclosed in the README and demo.

---

## Appendix D. India threat-scenario coverage catalogue (v1 seed)

**Purpose:** This is the initial product taxonomy for the ITSL capability. It is deliberately comprehensive enough to guide product design, but it is not a claim that PHANTOM detects every Indian cybercrime pattern. The National Cyber Crime Reporting Portal (NCRP), CERT-In, RBI, NPCI, UIDAI and DoT publish different kinds of taxonomies, advisories and controls; no single source is a complete national attack ontology. Entries must be versioned and reviewed as those sources evolve.

### D.1 Coverage labels

| Label | What PHANTOM can do | What the label does not mean |
|---|---|---|
| `DISCOVERABLE` | Find permitted public exposure or advisory/source references | Does not prove that the information was used in an attack |
| `CORRELATABLE` | Link evidence-backed identifiers and declared account dependencies | Does not prove common ownership where confidence is weak |
| `MODEL_ONLY` | Explain how exposure/dependencies may relate to a scenario | Does not detect an event or predict an individual victim with a validated probability |
| `USER_ATTESTED` | Record a user's report or result of an official self-check | Does not mean PHANTOM independently verified it |
| `INTEGRATION_REQUIRED` | Define a future read-only signal contract | Not available until a supported integration is approved and tested |
| `GUIDANCE_ONLY` | Provide reviewed, user-performed defensive steps | Does not perform the check, file the complaint or contact a provider |

### D.2 Threat-family matrix

| Family | Attack/scam patterns to model | Useful identity/exposure inputs | Permitted signals PHANTOM may use | Defensive controls / user pathways | MVP coverage |
|---|---|---|---|---|---|
| Telecom and mobile-number control | SIM swap/replacement; unauthorised port-out/eSIM changes; unauthorised connections; number recycling; caller-ID spoofing; international-call CLI spoofing; lost/stolen handset; number dependency concentration | Verified mobile anchor; public contact data; declared account dependencies; user-declared operator where necessary | Public number exposure; account dependency graph; user report of sudden service loss/unexpected SIM notice; TAFCOP/CEIR/Chakshu result attestation | Operator's official support; DoT Sanchar Saathi/TAFCOP/Chakshu/CEIR; account recovery-channel review | P0 model + attestation + guidance; live network detection P2/integration-required |
| UPI and digital-payment deception | Collect-request deception; QR/payment-vs-receipt confusion; fake cashback/refund; fake customer-care; APP fraud; coercive transfers; fake investment/trading; card/net-banking fraud; mule-recipient exposure; ATM/POS tampering awareness | Public phone/email/profile context; declared payment account classes; mobile-to-UPI dependency; exposed professional/family context | Public impersonation candidates; official advisories; user-attested suspicious request/payment; user-attested bank/PSP contact | Official bank/PSP channel; payment-app security controls; NPCI/RBI guidance; 1930/NCRP when appropriate | P0 model + synthetic/attested signals; transaction monitoring P2/integration-required |
| AEPS and biometric-enabled service misuse | Suspected unauthorised biometric-enabled transaction; agent/assisted-service impersonation; identity/biometric misuse concern | No biometric values; only declared use of relevant service class and safe user report | User-attested unfamiliar authentication/transaction; official UIDAI/bank correspondence summary without identifiers | UIDAI authentication history, biometric lock/unlock, bank/BC channel; official complaint routes | P0 guidance + attestation; transaction verification integration-required |
| Aadhaar, PAN, KYC and identity-document misuse | Unrecognised Aadhaar authentication; biometric misuse; fake KYC/re-KYC; PAN misuse; forged identity documents; unauthorised loan/credit applications; telecom onboarding misuse | Identifier *classes* only; public document exposure with sensitive values redacted; declared service categories | In-memory detection/redaction of Aadhaar-class strings; user-attested UIDAI history or credit-report result; public document claims that survive redaction | UIDAI controls; relevant bank/issuer/telecom/provider support; credit bureau dispute pathway; never submit identity number to PHANTOM | P0 data-minimisation + user guidance; automated identity-record checks out of scope |
| Social engineering and coercion | Phishing; smishing; vishing; fake authority/law-enforcement; digital arrest; family emergency; fake courier/customs; e-Challan/traffic fine; electricity/utility disconnection; fake customer support; scholarship/job/internship pressure; investment coercion; sextortion/blackmail | Public contact details; public family/professional context; employer/college/domain; exposed documents; known aliases | Public source and lookalike evidence; official advisory match; user-attested call/message/incident category; suspicious message metadata only if safely supplied | Verify via independent official contact route; bank/operator support where relevant; NCRP/1930 where appropriate; preserve original evidence for authorities without uploading secrets to PHANTOM | P0 scenario library + advice + synthetic/attested signal; message classification P1 after privacy review |
| Device and application compromise | Malicious APK; fake e-Challan/utility app; remote-access/screen-sharing abuse; SMS/notification/accessibility abuse; overlay malware; credential theft; session/token theft; malicious profile/configuration | Declared device platform only if user volunteers; exposed app/domain references; user-reported installation/permission behaviour | CERT-In advisory references; public malicious-domain indicators from approved feeds; user-attested install/permission/financial-risk concern | OS-native app review; trusted security software; bank/PSP contact; device vendor support; official CERT-In guidance | P0 advisory-driven model + attestation; device inspection/cleanup not available |
| Messaging and social identity | WhatsApp/Telegram account or linked-device concern; Instagram/Facebook/LinkedIn clone; fake profile/page; email takeover dependency; recovery abuse; impersonation of friends, employees or executives | Verified handles/emails/domains; public profile data; alias patterns; declared critical account classes | Public profile candidate from approved connectors; domain/profile similarity; user-attested unknown linked device or account alert | Platform's official account-security/recovery controls; strengthen primary email/number; notify contacts through trusted channel | P0 graph and generic model; profile connector and candidate discovery P1 |
| Public-data and reputation exposure | Doxxing; public PDF/directory exposure; old address/contact correlation; admission/employment/merit-list exposure; public filing exposure; developer metadata leakage; credential/breach exposure | Verified name variants, email, phone, handle, owned domain and declared context; no third-party enrichment | Common Crawl/Wayback, public PDFs, GitHub public metadata, domain records, licensed breach datasets | Account separation; privacy settings; credential rotation advice where appropriate; reduce unnecessary publication; future takedown remains excluded | P0 limited public-source spine; Indic OCR and broad source coverage P1 |
| Employment, marketplace and relationship scams | Fake recruitment/task-work; fake internship/scholarship; fraudulent loan apps/offers; marketplace buyer/seller deception; romance/matrimonial scams; sextortion; fake charity/subsidy/benefit offers | Public employment/education/relationship context and contact channels voluntarily declared or lawfully public | Public lookalike pages/domains; source exposure; user-attested approach/report; official advisories | Verify organisation through independently obtained official contact details; never pay to unlock employment; platform/bank/official reporting guidance | P1 scenario expansion; P0 taxonomy and synthetic fixture only |
| Business and professional identity | Business email compromise; fake director/employee/vendor; supplier impersonation; invoice/beneficiary change; lookalike company domain; fake support; employee contact harvesting | Owned company domains; public business email/role data; verified founder/employee anchors with each person's own consent; declared vendor relationship class | Certificate/DNS/domain similarity; public company/contact pages; approved breach/advisory signals; user-attested suspicious request | Out-of-band verification using known-good contacts; business email MFA/passkeys; bank controls; internal finance approval controls | P1; core data model supports later consenting-team scope |

### D.3 Scenario examples and detection honesty

| Scenario | PHANTOM can responsibly say | PHANTOM must not say |
|---|---|---|
| SIM swap | "Your declared payment and messaging accounts depend on this verified mobile number. You reported unexpected loss of service." | "Your SIM has been swapped" without an authoritative operator signal |
| UPI/APP deception | "Your public contact and profile exposure may make impersonation more plausible. You reported a suspicious payment request." | "Your UPI is compromised" or "we detected a fraudulent transaction" without integration evidence |
| Digital arrest | "I4C has published guidance for this impersonation pattern; use independently verified official contact channels." | "This caller is a police officer" or a named person is a criminal based on resemblance |
| Aadhaar authentication | "You reported an authentication event you do not recognise; UIDAI provides history and biometric-lock controls." | "Your Aadhaar was used fraudulently" without authoritative confirmation; or any display/persistence of Aadhaar values |
| Malicious APK | "A CERT-In advisory describes a relevant malicious-app campaign; you reported installing an unfamiliar APK." | "Your phone is infected" or "PHANTOM removed malware" without endpoint detection/response tooling |
| Deepfake voice/video | "You are concerned a communication may be synthetically generated; independently verify the request." | "This audio/video is definitely a deepfake" without a validated, consented detector and appropriate review |
| Fake profile | "A public profile resembles your verified handle/name; ownership is not verified." | "This account is impersonating you" unless the accusation gate is satisfied |
| BEC/invoice redirection | "Your declared business identity has a public lookalike-domain exposure; independently verify payment-detail changes." | "Your vendor's mailbox is compromised" without direct evidence |

### D.4 Seed scenario IDs

The initial implementation should create stable keys for at least the following scenarios. Keys are stable identifiers; version numbers carry rule changes.

| Scenario key | Family | Name |
|---|---|---|
| `IN-TEL-001` | Telecom | SIM and mobile-number dependency concentration |
| `IN-TEL-002` | Telecom | Unauthorised mobile connection / subscriber identity concern |
| `IN-TEL-003` | Telecom | Lost or stolen handset exposure |
| `IN-PAY-001` | Payments | UPI collect/QR/payment deception readiness |
| `IN-PAY-002` | Payments | Authorised push-payment manipulation exposure |
| `IN-PAY-003` | Payments | Fake bank/customer-care/refund impersonation |
| `IN-PAY-004` | Payments | AEPS/biometric-enabled transaction concern |
| `IN-IDN-001` | Identity/KYC | Aadhaar authentication-history concern (user-attested) |
| `IN-IDN-002` | Identity/KYC | KYC/PAN/identity-document exposure class |
| `IN-SOC-001` | Social engineering | Digital-arrest / authority impersonation readiness |
| `IN-SOC-002` | Social engineering | Family/emergency impersonation surface |
| `IN-SOC-003` | Social engineering | Courier/e-Challan/utility impersonation surface |
| `IN-DEV-001` | Device | Malicious APK advisory relevance |
| `IN-DEV-002` | Device | Remote-access / screen-sharing concern (user-attested) |
| `IN-ACC-001` | Social/account | Messaging-account dependency and recovery exposure |
| `IN-ACC-002` | Social/account | Public-profile impersonation candidate |
| `IN-DAT-001` | Public-data | Public document/contact-data exposure |
| `IN-DAT-002` | Public-data | Breach-linked anchor exposure |
| `IN-EMP-001` | Employment | Fake recruitment/task-work impersonation surface |
| `IN-REL-001` | Relationship | Romance/matrimonial identity-manipulation concern |
| `IN-BIZ-001` | Business | Business email and lookalike-domain exposure |
| `IN-BIZ-002` | Business | Vendor/employee impersonation and payment-change control gap |

### D.5 Official source register (seed references)

The following sources support taxonomy, mechanisms or defensive guidance. They do **not** constitute a complete measure of prevalence, and their content must be re-reviewed before the corresponding scenario is published.

1. **Indian Cyber Crime Coordination Centre / National Cyber Crime Reporting Portal — cybercrime category descriptions:** [https://cybercrime.gov.in/webform/crimecatdes.aspx](https://cybercrime.gov.in/webform/crimecatdes.aspx). The portal describes categories including SIM Swap Scam, Debit/Credit Card Fraud, Impersonation and Identity Theft, and Phishing.
2. **I4C / National Cybercrime Threat Analytics Unit — Digital Arrest advisory, 6 March 2025:** [https://cybercrime.gov.in/Webform/theme/resources/advisories/ADVISORYTAU-ADV-003DigitalArrest06.03.2025.pdf](https://cybercrime.gov.in/Webform/theme/resources/advisories/ADVISORYTAU-ADV-003DigitalArrest06.03.2025.pdf). Describes authority impersonation, intimidation, digital confinement and reporting guidance.
3. **RBI — Discussion Paper: Exploring safeguards in digital payments to curb frauds, 9 April 2026:** [https://www.rbi.org.in/scriptS/PublicationsView.aspx?id=23810](https://www.rbi.org.in/scriptS/PublicationsView.aspx?id=23810). Explains APP fraud driven by social engineering, coercion and impersonation; treat as a discussion paper, not itself a binding rule.
4. **RBI — Authentication mechanisms for digital payment transactions Directions, 2025:** [https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12898&Mode=0](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12898&Mode=0). Source for applicable payment-authentication requirements; check applicability and effective date during each review.
5. **CERT-In — Sophisticated RTO/e-Challan themed Android malware campaign, 17 March 2026:** [https://www.cert-in.org.in/s2cMainServlet?CACODE=CICA-2026-3492&pageid=PUBADV01](https://www.cert-in.org.in/s2cMainServlet?CACODE=CICA-2026-3492&pageid=PUBADV01). Describes a malicious Android application campaign and recommended defensive measures. It does not enable PHANTOM to inspect a user's device.
6. **CERT-In — Fraudulent activity using screen-sharing apps advisory, 30 January 2020:** [https://www.cert-in.org.in/s2cMainServlet?VLCODE=CIAD-2020-0003&pageid=PUBVLNOTES02](https://www.cert-in.org.in/s2cMainServlet?VLCODE=CIAD-2020-0003&pageid=PUBVLNOTES02). Defensive context for remote-access/screen-sharing abuse.
7. **NPCI — Fraud awareness:** [https://www.npci.org.in/fraud-awareness](https://www.npci.org.in/fraud-awareness). User-facing guidance for fake cashback links, QR codes, unknown apps, fake investment schemes and social-engineering patterns.
8. **NPCI — UPI FAQs:** [https://www.npci.org.in/what-we-do/upi/faqs](https://www.npci.org.in/what-we-do/upi/faqs). Reference for UPI registration and mobile/SIM/device change context; verify current wording before encoding provider-specific RFMs.
9. **UIDAI — Authentication FAQ:** [https://uidai.gov.in/ml/authentication](https://uidai.gov.in/ml/authentication). Explains authentication notifications and what a holder can do after an unrecognised event.
10. **UIDAI — Aadhaar online services / biometric lock:** [https://www.uidai.gov.in/en/aadhaar-online-services](https://www.uidai.gov.in/en/aadhaar-online-services). User-performed biometric lock/unlock guidance.
11. **DoT — citizen services / Sanchar Saathi descriptions:** [https://www.eservices.dot.gov.in/service-list](https://www.eservices.dot.gov.in/service-list). Lists services including reporting suspected fraud communications, checking mobile connections in one's name, lost/stolen handset blocking and handset genuineness checks.
12. **DoT — Financial Fraud Risk Indicator and Digital Intelligence Platform context:** [https://www.dot.gov.in/static/uploads/2026/02/1994430b3740f7f61b7d7fd8b7f5120d.pdf](https://www.dot.gov.in/static/uploads/2026/02/1994430b3740f7f61b7d7fd8b7f5120d.pdf). Context for institutional fraud-risk sharing; not a source PHANTOM may query without formal access and permission.

### D.6 Review cadence and completeness statement

- Review the scenario taxonomy quarterly and after major I4C/NCRP, CERT-In, RBI, NPCI, UIDAI or DoT updates.
- Each scenario needs a named reviewer, source review date, version, limitations and defensive control mapping before publication.
- Add or retire scenarios based on official advisories, user research, validated incident patterns and legal/source access—not social-media virality alone.
- Keep separate records for `known_in_scope`, `not_yet_modelled`, `unsupported_by_product`, and `not_relevant_to_workspace`. This prevents the UI from implying universal coverage.
- **Completeness statement:** PHANTOM aims for broad, continuously reviewed coverage of India-relevant identity and fraud scenarios. No product can responsibly claim to include every possible attack, and PHANTOM must never market this catalogue as exhaustive or as guaranteed protection.

---

**End of PRD v3.1 — implementation is governed by §§0–26 and Appendices A–D.**
