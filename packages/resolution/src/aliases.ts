import type { BasisClass, ProvenanceClass, ResolutionTier } from "@phantom/domain";

export interface NormalisedEmailAlias {
  original: string;
  normalised: string;
  canonical: string;
  localPart: string;
  domain: string;
  subaddressTag: string | null;
  providerDotNormalised: boolean;
}

export interface HandleComparisonResult {
  normalisedA: string;
  normalisedB: string;
  exactMatch: boolean;
  separatorInsensitiveMatch: boolean;
  similarityBand: "exact" | "separator_variant" | "different";
}

export interface CanaryAliasAttributionInput {
  aliasEmail: string;
  issuedForService: string;
  issuedAt: string;
  observedArrivalAt: string;
  senderDomain: string;
  evidenceIds: string[];
  provenanceClass: ProvenanceClass;
}

export interface CanaryAliasAttributionResult {
  attributed: boolean;
  canonicalAlias: string;
  issuedForService: string;
  tier: ResolutionTier;
  basisClass: BasisClass;
  provenanceClass: ProvenanceClass;
  evidenceIds: string[];
  statement: string;
  limitsNote: string;
}

const DOT_INSENSITIVE_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

/**
 * Normalises an email address with plus-addressing (`+tag`) and provider dot-normalisation
 * (e.g., `gmail.com` / `googlemail.com`). Deterministic and pure (§14.3).
 */
export function normaliseEmailAlias(email: string): NormalisedEmailAlias {
  const original = email;
  const trimmed = email.normalize("NFKC").trim().toLowerCase();
  const atIndex = trimmed.lastIndexOf("@");

  if (atIndex <= 0 || atIndex === trimmed.length - 1) {
    return {
      original,
      normalised: trimmed,
      canonical: trimmed,
      localPart: trimmed,
      domain: "",
      subaddressTag: null,
      providerDotNormalised: false
    };
  }

  const rawLocal = trimmed.slice(0, atIndex);
  const rawDomain = trimmed.slice(atIndex + 1);
  const domain = rawDomain === "googlemail.com" ? "gmail.com" : rawDomain;

  const plusIndex = rawLocal.indexOf("+");
  const baseLocal = plusIndex >= 0 ? rawLocal.slice(0, plusIndex) : rawLocal;
  const subaddressTag = plusIndex >= 0 ? rawLocal.slice(plusIndex + 1) : null;

  const providerDotNormalised = DOT_INSENSITIVE_DOMAINS.has(rawDomain);
  const canonicalLocal = providerDotNormalised
    ? baseLocal.replace(/\./g, "")
    : baseLocal;

  return {
    original,
    normalised: `${rawLocal}@${rawDomain}`,
    canonical: `${canonicalLocal}@${domain}`,
    localPart: baseLocal,
    domain,
    subaddressTag,
    providerDotNormalised
  };
}

/**
 * Compares two social/platform handles deterministically.
 */
export function compareHandles(a: string, b: string): HandleComparisonResult {
  const normA = a.normalize("NFKC").trim().replace(/^@+/, "").toLowerCase();
  const normB = b.normalize("NFKC").trim().replace(/^@+/, "").toLowerCase();

  if (normA.length > 0 && normA === normB) {
    return {
      normalisedA: normA,
      normalisedB: normB,
      exactMatch: true,
      separatorInsensitiveMatch: true,
      similarityBand: "exact"
    };
  }

  const strippedA = normA.replace(/[._-]+/g, "");
  const strippedB = normB.replace(/[._-]+/g, "");

  if (strippedA.length > 0 && strippedA === strippedB) {
    return {
      normalisedA: normA,
      normalisedB: normB,
      exactMatch: false,
      separatorInsensitiveMatch: true,
      similarityBand: "separator_variant"
    };
  }

  return {
    normalisedA: normA,
    normalisedB: normB,
    exactMatch: false,
    separatorInsensitiveMatch: false,
    similarityBand: "different"
  };
}

/**
 * Generates a cautious canary-alias attribution statement (§6.2).
 * Never claims "X leaked your data" and enforces N4 (requires evidenceIds).
 */
export function attributeCanaryAliasSignal(
  input: CanaryAliasAttributionInput
): CanaryAliasAttributionResult {
  const alias = normaliseEmailAlias(input.aliasEmail);
  const service = input.issuedForService.normalize("NFKC").trim();
  const sender = input.senderDomain.normalize("NFKC").trim().toLowerCase();

  if (input.evidenceIds.length === 0) {
    return {
      attributed: false,
      canonicalAlias: alias.canonical,
      issuedForService: service,
      tier: "T4",
      basisClass: "CORRELATED",
      provenanceClass: input.provenanceClass,
      evidenceIds: [],
      statement: "Insufficient evidence to attribute canary alias signal.",
      limitsNote: "N4: Evidence is required before attribution."
    };
  }

  return {
    attributed: true,
    canonicalAlias: alias.canonical,
    issuedForService: service,
    tier: "T1",
    basisClass: "CORRELATED",
    provenanceClass: input.provenanceClass,
    evidenceIds: Array.from(new Set(input.evidenceIds)),
    statement: `Mail to the alias issued for ${service} began arriving after ${input.issuedAt} (observed ${input.observedArrivalAt}) from ${sender}; consistent with exposure via ${service} or its processors.`,
    limitsNote:
      "Accuracy limits (§6.2): leak paths may include the counterparty, its vendors, a breach, the user's own mail client/forwarder, or guessable aliases."
  };
}
