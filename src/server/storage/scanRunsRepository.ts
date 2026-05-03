import { createId, nowIso, type AppDatabase } from './database.js';

export interface ScanRunRecord {
  id: string;
  status: 'running' | 'success' | 'failed';
  startedAt: string;
  finishedAt?: string;
  candidateCount: number;
  eventCount: number;
  notificationCount: number;
  errorMessage: string;
}

interface ScanRunRow {
  id: string;
  status: ScanRunRecord['status'];
  started_at: string;
  finished_at: string | null;
  candidate_count: number;
  event_count: number;
  notification_count: number;
  error_message: string;
}

function mapScanRun(row: ScanRunRow): ScanRunRecord {
  return {
    id: row.id,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at ?? undefined,
    candidateCount: row.candidate_count,
    eventCount: row.event_count,
    notificationCount: row.notification_count,
    errorMessage: row.error_message,
  };
}

export function createScanRunsRepository(db: AppDatabase) {
  function getById(id: string): ScanRunRecord {
    const row = db
      .prepare('SELECT * FROM scan_runs WHERE id = @id')
      .get({ id }) as ScanRunRow | undefined;

    if (!row) {
      throw new Error('Scan run not found');
    }

    return mapScanRun(row);
  }

  return {
    start(): ScanRunRecord {
      const id = createId('scan');
      const startedAt = nowIso();

      db.prepare(
        `INSERT INTO scan_runs (
          id,
          status,
          started_at,
          finished_at,
          candidate_count,
          event_count,
          notification_count,
          error_message
        ) VALUES (
          @id,
          @status,
          @startedAt,
          @finishedAt,
          @candidateCount,
          @eventCount,
          @notificationCount,
          @errorMessage
        )`,
      ).run({
        id,
        status: 'running',
        startedAt,
        finishedAt: null,
        candidateCount: 0,
        eventCount: 0,
        notificationCount: 0,
        errorMessage: '',
      });

      return getById(id);
    },

    finish(
      id: string,
      counts: {
        candidateCount: number;
        eventCount: number;
        notificationCount: number;
      },
    ): ScanRunRecord {
      db.prepare(
        `UPDATE scan_runs
        SET status = @status,
            finished_at = @finishedAt,
            candidate_count = @candidateCount,
            event_count = @eventCount,
            notification_count = @notificationCount,
            error_message = @errorMessage
        WHERE id = @id`,
      ).run({
        id,
        status: 'success',
        finishedAt: nowIso(),
        candidateCount: counts.candidateCount,
        eventCount: counts.eventCount,
        notificationCount: counts.notificationCount,
        errorMessage: '',
      });

      return getById(id);
    },

    fail(id: string, errorMessage: string): ScanRunRecord {
      db.prepare(
        `UPDATE scan_runs
        SET status = @status,
            finished_at = @finishedAt,
            error_message = @errorMessage
        WHERE id = @id`,
      ).run({
        id,
        status: 'failed',
        finishedAt: nowIso(),
        errorMessage,
      });

      return getById(id);
    },

    failRunning(errorMessage: string): number {
      const result = db.prepare(
        `UPDATE scan_runs
        SET status = @status,
            finished_at = @finishedAt,
            error_message = @errorMessage
        WHERE status = @runningStatus`,
      ).run({
        status: 'failed',
        runningStatus: 'running',
        finishedAt: nowIso(),
        errorMessage,
      });

      return result.changes;
    },

    list(limit: number): ScanRunRecord[] {
      const rows = db
        .prepare(
          `SELECT * FROM scan_runs
          ORDER BY started_at DESC, id DESC
          LIMIT @limit`,
        )
        .all({ limit }) as ScanRunRow[];

      return rows.map(mapScanRun);
    },
  };
}
