import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';

describe('database migration', () => {
  it('creates all MVP tables', () => {
    const db = createDatabase(':memory:');

    migrateDatabase(db);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => String((row as { name: string }).name));

    expect(tables).toEqual([
      'candidate_groups',
      'content_translations',
      'event_evidence',
      'events',
      'keywords',
      'notifications',
      'raw_items',
      'scan_runs',
      'sources',
      'topics',
    ]);

    db.close();
  });

  it('migrates older raw_items tables before creating dedupe indexes', () => {
    const db = createDatabase(':memory:');

    db.exec(`
      CREATE TABLE raw_items (
        id TEXT PRIMARY KEY,
        source_id TEXT,
        topic_id TEXT,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        published_at TEXT,
        collected_at TEXT NOT NULL,
        score REAL NOT NULL DEFAULT 0,
        raw_json TEXT NOT NULL DEFAULT '{}'
      );

      INSERT INTO raw_items (
        id,
        url,
        title,
        content,
        published_at,
        collected_at,
        raw_json
      ) VALUES (
        'raw_old',
        'https://example.com/old?utm_source=test',
        '旧数据',
        '旧内容',
        '2026-05-04T00:00:00.000Z',
        '2026-05-04T00:00:00.000Z',
        '{}'
      );
    `);

    expect(() => migrateDatabase(db)).not.toThrow();

    expect(
      db.prepare('SELECT dedupe_key, freshness_status FROM raw_items WHERE id = @id').get({
        id: 'raw_old',
      }),
    ).toMatchObject({
      dedupe_key: 'https://example.com/old',
      freshness_status: 'fresh',
    });

    db.close();
  });
});
