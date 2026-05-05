import type { SourceConfig, SourcePlatform } from '../../shared/types.js';
import { minSourceScanIntervalMinutes } from '../collector/freshness.js';
import { createId, nowIso, type AppDatabase } from './database.js';

export interface CreateSourceInput {
  name: string;
  type: SourceConfig['type'];
  platform?: SourcePlatform;
  url: string;
  authorityLevel: SourceConfig['authorityLevel'];
  scanIntervalMinutes?: number;
  configJson?: Record<string, unknown>;
  cursorJson?: Record<string, unknown>;
  enabled: boolean;
}

export interface UpdateSourceInput {
  name?: string;
  type?: SourceConfig['type'];
  platform?: SourcePlatform;
  url?: string;
  authorityLevel?: SourceConfig['authorityLevel'];
  scanIntervalMinutes?: number;
  configJson?: Record<string, unknown>;
  cursorJson?: Record<string, unknown>;
  enabled?: boolean;
}

export type SourceHealthFilter = 'error' | 'healthy' | 'never_success';
export type SourceListSort =
  | 'created'
  | 'name'
  | 'platform'
  | 'scanInterval'
  | 'lastSuccess'
  | 'errorCount'
  | 'enabled';

export interface SourceListOptions {
  query?: string;
  platform?: SourcePlatform[];
  type?: SourceConfig['type'][];
  authorityLevel?: SourceConfig['authorityLevel'][];
  enabled?: boolean;
  health?: SourceHealthFilter;
  sort?: SourceListSort;
  direction?: 'asc' | 'desc';
}

interface SourceRow {
  id: string;
  name: string;
  type: SourceConfig['type'];
  platform: SourcePlatform;
  url: string;
  authority_level: SourceConfig['authorityLevel'];
  scan_interval_minutes: number;
  config_json: string;
  cursor_json: string;
  last_scanned_at: string | null;
  last_success_at: string | null;
  error_count: number;
  last_error_message: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

interface SourceRepositoryOptions {
  forceSourceId?: string;
  forceAllSources?: boolean;
}

function toBoolean(value: number): boolean {
  return value === 1;
}

function fromBoolean(value: boolean): number {
  return value ? 1 : 0;
}

function parseJsonObject(value: string | null): Record<string, unknown> {
  if (!value) return {};

  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function minutesElapsed(lastScannedAt: string | undefined, now: string): number {
  if (!lastScannedAt) return Number.POSITIVE_INFINITY;
  return (Date.parse(now) - Date.parse(lastScannedAt)) / 60_000;
}

function normalizeScanIntervalMinutes(value: number | undefined): number {
  const normalized = Number.isFinite(value) && value && value > 0 ? value : 60;
  return Math.max(minSourceScanIntervalMinutes, normalized);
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

function sourceSortExpression(sort: SourceListSort | undefined): string {
  if (sort === 'name') return 'name';
  if (sort === 'platform') return 'platform';
  if (sort === 'scanInterval') return 'scan_interval_minutes';
  if (sort === 'lastSuccess') return "COALESCE(last_success_at, '')";
  if (sort === 'errorCount') return 'error_count';
  if (sort === 'enabled') return 'enabled';
  return 'created_at';
}

function mapSource(row: SourceRow): SourceConfig {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    platform: row.platform,
    url: row.url,
    authorityLevel: row.authority_level,
    scanIntervalMinutes: row.scan_interval_minutes,
    configJson: parseJsonObject(row.config_json),
    cursorJson: parseJsonObject(row.cursor_json),
    lastScannedAt: row.last_scanned_at ?? undefined,
    lastSuccessAt: row.last_success_at ?? undefined,
    errorCount: row.error_count,
    lastErrorMessage: row.last_error_message,
    enabled: toBoolean(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createSourcesRepository(db: AppDatabase) {
  const createdSources = new Map<string, SourceConfig>();

  function findById(id: string): SourceConfig | undefined {
    const row = db
      .prepare('SELECT * FROM sources WHERE id = @id')
      .get({ id }) as SourceRow | undefined;

    return row ? mapSource(row) : undefined;
  }

  function updateCreatedSourceCache(source: SourceConfig): SourceConfig {
    const cached = createdSources.get(source.id);
    if (!cached) {
      return source;
    }

    Object.assign(cached, source);
    return cached;
  }

  return {
    create(input: CreateSourceInput): SourceConfig {
      const id = createId('source');
      const timestamp = nowIso();
      const source: SourceConfig = {
        id,
        name: input.name,
        type: input.type,
        platform: input.platform ?? 'tavily',
        url: input.url,
        authorityLevel: input.authorityLevel,
        scanIntervalMinutes: normalizeScanIntervalMinutes(input.scanIntervalMinutes),
        configJson: input.configJson ?? {},
        cursorJson: input.cursorJson ?? {},
        lastScannedAt: undefined,
        lastSuccessAt: undefined,
        errorCount: 0,
        lastErrorMessage: '',
        enabled: input.enabled,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      db.prepare(
        `INSERT INTO sources (
          id,
          name,
          type,
          platform,
          url,
          authority_level,
          scan_interval_minutes,
          config_json,
          cursor_json,
          last_scanned_at,
          last_success_at,
          error_count,
          last_error_message,
          enabled,
          created_at,
          updated_at
        ) VALUES (
          @id,
          @name,
          @type,
          @platform,
          @url,
          @authorityLevel,
          @scanIntervalMinutes,
          @configJson,
          @cursorJson,
          @lastScannedAt,
          @lastSuccessAt,
          @errorCount,
          @lastErrorMessage,
          @enabled,
          @createdAt,
          @updatedAt
        )`,
      ).run({
        id: source.id,
        name: source.name,
        type: source.type,
        platform: source.platform,
        url: source.url,
        authorityLevel: source.authorityLevel,
        scanIntervalMinutes: source.scanIntervalMinutes,
        configJson: JSON.stringify(source.configJson),
        cursorJson: JSON.stringify(source.cursorJson),
        lastScannedAt: source.lastScannedAt ?? null,
        lastSuccessAt: source.lastSuccessAt ?? null,
        errorCount: source.errorCount,
        lastErrorMessage: source.lastErrorMessage,
        enabled: fromBoolean(source.enabled),
        createdAt: source.createdAt,
        updatedAt: source.updatedAt,
      });

      createdSources.set(source.id, source);
      return source;
    },

    list(options: SourceListOptions = {}): SourceConfig[] {
      const where: string[] = [];
      const params: Record<string, unknown> = {};

      if (options.query?.trim()) {
        params.query = `%${escapeLikeTerm(options.query.trim())}%`;
        where.push(
          `(name LIKE @query ESCAPE '\\'
            OR platform LIKE @query ESCAPE '\\'
            OR type LIKE @query ESCAPE '\\'
            OR url LIKE @query ESCAPE '\\'
            OR last_error_message LIKE @query ESCAPE '\\')`,
        );
      }

      addInFilter(where, params, 'platform', options.platform, 'platform');
      addInFilter(where, params, 'type', options.type, 'type');
      addInFilter(
        where,
        params,
        'authority_level',
        options.authorityLevel,
        'authorityLevel',
      );

      if (options.enabled !== undefined) {
        params.enabled = fromBoolean(options.enabled);
        where.push('enabled = @enabled');
      }

      if (options.health === 'error') {
        where.push('error_count > 0');
      } else if (options.health === 'healthy') {
        where.push('enabled = 1 AND error_count = 0 AND last_success_at IS NOT NULL');
      } else if (options.health === 'never_success') {
        where.push('last_success_at IS NULL');
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const direction = options.direction
        ? options.direction === 'asc' ? 'ASC' : 'DESC'
        : 'ASC';
      const rows = db
        .prepare(
          `SELECT * FROM sources
          ${whereSql}
          ORDER BY ${sourceSortExpression(options.sort)} ${direction}, rowid ASC`,
        )
        .all(params) as SourceRow[];

      return rows.map(mapSource);
    },

    listEnabled(): SourceConfig[] {
      const rows = db
        .prepare(
          'SELECT * FROM sources WHERE enabled = @enabled ORDER BY created_at ASC, rowid ASC',
        )
        .all({ enabled: 1 }) as SourceRow[];

      return rows.map(mapSource);
    },

    listDue(now: string, options: SourceRepositoryOptions = {}): SourceConfig[] {
      const rows = db
        .prepare(
          `SELECT * FROM sources
          WHERE enabled = @enabled
          ORDER BY created_at ASC, rowid ASC`,
        )
        .all({ enabled: 1 }) as SourceRow[];

      const sources = rows.map(mapSource);
      const dueSources = options.forceAllSources
        ? sources
        : options.forceSourceId
          ? sources.filter((source) => source.id === options.forceSourceId)
          : sources.filter(
              (source) =>
                minutesElapsed(source.lastScannedAt, now) >= source.scanIntervalMinutes,
          );

      return dueSources.map(updateCreatedSourceCache);
    },

    update(id: string, input: UpdateSourceInput): SourceConfig | undefined {
      const existing = findById(id);

      if (!existing) {
        return undefined;
      }

      const updated: SourceConfig = {
        ...existing,
        name: input.name ?? existing.name,
        type: input.type ?? existing.type,
        platform: input.platform ?? existing.platform,
        url: input.url ?? existing.url,
        authorityLevel: input.authorityLevel ?? existing.authorityLevel,
        scanIntervalMinutes:
          input.scanIntervalMinutes === undefined
            ? existing.scanIntervalMinutes
            : normalizeScanIntervalMinutes(input.scanIntervalMinutes),
        configJson: input.configJson ?? existing.configJson,
        cursorJson: input.cursorJson ?? existing.cursorJson,
        enabled: input.enabled ?? existing.enabled,
        updatedAt: nowIso(),
      };

      db.prepare(
        `UPDATE sources
        SET name = @name,
            type = @type,
            platform = @platform,
            url = @url,
            authority_level = @authorityLevel,
            scan_interval_minutes = @scanIntervalMinutes,
            config_json = @configJson,
            cursor_json = @cursorJson,
            enabled = @enabled,
            updated_at = @updatedAt
        WHERE id = @id`,
      ).run({
        id: updated.id,
        name: updated.name,
        type: updated.type,
        platform: updated.platform,
        url: updated.url,
        authorityLevel: updated.authorityLevel,
        scanIntervalMinutes: updated.scanIntervalMinutes,
        configJson: JSON.stringify(updated.configJson),
        cursorJson: JSON.stringify(updated.cursorJson),
        enabled: fromBoolean(updated.enabled),
        updatedAt: updated.updatedAt,
      });

      return updated;
    },

    markSuccess(
      id: string,
      input: { scannedAt: string; cursorJson?: Record<string, unknown> },
    ): SourceConfig | undefined {
      const existing = findById(id);

      if (!existing) {
        return undefined;
      }

      const updated: SourceConfig = {
        ...existing,
        cursorJson: input.cursorJson ?? existing.cursorJson,
        lastScannedAt: input.scannedAt,
        lastSuccessAt: input.scannedAt,
        errorCount: 0,
        lastErrorMessage: '',
        updatedAt: input.scannedAt,
      };

      db.prepare(
        `UPDATE sources
        SET cursor_json = @cursorJson,
            last_scanned_at = @lastScannedAt,
            last_success_at = @lastSuccessAt,
            error_count = @errorCount,
            last_error_message = @lastErrorMessage,
            updated_at = @updatedAt
        WHERE id = @id`,
      ).run({
        id: updated.id,
        cursorJson: JSON.stringify(updated.cursorJson),
        lastScannedAt: updated.lastScannedAt,
        lastSuccessAt: updated.lastSuccessAt,
        errorCount: updated.errorCount,
        lastErrorMessage: updated.lastErrorMessage,
        updatedAt: updated.updatedAt,
      });

      return updateCreatedSourceCache(updated);
    },

    markFailure(
      id: string,
      input: { scannedAt: string; errorMessage: string },
    ): SourceConfig | undefined {
      const existing = findById(id);

      if (!existing) {
        return undefined;
      }

      const updated: SourceConfig = {
        ...existing,
        lastScannedAt: input.scannedAt,
        errorCount: existing.errorCount + 1,
        lastErrorMessage: input.errorMessage,
        updatedAt: input.scannedAt,
      };

      db.prepare(
        `UPDATE sources
        SET last_scanned_at = @lastScannedAt,
            error_count = @errorCount,
            last_error_message = @lastErrorMessage,
            updated_at = @updatedAt
        WHERE id = @id`,
      ).run({
        id: updated.id,
        lastScannedAt: updated.lastScannedAt,
        errorCount: updated.errorCount,
        lastErrorMessage: updated.lastErrorMessage,
        updatedAt: updated.updatedAt,
      });

      return updateCreatedSourceCache(updated);
    },
  };
}
