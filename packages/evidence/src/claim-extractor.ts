import crypto from "node:crypto";
import {
  type BasisClass,
  type ClaimRecord,
  type EvidenceItemRecord
} from "@phantom/domain";
import { redactInMemory } from "./redactor.js";

function deterministicClaimId(
  workspaceId: string,
  evidenceId: string,
  claimType: string,
  normalisedValueRef: string
): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${workspaceId}|${evidenceId}|${claimType}|${normalisedValueRef}`)
    .digest("hex")
    .slice(0, 20);
  return `clm_${hash}`;
}

function safeString(val: unknown): string | undefined {
  if (typeof val !== "string") return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  const red = redactInMemory(trimmed);
  if (red.rejected) return undefined;
  return red.redactedText;
}

function mapBreachDataClassToAttribute(dataClass: string): string | null {
  const lower = dataClass.toLowerCase();
  if (lower.includes("email")) return "email_address";
  if (lower.includes("name") || lower.includes("username")) return "name_and_name_variants";
  if (lower.includes("dob") || lower.includes("birth") || lower.includes("age")) {
    return "dob_or_age_band";
  }
  if (lower.includes("address") || lower.includes("location") || lower.includes("city")) {
    return "current_or_previous_address";
  }
  if (lower.includes("phone") || lower.includes("mobile")) return "alternate_contact";
  return null;
}

/**
 * Deterministically extracts typed, KFD-aligned ClaimRecords from a redacted EvidenceItemRecord
 * and its structuredMetadata (I.1). Preserves N2 (redaction gate) and N4 (non-empty evidenceIds).
 */
export function extractTypedClaimsFromEvidence(
  ev: EvidenceItemRecord,
  nowIso: string
): ClaimRecord[] {
  if (ev.redactionStatus === "rejected") {
    return [];
  }

  const meta = ev.structuredMetadata ?? {};
  const basisClass: BasisClass = ev.provenanceClass === "SYNTHETIC" ? "MODELLED" : "OBSERVED";
  const claims: ClaimRecord[] = [];
  const seenKeys = new Set<string>();

  const pushClaim = (params: {
    claimType: string;
    normalisedValueRef: string;
    displayValue: string;
    extraMeta?: Record<string, string | number | boolean | null>;
  }): void => {
    const key = `${params.claimType}::${params.normalisedValueRef.toLowerCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    const safeDisplay = safeString(params.displayValue) ?? ev.safeExcerpt.slice(0, 120);
    claims.push({
      id: deterministicClaimId(
        ev.workspaceId,
        ev.id,
        params.claimType,
        params.normalisedValueRef
      ),
      workspaceId: ev.workspaceId,
      claimType: params.claimType,
      normalisedValueRef: params.normalisedValueRef,
      displayValue: safeDisplay.slice(0, 160),
      evidenceIds: [ev.id],
      provenanceClass: ev.provenanceClass,
      basisClass,
      resolutionStatus: "unresolved",
      metadata: {
        sourceClass: ev.sourceClass,
        connectorId: ev.connectorId,
        observedAt: ev.observedAt ?? null,
        ...params.extraMeta
      },
      createdAt: nowIso
    });
  };

  const connector = ev.connectorId;
  const sc = ev.sourceClass.toLowerCase();

  if (connector === "hibp_email" || sc.includes("breach")) {
    const breachName = safeString(meta["breachName"]) ?? ev.contentHash.slice(0, 12);
    pushClaim({
      claimType: "breach_membership",
      normalisedValueRef: `breach:${breachName.toLowerCase()}`,
      displayValue: `Breach membership: ${breachName}`,
      extraMeta: { attributeClass: "email_address" }
    });

    const dataClassesRaw = safeString(meta["dataClasses"]);
    if (dataClassesRaw) {
      for (const dc of dataClassesRaw.split(",").map((s) => s.trim()).filter(Boolean)) {
        const attrClass = mapBreachDataClassToAttribute(dc);
        if (attrClass) {
          pushClaim({
            claimType: "breach_attribute_class",
            normalisedValueRef: `breach_attr:${attrClass}`,
            displayValue: `Breach exposed attribute class: ${attrClass} (${dc})`,
            extraMeta: { attributeClass: attrClass, breachDataClass: dc }
          });
        }
      }
    }
  } else if (connector === "github_public" || sc.includes("code_repository")) {
    const email = safeString(meta["commitEmail"] ?? meta["email"]);
    if (email) {
      pushClaim({
        claimType: "email_exposure",
        normalisedValueRef: email.toLowerCase(),
        displayValue: `Public code commit email: ${email}`,
        extraMeta: { attributeClass: "email_address" }
      });
    }
    const handle = safeString(meta["handle"] ?? meta["username"]);
    if (handle) {
      pushClaim({
        claimType: "handle_profile_signal",
        normalisedValueRef: handle.replace(/^@+/, "").toLowerCase(),
        displayValue: `Public repository handle: ${handle}`,
        extraMeta: { attributeClass: "name_and_name_variants" }
      });
    }
    const org = safeString(meta["organisation"] ?? meta["organization"]);
    if (org) {
      pushClaim({
        claimType: "org_context",
        normalisedValueRef: `org:${org.toLowerCase()}`,
        displayValue: `Public repository organisation context: ${org}`,
        extraMeta: { organisation: org }
      });
    }
    if (meta["secretLikeArtifact"] === true) {
      pushClaim({
        claimType: "secret_like_artifact_flag",
        normalisedValueRef: `secret_flag:${ev.contentHash.slice(0, 12)}`,
        displayValue: "Secret-like token pattern flagged in public repository metadata (stripped)."
      });
    }
  } else if (connector === "crtsh_rdap" || sc.includes("certificate")) {
    const domain = safeString(meta["domain"]);
    if (domain) {
      pushClaim({
        claimType: "domain_registration",
        normalisedValueRef: domain.toLowerCase(),
        displayValue: `Domain certificate/RDAP record: ${domain.toLowerCase()}`
      });
    }
    if (meta["lookalikeCandidate"] === true) {
      const lookalike = safeString(meta["lookalikeDomain"]) ?? ev.contentHash.slice(0, 12);
      pushClaim({
        claimType: "lookalike_domain_candidate",
        normalisedValueRef: `lookalike:${lookalike.toLowerCase()}`,
        displayValue: `Lookalike domain candidate observed: ${lookalike} (not verified impersonation)`
      });
    }
  } else if (connector === "dns_security_posture") {
    const domain = safeString(meta["domain"]) ?? ev.canonicalSourceUri;
    if (meta["spfMissing"] === true || meta["spfWeak"] === true) {
      pushClaim({
        claimType: "domain_spf_gap",
        normalisedValueRef: `dns_spf:${domain.toLowerCase()}`,
        displayValue: `SPF posture gap observed for ${domain}`
      });
    }
    if (meta["dmarcMissing"] === true || meta["dmarcPolicyNone"] === true) {
      pushClaim({
        claimType: "domain_dmarc_gap",
        normalisedValueRef: `dns_dmarc:${domain.toLowerCase()}`,
        displayValue: `DMARC posture gap observed for ${domain}`
      });
    }
    if (meta["caaMissing"] === true) {
      pushClaim({
        claimType: "domain_caa_gap",
        normalisedValueRef: `dns_caa:${domain.toLowerCase()}`,
        displayValue: `CAA record absent for ${domain}`
      });
    }
  } else if (connector === "archive_cdx" || sc.includes("web_archive")) {
    const domain = safeString(meta["domain"]) ?? ev.canonicalSourceUri;
    pushClaim({
      claimType: "archive_historical_snapshot",
      normalisedValueRef: `archive:${domain.toLowerCase()}`,
      displayValue: ev.safeExcerpt.slice(0, 120),
      extraMeta: {
        domain,
        archiveSource: safeString(meta["archiveSource"]) ?? "wayback_cdx",
        statusTransition: safeString(meta["statusTransition"]) ?? null
      }
    });
  } else if (connector === "public_document_index") {
    const docClass = safeString(meta["documentClassification"]) ?? "public_directory";
    const docRole = safeString(meta["documentRole"]);
    const publisher = safeString(meta["publisher"]);
    const matchedAnchorType = safeString(meta["matchedAnchorType"]);
    pushClaim({
      claimType: "public_document_role",
      normalisedValueRef: `pubdoc:${docClass}:${ev.contentHash.slice(0, 12)}`,
      displayValue: `${docClass}${docRole ? ` (${docRole})` : ""}: ${ev.safeExcerpt.slice(0, 90)}`,
      extraMeta: {
        attributeClass: "public_business_filing_metadata",
        documentClassification: docClass,
        documentRole: docRole ?? null,
        publisher: publisher ?? null,
        matchedAnchorType: matchedAnchorType ?? null
      }
    });
  }

  // Fallback generic claim if no specialised claims were extracted
  if (claims.length === 0) {
    pushClaim({
      claimType: ev.sourceClass === "breach_catalogue" ? "breach_membership" : "public_mention",
      normalisedValueRef: ev.contentHash.slice(0, 16),
      displayValue: ev.safeExcerpt.slice(0, 120)
    });
  }

  return claims;
}
