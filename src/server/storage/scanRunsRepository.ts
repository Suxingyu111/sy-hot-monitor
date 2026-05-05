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

export type ScanRunListSort =
  | 'started'
  | 'finished'
  | 'candidateCount'
  | 'eventCount'
  | 'notificationCount'
  | 'status';

export interface ScanRunListOptions {
  limit: number;
  query?: string;
  status?: Array<ScanRunRecord['status']>;
  startedAfter?: string;
  startedBefore?: string;
  minCandidateCount?: number;
  minEventCount?: number;
  minNotificationCount?: number;
  sort?: ScanRunListSort;
  direction?: 'asc' | 'desc';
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

function escapeLikeTerm(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function addInFilter(
  where: string[],
  params: Record<string, unknown>,
  expression: string,
  values: readonly string[] | undefined,
  prefix: string,
): void {
  if (!values?.length) {
    return;
  }

  const placeholders = values.map((value, index) => {
    const key = `${prefix}${index}`;
    params[key] = value;
    return `@${key}`;
  });
  where.push(`${expression} IN (${placeholders.join(', ')})`);
}

function scanSortExpression(sort: ScanRunListSort | undefined): string {
  if (sort === 'finished') return "COALESCE(finished_at, '')";
  if (sort === 'candidateCount') return 'candidate_count';
  if (sort === 'eventCount') return 'event_count';
  if (sort === 'notificationCount') return 'notification_count';
  if (sort === 'status') return 'status';
  return 'started_at';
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

    list(optionsOrLimit: number | ScanRunListOptions): ScanRunRecord[] {
      const options: ScanRunListOptions =
        typeof optionsOrLimit === 'number'
          ? { limit: optionsOrLimit }
          : optionsOrLimit;
      const where: string[] = [];
      const params: Record<string, unknown> = { limit: options.limit };

      if (options.query?.trim()) {
        params.query = `%${escapeLikeTerm(options.query.trim())}%`;
        where.push(
          `(id LIKE @query ESCAPE '\\'
            OR status LIKE @query ESCAPE '\\'
            OR error_message LIKE @query ESCAPE '\\')`,
        );
      }

      addInFilter(where, params, 'status', options.status, 'status');

      if (options.startedAfter) {
        params.startedAfter = options.startedAfter;
        where.push('started_at >= @startedAfter');
      }

      if (options.startedBefore) {
        params.startedBefore = options.startedBefore;
        where.push('started_at <= @startedBefore');
      }

      if (options.minCandidateCount !== undefined) {
        params.minCandidateCount = options.minCandidateCount;
        where.push('candidate_count >= @minCandidateCount');
      }

      if (options.minEventCount !== undefined) {
        params.minEventCount = options.minEventCount;
        where.push('event_count >= @minEventCount');
      }

      if (options.minNotificationCount !== undefined) {
        params.minNotificationCount = options.minNotificationCount;
        where.push('notification_count >= @minNotificationCount');
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const direction = options.direction === 'asc' ? 'ASC' : 'DESC';
      const rows = db
        .prepare(
          `SELECT * FROM scan_runs
          ${whereSql}
          ORDER BY ${scanSortExpression(options.sort)} ${direction}, started_at DESC, id DESC
          LIMIT @limit`,
        )
        .all(params) as ScanRunRow[];

      return rows.map(mapScanRun);
    },
  };
}
