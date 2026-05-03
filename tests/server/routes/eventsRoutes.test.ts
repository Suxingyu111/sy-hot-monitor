import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createEventsRepository } from '../../../src/server/storage/eventsRepository';

describe('events routes', () => {
  it('lists events and returns event details', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const repo = createEventsRepository(db);

      const event = repo.createEvent({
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
      });

      const listResponse = await request(app).get('/api/events');
      expect(listResponse.status).toBe(200);
      expect(listResponse.body.items[0].id).toBe(event.id);

      const detailResponse = await request(app).get(`/api/events/${event.id}`);
      expect(detailResponse.body.evidence).toHaveLength(1);
    } finally {
      db.close();
    }
  });
});
