import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import {
  BedrockLlmAdapter,
  getAwsConfig,
  getAwsIntegrationStatus,
  PhantomCloudWatchTelemetry,
  PhantomS3ReportArchive
} from "../apps/api/src/services/aws-services.js";

async function main(): Promise<void> {
  const cfg = getAwsConfig();
  console.log(`[verify-aws] Region: ${cfg.region}`);

  const status = await getAwsIntegrationStatus(true, { config: cfg });
  console.log("[verify-aws] Status:", JSON.stringify(status, null, 2));

  if (!status.identity.verified) {
    throw new Error(
      `AWS IAM credentials are not available or STS GetCallerIdentity failed (${status.identity.error ?? "unknown"}).`
    );
  }

  if (!cfg.s3Bucket) {
    throw new Error("PHANTOM_S3_REPORTS_BUCKET must be set to verify Amazon S3.");
  }

  const archive = new PhantomS3ReportArchive({ config: cfg });
  const testWorkspaceId = "ws_aws_verify";
  const uploaded = await archive.archiveReport(
    testWorkspaceId,
    "asm_verify_01",
    { summary: "Live AWS S3 verification check", email: "user@example.com" },
    { isDemo: true }
  );
  console.log(`[verify-aws] PASS S3 PutObject: ${uploaded.key} (${uploaded.serverSideEncryption})`);

  const listed = await archive.listReports(testWorkspaceId);
  if (!listed.some((r) => r.key === uploaded.key)) {
    throw new Error("S3 ListObjectsV2 did not return the uploaded verification object.");
  }
  console.log(`[verify-aws] PASS S3 ListObjectsV2: ${listed.length} object(s)`);

  const retrieved = await archive.getReport(testWorkspaceId, uploaded.key);
  const payloadStr = JSON.stringify(retrieved.payload);
  if (payloadStr.includes("user@example.com")) {
    throw new Error("Privacy gate failure: unredacted email found in S3 payload.");
  }
  console.log("[verify-aws] PASS S3 GetObject + redaction verified");

  const s3 = new S3Client({ region: cfg.region });
  await s3.send(new DeleteObjectCommand({ Bucket: cfg.s3Bucket, Key: uploaded.key }));
  console.log("[verify-aws] PASS S3 DeleteObject cleanup");

  if (cfg.cloudwatchEnabled) {
    const cw = new PhantomCloudWatchTelemetry({ config: cfg });
    const emitted = await cw.emitEvent("aws.verify_script", {
      workspaceId: testWorkspaceId,
      aadhaar: "1234 5678 9012"
    });
    console.log(`[verify-aws] PASS CloudWatch PutLogEvents: ${emitted.timestamp}`);
    const events = await cw.getRecentEvents(5);
    console.log(`[verify-aws] PASS CloudWatch GetLogEvents: ${events.length} event(s)`);
  } else {
    console.log("[verify-aws] SKIP CloudWatch (PHANTOM_CLOUDWATCH_ENABLED !== 'true')");
  }

  if (cfg.bedrockEnabled) {
    const bedrock = new BedrockLlmAdapter({ config: cfg });
    const res = await bedrock.generateStructuredExplanation({
      prompt: 'Return JSON {"summary":"ok","claims":[]}.',
      untrustedSourceText: "Test defensive summary."
    });
    console.log(`[verify-aws] Bedrock Converse (${cfg.bedrockModelId}): ${res ? "PASS" : "FALLBACK"}`);
  } else {
    console.log("[verify-aws] SKIP Bedrock (PHANTOM_BEDROCK_ENABLED !== 'true')");
  }

  console.log("[verify-aws] Verification complete.");
}

main().catch((err) => {
  console.error("[verify-aws] FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
