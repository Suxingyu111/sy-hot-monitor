import type { SourceConfig } from '../../shared/types.js';
import { createId, nowIso, type AppDatabase } from './database.js';

export interface CreateSourceInput {
  name: string;
  type: SourceConfig['type'];
  url: string;
  authorityLevel: SourceConfig['authorityLevel'];
  enabled: boolean;
}

export interface UpdateSourceInput {
  name?: string;
  type?: SourceConfig['type'];
  url?: string;
  authorityLevel?: SourceConfig['authorityLevel'];
  enabled?: boolean;
}

interface SourceRow {
  id: string;
  name: string;
  type: SourceConfig['type'];
  url: string;
  authority_level: SourceConfig['authorityLevel'];
  enabled: number;
  created_at: string;
  updated_at: string;
}

function toBoolean(value: number): boolean {
  return value === 1;
}

function fromBoolean(value: boolean): number {
  return value ? 1 : 0;
}

function mapSource(row: SourceRow): SourceConfig {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    url: row.url,
    authorityLevel: row.authority_level,
    enabled: toBoolean(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createSourcesRepository(db: AppDatabase) {
  function findById(id: string): SourceConfig | undefined {
    const row = db
      .prepare('SELECT * FROM sources WHERE id = @id')
      .get({ id }) as SourceRow | undefined;

    return row ? mapSource(row) : undefined;
  }

  return {
    create(input: CreateSourceInput): SourceConfig {
      const id = createId('source');
      const timestamp = nowIso();
      const source: SourceConfig = {
        id,
        name: input.name,
        type: input.type,
        url: input.url,
        authorityLevel: input.authorityLevel,
        enabled: input.enabled,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      db.prepare(
        `INSERT INTO sources (
          id,
          name,
          type,
          url,
          authority_level,
          enabled,
          created_at,
          updated_at
        ) VALUES (
          @id,
          @name,
          @type,
          @url,
          @authorityLevel,
          @enabled,
          @createdAt,
          @updatedAt
        )`,
      ).run({
        id: source.id,
        name: source.name,
        type: source.type,
        url: source.url,
        authorityLevel: source.authorityLevel,
        enabled: fromBoolean(source.enabled),
        createdAt: source.createdAt,
        updatedAt: source.updatedAt,
      });

      return source;
    },

    list(): SourceConfig[] {
      const rows = db
        .prepare('SELECT * FROM sources ORDER BY created_at ASC, id ASC')
        .all() as SourceRow[];

      return rows.map(mapSource);
    },

    listEnabled(): SourceConfig[] {
      const rows = db
        .prepare(
          'SELECT * FROM sources WHERE enabled = @enabled ORDER BY created_at ASC, id ASC',
        )
        .all({ enabled: 1 }) as SourceRow[];

      return rows.map(mapSource);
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
        url: input.url ?? existing.url,
        authorityLevel: input.authorityLevel ?? existing.authorityLevel,
        enabled: input.enabled ?? existing.enabled,
        updatedAt: nowIso(),
      };

      db.prepare(
        `UPDATE sources
        SET name = @name,
            type = @type,
            url = @url,
            authority_level = @authorityLevel,
            enabled = @enabled,
            updated_at = @updatedAt
        WHERE id = @id`,
      ).run({
        id: updated.id,
        name: updated.name,
        type: updated.type,
        url: updated.url,
        authorityLevel: updated.authorityLevel,
        enabled: fromBoolean(updated.enabled),
        updatedAt: updated.updatedAt,
      });

      return updated;
    },
  };
}
