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

  it('returns an empty state map for empty targets', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      expect(createUserActionsRepository(db).statesForTargets('raw_item', [])).toEqual(new Map());
    } finally {
      db.close();
    }
  });

  it('supports ignored raw item actions and event targets', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const actions = createUserActionsRepository(db);

      expect(actions.setAction({
        targetType: 'raw_item',
        targetId: 'raw_ignored',
        action: 'ignored',
        enabled: true,
      })).toEqual({ read: false, saved: false, ignored: true });
      expect(actions.setAction({
        targetType: 'event',
        targetId: 'event_1',
        action: 'saved',
        enabled: true,
      })).toEqual({ read: false, saved: true, ignored: false });

      expect(actions.statesForTargets('event', ['event_1', 'event_2'])).toEqual(new Map([
        ['event_1', { read: false, saved: true, ignored: false }],
        ['event_2', { read: false, saved: false, ignored: false }],
      ]));
    } finally {
      db.close();
    }
  });

  it('keeps repeated setAction calls idempotent for the same action', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const actions = createUserActionsRepository(db);
      actions.setAction({
        targetType: 'raw_item',
        targetId: 'raw_1',
        action: 'saved',
        enabled: true,
      });
      actions.setAction({
        targetType: 'raw_item',
        targetId: 'raw_1',
        action: 'saved',
        enabled: true,
      });

      expect(
        db
          .prepare(
            `SELECT COUNT(*) AS count
            FROM item_user_actions
            WHERE target_type = @targetType
              AND target_id = @targetId
              AND action = @action`,
          )
          .get({ targetType: 'raw_item', targetId: 'raw_1', action: 'saved' }),
      ).toEqual({ count: 1 });
    } finally {
      db.close();
    }
  });
});
