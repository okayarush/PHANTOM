import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { redactInMemory, buildSafeExcerpt, hashSanitisedContent } from "@phantom/evidence";
import { createInMemoryRepositories } from "@phantom/db";
import { runConnectorWorker } from "@phantom/workers";
import type { Connector, ConnectorContext } from "@phantom/domain";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "../..");

describe("Privacy: Redaction Gate & Aadhaar Prohibition (AT-010..AT-015)", () => {
  it("AT-010: Aadhaar-like number in HTML is redacted in-memory", () => {
    const html = `<html><body><p>Applicant Aadhaar: 2345 6789 0123 verified.</p></body></html>`;
    const res = redactInMemory(html);
    expect(res.rejected).toBe(false);
    if (!res.rejected) {
      expect(res.redactionApplied).toBe(true);
      expect(res.categories).toContain("aadhaar_like");
      expect(res.redactedText).not.toContain("2345 6789 0123");
      expect(res.redactedText).not.toContain("0123");
      expect(res.redactedText).toContain("[AADHAAR-LIKE VALUE REDACTED]");
    }
  });

  it("AT-011: Aadhaar-like number in PDF extracted text is redacted in-memory", () => {
    const pdfText = "KYC Form\nName: Aarav Demo\nUIDAI No: 3456-7890-1234\nCity: Bengaluru";
    const res = redactInMemory(pdfText);
    expect(res.rejected).toBe(false);
    if (!res.rejected) {
      expect(res.redactionApplied).toBe(true);
      expect(res.categories).toContain("aadhaar_like");
      expect(res.redactedText).not.toContain("3456-7890-1234");
      expect(res.redactedText).not.toContain("1234");
    }
  });

  it("AT-012: OCR-spaced and masked Aadhaar-like patterns are redacted", () => {
    const ocrText = "Aadhaar: XXXX XXXX 9012 and spaced 4567  8901  2345";
    const res = redactInMemory(ocrText);
    expect(res.rejected).toBe(false);
    if (!res.rejected) {
      expect(res.redactionApplied).toBe(true);
      expect(res.categories).toContain("aadhaar_like");
      expect(res.redactedText).not.toContain("4567  8901  2345");
      expect(res.redactedText).not.toContain("9012");
    }
  });

  it("AT-013: redaction failure rejects observation without persisting raw text", async () => {
    // Oversized payload triggers fail-closed REDACTION_FAILED
    const hugeBuffer = Buffer.alloc(3 * 1024 * 1024, "a");
    const directRes = redactInMemory(hugeBuffer);
    expect(directRes.rejected).toBe(true);
    if (directRes.rejected) {
      expect(directRes.reasonCode).toBe("REDACTION_FAILED");
    }

    // Verify runConnectorWorker also rejects oversized/unredactable observations cleanly
    const repos = createInMemoryRepositories();
    const ws = await repos.workspaces.create("usr_at013");
    const anchor = await repos.anchors.create({
      id: "anc_at013_000000000000001",
      workspaceId: ws.id,
      anchorType: "email",
      encryptedValue: "enc",
      lookupHmac: "hmac",
      displayLabel: "at013@phantom-demo.example",
      status: "verified",
      verifiedAt: new Date().toISOString(),
      createdAt: new Date().toISOString()
    });
    const scan = await repos.scans.createScan({
      id: "scn_at013_000000000000001",
      workspaceId: ws.id,
      consentRecordId: "cns_at013_000000000000001",
      mode: "cached",
      status: "running",
      idempotencyKey: "idem_at013_0001",
      anchorIds: [anchor.id],
      connectorIds: ["planted_demo"],
      requestedAt: new Date().toISOString()
    });

    const failingConnector: Connector = {
      id: "planted_demo",
      version: "1.0.0",
      supportedAnchorTypes: ["email"],
      minIntervalSeconds: 0,
      async run() {
        return {
          status: "complete",
          resultCount: 1,
          observations: [
            {
              connectorId: "planted_demo",
              sourceClass: "planted_fixture",
              sourceUri: "https://phantom-demo.example/huge",
              retrievedAt: new Date().toISOString(),
              observedAt: new Date().toISOString(),
              temporalPrecision: "exact",
              provenanceClass: "PLANTED",
              contentType: "text/plain",
              rawText: "x".repeat(2_500_000),
              safeToFetchAgain: false,
              metadata: {}
            }
          ]
        };
      }
    };

    const ctx: ConnectorContext = {
      workspaceId: ws.id,
      scanRunId: scan.id,
      mode: "cached",
      anchors: [
        {
          id: anchor.id,
          type: "email",
          value: "at013@phantom-demo.example",
          verifiedAt: new Date().toISOString()
        }
      ],
      consentVersion: "2026.11.v1",
      deadlineAt: new Date(Date.now() + 30_000).toISOString(),
      requestId: "req_at013_0001"
    };

    const workerRes = await runConnectorWorker(failingConnector, ctx);
    expect(workerRes.observations).toHaveLength(0);
    expect(workerRes.rejectedCount).toBe(1);
  });

  it("AT-014: no Aadhaar hash, suffix, or column is persisted anywhere in schema or hashes", () => {
    const ddl = fs.readFileSync(path.join(ROOT_DIR, "migrations/0001_initial_schema.sql"), "utf8");
    expect(ddl).not.toMatch(/\b(aadhaar_number|aadhaar_hash|aadhaar_last4|aadhaar_masked|aadhaar_encrypted|aadhaar_suffix)\b/i);

    // Content hash is computed strictly on post-redaction text, never raw Aadhaar
    const raw = "Aarav Demo Aadhaar 2345 6789 0123";
    const redacted = redactInMemory(raw);
    expect(redacted.rejected).toBe(false);
    if (!redacted.rejected) {
      const excerpt = buildSafeExcerpt(redacted.redactedText);
      const safeHash = hashSanitisedContent(excerpt);
      expect(excerpt).not.toContain("2345");
      expect(excerpt).not.toContain("0123");
      expect(safeHash).toHaveLength(64);
    }
  });

  it("AT-015: PAN, payment card, OTP, and credential tokens are scrubbed", () => {
    const sensitive = [
      "PAN: ABCDE1234F",
      "Card: 4532015112830366",
      "Your OTP is 849201",
      "Authorization: Bearer ghp_1234567890abcdef1234567890abcdef1234"
    ].join(" | ");

    const res = redactInMemory(sensitive);
    expect(res.rejected).toBe(false);
    if (!res.rejected) {
      expect(res.redactionApplied).toBe(true);
      expect(res.redactedText).not.toContain("ABCDE1234F");
      expect(res.redactedText).not.toContain("4532015112830366");
      expect(res.redactedText).not.toContain("849201");
      expect(res.redactedText).not.toContain("ghp_1234567890abcdef");
      expect(res.categories).toEqual(
        expect.arrayContaining(["pan", "payment_card", "otp", "credential_or_token"])
      );
    }
  });
});
