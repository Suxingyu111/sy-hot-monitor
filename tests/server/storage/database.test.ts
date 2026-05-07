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
      'item_user_actions',
      'keywords',
      'notifications',
      'raw_item_enrichments',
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

  it('migrates enrichment and item action tables for existing databases', () => {
    const db = createDatabase(':memory:');
    try {
      migrateDatabase(db);

      const enrichmentColumns = db
        .prepare('PRAGMA table_info(raw_item_enrichments)')
        .all() as Array<{ name: string }>;
      const actionColumns = db
        .prepare('PRAGMA table_info(item_user_actions)')
        .all() as Array<{ name: string }>;

      expect(enrichmentColumns.map((column) => column.name)).toEqual([
        'id',
        'raw_item_id',
        'canonical_url',
        'resolved_url',
        'extracted_title',
        'excerpt',
        'full_text',
        'author',
        'site_name',
        'language',
        'image_url',
        'published_at',
        'published_at_source',
        'metadata_json',
        'status',
        'error_message',
        'fetched_at',
        'content_fingerprint',
        'created_at',
        'updated_at',
      ]);
      expect(actionColumns.map((column) => column.name)).toEqual([
        'id',
        'target_type',
        'target_id',
        'action',
        'created_at',
        'updated_at',
      ]);
    } finally {
      db.close();
    }
  });

  it('backfills existing Hacker News rows to use outbound article URLs', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    db.prepare(
      `INSERT INTO raw_items (
        id,
        source_type,
        platform,
        authority_level,
        dedupe_key,
        content_fingerprint,
        url,
        title,
        content,
        collected_at,
        score,
        raw_json
      ) VALUES (
        @id,
        'social',
        'hacker_news',
        'community',
        @dedupeKey,
        @contentFingerprint,
        @url,
        @title,
        '',
        '2026-05-06T00:00:00.000Z',
        0.5,
        @rawJson
      )`,
    ).run({
      id: 'raw_hn',
      dedupeKey: 'https://news.ycombinator.com/item?id=123',
      contentFingerprint: 'fp_hn',
      url: 'https://news.ycombinator.com/item?id=123',
      title: 'HN article',
      rawJson: JSON.stringify({
        id: 123,
        type: 'story',
        url: 'https://example.com/story?utm_source=hn',
      }),
    });

    migrateDatabase(db);

    const row = db.prepare(
      'SELECT url, dedupe_key, raw_json FROM raw_items WHERE id = @id',
    ).get({ id: 'raw_hn' }) as {
      url: string;
      dedupe_key: string;
      raw_json: string;
    };

    expect(row.url).toBe('https://example.com/story?utm_source=hn');
    expect(row.dedupe_key).toBe('https://example.com/story');
    expect(JSON.parse(row.raw_json)).toMatchObject({
      url: 'https://example.com/story?utm_source=hn',
      discussionUrl: 'https://news.ycombinator.com/item?id=123',
    });

    db.close();
  });

  it('removes retired Tavily and GitHub source data during migration', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    db.exec(`
      INSERT INTO sources (
        id,
        name,
        type,
        platform,
        url,
        authority_level,
        scan_interval_minutes,
        config_json,
        cursor_json,
        enabled,
        created_at,
        updated_at
      ) VALUES
        ('source_tavily', 'Retired Tavily', 'search', 'tavily', 'https://example.com/tavily', 'trusted', 60, '{}', '{}', 1, '2026-05-04T00:00:00.000Z', '2026-05-04T00:00:00.000Z'),
        ('source_github', 'Retired GitHub', 'repository', 'github', 'https://example.com/github', 'community', 60, '{}', '{}', 1, '2026-05-04T00:00:00.000Z', '2026-05-04T00:00:00.000Z'),
        ('source_rss', 'Active RSS', 'official', 'rss', 'https://example.com/rss.xml', 'official', 60, '{}', '{}', 1, '2026-05-04T00:00:00.000Z', '2026-05-04T00:00:00.000Z');

      INSERT INTO raw_items (
        id,
        source_id,
        source_type,
        platform,
        authority_level,
        dedupe_key,
        content_fingerprint,
        url,
        title,
        content,
        collected_at,
        score,
        raw_json
      ) VALUES
        ('raw_tavily', 'source_tavily', 'search', 'tavily', 'trusted', 'https://example.com/tavily', 'fp_tavily', 'https://example.com/tavily', 'Tavily old item', '', '2026-05-04T00:00:00.000Z', 0.5, '{}'),
        ('raw_github', 'source_github', 'repository', 'github', 'community', 'https://example.com/github', 'fp_github', 'https://example.com/github', 'GitHub old item', '', '2026-05-04T00:00:00.000Z', 0.5, '{}'),
        ('raw_rss', 'source_rss', 'official', 'rss', 'official', 'https://example.com/rss', 'fp_rss', 'https://example.com/rss', 'RSS item', '', '2026-05-04T00:00:00.000Z', 0.8, '{}');

      INSERT INTO candidate_groups (
        group_key,
        title,
        source_platforms,
        source_types,
        authority_levels,
        keyword_values,
        raw_item_ids,
        created_at,
        updated_at,
        first_seen_at,
        last_seen_at
      ) VALUES
        ('group_retired', 'Retired group', '["tavily","x"]', '["search"]', '["trusted"]', '[]', '["raw_tavily"]', '2026-05-04T00:00:00.000Z', '2026-05-04T00:00:00.000Z', '2026-05-04T00:00:00.000Z', '2026-05-04T00:00:00.000Z'),
        ('group_active', 'Active group', '["rss"]', '["official"]', '["official"]', '[]', '["raw_rss"]', '2026-05-04T00:00:00.000Z', '2026-05-04T00:00:00.000Z', '2026-05-04T00:00:00.000Z', '2026-05-04T00:00:00.000Z');
    `);

    migrateDatabase(db);

    expect(db.prepare('SELECT id FROM sources ORDER BY id').all()).toEqual([
      { id: 'source_rss' },
    ]);
    expect(db.prepare('SELECT id FROM raw_items ORDER BY id').all()).toEqual([
      { id: 'raw_rss' },
    ]);
    expect(db.prepare('SELECT group_key FROM candidate_groups ORDER BY group_key').all()).toEqual([
      { group_key: 'group_active' },
    ]);

    db.close();
  });
});
