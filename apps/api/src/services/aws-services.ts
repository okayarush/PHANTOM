import {
  BedrockRuntimeClient,
  ConverseCommand
} from "@aws-sdk/client-bedrock-runtime";
import {
  CloudWatchLogsClient,
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  DescribeLogGroupsCommand,
  GetLogEventsCommand,
  PutLogEventsCommand
} from "@aws-sdk/client-cloudwatch-logs";
import {
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { awsCredentialsProvider } from "@vercel/oidc-aws-credentials-provider";
import { SafeApiError } from "@phantom/domain";
import { sanitizeLogValue } from "@phantom/observability";
import {
  LlmExplanationResponseSchema,
  type LlmAdapter,
  type LlmExplanationResponse
} from "@phantom/safety";

export interface AwsClientLike {
  send(command: unknown): Promise<unknown>;
}

export interface AwsConfig {
  region: string;
  s3Bucket?: string;
  s3Prefix: string;
  cloudwatchEnabled: boolean;
  cloudwatchLogGroup: string;
  cloudwatchLogStream: string;
  bedrockEnabled: boolean;
  bedrockModelId: string;
}

export function getAwsConfig(
  env: Record<string, string | undefined> = process.env
): AwsConfig {
  const rawPrefix = env["PHANTOM_S3_REPORTS_PREFIX"]?.trim() || "phantom-reports/";
  const s3Prefix = rawPrefix.endsWith("/") ? rawPrefix : `${rawPrefix}/`;

  return {
    // PHANTOM_AWS_REGION wins: Vercel reserves AWS_REGION and sets it to the function region.
    region:
      env["PHANTOM_AWS_REGION"]?.trim() ||
      env["AWS_REGION"]?.trim() ||
      env["AWS_DEFAULT_REGION"]?.trim() ||
      "ap-south-1",
    s3Bucket: env["PHANTOM_S3_REPORTS_BUCKET"]?.trim() || undefined,
    s3Prefix,
    cloudwatchEnabled: env["PHANTOM_CLOUDWATCH_ENABLED"] === "true",
    cloudwatchLogGroup:
      env["PHANTOM_CLOUDWATCH_LOG_GROUP"]?.trim() || "/phantom/application-events",
    cloudwatchLogStream:
      env["PHANTOM_CLOUDWATCH_LOG_STREAM"]?.trim() || "phantom-api",
    bedrockEnabled: env["PHANTOM_BEDROCK_ENABLED"] === "true",
    bedrockModelId:
      env["PHANTOM_BEDROCK_MODEL_ID"]?.trim() || "amazon.nova-micro-v1:0"
  };
}

type VercelOidcCredentials = ReturnType<typeof awsCredentialsProvider>;
let cachedOidcCredentials: { roleArn: string; provider: VercelOidcCredentials } | null = null;

/**
 * SDK client config. On Vercel with AWS_ROLE_ARN set, credentials come from
 * Vercel OIDC federation (short-lived STS credentials, no stored access keys).
 * Everywhere else the default AWS credential chain is used unchanged.
 */
export function getAwsClientConfig(
  region: string,
  env: Record<string, string | undefined> = process.env
): { region: string; credentials?: VercelOidcCredentials } {
  const roleArn = env["AWS_ROLE_ARN"]?.trim();
  if (!roleArn || env["VERCEL"] !== "1") {
    return { region };
  }
  if (cachedOidcCredentials?.roleArn !== roleArn) {
    cachedOidcCredentials = {
      roleArn,
      provider: awsCredentialsProvider({
        roleArn,
        roleSessionName: "phantom-vercel",
        clientConfig: { region }
      })
    };
  }
  return { region, credentials: cachedOidcCredentials.provider };
}

/**
 * Strips Aadhaar-like numbers, PAN-like identifiers, tokens, OTPs, emails,
 * phone numbers, and raw sensitive fields before any payload leaves PHANTOM
 * for AWS S3 or CloudWatch Logs (N2, N10, N16).
 */
export function redactForAwsExport<T>(value: T): unknown {
  return sanitizeLogValue(value);
}

export interface ArchivedReportSummary {
  key: string;
  bucket: string;
  sizeBytes: number;
  lastModified?: string;
  etag?: string;
  serverSideEncryption: "AES256";
}

export interface RetrievedS3Report {
  key: string;
  bucket: string;
  etag?: string;
  lastModified?: string;
  serverSideEncryption?: string;
  payload: unknown;
}

export class PhantomS3ReportArchive {
  private readonly client: AwsClientLike;
  private readonly bucket?: string;
  private readonly prefix: string;

  constructor(options: { client?: AwsClientLike; config?: AwsConfig } = {}) {
    const cfg = options.config ?? getAwsConfig();
    this.bucket = cfg.s3Bucket;
    this.prefix = cfg.s3Prefix;
    this.client = options.client ?? new S3Client(getAwsClientConfig(cfg.region));
  }

  public get isConfigured(): boolean {
    return Boolean(this.bucket);
  }

  private requireBucket(): string {
    if (!this.bucket) {
      throw new SafeApiError(
        "AWS_S3_NOT_CONFIGURED",
        503,
        "Amazon S3 report archive is not configured (PHANTOM_S3_REPORTS_BUCKET is unset)."
      );
    }
    return this.bucket;
  }

  private workspacePrefix(workspaceId: string): string {
    return `${this.prefix}${workspaceId}/`;
  }

  public async archiveReport(
    workspaceId: string,
    assessmentId: string,
    report: unknown,
    options: { isDemo?: boolean } = {}
  ): Promise<ArchivedReportSummary> {
    const bucket = this.requireBucket();
    const nowIso = new Date().toISOString();
    const safeTimestamp = nowIso.replace(/[:.]/g, "-");
    const safeAssessmentId = assessmentId.replace(/[^a-zA-Z0-9_-]/g, "_");
    const key = `${this.workspacePrefix(workspaceId)}${safeAssessmentId}-${safeTimestamp}.json`;

    const envelope = {
      schemaVersion: "phantom-aws-report-v1",
      exportedAt: nowIso,
      workspaceId,
      redacted: true,
      ...(options.isDemo
        ? { provenanceBanner: "DEMO DATA — NOT A REAL PERSON OR LIVE EXPOSURE" }
        : {}),
      report: redactForAwsExport(report)
    };

    const bodyStr = JSON.stringify(envelope, null, 2);
    const result = (await this.client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: bodyStr,
        ContentType: "application/json",
        ServerSideEncryption: "AES256"
      })
    )) as { ETag?: string };

    return {
      key,
      bucket,
      sizeBytes: Buffer.byteLength(bodyStr, "utf8"),
      lastModified: nowIso,
      etag: result.ETag?.replaceAll('"', ""),
      serverSideEncryption: "AES256"
    };
  }

  public async listReports(workspaceId: string): Promise<ArchivedReportSummary[]> {
    const bucket = this.requireBucket();
    const prefix = this.workspacePrefix(workspaceId);
    const result = (await this.client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        MaxKeys: 25
      })
    )) as {
      Contents?: Array<{
        Key?: string;
        Size?: number;
        LastModified?: Date;
        ETag?: string;
      }>;
    };

    const items = (result.Contents ?? [])
      .filter((obj): obj is Required<Pick<typeof obj, "Key">> & typeof obj =>
        Boolean(obj.Key && obj.Key.startsWith(prefix))
      )
      .map((obj) => ({
        key: obj.Key,
        bucket,
        sizeBytes: obj.Size ?? 0,
        lastModified: obj.LastModified?.toISOString(),
        etag: obj.ETag?.replaceAll('"', ""),
        serverSideEncryption: "AES256" as const
      }))
      .sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? ""));

    return items;
  }

  public async getReport(workspaceId: string, key: string): Promise<RetrievedS3Report> {
    const bucket = this.requireBucket();
    const expectedPrefix = this.workspacePrefix(workspaceId);
    if (!key.startsWith(expectedPrefix) || key.includes("..")) {
      throw new SafeApiError(
        "FORBIDDEN",
        403,
        "Access denied to requested S3 report key."
      );
    }

    const result = (await this.client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key
      })
    )) as {
      Body?: { transformToString(): Promise<string> };
      ETag?: string;
      LastModified?: Date;
      ServerSideEncryption?: string;
    };

    const raw = result.Body ? await result.Body.transformToString() : "{}";
    let payload: unknown = raw;
    try {
      payload = JSON.parse(raw);
    } catch {
      // Return raw string if not JSON
    }

    return {
      key,
      bucket,
      etag: result.ETag?.replaceAll('"', ""),
      lastModified: result.LastModified?.toISOString(),
      serverSideEncryption: result.ServerSideEncryption,
      payload
    };
  }
}

export interface CloudWatchLogEntry {
  timestamp: string;
  eventType: string;
  data: unknown;
}

export class PhantomCloudWatchTelemetry {
  private readonly client: AwsClientLike;
  private readonly enabled: boolean;
  private readonly logGroup: string;
  private readonly logStream: string;
  private streamInitialized = false;

  constructor(options: { client?: AwsClientLike; config?: AwsConfig } = {}) {
    const cfg = options.config ?? getAwsConfig();
    this.enabled = cfg.cloudwatchEnabled;
    this.logGroup = cfg.cloudwatchLogGroup;
    this.logStream = cfg.cloudwatchLogStream;
    this.client = options.client ?? new CloudWatchLogsClient(getAwsClientConfig(cfg.region));
  }

  public get isConfigured(): boolean {
    return this.enabled;
  }

  private async ensureStream(): Promise<void> {
    if (this.streamInitialized) return;
    try {
      await this.client.send(
        new CreateLogGroupCommand({ logGroupName: this.logGroup })
      );
    } catch (err) {
      if ((err as { name?: string })?.name !== "ResourceAlreadyExistsException") {
        throw err;
      }
    }
    try {
      await this.client.send(
        new CreateLogStreamCommand({
          logGroupName: this.logGroup,
          logStreamName: this.logStream
        })
      );
    } catch (err) {
      if ((err as { name?: string })?.name !== "ResourceAlreadyExistsException") {
        throw err;
      }
    }
    this.streamInitialized = true;
  }

  public async emitEvent(
    eventType: string,
    metadata: Record<string, unknown>
  ): Promise<{ accepted: boolean; timestamp: string }> {
    if (!this.enabled) {
      throw new SafeApiError(
        "AWS_CLOUDWATCH_NOT_CONFIGURED",
        503,
        "Amazon CloudWatch telemetry is disabled (PHANTOM_CLOUDWATCH_ENABLED !== 'true')."
      );
    }

    await this.ensureStream();
    const timestampMs = Date.now();
    const message = JSON.stringify({
      service: "phantom-api",
      eventType,
      timestamp: new Date(timestampMs).toISOString(),
      metadata: redactForAwsExport(metadata)
    });

    await this.client.send(
      new PutLogEventsCommand({
        logGroupName: this.logGroup,
        logStreamName: this.logStream,
        logEvents: [{ timestamp: timestampMs, message }]
      })
    );

    return { accepted: true, timestamp: new Date(timestampMs).toISOString() };
  }

  public async getRecentEvents(limit = 15): Promise<CloudWatchLogEntry[]> {
    if (!this.enabled) {
      throw new SafeApiError(
        "AWS_CLOUDWATCH_NOT_CONFIGURED",
        503,
        "Amazon CloudWatch telemetry is disabled (PHANTOM_CLOUDWATCH_ENABLED !== 'true')."
      );
    }

    await this.ensureStream();
    const result = (await this.client.send(
      new GetLogEventsCommand({
        logGroupName: this.logGroup,
        logStreamName: this.logStream,
        limit: Math.min(Math.max(limit, 1), 50),
        startFromHead: false
      })
    )) as {
      events?: Array<{ timestamp?: number; message?: string }>;
    };

    return (result.events ?? [])
      .map((ev) => {
        let parsed: Record<string, unknown> | null = null;
        try {
          parsed = ev.message ? (JSON.parse(ev.message) as Record<string, unknown>) : null;
        } catch {
          parsed = null;
        }
        return {
          timestamp: ev.timestamp
            ? new Date(ev.timestamp).toISOString()
            : new Date().toISOString(),
          eventType:
            typeof parsed?.["eventType"] === "string"
              ? parsed["eventType"]
              : "log_event",
          data: parsed ?? ev.message ?? ""
        };
      })
      .reverse();
  }
}

/**
 * Models often wrap JSON in prose or a ```json fence. Accept the raw text,
 * a fenced block, or the outermost {...} span; the caller still validates
 * the result against the strict response schema.
 */
export function extractJsonObject(rawText: string): unknown {
  const candidates: string[] = [rawText.trim()];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(rawText);
  if (fenced?.[1]) candidates.push(fenced[1].trim());
  const start = rawText.indexOf("{");
  const end = rawText.lastIndexOf("}");
  if (start !== -1 && end > start) candidates.push(rawText.slice(start, end + 1));

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export class BedrockLlmAdapter implements LlmAdapter {
  public readonly enabled: boolean;
  public readonly modelId: string;
  private readonly client: AwsClientLike;

  constructor(options: {
    client?: AwsClientLike;
    config?: AwsConfig;
  } = {}) {
    const cfg = options.config ?? getAwsConfig();
    this.enabled = cfg.bedrockEnabled;
    this.modelId = cfg.bedrockModelId;
    this.client = options.client ?? new BedrockRuntimeClient(getAwsClientConfig(cfg.region));
  }

  public async generateStructuredExplanation(input: {
    prompt: string;
    untrustedSourceText: string;
  }): Promise<LlmExplanationResponse | null> {
    if (!this.enabled) {
      return null;
    }

    try {
      const response = (await this.client.send(
        new ConverseCommand({
          modelId: this.modelId,
          messages: [
            {
              role: "user",
              content: [
                {
                  text: `${input.prompt}\n\n${input.untrustedSourceText}`
                }
              ]
            }
          ],
          inferenceConfig: {
            maxTokens: 512,
            temperature: 0.1
          }
        })
      )) as {
        output?: {
          message?: {
            content?: Array<{ text?: string }>;
          };
        };
      };

      const rawText = response.output?.message?.content?.[0]?.text;
      if (!rawText) return null;

      const parsedJson = extractJsonObject(rawText);
      if (parsedJson === null) return null;
      const validated = LlmExplanationResponseSchema.safeParse(parsedJson);
      return validated.success ? validated.data : null;
    } catch {
      return null;
    }
  }
}

export interface AwsIntegrationStatus {
  region: string;
  liveProbed: boolean;
  identity: {
    verified: boolean;
    accountMasked?: string;
    error?: string;
  };
  s3: {
    configured: boolean;
    bucket?: string;
    prefix: string;
    verified: boolean;
    error?: string;
  };
  cloudwatch: {
    configured: boolean;
    logGroup: string;
    logStream: string;
    verified: boolean;
    error?: string;
  };
  bedrock: {
    configured: boolean;
    modelId: string;
    verified: boolean;
  };
}

export async function getAwsIntegrationStatus(
  probeLive = false,
  deps: {
    config?: AwsConfig;
    stsClient?: AwsClientLike;
    s3Client?: AwsClientLike;
    cwClient?: AwsClientLike;
  } = {}
): Promise<AwsIntegrationStatus> {
  const cfg = deps.config ?? getAwsConfig();
  const status: AwsIntegrationStatus = {
    region: cfg.region,
    liveProbed: probeLive,
    identity: { verified: false },
    s3: {
      configured: Boolean(cfg.s3Bucket),
      bucket: cfg.s3Bucket,
      prefix: cfg.s3Prefix,
      verified: false
    },
    cloudwatch: {
      configured: cfg.cloudwatchEnabled,
      logGroup: cfg.cloudwatchLogGroup,
      logStream: cfg.cloudwatchLogStream,
      verified: false
    },
    bedrock: {
      configured: cfg.bedrockEnabled,
      modelId: cfg.bedrockModelId,
      verified: false
    }
  };

  if (!probeLive) {
    return status;
  }

  try {
    const sts = deps.stsClient ?? new STSClient(getAwsClientConfig(cfg.region));
    const ident = (await sts.send(new GetCallerIdentityCommand({}))) as {
      Account?: string;
    };
    const acct = ident.Account ?? "";
    status.identity = {
      verified: Boolean(acct),
      accountMasked: acct.length >= 4 ? `****${acct.slice(-4)}` : "****"
    };
  } catch (err) {
    status.identity = {
      verified: false,
      error: err instanceof Error ? err.name : "STS_ERROR"
    };
  }

  if (cfg.s3Bucket) {
    try {
      const s3 = deps.s3Client ?? new S3Client(getAwsClientConfig(cfg.region));
      await s3.send(new HeadBucketCommand({ Bucket: cfg.s3Bucket }));
      status.s3.verified = true;
    } catch (err) {
      status.s3.verified = false;
      status.s3.error = err instanceof Error ? err.name : "S3_ERROR";
    }
  }

  if (cfg.cloudwatchEnabled) {
    try {
      const cw = deps.cwClient ?? new CloudWatchLogsClient(getAwsClientConfig(cfg.region));
      await cw.send(
        new DescribeLogGroupsCommand({ logGroupNamePrefix: cfg.cloudwatchLogGroup })
      );
      status.cloudwatch.verified = true;
    } catch (err) {
      status.cloudwatch.verified = false;
      status.cloudwatch.error = err instanceof Error ? err.name : "CW_ERROR";
    }
  }

  return status;
}
