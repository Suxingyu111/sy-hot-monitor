import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';

describe('item action routes', () => {
  it('sets and clears raw item actions', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });

      const setResponse = await request(app)
        .patch('/api/item-actions/raw_item/raw_1/saved')
        .send({ enabled: true });
      expect(setResponse.status).toBe(200);
      expect(setResponse.body).toEqual({
        targetType: 'raw_item',
        targetId: 'raw_1',
        actionState: { read: false, saved: true, ignored: false },
      });

      const clearResponse = await request(app)
        .patch('/api/item-actions/raw_item/raw_1/saved')
        .send({ enabled: false });
      expect(clearResponse.status).toBe(200);
      expect(clearResponse.body).toEqual({
        targetType: 'raw_item',
        targetId: 'raw_1',
        actionState: { read: false, saved: false, ignored: false },
      });
    } finally {
      db.close();
    }
  });

  it('supports event target actions', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const response = await request(createApp({ db }))
        .patch('/api/item-actions/event/event_1/ignored')
        .send({ enabled: true });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        targetType: 'event',
        targetId: 'event_1',
        actionState: { read: false, saved: false, ignored: true },
      });
    } finally {
      db.close();
    }
  });

  it.each([
    ['/api/item-actions/comment/raw_1/saved', { enabled: true }],
    ['/api/item-actions/raw_item/raw_1/pinned', { enabled: true }],
    ['/api/item-actions/raw_item/%20%20/saved', { enabled: true }],
    ['/api/item-actions/raw_item/raw_1/saved', { enabled: 'true' }],
    ['/api/item-actions/raw_item/raw_1/saved', {}],
    ['/api/item-actions/raw_item/raw_1/saved', undefined],
  ])('returns validation error for invalid action input %s', async (path, body) => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const pendingRequest = request(createApp({ db })).patch(path);
      const response =
        body === undefined ? await pendingRequest : await pendingRequest.send(body);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: { code: 'VALIDATION_ERROR', message: '动作参数无效' },
      });
    } finally {
      db.close();
    }
  });
});
