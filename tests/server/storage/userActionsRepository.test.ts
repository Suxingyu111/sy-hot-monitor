import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createUserActionsRepository } from '../../../src/server/storage/userActionsRepository';

describe('user actions repository', () => {
  it('sets and clears read saved ignored states for a target', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const actions = createUserActionsRepository(db);

      actions.setAction({
        targetType: 'raw_item',
        targetId: 'raw_1',
        action: 'read',
        enabled: true,
      });
      actions.setAction({
        targetType: 'raw_item',
        targetId: 'raw_1',
        action: 'saved',
        enabled: true,
      });
      actions.setAction({
        targetType: 'raw_item',
        targetId: 'raw_1',
        action: 'read',
        enabled: false,
      });

      expect(actions.statesForTargets('raw_item', ['raw_1', 'raw_2'])).toEqual(new Map([
        ['raw_1', { read: false, saved: true, ignored: false }],
        ['raw_2', { read: false, saved: false, ignored: false }],
      ]));
    } finally {
      db.close();
    }
  });
});
