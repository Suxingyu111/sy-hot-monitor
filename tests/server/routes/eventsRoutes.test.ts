import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import {
  createEventsRepository,
  type CreateEventInput,
} from '../../../src/server/storage/eventsRepository';

function createEventInput(
  overrides: Partial<CreateEventInput> = {},
): CreateEventInput {
  return {
    topicId: undefined,
    title: 'Claude Code 发布更新',
    summary: '社区和官方来源均出现更新信号。',
    eventType: 'product_update',
    confidence: 'high',
    heatScore: 88,
    spoofRisk: 'low',
    notificationLevel: 'immediate',
    status: 'active',
    evidence: [
      {
        rawItemId: undefined,
        url: 'https://example.com/claude-code',
        title: 'Release notes',
        reason: '可信来源',
      },
    ],
    analysisJson: { shouldNotify: true },
    ...overrides,
  };
}

describe('events routes', () => {
  it('lists events and returns event details', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const repo = createEventsRepository(db);

      const event = repo.createEvent(createEventInput());

      const listResponse = await request(app).get('/api/events');
      expect(listResponse.status).toBe(200);
      expect(listResponse.body.items[0].id).toBe(event.id);

      const detailResponse = await request(app).get(`/api/events/${event.id}`);
      expect(detailResponse.body.evidence).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('returns 404 for missing event details', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });

      const response = await request(app).get('/api/events/event_missing');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: { code: 'EVENT_NOT_FOUND', message: '热点事件不存在' },
      });
    } finally {
      db.close();
    }
  });

  it.each(['abc', '0', '-1', '1.5', 'Infinity'])(
    'falls back to the default limit for invalid limit=%s',
    async (limit) => {
      const db = createDatabase(':memory:');
      migrateDatabase(db);

      try {
        const app = createApp({ db });
        const repo = createEventsRepository(db);

        for (let index = 0; index < 55; index += 1) {
          repo.createEvent(createEventInput({ title: `事件 ${index}` }));
        }

        const response = await request(app)
          .get('/api/events')
          .query({ limit });

        expect(response.status).toBe(200);
        expect(response.body.items).toHaveLength(50);
      } finally {
        db.close();
      }
    },
  );

  it('caps event list limit at 100', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const repo = createEventsRepository(db);

      for (let index = 0; index < 105; index += 1) {
        repo.createEvent(createEventInput({ title: `事件 ${index}` }));
      }

      const response = await request(app)
        .get('/api/events')
        .query({ limit: '999' });

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(100);
    } finally {
      db.close();
    }
  });
});
