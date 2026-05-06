import { createId, nowIso, type AppDatabase } from './database.js';

export type ScanRunPhase =
  | 'queued'
  | 'collecting'
  | 'analyzing'
  | 'notifying'
  | 'finished'
  | 'failed';

export interface ScanRunRecord {
  id: string;
  status: 'running' | 'success' | 'failed';
  phase: ScanRunPhase;
  startedAt: string;
  finishedAt?: string;
  candidateCount: number;
  eventCount: number;
  notificationCount: number;
  totalSources: number;
  completedSources: number;
  totalKeywords: number;
  completedKeywords: number;
  totalCollectTasks: number;
  completedCollectTasks: number;
  currentSourceName?: string;
  currentKeyword?: string;
  errorMessage: string;
}

export interface ScanRunProgressUpdate {
  phase?: ScanRunPhase;
  totalSources?: number;
  completedSources?: number;
  totalKeywords?: number;
  completedKeywords?: number;
  totalCollectTasks?: number;
  completedCollectTasks?: number;
  currentSourceName?: string;
  currentKeyword?: string;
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
  phase: ScanRunPhase;
  started_at: string;
  finished_at: string | null;
  candidate_count: number;
  event_count: number;
  notification_count: number;
  total_sources: number;
  completed_sources: number;
  total_keywords: number;
  completed_keywords: number;
  total_collect_tasks: number;
  completed_collect_tasks: number;
  current_source_name: string;
  current_keyword: string;
  error_message: string;
}

function optionalText(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function mapScanRun(row: ScanRunRow): ScanRunRecord {
  return {
    id: row.id,
    status: row.status,
    phase: row.phase,
    startedAt: row.started_at,
    finishedAt: row.finished_at ?? undefined,
    candidateCount: row.candidate_count,
    eventCount: row.event_count,
    notificationCount: row.notification_count,
    totalSources: row.total_sources,
    completedSources: row.completed_sources,
    totalKeywords: row.total_keywords,
    completedKeywords: row.completed_keywords,
    totalCollectTasks: row.total_collect_tasks,
    completedCollectTasks: row.completed_collect_tasks,
    currentSourceName: optionalText(row.current_source_name),
    currentKeyword: optionalText(row.current_keyword),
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
          phase,
          started_at,
          finished_at,
          candidate_count,
          event_count,
          notification_count,
          total_sources,
          completed_sources,
          total_keywords,
          completed_keywords,
          total_collect_tasks,
          completed_collect_tasks,
          current_source_name,
          current_keyword,
          error_message
        ) VALUES (
          @id,
          @status,
          @phase,
          @startedAt,
          @finishedAt,
          @candidateCount,
          @eventCount,
          @notificationCount,
          @totalSources,
          @completedSources,
          @totalKeywords,
          @completedKeywords,
          @totalCollectTasks,
          @completedCollectTasks,
          @currentSourceName,
          @currentKeyword,
          @errorMessage
        )`,
      ).run({
        id,
        status: 'running',
        phase: 'queued',
        startedAt,
        finishedAt: null,
        candidateCount: 0,
        eventCount: 0,
        notificationCount: 0,
        totalSources: 0,
        completedSources: 0,
        totalKeywords: 0,
        completedKeywords: 0,
        totalCollectTasks: 0,
        completedCollectTasks: 0,
        currentSourceName: '',
        currentKeyword: '',
        errorMessage: '',
      });

      return getById(id);
    },

    updateProgress(id: string, progress: ScanRunProgressUpdate): ScanRunRecord {
      const existing = getById(id);

      db.prepare(
        `UPDATE scan_runs
        SET phase = @phase,
            total_sources = @totalSources,
            completed_sources = @completedSources,
            total_keywords = @totalKeywords,
            completed_keywords = @completedKeywords,
            total_collect_tasks = @totalCollectTasks,
            completed_collect_tasks = @completedCollectTasks,
            current_source_name = @currentSourceName,
            current_keyword = @currentKeyword
        WHERE id = @id`,
      ).run({
        id,
        phase: progress.phase ?? existing.phase,
        totalSources: progress.totalSources ?? existing.totalSources,
        completedSources: progress.completedSources ?? existing.completedSources,
        totalKeywords: progress.totalKeywords ?? existing.totalKeywords,
        completedKeywords: progress.completedKeywords ?? existing.completedKeywords,
        totalCollectTasks: progress.totalCollectTasks ?? existing.totalCollectTasks,
        completedCollectTasks:
          progress.completedCollectTasks ?? existing.completedCollectTasks,
        currentSourceName:
          progress.currentSourceName ?? existing.currentSourceName ?? '',
        currentKeyword: progress.currentKeyword ?? existing.currentKeyword ?? '',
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
            phase = @phase,
            finished_at = @finishedAt,
            candidate_count = @candidateCount,
            event_count = @eventCount,
            notification_count = @notificationCount,
            current_source_name = @currentSourceName,
            current_keyword = @currentKeyword,
            error_message = @errorMessage
        WHERE id = @id`,
      ).run({
        id,
        status: 'success',
        phase: 'finished',
        finishedAt: nowIso(),
        candidateCount: counts.candidateCount,
        eventCount: counts.eventCount,
        notificationCount: counts.notificationCount,
        currentSourceName: '',
        currentKeyword: '',
        errorMessage: '',
      });

      return getById(id);
    },

    fail(id: string, errorMessage: string): ScanRunRecord {
      db.prepare(
        `UPDATE scan_runs
        SET status = @status,
            phase = @phase,
            finished_at = @finishedAt,
            current_source_name = @currentSourceName,
            current_keyword = @currentKeyword,
            error_message = @errorMessage
        WHERE id = @id`,
      ).run({
        id,
        status: 'failed',
        phase: 'failed',
        finishedAt: nowIso(),
        currentSourceName: '',
        currentKeyword: '',
        errorMessage,
      });

      return getById(id);
    },

    failRunning(errorMessage: string): number {
      const result = db.prepare(
        `UPDATE scan_runs
        SET status = @status,
            phase = @phase,
            finished_at = @finishedAt,
            current_source_name = @currentSourceName,
            current_keyword = @currentKeyword,
            error_message = @errorMessage
        WHERE status = @runningStatus`,
      ).run({
        status: 'failed',
        phase: 'failed',
        runningStatus: 'running',
        finishedAt: nowIso(),
        currentSourceName: '',
        currentKeyword: '',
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
