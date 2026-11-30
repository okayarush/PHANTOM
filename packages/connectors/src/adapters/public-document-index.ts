import type {
  AnchorType,
  Connector,
  ConnectorContext,
  ConnectorObservation,
  ConnectorResult,
  ProvenanceClass
} from "@phantom/domain";
import { redactInMemory } from "@phantom/evidence";
import { loadJsonFixture } from "../cassettes.js";
import { CONNECTOR_REGISTRY } from "../registry.js";
import { SafeFetchError, safeFetchJson } from "../ssrf.js";

interface PublicDocumentCassetteEntry {
  anchorMatch: string;
  anchorType: "email" | "domain" | "handle";
  sourceUri: string;
  observedAt: string;
  contentType: string;
  documentTitle: string;
  publisher: string;
  snippet: string;
}

interface PublicDocumentCassette {
  connectorId: string;
  recordedAt: string;
  documents: PublicDocumentCassetteEntry[];
}

interface PublicGovSearchResponse {
  records?: Array<{
    title?: string;
    url?: string;
    published_date?: string;
    department?: string;
  }>;
}

function classifyIndiaDocument(title: string, publisher: string): {
  documentClassification: string;
  documentRole: string;
} {
  const lower = `${title} ${publisher}`.toLowerCase();
  if (lower.includes("gazette") || lower.includes("notification")) {
    return { documentClassification: "gazette_notice", documentRole: "named_party" };
  }
  if (lower.includes("merit") || lower.includes("admission") || lower.includes("result")) {
    return { documentClassification: "merit_or_admission_list", documentRole: "applicant" };
  }
  if (lower.includes("mca") || lower.includes("director") || lower.includes("gst") || lower.includes("sebi")) {
    return { documentClassification: "corporate_filing_metadata", documentRole: "director_or_signatory" };
  }
  if (lower.includes("tender") || lower.includes("vendor")) {
    return { documentClassification: "tender_or_vendor_directory", documentRole: "vendor_contact" };
  }
  return { documentClassification: "professional_registry_listing", documentRole: "listed_member" };
}

export class PublicDocumentIndexConnector implements Connector {
  public readonly id = "public_document_index";
  public readonly version = CONNECTOR_REGISTRY.public_document_index!.version;
  public readonly minIntervalSeconds =
    CONNECTOR_REGISTRY.public_document_index!.minIntervalSeconds;
  public readonly supportedAnchorTypes: AnchorType[] = [
    ...CONNECTOR_REGISTRY.public_document_index!.supportedAnchorTypes
  ];

  public async run(context: ConnectorContext): Promise<ConnectorResult> {
    const anchors = context.anchors.filter((a) =>
      this.supportedAnchorTypes.includes(a.type)
    );
    if (anchors.length === 0) {
      return {
        status: "no_observation",
        observations: [],
        resultCount: 0,
        safeErrorCode: "UNSUPPORTED_ANCHOR"
      };
    }

    const retrievedAt = new Date().toISOString();
    const provenanceClass: ProvenanceClass =
      context.mode === "synthetic" ? "SYNTHETIC" : "REAL";

    if (context.mode !== "live") {
      return this.runCached(anchors, retrievedAt, provenanceClass);
    }

    const observations: ConnectorObservation[] = [];
    const allowedHosts = CONNECTOR_REGISTRY.public_document_index!.allowedHosts;

    try {
      // Queries only verified anchors against allowlisted public document metadata APIs (no arbitrary-person search).
      for (const anchor of anchors) {
        const url = `https://data.gov.in/api/datastore/resource.json?filters[query]=${encodeURIComponent(anchor.value)}&limit=5`;
        const res = await safeFetchJson<PublicGovSearchResponse>(url, {
          allowedHosts
        });
        for (const rec of res.data?.records ?? []) {
          const docTitle = rec.title ?? "Untitled";
          const pub = rec.department ?? "Public Publisher";
          const { documentClassification, documentRole } = classifyIndiaDocument(docTitle, pub);
          const text = `Public document metadata (${documentClassification}): ${docTitle} (${pub}).`;
          const redacted = redactInMemory(text);
          if (redacted.rejected) continue;
          observations.push({
            connectorId: this.id,
            sourceClass: "public_document_index",
            sourceUri: rec.url ?? url,
            observedAt: rec.published_date,
            temporalPrecision: rec.published_date ? "window" : "unknown",
            retrievedAt,
            contentType: "application/json",
            safeToFetchAgain: true,
            rawText: redacted.redactedText,
            metadata: {
              matchedAnchorType: anchor.type,
              publisher: rec.department ?? null,
              documentClassification,
              documentRole,
              redactionPrechecked: true
            },
            provenanceClass
          });
        }
      }

      return {
        status: observations.length > 0 ? "complete" : "no_observation",
        observations,
        resultCount: observations.length
      };
    } catch (err) {
      if (err instanceof SafeFetchError) {
        return {
          status:
            err.code === "RATE_LIMITED" || err.code === "POLICY_BLOCKED"
              ? "blocked"
              : "failed",
          observations,
          resultCount: observations.length,
          retryAfterSeconds: err.retryAfterSeconds,
          safeErrorCode: err.code
        };
      }
      return {
        status: "failed",
        observations,
        resultCount: observations.length,
        safeErrorCode: "INTERNAL_ERROR"
      };
    }
  }

  private runCached(
    anchors: ConnectorContext["anchors"],
    retrievedAt: string,
    provenanceClass: ProvenanceClass
  ): ConnectorResult {
    const cassette = loadJsonFixture<PublicDocumentCassette>(
      "connector-cassettes",
      "public_document_index.json"
    );
    const observations: ConnectorObservation[] = [];

    for (const anchor of anchors) {
      const normalized = anchor.value.trim().toLowerCase();
      for (const doc of cassette.documents) {
        if (
          doc.anchorType === anchor.type &&
          doc.anchorMatch.toLowerCase() === normalized
        ) {
          // Memory-only redaction gate before emitting observation
          const redacted = redactInMemory(`${doc.documentTitle}: ${doc.snippet}`);
          if (redacted.rejected) continue;

          const { documentClassification, documentRole } = classifyIndiaDocument(
            doc.documentTitle,
            doc.publisher
          );
          observations.push({
            connectorId: this.id,
            sourceClass: "public_document_index",
            sourceUri: doc.sourceUri,
            observedAt: doc.observedAt,
            temporalPrecision: "window",
            retrievedAt,
            contentType: doc.contentType,
            safeToFetchAgain: true,
            rawText: redacted.redactedText,
            metadata: {
              documentTitle: doc.documentTitle,
              publisher: doc.publisher,
              documentClassification,
              documentRole,
              matchedAnchorType: anchor.type,
              redactionPrechecked: true
            },
            provenanceClass
          });
        }
      }
    }

    return {
      status: observations.length > 0 ? "complete" : "no_observation",
      observations,
      resultCount: observations.length
    };
  }
}
