# PHANTOM — Round 1 Submission

**Techfest AWS Hackathon (2026–27) · Round 1**

## Submission Package Manifest

1. `01 — Idea Brief.pdf` — Problem statement, proposed solution, innovation, India relevance, and privacy boundaries.
2. `02 — Build Summary.pdf` — Development approach, architecture diagrams, and AWS integration specifications.
3. `03 — PHANTOM System Architecture & AWS Integration.pdf` — Detailed technical architecture, pipeline data flows, and AWS security verification.
4. `03 — Repository & Prototype Links.txt` — Verified GitHub repository, public prototype URL, health check endpoints, and live AWS resource specifications.
5. `04 — PHANTOM Build Summary.pdf` — Full build summary, testing evidence, and verification logs.
6. `DEMO VIDEO.mp4` — Walkthrough video (~21.2 MB, ~90 seconds) demonstrating the working interface, identity graph, threat scenarios, and live AWS features.

## Verified Implementation & Deployment Facts

- **Live Public Prototype**: Deployed on Vercel Production (`https://phantom-five-rosy.vercel.app`) with serverless API adapter (`bom1` / Mumbai) and managed PostgreSQL 16.
- **Pre-seeded Demo Persona**: "Aarav Mehta" synthetic dataset with Indic identity anchors, Aadhaar zero-persistence masking, T0–T4 resolution, and 32 India-specific threat scenarios (ITSL).
- **Amazon S3**: Workspace-scoped report upload, listing, and retrieval live-verified (`phantom-reports-0f542e5a`, SSE-S3 AES256).
- **Amazon CloudWatch Logs**: Structured PII-redacted event emission and retrieval live-verified (`/phantom/application-events`, stream `phantom-api`).
- **Amazon Bedrock**: Live inference with `amazon.nova-micro-v1:0` delivering grounded defensive reasoning and Copilot responses.
- **AWS STS & OIDC**: Keyless authentication via Vercel Production OIDC role (`phantom-vercel-production`), caller identity verified (`****6856`).
- **Selected Region**: `ap-southeast-2` (Sydney), verification dated 30 November 2026.
- **Automated Test Suite**: 74 tests passed, 1 skipped (requires live PostgreSQL daemon in CI).
- **GitHub Repository**: `https://github.com/okayarush/PHANTOM` (ensure public access is active for evaluators).

## 90-Second Walkthrough Summary

- **0:00–0:12 — Opening**: Introduction to PHANTOM as privacy-first digital identity intelligence for India.
- **0:12–0:30 — Overview & Identity Map**: Explorable bitemporal orbit showing verified vs assumed identity anchors, connection types, and synthetic provenance.
- **0:30–0:48 — Correlation & India Threat Scenarios**: Indian threat landscape coverage (SIM-swap blast radius, loan app harassment, digital arrest, UPI extortion).
- **0:48–1:03 — Defence Centre & AI Copilot**: Deterministic ALA resilience evaluator, prioritised mitigation path, and grounded Bedrock-powered companion.
- **1:03–1:20 — Live AWS Integration Proof**: Profile screen demonstration of live S3 encrypted archiving, CloudWatch audit telemetry, and Bedrock inference.
- **1:20–1:30 — Closing**: Summary of impact and privacy-first architectural guarantees.

## Final Submission Checklist

- [x] Walkthrough video recorded and attached as `DEMO VIDEO.mp4` (~21.2 MB).
- [x] Public prototype deployed and live-verified at `https://phantom-five-rosy.vercel.app`.
- [x] Repository and prototype links file populated (`03 — Repository & Prototype Links.txt`).
- [ ] Confirm GitHub repository (`https://github.com/okayarush/PHANTOM`) is public or shared with evaluators.
- [ ] Reopen PDFs and check links file in a private window prior to form submission.
- [ ] Ensure all local secrets, `.env` files, and credentials remain excluded from the upload.
