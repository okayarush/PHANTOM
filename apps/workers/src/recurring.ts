import type { ScanMode, RepositoryBundle } from "@phantom/domain";
import type pg from "pg";
import type { ScanOrchestrator } from "./orchestrator.js";

export interface RecurringScanScheduleInput {
  scheduleId: string;
  workspaceId: string;
  actorId: string;
  anchorIds: string[];
  connectorIds: string[];
  mode: ScanMode;
  intervalSeconds: number;
  firstRunAt: string;
}

export interface RecurringScanStore {
  create(input: RecurringScanScheduleInput): Promise<void>;
  listWorkspace(workspaceId: string): Promise<Array<{
    scheduleId: string; enabled: boolean; nextRunAt: string; intervalSeconds: number;
    anchorIds: string[]; connectorIds: string[]; mode: ScanMode;
  }>>;
  disableWorkspace(workspaceId: string): Promise<void>;
  disable(scheduleId: string, workspaceId: string): Promise<void>;
  deleteWorkspace(workspaceId: string): Promise<void>;
}

/** Durable opt-in schedules. The table stores IDs and scan settings, never anchor values. */
export class PostgresRecurringScanScheduler implements RecurringScanStore {
  constructor(private readonly pool: pg.Pool) {}

  async ensureTable(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS phantom_scan_schedules (
        schedule_id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        anchor_ids_json JSONB NOT NULL,
        connector_ids_json JSONB NOT NULL,
        mode TEXT NOT NULL,
        interval_seconds INTEGER NOT NULL CHECK (interval_seconds >= 3600),
        next_run_at TIMESTAMPTZ NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_run_at TIMESTAMPTZ,
        locked_until TIMESTAMPTZ
      );
      ALTER TABLE phantom_scan_schedules ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS idx_phantom_scan_schedules_due
        ON phantom_scan_schedules (next_run_at) WHERE enabled = TRUE;
    `);
  }

  async create(input: RecurringScanScheduleInput): Promise<void> {
    await this.pool.query(
      `INSERT INTO phantom_scan_schedules
       (schedule_id, workspace_id, actor_id, anchor_ids_json, connector_ids_json,
        mode, interval_seconds, next_run_at)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8)`,
      [input.scheduleId, input.workspaceId, input.actorId,
        JSON.stringify(input.anchorIds), JSON.stringify(input.connectorIds),
        input.mode, input.intervalSeconds, input.firstRunAt]
    );
  }

  async listWorkspace(workspaceId: string) {
    const result = await this.pool.query<{
      schedule_id: string; enabled: boolean; next_run_at: Date; interval_seconds: number;
      anchor_ids_json: string[]; connector_ids_json: string[]; mode: ScanMode;
    }>(
      `SELECT schedule_id, enabled, next_run_at, interval_seconds,
              anchor_ids_json, connector_ids_json, mode
       FROM phantom_scan_schedules WHERE workspace_id = $1 ORDER BY created_at DESC`,
      [workspaceId]
    );
    return result.rows.map((row) => ({
      scheduleId: row.schedule_id,
      enabled: row.enabled,
      nextRunAt: row.next_run_at instanceof Date ? row.next_run_at.toISOString() : String(row.next_run_at),
      intervalSeconds: row.interval_seconds,
      anchorIds: row.anchor_ids_json,
      connectorIds: row.connector_ids_json,
      mode: row.mode
    }));
  }

  async disableWorkspace(workspaceId: string): Promise<void> {
    await this.pool.query(
      "UPDATE phantom_scan_schedules SET enabled = FALSE, locked_until = NULL WHERE workspace_id = $1",
      [workspaceId]
    );
  }

  async disable(scheduleId: string, workspaceId: string): Promise<void> {
    await this.pool.query(
      "UPDATE phantom_scan_schedules SET enabled = FALSE, locked_until = NULL WHERE schedule_id = $1 AND workspace_id = $2",
      [scheduleId, workspaceId]
    );
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    await this.pool.query("DELETE FROM phantom_scan_schedules WHERE workspace_id = $1", [workspaceId]);
  }

  async dispatchDue(
    orchestrator: ScanOrchestrator,
    repos: RepositoryBundle,
    batchSize = 25
  ): Promise<number> {
    const client = await this.pool.connect();
    let due: Array<{
      schedule_id: string; workspace_id: string; actor_id: string;
      anchor_ids_json: string[]; connector_ids_json: string[];
      mode: ScanMode; interval_seconds: number; scheduled_at: Date;
    }> = [];
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `WITH due AS (
           SELECT schedule_id, next_run_at AS scheduled_at
           FROM phantom_scan_schedules
           WHERE enabled = TRUE AND next_run_at <= NOW()
             AND (locked_until IS NULL OR locked_until < NOW())
           ORDER BY next_run_at
           LIMIT $1 FOR UPDATE SKIP LOCKED
         )
         UPDATE phantom_scan_schedules s
         SET locked_until = NOW() + INTERVAL '5 minutes'
         FROM due
         WHERE s.schedule_id = due.schedule_id
         RETURNING s.schedule_id, s.workspace_id, s.actor_id, s.anchor_ids_json,
                   s.connector_ids_json, s.mode, s.interval_seconds, due.scheduled_at`,
        [Math.max(1, Math.min(batchSize, 100))]
      );
      due = result.rows;
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    let enqueued = 0;
    for (const schedule of due) {
      const workspace = await repos.workspaces.findById(schedule.workspace_id);
      if (!workspace || workspace.status !== "active") {
        await this.disable(schedule.schedule_id, schedule.workspace_id);
        continue;
      }
      const scheduledAt = new Date(schedule.scheduled_at).toISOString();
      try {
        await orchestrator.requestScan({
          workspaceId: schedule.workspace_id,
          actorId: schedule.actor_id,
          requestId: `recurring:${schedule.schedule_id}`,
          mode: schedule.mode,
          anchorIds: schedule.anchor_ids_json,
          connectorIds: schedule.connector_ids_json,
          idempotencyKey: `schedule:${schedule.schedule_id}:${scheduledAt}`
        });
        await this.pool.query(
          `UPDATE phantom_scan_schedules
           SET next_run_at = GREATEST(NOW(), $2::timestamptz + (interval_seconds * INTERVAL '1 second')),
               last_run_at = $2, locked_until = NULL
           WHERE schedule_id = $1`,
          [schedule.schedule_id, scheduledAt]
        );
        enqueued++;
      } catch (error) {
        await this.pool.query(
          "UPDATE phantom_scan_schedules SET locked_until = NULL WHERE schedule_id = $1",
          [schedule.schedule_id]
        );
        throw error;
      }
    }
    return enqueued;
  }
}
