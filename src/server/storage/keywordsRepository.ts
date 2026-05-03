import type { Keyword } from '../../shared/types.js';
import { createId, nowIso, type AppDatabase } from './database.js';

export interface CreateKeywordInput {
  topicId: string;
  value: string;
  matchMode: Keyword['matchMode'];
  enabled: boolean;
}

interface KeywordRow {
  id: string;
  topic_id: string;
  value: string;
  match_mode: Keyword['matchMode'];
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

function mapKeyword(row: KeywordRow): Keyword {
  return {
    id: row.id,
    topicId: row.topic_id,
    value: row.value,
    matchMode: row.match_mode,
    enabled: toBoolean(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createKeywordsRepository(db: AppDatabase) {
  return {
    create(input: CreateKeywordInput): Keyword {
      const id = createId('keyword');
      const timestamp = nowIso();
      const keyword: Keyword = {
        id,
        topicId: input.topicId,
        value: input.value,
        matchMode: input.matchMode,
        enabled: input.enabled,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      db.prepare(
        `INSERT INTO keywords (
          id,
          topic_id,
          value,
          match_mode,
          enabled,
          created_at,
          updated_at
        ) VALUES (
          @id,
          @topicId,
          @value,
          @matchMode,
          @enabled,
          @createdAt,
          @updatedAt
        )`,
      ).run({
        id: keyword.id,
        topicId: keyword.topicId,
        value: keyword.value,
        matchMode: keyword.matchMode,
        enabled: fromBoolean(keyword.enabled),
        createdAt: keyword.createdAt,
        updatedAt: keyword.updatedAt,
      });

      return keyword;
    },

    listByTopic(topicId: string): Keyword[] {
      const rows = db
        .prepare(
          'SELECT * FROM keywords WHERE topic_id = @topicId ORDER BY created_at ASC, id ASC',
        )
        .all({ topicId }) as KeywordRow[];

      return rows.map(mapKeyword);
    },

    listEnabledByTopic(topicId: string): Keyword[] {
      const rows = db
        .prepare(
          `SELECT * FROM keywords
          WHERE topic_id = @topicId AND enabled = @enabled
          ORDER BY created_at ASC, id ASC`,
        )
        .all({ topicId, enabled: 1 }) as KeywordRow[];

      return rows.map(mapKeyword);
    },
  };
}
