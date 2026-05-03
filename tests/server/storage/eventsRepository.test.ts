import { describe, expect, it } from 'vitest';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createEventsRepository } from '../../../src/server/storage/eventsRepository';
import { createTopicsRepository } from '../../../src/server/storage/topicsRepository';

describe('events repository', () => {
  it('stores events with evidence and lists latest first', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const topic = createTopicsRepository(db).create({
        name: 'AI 大模型',
        description: 'model updates',
        scanIntervalMinutes: 120,
        enabled: true,
      });

      const events = createEventsRepository(db);
      const event = events.createEvent({
        topicId: topic.id,
        title: 'OpenAI 发布新模型',
        summary: '官方来源确认的新模型更新。',
        eventType: 'model_release',
        confidence: 'high',
        heatScore: 91,
        spoofRisk: 'low',
        notificationLevel: 'immediate',
        status: 'active',
        evidence: [
          {
            rawItemId: undefined,
            url: 'https://openai.com/news/example',
            title: 'OpenAI News',
            reason: '官方来源',
          },
        ],
        analysisJson: { shouldNotify: true },
      });

      expect(events.list({ limit: 10 })[0]).toMatchObject({
        id: event.id,
        title: 'OpenAI 发布新模型',
        confidence: 'high',
      });
      expect(events.getById(event.id)?.evidence).toHaveLength(1);
    } finally {
      db.close();
    }
  });
});
