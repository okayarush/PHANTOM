import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { ApiError } from "@/api/client";
import { LoadingBlock, ProvenanceBadge, StatePanel } from "@/components/ui";
import type { IdentityMapNode, IdentityMapResponse } from "@/api/types";
import { briefingHeadline, findHubs, groupBriefings, plain, sortFindings } from "@/lib/intel";
import type { CorrelationBriefing } from "@/api/types";
import { buildInvestigation, buildRecords } from "@/lib/investigation";
import type { EvidenceItem } from "@/api/types";
import { weakestProvenance } from "@/lib/format";
import {
  describeCertainty,
  describeResilience,
  describeVerification
} from "@/lib/plain-language";

describe("PHANTOM API error mapping", () => {
  it("detects 401, 404, and 503 unsupported states", () => {
    const unauth = new ApiError("UNAUTHORIZED", 401, "Authentication required", "req_1");
    expect(unauth.isUnauthorized).toBe(true);
    expect(unauth.isNotFound).toBe(false);

    const notFound = new ApiError("NOT_FOUND", 404, "Missing", "req_2");
    expect(notFound.isNotFound).toBe(true);

    const unsupported = new ApiError("INTERNAL_ERROR", 503, "Requires Postgres", "req_3");
    expect(unsupported.isUnsupported).toBe(true);
  });
});

describe("Provenance & Honesty (N8)", () => {
  it("renders SYNTHETIC, PLANTED, and REAL provenance badges", () => {
    render(
      <div>
        <ProvenanceBadge provenance="SYNTHETIC" />
        <ProvenanceBadge provenance="PLANTED" />
        <ProvenanceBadge provenance="REAL" />
      </div>
    );
    expect(screen.getByText("Synthetic")).toBeInTheDocument();
    expect(screen.getByText("Planted demo")).toBeInTheDocument();
    expect(screen.getByText("Real")).toBeInTheDocument();
  });

  it("picks the weakest provenance across mixed sources", () => {
    expect(weakestProvenance(["REAL", "PLANTED"])).toBe("PLANTED");
    expect(weakestProvenance(["REAL", "SYNTHETIC", "PLANTED"])).toBe("SYNTHETIC");
    expect(weakestProvenance(["REAL"])).toBe("REAL");
    expect(weakestProvenance([])).toBeNull();
  });
});

describe("StatePanel & LoadingBlock", () => {
  it("renders error code and request id safely", () => {
    const err = new ApiError("CONSENT_REQUIRED", 403, "Consent needed", "req_safe_99");
    render(<StatePanel kind="error" title="Blocked" body={err.message} error={err} />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText(/CONSENT_REQUIRED/)).toBeInTheDocument();
    expect(screen.getByText(/req_safe_99/)).toBeInTheDocument();
  });

  it("renders loading skeleton status", () => {
    render(<LoadingBlock rows={2} label="Loading overview" />);
    expect(screen.getByRole("status")).toBeInTheDocument();
  });
});

describe("N1 / PRD §22.3 UI Honesty Audit", () => {
  it("contains zero takedown/removal workflow copy in frontend source", () => {
    const srcRoot = path.resolve(__dirname, "..");
    const banned = [/\btakedown\b/i, /\bde-index\b/i, /\bremoval request\b/i, /\bremoval status\b/i];

    function walk(dir: string): string[] {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "test") continue;
          out.push(...walk(full));
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          out.push(full);
        }
      }
      return out;
    }

    for (const file of walk(srcRoot)) {
      const text = fs.readFileSync(file, "utf8");
      for (const rx of banned) {
        expect(text, `Banned term ${rx} found in ${file}`).not.toMatch(rx);
      }
    }
  });
});

describe("Plain-language & visual storytelling components", () => {
  it("translates internal technical codes into plain human language", () => {
    expect(describeResilience("R1").label).toBe("Single barrier");
    expect(describeResilience("R4").needsAttention).toBe(false);
    expect(describeVerification("V1").label).toBe("Marked complete by you");
    expect(describeVerification("V2").label).toBe("Verified with supporting proof");
    expect(describeCertainty("confirmed").label).toBe("Supported by evidence");
  });

  it("translates engine phrasing without changing the facts", () => {
    const labels = new Map([["acc_bank0001", "Demo Bank Account"]]);
    expect(plain("Account acc_bank0001 (banking_access) evaluated at R3; modelled from public RFM conditions.", labels)).toBe(
      "Account “Bank Account” rated “layered protection”, based on how this kind of provider handles recovery."
    );
    expect(plain("Modelled at K2 with Dossier Baseline Profile; remaining barrier: registered_mobile_control.")).toMatch(
      /last thing protecting this account is control of your registered mobile number/
    );
    expect(plain("Controls 6 transitive account(s) across 5 critical class(es).")).toBe(
      "Gives access to 6 of your accounts, across 5 kinds of service."
    );
  });

  it("derives the Overview headline only from engine relationships, never inventing one", () => {
    const node = (id: string, kind: IdentityMapNode["kind"], subKind = "", extra: Partial<IdentityMapNode> = {}): IdentityMapNode => ({
      id, kind, subKind, label: id, subtitle: "", certainty: "confirmed", status: "", provenanceClass: "SYNTHETIC",
      basisClass: "MODELLED", whyItMatters: "", evidenceIds: [], technicalMeta: {}, ...extra
    });
    const base: IdentityMapResponse = {
      generatedAt: "2026-11-30T00:00:00.000Z",
      nodes: [node("self", "self"), node("anc_phone", "anchor", "phone"), node("acc_a", "account"), node("acc_b", "account")],
      relationships: [],
      convergenceClusters: [],
      coverageSummary: {
        verifiedAnchorsCount: 1, declaredAccountsCount: 2, exposuresCount: 0, candidateHypothesesCount: 0, checkedSources: [],
        uncheckedCount: 0, unsupportedCount: 0, weakestProvenance: "SYNTHETIC", disclaimer: ""
      }
    };
    // No dependency relationships → no hub, no headline.
    expect(briefingHeadline(base, findHubs(base))).toBeNull();
    const rel = (to: string) => ({
      id: `r_${to}`, from: "anc_phone", to, kind: "recovery_dependency", label: "Recovery link", certainty: "confirmed" as const,
      amplifiesRisk: true, whyItMatters: "", evidenceIds: [], provenanceClass: "SYNTHETIC" as const, basisClass: "MODELLED", confidence: 0.9
    });
    const withDeps = { ...base, relationships: [rel("acc_a"), rel("acc_b")] };
    expect(briefingHeadline(withDeps, findHubs(withDeps))?.plain).toBe("One phone number can open every one of your two accounts.");
  });

  it("keeps unconfirmed possible matches separate from findings", () => {
    const n = (id: string, kind: IdentityMapNode["kind"], label: string, severity?: string): IdentityMapNode => ({
      id, kind, subKind: "", label, subtitle: "", certainty: "uncertain", status: "", provenanceClass: "SYNTHETIC",
      basisClass: "MODELLED", whyItMatters: "", evidenceIds: [], technicalMeta: {}, severity
    });
    const sorted = sortFindings([
      n("f1", "exposure", "Primary Email recovery depends on single SMS channel", "High"),
      n("f2", "exposure", "Demo Bank Account (banking_access) — R3", "Low"),
      n("h1", "hypothesis", "Possible mention")
    ]);
    expect(sorted.attention.map((x) => x.id)).toEqual(["f1"]);
    expect(sorted.protection.map((x) => x.id)).toEqual(["f2"]);
    expect(sorted.matches.map((x) => x.id)).toEqual(["h1"]);
  });

describe("Investigation layer honesty", () => {
  const node = (id: string, kind: IdentityMapNode["kind"], subKind: string, label: string): IdentityMapNode => ({
    id, kind, subKind, label, subtitle: "", certainty: "confirmed", status: "", provenanceClass: "REAL",
    basisClass: "USER_ATTESTED", whyItMatters: "", evidenceIds: [], technicalMeta: {}
  });
  const map: IdentityMapResponse = {
    generatedAt: "2026-11-30T00:00:00.000Z",
    nodes: [
      node("self", "self", "", "You"),
      node("anc_email", "anchor", "email", "aarav@aaravmehta.example"),
      node("anc_handle", "anchor", "handle", "@aaravbuilds"),
      node("anc_domain", "anchor", "domain", "aaravmehta.example")
    ],
    relationships: [],
    convergenceClusters: [],
    coverageSummary: {
      verifiedAnchorsCount: 3, declaredAccountsCount: 0, exposuresCount: 0, candidateHypothesesCount: 0, checkedSources: [],
      uncheckedCount: 0, unsupportedCount: 0, weakestProvenance: "PLANTED", disclaimer: ""
    }
  };
  const ev = (id: string, uri: string, p: EvidenceItem["provenanceClass"], sourceClass: string, text: string): EvidenceItem => ({
    id, connectorId: "planted_demo", sourceClass, canonicalSourceUri: uri, retrievedAt: "2026-11-30T00:00:00.000Z",
    provenanceClass: p, safeExcerpt: text, status: "accepted"
  });

  it("creates no connection when there are no supporting records", () => {
    expect(buildInvestigation(map, []).connections).toHaveLength(0);
  });

  it("labels planted and synthetic records honestly and never as observed", () => {
    const recs = buildRecords(
      [
        ev("e1", "https://github.com/", "PLANTED", "code_repository", "Illustrative record (planted): commit by @aaravbuilds as aarav@aaravmehta.example."),
        ev("e2", "https://www.truecaller.com/", "SYNTHETIC", "synthetic_caller_id_model", "Modelled record (synthetic): caller-ID apps show names.")
      ],
      map
    );
    expect(recs.find((r) => r.id === "e1")?.kind).toBe("illustrative");
    expect(recs.find((r) => r.id === "e2")?.kind).toBe("modelled");
    // A domain inside an email address is not counted as a separate mention of the website.
    expect(recs.find((r) => r.id === "e1")?.identifiers.map((i) => i.id).sort()).toEqual(["anc_email", "anc_handle"]);
  });

  it("links identifiers only through records that contain them word for word", () => {
    const inv = buildInvestigation(map, [
      ev("e1", "https://github.com/", "PLANTED", "code_repository", "Illustrative record (planted): commit by @aaravbuilds as aarav@aaravmehta.example.")
    ]);
    const chain = inv.connections.find((c) => c.id === "identity-chain");
    expect(chain?.recordIds).toEqual(["e1"]);
    expect(chain?.verified.join(" ")).toMatch(/illustrative record/);
  });
});

describe("Resilience to partial engine output", () => {
  it("groups briefings that arrive without an id instead of crashing", () => {
    const b = {
      title: "Cross-source discovery",
      severity: "High",
      confidence: "High",
      provenanceClass: "SYNTHETIC",
      stages: { individualExposures: [], connectedInformation: "", combinedExposure: "", potentialConsequences: [], defensiveActions: [] },
      assumptions: [],
      uncertaintyNote: "",
      relatedScenarioKeys: [],
      evidenceIds: []
    } as unknown as CorrelationBriefing;
    expect(() => groupBriefings([b], null)).not.toThrow();
  });
});
});
