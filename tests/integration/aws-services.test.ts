import { describe, expect, it } from "vitest";
import { buildApp } from "../../apps/api/src/app.js";
import {
  BedrockLlmAdapter,
  getAwsConfig,
  getAwsIntegrationStatus,
  PhantomCloudWatchTelemetry,
  PhantomS3ReportArchive,
  redactForAwsExport,
  type AwsClientLike,
  extractJsonObject,
  getAwsClientConfig
} from "../../apps/api/src/services/aws-services.js";
import { createInMemoryRepositories } from "@phantom/db";

describe("Integration: AWS SDK Services & Privacy Redaction (N2, N3, N10)", () => {
  it("redacts Aadhaar, PAN, emails, phones, and tokens before S3/CloudWatch export", () => {
    const redacted = redactForAwsExport({
      summary: "Found 1234 5678 9012 and ABCDE1234F",
      email: "aarav@example.in",
      phone: "+919000000001",
      token: "secret-session-token",
      safeMetric: 42
    }) as Record<string, unknown>;

    expect(redacted["summary"]).toBe("Found [REDACTED_AADHAAR] and [REDACTED_PAN]");
    expect(redacted["email"]).toBe("[REDACTED]");
    expect(redacted["phone"]).toBe("[REDACTED]");
    expect(redacted["token"]).toBe("[REDACTED]");
    expect(redacted["safeMetric"]).toBe(42);
  });

  it("archives, lists, and retrieves workspace-scoped S3 reports with AES256 and blocks cross-workspace access", async () => {
    const store = new Map<string, string>();
    const fakeS3: AwsClientLike = {
      async send(cmd: unknown) {
        const c = cmd as { constructor: { name: string }; input: Record<string, unknown> };
        if (c.constructor.name === "PutObjectCommand") {
          store.set(String(c.input["Key"]), String(c.input["Body"]));
          expect(c.input["ServerSideEncryption"]).toBe("AES256");
          return { ETag: '"etag-1"' };
        }
        if (c.constructor.name === "ListObjectsV2Command") {
          const prefix = String(c.input["Prefix"]);
          const Contents = Array.from(store.entries())
            .filter(([k]) => k.startsWith(prefix))
            .map(([Key, Body]) => ({
              Key,
              Size: Body.length,
              LastModified: new Date("2026-11-30T10:00:00Z"),
              ETag: '"etag-1"'
            }));
          return { Contents };
        }
        if (c.constructor.name === "GetObjectCommand") {
          const body = store.get(String(c.input["Key"])) ?? "{}";
          return {
            ETag: '"etag-1"',
            ServerSideEncryption: "AES256",
            Body: { async transformToString() { return body; } }
          };
        }
        return {};
      }
    };

    const cfg = getAwsConfig({
      AWS_REGION: "ap-south-1",
      PHANTOM_S3_REPORTS_BUCKET: "phantom-test-bucket",
      PHANTOM_S3_REPORTS_PREFIX: "reports/"
    });
    const archive = new PhantomS3ReportArchive({ client: fakeS3, config: cfg });

    const uploaded = await archive.archiveReport("ws_alpha", "asm_1", {
      title: "Exposure report",
      email: "private@example.in"
    });
    expect(uploaded.key.startsWith("reports/ws_alpha/")).toBe(true);
    expect(uploaded.serverSideEncryption).toBe("AES256");

    const listed = await archive.listReports("ws_alpha");
    expect(listed).toHaveLength(1);

    const retrieved = await archive.getReport("ws_alpha", uploaded.key);
    expect(JSON.stringify(retrieved.payload)).not.toContain("private@example.in");

    await expect(archive.getReport("ws_beta", uploaded.key)).rejects.toThrow(
      /Access denied/
    );
  });

  it("emits and reads sanitized CloudWatch telemetry events", async () => {
    const events: Array<{ timestamp: number; message: string }> = [];
    const fakeCw: AwsClientLike = {
      async send(cmd: unknown) {
        const c = cmd as { constructor: { name: string }; input: Record<string, unknown> };
        if (c.constructor.name === "PutLogEventsCommand") {
          const batch = c.input["logEvents"] as Array<{ timestamp: number; message: string }>;
          events.push(...batch);
          return {};
        }
        if (c.constructor.name === "GetLogEventsCommand") {
          return { events };
        }
        return {};
      }
    };

    const cfg = getAwsConfig({
      PHANTOM_CLOUDWATCH_ENABLED: "true",
      PHANTOM_CLOUDWATCH_LOG_GROUP: "/phantom/test",
      PHANTOM_CLOUDWATCH_LOG_STREAM: "test-stream"
    });
    const cw = new PhantomCloudWatchTelemetry({ client: fakeCw, config: cfg });

    await cw.emitEvent("scan_completed", { phone: "+919000000001", count: 3 });
    expect(events).toHaveLength(1);
    expect(events[0]!.message).not.toContain("+919000000001");

    const recent = await cw.getRecentEvents(5);
    expect(recent).toHaveLength(1);
    expect(recent[0]!.eventType).toBe("scan_completed");
  });

  it("BedrockLlmAdapter validates structured JSON and returns null on invalid output", async () => {
    const validBedrock: AwsClientLike = {
      async send() {
        return {
          output: {
            message: {
              content: [{ text: JSON.stringify({ summary: "Defensive summary", claims: [] }) }]
            }
          }
        };
      }
    };
    const cfg = getAwsConfig({ PHANTOM_BEDROCK_ENABLED: "true" });
    const adapter = new BedrockLlmAdapter({ client: validBedrock, config: cfg });
    const res = await adapter.generateStructuredExplanation({
      prompt: "Explain",
      untrustedSourceText: "Source"
    });
    expect(res?.summary).toBe("Defensive summary");

    const badBedrock: AwsClientLike = {
      async send() {
        return { output: { message: { content: [{ text: "not-json" }] } } };
      }
    };
    const badAdapter = new BedrockLlmAdapter({ client: badBedrock, config: cfg });
    expect(
      await badAdapter.generateStructuredExplanation({
        prompt: "Explain",
        untrustedSourceText: "Source"
      })
    ).toBeNull();
  });

  it("reports honest unverified status in local mode and protects /api/v1/me/aws/* with auth", async () => {
    const status = await getAwsIntegrationStatus(false, {
      config: getAwsConfig({})
    });
    expect(status.identity.verified).toBe(false);
    expect(status.s3.configured).toBe(false);
    expect(status.cloudwatch.configured).toBe(false);

    const repos = createInMemoryRepositories();
    const app = await buildApp({ repos });
    const res = await app.inject({ method: "GET", url: "/api/v1/me/aws/status" });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it("extracts Bedrock JSON wrapped in prose or a ```json fence", () => {
    const wrapped = 'Sure:\n\n```json\n{"summary":"ok","claims":[]}\n```\n\nDone.';
    expect(extractJsonObject(wrapped)).toEqual({ summary: "ok", claims: [] });
    expect(extractJsonObject('{"summary":"x","claims":[]}')).toEqual({ summary: "x", claims: [] });
    expect(extractJsonObject("no json here")).toBeNull();
  });

  it("uses the default credential chain unless running on Vercel with AWS_ROLE_ARN", () => {
    expect(getAwsClientConfig("ap-southeast-2", {})).toEqual({ region: "ap-southeast-2" });
    expect(
      getAwsClientConfig("ap-southeast-2", { AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/r" })
    ).toEqual({ region: "ap-southeast-2" });
    const onVercel = getAwsClientConfig("ap-southeast-2", {
      VERCEL: "1",
      AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/r"
    });
    expect(onVercel.region).toBe("ap-southeast-2");
    expect(typeof onVercel.credentials).toBe("function");
  });
});
