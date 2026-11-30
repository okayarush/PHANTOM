import type {
  Connector,
  ConnectorContext,
  SanitisedConnectorResult,
  SanitisedObservation
} from "@phantom/domain";
import {
  buildSafeExcerpt,
  hashSanitisedContent,
  redactInMemory,
  sanitiseUri
} from "@phantom/evidence";

/**
 * Isolated connector worker (N3, N10, §12.1, §13.2).
 * Has ZERO access to database graph/findings or LLMs.
 * Runs redactInMemory + sanitiseUri + buildSafeExcerpt + hashSanitisedContent
 * strictly in memory BEFORE emitting SanitisedConnectorResult.
 */
export async function runConnectorWorker(
  connector: Connector,
  context: ConnectorContext
): Promise<SanitisedConnectorResult> {
  const rawResult = await connector.run(context);
  const sanitisedObservations: SanitisedObservation[] = [];
  let rejectedCount = 0;

  for (const obs of rawResult.observations) {
    const canonicalSourceUri = sanitiseUri(obs.sourceUri);
    if (!canonicalSourceUri) {
      rejectedCount++;
      continue;
    }

    const redaction = redactInMemory(obs.rawText ?? "");
    if (redaction.rejected) {
      rejectedCount++;
      continue;
    }

    const safeExcerpt = buildSafeExcerpt(redaction.redactedText, 500);
    const contentHash = hashSanitisedContent(redaction.redactedText);

    // Explicitly omit obs.rawText so unredacted text never crosses the worker boundary.
    sanitisedObservations.push({
      connectorId: obs.connectorId,
      sourceClass: obs.sourceClass,
      canonicalSourceUri,
      observedAt: obs.observedAt,
      temporalPrecision: obs.temporalPrecision ?? "unknown",
      retrievedAt: obs.retrievedAt,
      safeExcerpt,
      contentHash,
      redactionStatus: redaction.redactionApplied ? "redacted" : "clean",
      redactionApplied: redaction.redactionApplied,
      redactionRuleVersion: redaction.ruleVersion,
      redactionCountBucket: redaction.countBucket,
      metadata: obs.metadata,
      provenanceClass: obs.provenanceClass
    });
  }

  let status = rawResult.status;
  if (rawResult.observations.length > 0 && sanitisedObservations.length === 0) {
    status = "partial";
  }

  return {
    status,
    observations: sanitisedObservations,
    rejectedCount,
    resultCount: sanitisedObservations.length,
    retryAfterSeconds: rawResult.retryAfterSeconds,
    safeErrorCode: rawResult.safeErrorCode
  };
}
