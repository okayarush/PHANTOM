import type { JobQueue, ScanConnectorJob } from "@phantom/domain";
import type pg from "pg";

/**
 * In-memory idempotent JobQueue for local dev and deterministic tests.
 */
export class InMemoryJobQueue implements JobQueue {
  private readonly pending: ScanConnectorJob[] = [];
  private readonly inFlight = new Map<string, ScanConnectorJob>();
  private readonly seenIdempotencyKeys = new Set<string>();

  public async enqueue(job: ScanConnectorJob): Promise<void> {
    if (this.seenIdempotencyKeys.has(job.idempotencyKey)) {
      return;
    }
    this.seenIdempotencyKeys.add(job.idempotencyKey);
    this.pending.push(job);
  }

  public async dequeue(maxMessages = 10): Promise<ScanConnectorJob[]> {
    const batch = this.pending.splice(0, Math.max(1, maxMessages));
    for (const job of batch) {
      this.inFlight.set(job.jobId, job);
    }
    return batch;
  }

  public async ack(jobId: string): Promise<void> {
    this.inFlight.delete(jobId);
  }

  public async nack(jobId: string): Promise<void> {
    const job = this.inFlight.get(jobId);
    if (!job) return;
    this.inFlight.delete(jobId);
    this.pending.push({ ...job, attempt: job.attempt + 1 });
  }

  public size(): number {
    return this.pending.length;
  }

  public inFlightCount(): number {
    return this.inFlight.size;
  }
}

/**
 * PostgreSQL-backed JobQueue using FOR UPDATE SKIP LOCKED for safe concurrent workers.
 */
export class PostgresJobQueue implements JobQueue {
  private readonly pool: pg.Pool;
  private readonly leaseSeconds: number;

  constructor(pool: pg.Pool, options: { leaseSeconds?: number } = {}) {
    this.pool = pool;
    this.leaseSeconds = Math.max(30, options.leaseSeconds ?? 300);
  }

  public async ensureTable(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS scan_connector_jobs (
        job_id TEXT PRIMARY KEY,
        scan_run_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        connector_id TEXT NOT NULL,
        consent_version TEXT NOT NULL,
        mode TEXT NOT NULL,
        anchor_ids_json JSONB NOT NULL,
        attempt INTEGER NOT NULL DEFAULT 0,
        idempotency_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'queued',
        enqueued_at TIMESTAMPTZ NOT NULL,
        locked_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        last_error_code TEXT,
        next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE scan_connector_jobs ADD COLUMN IF NOT EXISTS last_error_code TEXT;
      ALTER TABLE scan_connector_jobs ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
      CREATE INDEX IF NOT EXISTS idx_scan_connector_jobs_status_enqueued
        ON scan_connector_jobs (status, next_attempt_at, enqueued_at);
    `);
  }

  public async enqueue(job: ScanConnectorJob): Promise<void> {
    await this.pool.query(
      `INSERT INTO scan_connector_jobs (
        job_id, scan_run_id, workspace_id, connector_id, consent_version,
        mode, anchor_ids_json, attempt, idempotency_key, status, enqueued_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, 'queued', $10)
      ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        job.jobId,
        job.scanRunId,
        job.workspaceId,
        job.connectorId,
        job.consentVersion,
        job.mode,
        JSON.stringify(job.anchorIds),
        Math.max(0, job.attempt - 1),
        job.idempotencyKey,
        job.enqueuedAt
      ]
    );
  }

  public async dequeue(maxMessages = 10): Promise<ScanConnectorJob[]> {
    const limit = Math.max(1, Math.min(maxMessages, 100));
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const res = await client.query<{
        job_id: string;
        scan_run_id: string;
        workspace_id: string;
        connector_id: string;
        consent_version: string;
        mode: ScanConnectorJob["mode"];
        anchor_ids_json: string[];
        attempt: number;
        idempotency_key: string;
        enqueued_at: Date;
      }>(
        `WITH next_jobs AS (
          SELECT job_id
          FROM scan_connector_jobs
          WHERE (status = 'queued' AND next_attempt_at <= NOW())
             OR (status = 'processing' AND locked_at < NOW() - ($2 * INTERVAL '1 second'))
          ORDER BY enqueued_at ASC
          LIMIT $1
          FOR UPDATE SKIP LOCKED
        )
        UPDATE scan_connector_jobs j
        SET status = 'processing', locked_at = NOW(), attempt = attempt + 1
        FROM next_jobs
        WHERE j.job_id = next_jobs.job_id
        RETURNING j.job_id, j.scan_run_id, j.workspace_id, j.connector_id,
                  j.consent_version, j.mode, j.anchor_ids_json, j.attempt,
                  j.idempotency_key, j.enqueued_at`,
        [limit, this.leaseSeconds]
      );
      await client.query("COMMIT");

      return res.rows.map((r) => ({
        jobId: r.job_id,
        scanRunId: r.scan_run_id,
        workspaceId: r.workspace_id,
        connectorId: r.connector_id,
        consentVersion: r.consent_version,
        mode: r.mode,
        anchorIds: r.anchor_ids_json,
        attempt: r.attempt,
        idempotencyKey: r.idempotency_key,
        enqueuedAt:
          r.enqueued_at instanceof Date
            ? r.enqueued_at.toISOString()
            : String(r.enqueued_at)
      }));
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async ack(jobId: string): Promise<void> {
    await this.pool.query(
      `UPDATE scan_connector_jobs
       SET status = 'completed', completed_at = NOW(), locked_at = NULL
       WHERE job_id = $1 AND status = 'processing'`,
      [jobId]
    );
  }

  /** Requeue a failed delivery with bounded exponential delay; no exception text is persisted. */
  public async nack(jobId: string, safeErrorCode = "INTERNAL_ERROR", maxAttempts = 5): Promise<void> {
    const cappedAttempts = Math.max(1, maxAttempts);
    await this.pool.query(
      `UPDATE scan_connector_jobs
       SET status = CASE WHEN attempt >= $3 THEN 'failed' ELSE 'queued' END,
           locked_at = NULL,
           last_error_code = $2,
           next_attempt_at = NOW() + (LEAST(300, 5 * POWER(2, GREATEST(0, attempt - 1))) * INTERVAL '1 second'),
           completed_at = CASE WHEN attempt >= $3 THEN NOW() ELSE NULL END
       WHERE job_id = $1 AND status = 'processing'`,
      [jobId, /^[A-Z0-9_]{1,64}$/.test(safeErrorCode) ? safeErrorCode : "INTERNAL_ERROR", cappedAttempts]
    );
  }
}

export interface SqsClientAdapter {
  sendMessage(params: {
    QueueUrl: string;
    MessageBody: string;
    MessageDeduplicationId?: string;
    MessageGroupId?: string;
  }): Promise<void>;
  receiveMessage(params: {
    QueueUrl: string;
    MaxNumberOfMessages?: number;
  }): Promise<{
    Messages?: Array<{ Body?: string; ReceiptHandle?: string }>;
  }>;
  deleteMessage(params: {
    QueueUrl: string;
    ReceiptHandle: string;
  }): Promise<void>;
}

/**
 * SQS-compatible JobQueue adapter.
 */
export class SqsJobQueue implements JobQueue {
  private readonly client: SqsClientAdapter;
  private readonly queueUrl: string;
  private readonly receiptHandles = new Map<string, string>();

  constructor(client: SqsClientAdapter, queueUrl: string) {
    this.client = client;
    this.queueUrl = queueUrl;
  }

  public async enqueue(job: ScanConnectorJob): Promise<void> {
    await this.client.sendMessage({
      QueueUrl: this.queueUrl,
      MessageBody: JSON.stringify(job),
      MessageDeduplicationId: job.idempotencyKey,
      MessageGroupId: job.workspaceId
    });
  }

  public async dequeue(maxMessages = 10): Promise<ScanConnectorJob[]> {
    const response = await this.client.receiveMessage({
      QueueUrl: this.queueUrl,
      MaxNumberOfMessages: Math.max(1, Math.min(maxMessages, 10))
    });
    const jobs: ScanConnectorJob[] = [];
    for (const msg of response.Messages ?? []) {
      if (!msg.Body) continue;
      const parsed = JSON.parse(msg.Body) as ScanConnectorJob;
      if (msg.ReceiptHandle) {
        this.receiptHandles.set(parsed.jobId, msg.ReceiptHandle);
      }
      jobs.push(parsed);
    }
    return jobs;
  }

  public async ack(jobId: string): Promise<void> {
    const receiptHandle = this.receiptHandles.get(jobId);
    if (!receiptHandle) return;
    await this.client.deleteMessage({
      QueueUrl: this.queueUrl,
      ReceiptHandle: receiptHandle
    });
    this.receiptHandles.delete(jobId);
  }

  /** Leave failed messages unacknowledged so SQS can redeliver them after visibility timeout. */
  public async nack(jobId: string): Promise<void> {
    this.receiptHandles.delete(jobId);
  }
}
