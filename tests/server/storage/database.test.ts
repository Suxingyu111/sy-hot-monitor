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
      'event_evidence',
      'events',
      'keywords',
      'notifications',
      'raw_items',
      'reports',
      'scan_runs',
      'sources',
      'topics',
    ]);

    db.close();
  });
});
