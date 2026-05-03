import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type AppDatabase = Database.Database;

const dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(dirname, 'schema.sql');

interface TableColumnInfo {
  name: string;
  notnull: number;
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

export function nowIso(): string {
  return new Date().toISOString();
}

export function createId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}
