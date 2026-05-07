import Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalizeUrl } from '../analysis/dedupe.js';
import {
  evaluateCandidateFreshness,
  minSourceScanIntervalMinutes,
} from '../collector/freshness.js';

export type AppDatabase = Database.Database;

const dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(dirname, 'schema.sql');

interface TableColumnInfo {
  name: string;
  notnull: number;
}

interface RawItemMigrationRow {
  id: string;
  platform: string | null;
  external_id: string | null;
  url: string;
  title: string;
  content: string;
  published_at: string | null;
  collected_at: string;
  dedupe_key?: string | null;
  content_fingerprint?: string | null;
  published_at_precision?: string | null;
  freshness_status?: string | null;
}

interface HackerNewsUrlMigrationRow {
  id: string;
  url: string;
  raw_json: string;
}

export function createDatabase(databasePath: string): AppDatabase {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }

  const db = new Database(databasePath);
  db.pragma('foreign_keys = ON');
  return db;
}

export function migrateDatabase(db: AppDatabase): void {
  const schema = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schema);
  migrateKeywordsTopicIdNullable(db);
  migrateSourceAndRawItemMetadata(db);
  migrateScanRunProgress(db);
  migrateEnrichmentAndActions(db);
  removeRetiredSourcePlatformData(db);
}

function hasColumn(db: AppDatabase, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as TableColumnInfo[];
  return columns.some((item) => item.name === column);
}

function addColumnIfMissing(db: AppDatabase, table: string, definition: string): void {
  const [column] = definition.trim().split(/\s+/);
  if (!column || hasColumn(db, table, column)) {
    return;
  }

  db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
}

function migrateKeywordsTopicIdNullable(db: AppDatabase): void {
  const columns = db.prepare('PRAGMA table_info(keywords)').all() as TableColumnInfo[];
  const topicIdColumn = columns.find((column) => column.name === 'topic_id');

  if (!topicIdColumn?.notnull) {
    return;
  }

  db.pragma('foreign_keys = OFF');
  try {
    db.exec(`
      CREATE TABLE keywords_new (
        id TEXT PRIMARY KEY,
        topic_id TEXT,
        value TEXT NOT NULL,
        match_mode TEXT NOT NULL DEFAULT 'semantic',
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
      );

      INSERT INTO keywords_new (
        id,
        topic_id,
        value,
        match_mode,
        enabled,
        created_at,
        updated_at
      )
      SELECT
        id,
        topic_id,
        value,
        match_mode,
        enabled,
        created_at,
        updated_at
      FROM keywords;

      DROP TABLE keywords;
      ALTER TABLE keywords_new RENAME TO keywords;
    `);
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

function migrateSourceAndRawItemMetadata(db: AppDatabase): void {
  addColumnIfMissing(db, 'sources', "platform TEXT NOT NULL DEFAULT 'rss'");
  addColumnIfMissing(db, 'sources', 'scan_interval_minutes INTEGER NOT NULL DEFAULT 60');
  addColumnIfMissing(db, 'sources', "config_json TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(db, 'sources', "cursor_json TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(db, 'sources', 'last_scanned_at TEXT');
  addColumnIfMissing(db, 'sources', 'last_success_at TEXT');
  addColumnIfMissing(db, 'sources', 'error_count INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'sources', "last_error_message TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, 'raw_items', "source_type TEXT NOT NULL DEFAULT 'search'");
  addColumnIfMissing(db, 'raw_items', "platform TEXT NOT NULL DEFAULT 'search_rss'");
  addColumnIfMissing(db, 'raw_items', "authority_level TEXT NOT NULL DEFAULT 'community'");
  addColumnIfMissing(db, 'raw_items', 'external_id TEXT');
  addColumnIfMissing(db, 'raw_items', "engagement_json TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(db, 'raw_items', 'dedupe_key TEXT');
  addColumnIfMissing(db, 'raw_items', 'content_fingerprint TEXT');
  addColumnIfMissing(db, 'raw_items', "published_at_precision TEXT NOT NULL DEFAULT 'unknown'");
  addColumnIfMissing(db, 'raw_items', "freshness_status TEXT NOT NULL DEFAULT 'unknown'");
  backfillRawItemDedupeMetadata(db);
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS raw_items_dedupe_key_unique
    ON raw_items(dedupe_key)`,
  );
  backfillHackerNewsOutboundUrls(db);
  db.prepare(
    `UPDATE sources
    SET scan_interval_minutes = @minimum
    WHERE scan_interval_minutes < @minimum`,
  ).run({ minimum: minSourceScanIntervalMinutes });
}

function migrateScanRunProgress(db: AppDatabase): void {
  addColumnIfMissing(db, 'scan_runs', "phase TEXT NOT NULL DEFAULT 'queued'");
  addColumnIfMissing(db, 'scan_runs', 'total_sources INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'scan_runs', 'completed_sources INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'scan_runs', 'total_keywords INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'scan_runs', 'completed_keywords INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'scan_runs', 'total_collect_tasks INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'scan_runs', 'completed_collect_tasks INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'scan_runs', "current_source_name TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, 'scan_runs', "current_keyword TEXT NOT NULL DEFAULT ''");
}

function migrateEnrichmentAndActions(db: AppDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS raw_item_enrichments (
      id TEXT PRIMARY KEY,
      raw_item_id TEXT NOT NULL UNIQUE,
      canonical_url TEXT,
      resolved_url TEXT,
      extracted_title TEXT,
      excerpt TEXT,
      full_text TEXT,
      author TEXT,
      site_name TEXT,
      language TEXT,
      image_url TEXT,
      published_at TEXT,
      published_at_source TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL,
      error_message TEXT NOT NULL DEFAULT '',
      fetched_at TEXT,
      content_fingerprint TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (raw_item_id) REFERENCES raw_items(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS raw_item_enrichments_canonical_url_idx
    ON raw_item_enrichments(canonical_url);

    CREATE TABLE IF NOT EXISTS item_user_actions (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      action TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(target_type, target_id, action)
    );

    CREATE INDEX IF NOT EXISTS item_user_actions_target_idx
    ON item_user_actions(target_type, target_id);
  `);
}

function removeRetiredSourcePlatformData(db: AppDatabase): void {
  db.exec(`
    DELETE FROM candidate_groups
    WHERE source_platforms LIKE '%"tavily"%'
       OR source_platforms LIKE '%"github"%';

    DELETE FROM raw_items
    WHERE platform IN ('tavily', 'github');

    DELETE FROM sources
    WHERE platform IN ('tavily', 'github');
  `);
}

function rawItemDedupeKey(row: RawItemMigrationRow): string {
  try {
    return canonicalizeUrl(row.url);
  } catch {
    if (row.external_id?.trim()) {
      return `${row.platform ?? 'unknown'}:${row.external_id.trim()}`;
    }

    return row.url.trim().toLowerCase() || row.id;
  }
}

function contentFingerprint(title: string, content: string): string {
  return createHash('sha256')
    .update(`${title.trim().toLowerCase()}\n${content.trim().toLowerCase()}`)
    .digest('hex');
}

function parseJsonRecord(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function isHackerNewsDiscussionUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'news.ycombinator.com' && parsed.pathname === '/item';
  } catch {
    return false;
  }
}

function rawJsonOutboundUrl(rawJson: Record<string, unknown>): string | undefined {
  const value = rawJson.url;
  if (typeof value !== 'string' || !value.trim()) {
    return undefined;
  }

  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    if (parsed.hostname === 'news.ycombinator.com') {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function backfillHackerNewsOutboundUrls(db: AppDatabase): void {
  const rows = db.prepare(
    `SELECT id, url, raw_json
    FROM raw_items
    WHERE platform = 'hacker_news'`,
  ).all() as HackerNewsUrlMigrationRow[];

  const hasDedupeConflict = db.prepare(
    `SELECT id
    FROM raw_items
    WHERE dedupe_key = @dedupeKey
      AND id <> @id
    LIMIT 1`,
  );
  const update = db.prepare(
    `UPDATE raw_items
    SET
      url = @url,
      dedupe_key = @dedupeKey,
      raw_json = @rawJson
    WHERE id = @id`,
  );

  for (const row of rows) {
    if (!isHackerNewsDiscussionUrl(row.url)) {
      continue;
    }

    const rawJson = parseJsonRecord(row.raw_json);
    const outboundUrl = rawJsonOutboundUrl(rawJson);
    if (!outboundUrl) {
      continue;
    }

    let dedupeKey = rawItemDedupeKey({
      id: row.id,
      platform: 'hacker_news',
      external_id: null,
      url: outboundUrl,
      title: '',
      content: '',
      published_at: null,
      collected_at: nowIso(),
    });
    if (hasDedupeConflict.get({ dedupeKey, id: row.id })) {
      dedupeKey = `${dedupeKey}#${row.id}`;
    }

    update.run({
      id: row.id,
      url: outboundUrl,
      dedupeKey,
      rawJson: JSON.stringify({
        ...rawJson,
        discussionUrl: typeof rawJson.discussionUrl === 'string'
          ? rawJson.discussionUrl
          : row.url,
      }),
    });
  }
}

function backfillRawItemDedupeMetadata(db: AppDatabase): void {
  const rows = db
    .prepare(
      `SELECT
        id,
        platform,
        external_id,
        url,
        title,
        content,
        published_at,
        collected_at,
        dedupe_key,
        content_fingerprint,
        published_at_precision,
        freshness_status
      FROM raw_items`,
    )
    .all() as RawItemMigrationRow[];
  const seenKeys = new Set<string>();
  const update = db.prepare(
    `UPDATE raw_items
    SET
      dedupe_key = @dedupeKey,
      content_fingerprint = @contentFingerprint,
      published_at_precision = @publishedAtPrecision,
      freshness_status = @freshnessStatus
    WHERE id = @id`,
  );

  for (const row of rows) {
    let dedupeKey = row.dedupe_key?.trim() || rawItemDedupeKey(row);
    if (seenKeys.has(dedupeKey)) {
      dedupeKey = `${dedupeKey}#${row.id}`;
    }
    seenKeys.add(dedupeKey);

    const freshness = evaluateCandidateFreshness(
      row.published_at ?? undefined,
      new Date(row.collected_at),
    );

    update.run({
      id: row.id,
      dedupeKey,
      contentFingerprint:
        row.content_fingerprint?.trim() || contentFingerprint(row.title, row.content),
      publishedAtPrecision:
        row.published_at_precision?.trim() && row.published_at_precision !== 'unknown'
          ? row.published_at_precision
          : freshness.precision,
      freshnessStatus:
        row.freshness_status?.trim() && row.freshness_status !== 'unknown'
          ? row.freshness_status
          : freshness.status,
    });
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function createId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}
