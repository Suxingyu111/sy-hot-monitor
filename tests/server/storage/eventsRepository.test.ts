import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import {
  createEventsRepository,
  type CreateEventInput,
} from '../../../src/server/storage/eventsRepository';
import { createTopicsRepository } from '../../../src/server/storage/topicsRepository';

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

describe('events repository', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stores events with evidence', () => {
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
      const event = events.createEvent(
        createEventInput({
          topicId: topic.id,
          title: 'OpenAI 发布新模型',
          summary: '官方来源确认的新模型更新。',
          eventType: 'model_release',
          evidence: [
            {
              rawItemId: undefined,
              url: 'https://openai.com/news/example',
              title: 'OpenAI News',
              reason: '官方来源',
            },
          ],
          analysisJson: { shouldNotify: true },
        }),
      );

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

  it('checks whether an event group key already exists', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const events = createEventsRepository(db);

      events.createEvent(
        createEventInput({
          analysisJson: {
            shouldNotify: true,
            groupKey: 'topic_1:https://example.com/news:release notes',
          },
        }),
      );
      events.createEvent(
        createEventInput({
          analysisJson: { shouldNotify: true },
        }),
      );

      expect(
        events.hasGroupKey('topic_1:https://example.com/news:release notes'),
      ).toBe(true);
      expect(events.hasGroupKey('topic_1:missing')).toBe(false);
    } finally {
      db.close();
    }
  });

  it('lists latest events first by first seen time', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      vi.useFakeTimers();
      const events = createEventsRepository(db);

      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      const olderEvent = events.createEvent(
        createEventInput({ title: '较早事件' }),
      );

      vi.setSystemTime(new Date('2026-01-02T00:00:00.000Z'));
      const newerEvent = events.createEvent(
        createEventInput({ title: '较新事件' }),
      );

      expect(events.list({ limit: 10 }).map((event) => event.id)).toEqual([
        newerEvent.id,
        olderEvent.id,
      ]);
    } finally {
      db.close();
    }
  });

  it('returns multiple evidence records with stable order', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const events = createEventsRepository(db);
      const event = events.createEvent(
        createEventInput({
          evidence: [
            {
              rawItemId: undefined,
              url: 'https://example.com/official',
              title: 'Official release',
              reason: '官方来源',
            },
            {
              rawItemId: undefined,
              url: 'https://example.com/community',
              title: 'Community discussion',
              reason: '社区交叉验证',
            },
          ],
        }),
      );

      const firstRead = events.getById(event.id)?.evidence ?? [];
      const secondRead = events.getById(event.id)?.evidence ?? [];

      expect(firstRead).toHaveLength(2);
      expect(firstRead.map((evidence) => evidence.url).sort()).toEqual([
        'https://example.com/community',
        'https://example.com/official',
      ]);
      expect(firstRead.map((evidence) => evidence.id)).toEqual(
        [...firstRead].map((evidence) => evidence.id).sort(),
      );
      expect(secondRead.map((evidence) => evidence.id)).toEqual(
        firstRead.map((evidence) => evidence.id),
      );
    } finally {
      db.close();
    }
  });

  it('rolls back the event when evidence insertion fails', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const events = createEventsRepository(db);

      expect(() =>
        events.createEvent(
          createEventInput({
            title: '应回滚事件',
            evidence: [
              {
                rawItemId: 'missing_raw_item',
                url: 'https://example.com/missing-raw-item',
                title: 'Missing raw item',
                reason: '缺失 raw item 应触发 FK 约束',
              },
            ],
          }),
        ),
      ).toThrow();

      expect(events.list({ limit: 10 })).toHaveLength(0);
    } finally {
      db.close();
    }
  });
});
