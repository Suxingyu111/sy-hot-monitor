import type { Topic } from '../../shared/types.js';
import { createId, nowIso, type AppDatabase } from './database.js';

export interface CreateTopicInput {
  name: string;
  description: string;
  scanIntervalMinutes: number;
  enabled: boolean;
}

export interface UpdateTopicInput {
  name?: string;
  description?: string;
  scanIntervalMinutes?: number;
  enabled?: boolean;
}

interface TopicRow {
  id: string;
  name: string;
  description: string;
  scan_interval_minutes: number;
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

function mapTopic(row: TopicRow): Topic {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    scanIntervalMinutes: row.scan_interval_minutes,
    enabled: toBoolean(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createTopicsRepository(db: AppDatabase) {
  function findById(id: string): Topic | undefined {
    const row = db
      .prepare('SELECT * FROM topics WHERE id = @id')
      .get({ id }) as TopicRow | undefined;

    return row ? mapTopic(row) : undefined;
  }

  return {
    create(input: CreateTopicInput): Topic {
      const id = createId('topic');
      const timestamp = nowIso();
      const topic: Topic = {
        id,
        name: input.name,
        description: input.description,
        scanIntervalMinutes: input.scanIntervalMinutes,
        enabled: input.enabled,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      db.prepare(
        `INSERT INTO topics (
          id,
          name,
          description,
          scan_interval_minutes,
          enabled,
          created_at,
          updated_at
        ) VALUES (
          @id,
          @name,
          @description,
          @scanIntervalMinutes,
          @enabled,
          @createdAt,
          @updatedAt
        )`,
      ).run({
        id: topic.id,
        name: topic.name,
        description: topic.description,
        scanIntervalMinutes: topic.scanIntervalMinutes,
        enabled: fromBoolean(topic.enabled),
        createdAt: topic.createdAt,
        updatedAt: topic.updatedAt,
      });

      return topic;
    },

    list(): Topic[] {
      const rows = db
        .prepare('SELECT * FROM topics ORDER BY created_at ASC, id ASC')
        .all() as TopicRow[];

      return rows.map(mapTopic);
    },

    listEnabled(): Topic[] {
      const rows = db
        .prepare(
          'SELECT * FROM topics WHERE enabled = @enabled ORDER BY created_at ASC, id ASC',
        )
        .all({ enabled: 1 }) as TopicRow[];

      return rows.map(mapTopic);
    },

    update(id: string, input: UpdateTopicInput): Topic | undefined {
      const existing = findById(id);

      if (!existing) {
        return undefined;
      }

      const updated: Topic = {
        ...existing,
        name: input.name ?? existing.name,
        description: input.description ?? existing.description,
        scanIntervalMinutes:
          input.scanIntervalMinutes ?? existing.scanIntervalMinutes,
        enabled: input.enabled ?? existing.enabled,
        updatedAt: nowIso(),
      };

      db.prepare(
        `UPDATE topics
        SET name = @name,
            description = @description,
            scan_interval_minutes = @scanIntervalMinutes,
            enabled = @enabled,
            updated_at = @updatedAt
        WHERE id = @id`,
      ).run({
        id: updated.id,
        name: updated.name,
        description: updated.description,
        scanIntervalMinutes: updated.scanIntervalMinutes,
        enabled: fromBoolean(updated.enabled),
        updatedAt: updated.updatedAt,
      });

      return updated;
    },
  };
}
