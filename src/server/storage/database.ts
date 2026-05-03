import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type AppDatabase = Database.Database;

const dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(dirname, 'schema.sql');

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
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function createId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}
