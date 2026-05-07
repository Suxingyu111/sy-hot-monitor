import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/server/app';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import {
  createEventsRepository,
  type CreateEventInput,
} from '../../../src/server/storage/eventsRepository';
import { createKeywordsRepository } from '../../../src/server/storage/keywordsRepository';
import { createRawItemEnrichmentsRepository } from '../../../src/server/storage/rawItemEnrichmentsRepository';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';
import { createUserActionsRepository } from '../../../src/server/storage/userActionsRepository';
import type { RawCandidate } from '../../../src/shared/types';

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

function rawCandidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    sourceType: 'search',
    platform: 'search_rss',
    authorityLevel: 'trusted',
    url: 'https://example.com/model-update',
    title: 'OpenAI model update source',
    content: 'Official source content',
    publishedAt: '2026-05-03T07:30:00.000Z',
    collectedAt: '2026-05-03T08:00:00.000Z',
    score: 0.8,
    rawJson: { keywordValue: 'OpenAI' },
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
      expect(listResponse.body).toMatchObject({
        total: 1,
        limit: 50,
        offset: 0,
      });
      expect(listResponse.body.items[0].id).toBe(event.id);

      const detailResponse = await request(app).get(`/api/events/${event.id}`);
      expect(detailResponse.body.evidence).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('returns paginated event result metadata and facets', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const events = createEventsRepository(db);

      events.createEvent(createEventInput({
        title: 'OpenAI official update',
        confidence: 'high',
        heatScore: 91,
        analysisJson: { keywords: ['OpenAI'] },
      }));
      events.createEvent(createEventInput({
        title: 'OpenAI community discussion',
        confidence: 'medium',
        heatScore: 66,
        analysisJson: { keywords: ['OpenAI'] },
      }));
      events.createEvent(createEventInput({
        title: 'Claude unrelated update',
        confidence: 'low',
        heatScore: 44,
        analysisJson: { keywords: ['Claude Code'] },
      }));

      const response = await request(app)
        .get('/api/events')
        .query({
          q: 'OpenAI',
          limit: '1',
          offset: '1',
          sort: 'heat',
          direction: 'desc',
        });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        total: 2,
        limit: 1,
        offset: 1,
      });
      expect(response.body.items).toHaveLength(1);
      expect(response.body.facets.confidence).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ value: 'high', count: 1 }),
          expect.objectContaining({ value: 'medium', count: 1 }),
        ]),
      );
      expect(response.body.facets.keywordValue).toEqual([
        expect.objectContaining({ value: 'OpenAI', count: 2 }),
      ]);
    } finally {
      db.close();
    }
  });

  it('serves a readable HTML event details page outside the API namespace', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const event = createEventsRepository(db).createEvent(createEventInput());

      const response = await request(app).get(`/events/${event.id}`);

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.text).toContain('<!doctype html>');
      expect(response.text).toContain('Claude Code 发布更新');
      expect(response.text).toContain('社区和官方来源均出现更新信号。');
      expect(response.text).not.toContain('"evidence":');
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

  it('filters events by trust and evidence platform then sorts by heat', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const events = createEventsRepository(db);
      const rawItems = createRawItemsRepository(db);

      const rssItem = rawItems.saveMany([
        rawCandidate({
          platform: 'rss',
          sourceType: 'official',
          authorityLevel: 'official',
          url: 'https://openai.com/news/rss-update',
        }),
      ])[0];
      const xItem = rawItems.saveMany([
        rawCandidate({
          platform: 'x',
          sourceType: 'community',
          authorityLevel: 'community',
          url: 'https://x.com/example/status/1',
        }),
      ])[0];

      events.createEvent(
        createEventInput({
          title: '低热度官方更新',
          confidence: 'high',
          heatScore: 61,
          evidence: [{
            rawItemId: rssItem.id,
            url: rssItem.url,
            title: rssItem.title,
            reason: '官方 RSS',
          }],
        }),
      );
      events.createEvent(
        createEventInput({
          title: '高热度官方更新',
          confidence: 'high',
          heatScore: 94,
          evidence: [{
            rawItemId: rssItem.id,
            url: rssItem.url,
            title: rssItem.title,
            reason: '官方 RSS',
          }],
        }),
      );
      events.createEvent(
        createEventInput({
          title: '社区传闻',
          confidence: 'low',
          heatScore: 99,
          spoofRisk: 'high',
          notificationLevel: 'none',
          evidence: [{
            rawItemId: xItem.id,
            url: xItem.url,
            title: xItem.title,
            reason: 'X 单源',
          }],
        }),
      );

      const response = await request(app)
        .get('/api/events')
        .query({
          confidence: 'high',
          platform: 'rss',
          minHeat: '60',
          sort: 'heat',
          direction: 'desc',
        });

      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { title: string }) => item.title)).toEqual([
        '高热度官方更新',
        '低热度官方更新',
      ]);
    } finally {
      db.close();
    }
  });

  it('hides events whose only evidence belongs to disabled keywords by default', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const keywords = createKeywordsRepository(db);
      keywords.create({
        value: 'GLM',
        matchMode: 'semantic',
        enabled: true,
      });
      keywords.create({
        value: 'DeepSeek',
        matchMode: 'semantic',
        enabled: false,
      });
      const rawItems = createRawItemsRepository(db);
      const enabledItem = rawItems.saveMany([
        rawCandidate({
          url: 'https://example.com/glm',
          title: 'GLM enabled keyword source',
          rawJson: { keywordValue: 'GLM' },
        }),
      ])[0];
      const disabledItem = rawItems.saveMany([
        rawCandidate({
          url: 'https://example.com/deepseek',
          title: 'DeepSeek disabled keyword source',
          rawJson: { keywordValue: 'DeepSeek' },
        }),
      ])[0];
      const events = createEventsRepository(db);
      events.createEvent(createEventInput({
        title: 'GLM enabled event',
        evidence: [{
          rawItemId: enabledItem?.id,
          url: enabledItem?.url ?? '',
          title: enabledItem?.title ?? '',
          reason: '开启关键词',
        }],
      }));
      events.createEvent(createEventInput({
        title: 'DeepSeek disabled event',
        evidence: [{
          rawItemId: disabledItem?.id,
          url: disabledItem?.url ?? '',
          title: disabledItem?.title ?? '',
          reason: '关闭关键词',
        }],
      }));

      const response = await request(createApp({ db })).get('/api/events');

      expect(response.status).toBe(200);
      expect(response.body.total).toBe(1);
      expect(response.body.allTotal).toBe(2);
      expect(response.body.hiddenByKeywordTotal).toBe(1);
      expect(response.body.keywordVisibility).toBe('enabled');
      expect(response.body.items.map((item: { title: string }) => item.title)).toEqual([
        'GLM enabled event',
      ]);
      expect(response.body.facets.keywordValue).toEqual([
        expect.objectContaining({ value: 'GLM', count: 1 }),
      ]);

      const allResponse = await request(createApp({ db }))
        .get('/api/events')
        .query({ keywordVisibility: 'all' });

      expect(allResponse.status).toBe(200);
      expect(allResponse.body.total).toBe(2);
      expect(allResponse.body.allTotal).toBe(2);
      expect(allResponse.body.hiddenByKeywordTotal).toBe(1);
      expect(allResponse.body.keywordVisibility).toBe('all');
      expect(allResponse.body.items.map((item: { title: string }) => item.title)).toEqual(
        expect.arrayContaining([
          'GLM enabled event',
          'DeepSeek disabled event',
        ]),
      );
    } finally {
      db.close();
    }
  });

  it('filters events by platform group and returns evidence platform metadata', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const events = createEventsRepository(db);
      const rawItems = createRawItemsRepository(db);

      const googleItem = rawItems.saveMany([
        rawCandidate({
          platform: 'search_rss',
          url: 'https://news.google.com/rss/articles/google-ai',
          rawJson: { provider: 'google_news', keywordValue: 'Gemini' },
        }),
      ])[0];
      const bingItem = rawItems.saveMany([
        rawCandidate({
          platform: 'search_rss',
          url: 'https://www.bing.com/news/search?q=ai',
          rawJson: { provider: 'bing_news', keywordValue: 'Gemini' },
        }),
      ])[0];

      events.createEvent(
        createEventInput({
          title: 'Google 渠道事件',
          evidence: [{
            rawItemId: googleItem.id,
            url: googleItem.url,
            title: googleItem.title,
            reason: 'Google News',
          }],
        }),
      );
      events.createEvent(
        createEventInput({
          title: 'Bing 渠道事件',
          evidence: [{
            rawItemId: bingItem.id,
            url: bingItem.url,
            title: bingItem.title,
            reason: 'Bing News',
          }],
        }),
      );

      const response = await request(app)
        .get('/api/events')
        .query({ sourceGroup: 'google' });

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({
        title: 'Google 渠道事件',
        evidence: [{
          keywordValue: 'Gemini',
          sourcePlatform: 'search_rss',
        }],
      });
    } finally {
      db.close();
    }
  });

  it('returns enriched evidence metadata in event list and detail responses', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const rawItem = createRawItemsRepository(db).saveMany([
        rawCandidate({
          sourceType: 'official',
          authorityLevel: 'official',
          engagementJson: {
            likes: 21,
            reposts: '8',
            promoted: false,
            nested: { ignored: true },
          },
          publishedAtPrecision: 'exact',
          freshnessStatus: 'fresh',
        }),
      ])[0];
      createRawItemEnrichmentsRepository(db).upsert({
        rawItemId: rawItem.id as string,
        extractedTitle: 'Extracted evidence title',
        fullText: 'Evidence full text preview',
        siteName: 'Example Site',
        status: 'success',
        metadataJson: {},
        fetchedAt: '2026-05-03T08:00:05.000Z',
      });
      createUserActionsRepository(db).setAction({
        targetType: 'raw_item',
        targetId: rawItem.id as string,
        action: 'read',
        enabled: true,
      });
      const event = createEventsRepository(db).createEvent(
        createEventInput({
          evidence: [{
            rawItemId: rawItem.id,
            url: rawItem.url,
            title: rawItem.title,
            reason: '官方原文证据',
          }],
        }),
      );

      const listResponse = await request(app).get('/api/events');
      const detailResponse = await request(app).get(`/api/events/${event.id}`);

      expect(listResponse.status).toBe(200);
      expect(listResponse.body.items[0].evidence[0]).toMatchObject({
        rawItemId: rawItem.id,
        sourceType: 'official',
        authorityLevel: 'official',
        engagementJson: {
          likes: 21,
          reposts: '8',
          promoted: false,
          nested: { ignored: true },
        },
        engagementSummary: {
          metrics: {
            likes: 21,
            reposts: '8',
            promoted: false,
          },
        },
        publishedAt: '2026-05-03T07:30:00.000Z',
        collectedAt: '2026-05-03T08:00:00.000Z',
        publishedAtPrecision: 'exact',
        freshnessStatus: 'fresh',
        enrichment: {
          extractedTitle: 'Extracted evidence title',
          siteName: 'Example Site',
          fullTextPreview: 'Evidence full text preview',
          status: 'success',
        },
        actionState: { read: true, saved: false, ignored: false },
      });
      expect(detailResponse.status).toBe(200);
      expect(detailResponse.body.evidence[0]).toMatchObject(
        listResponse.body.items[0].evidence[0],
      );
      expect(
        detailResponse.body.evidence[0].engagementSummary.metrics,
      ).not.toHaveProperty('nested');
    } finally {
      db.close();
    }
  });

  it('returns event-level action state in event list and detail responses', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const event = createEventsRepository(db).createEvent(createEventInput());
      createUserActionsRepository(db).setAction({
        targetType: 'event',
        targetId: event.id,
        action: 'saved',
        enabled: true,
      });

      const listResponse = await request(app).get('/api/events');
      const detailResponse = await request(app).get(`/api/events/${event.id}`);

      expect(listResponse.status).toBe(200);
      expect(listResponse.body.items[0]).toMatchObject({
        id: event.id,
        actionState: { read: false, saved: true, ignored: false },
      });
      expect(detailResponse.status).toBe(200);
      expect(detailResponse.body).toMatchObject({
        id: event.id,
        actionState: { read: false, saved: true, ignored: false },
      });
    } finally {
      db.close();
    }
  });

  it('hides ignored events from list responses but keeps detail action state visible', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const events = createEventsRepository(db);
      const visibleEvent = events.createEvent(createEventInput({ title: '可见事件' }));
      const ignoredEvent = events.createEvent(createEventInput({ title: '已忽略事件' }));
      createUserActionsRepository(db).setAction({
        targetType: 'event',
        targetId: ignoredEvent.id,
        action: 'ignored',
        enabled: true,
      });

      const listResponse = await request(app).get('/api/events');
      const detailResponse = await request(app).get(`/api/events/${ignoredEvent.id}`);

      expect(listResponse.status).toBe(200);
      expect(listResponse.body.items.map((item: { id: string }) => item.id)).toEqual([
        visibleEvent.id,
      ]);
      expect(detailResponse.status).toBe(200);
      expect(detailResponse.body).toMatchObject({
        id: ignoredEvent.id,
        actionState: { read: false, saved: false, ignored: true },
      });
    } finally {
      db.close();
    }
  });

  it('filters ignored events before applying list limits', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const events = createEventsRepository(db);
      const visibleEvent = events.createEvent(createEventInput({ title: '次新可见事件' }));
      const ignoredEvent = events.createEvent(createEventInput({ title: '最新已忽略事件' }));
      db.prepare(
        `UPDATE events
        SET first_seen_at = @firstSeenAt,
          last_seen_at = @firstSeenAt
        WHERE id = @id`,
      ).run({
        id: visibleEvent.id,
        firstSeenAt: '2026-05-03T08:00:00.000Z',
      });
      db.prepare(
        `UPDATE events
        SET first_seen_at = @firstSeenAt,
          last_seen_at = @firstSeenAt
        WHERE id = @id`,
      ).run({
        id: ignoredEvent.id,
        firstSeenAt: '2026-05-03T09:00:00.000Z',
      });
      createUserActionsRepository(db).setAction({
        targetType: 'event',
        targetId: ignoredEvent.id,
        action: 'ignored',
        enabled: true,
      });

      const response = await request(app).get('/api/events').query({ limit: '1' });

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({
        id: visibleEvent.id,
        title: '次新可见事件',
      });
    } finally {
      db.close();
    }
  });

  it('batch loads enriched evidence metadata for multiple listed events', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      const firstRawItem = rawItems.saveMany([
        rawCandidate({
          title: 'First raw item',
          url: 'https://example.com/first-raw-item',
        }),
      ])[0];
      const secondRawItem = rawItems.saveMany([
        rawCandidate({
          title: 'Second raw item',
          url: 'https://example.com/second-raw-item',
        }),
      ])[0];
      createRawItemEnrichmentsRepository(db).upsert({
        rawItemId: firstRawItem.id as string,
        siteName: 'First Site',
        fullText: 'First evidence preview',
        status: 'success',
      });
      createRawItemEnrichmentsRepository(db).upsert({
        rawItemId: secondRawItem.id as string,
        siteName: 'Second Site',
        fullText: 'Second evidence preview',
        status: 'success',
      });
      createUserActionsRepository(db).setAction({
        targetType: 'raw_item',
        targetId: firstRawItem.id as string,
        action: 'saved',
        enabled: true,
      });
      createUserActionsRepository(db).setAction({
        targetType: 'raw_item',
        targetId: secondRawItem.id as string,
        action: 'read',
        enabled: true,
      });

      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'First event',
          evidence: [{
            rawItemId: firstRawItem.id,
            url: firstRawItem.url,
            title: firstRawItem.title,
            reason: 'First evidence',
          }],
        }),
      );
      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'Second event',
          evidence: [{
            rawItemId: secondRawItem.id,
            url: secondRawItem.url,
            title: secondRawItem.title,
            reason: 'Second evidence',
          }],
        }),
      );

      const app = createApp({ db });
      const prepareSpy = vi.spyOn(db, 'prepare');

      const response = await request(app).get('/api/events').query({ limit: '2' });

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(2);
      expect(response.body.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            title: 'First event',
            evidence: [expect.objectContaining({
              enrichment: expect.objectContaining({
                siteName: 'First Site',
                fullTextPreview: 'First evidence preview',
              }),
              actionState: { read: false, saved: true, ignored: false },
            })],
          }),
          expect.objectContaining({
            title: 'Second event',
            evidence: [expect.objectContaining({
              enrichment: expect.objectContaining({
                siteName: 'Second Site',
                fullTextPreview: 'Second evidence preview',
              }),
              actionState: { read: true, saved: false, ignored: false },
            })],
          }),
        ]),
      );
      expect(
        prepareSpy.mock.calls.filter(([sql]) =>
          typeof sql === 'string' && sql.includes('FROM raw_item_enrichments'),
        ),
      ).toHaveLength(1);
      expect(
        prepareSpy.mock.calls.filter(([sql]) =>
          typeof sql === 'string' &&
            sql.includes('FROM item_user_actions') &&
            sql.includes('SELECT\n          target_id,\n          action'),
        ),
      ).toHaveLength(2);
    } finally {
      db.close();
    }
  });

  it('filters events by evidence keyword value', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const events = createEventsRepository(db);
      const rawItems = createRawItemsRepository(db);

      const openAiItem = rawItems.saveMany([
        rawCandidate({
          title: 'OpenAI keyword source',
          rawJson: { keywordValue: 'OpenAI' },
        }),
      ])[0];
      const claudeItem = rawItems.saveMany([
        rawCandidate({
          title: 'Claude keyword source',
          url: 'https://example.com/claude-code',
          rawJson: { keywordValue: 'Claude Code' },
        }),
      ])[0];

      events.createEvent(
        createEventInput({
          title: 'OpenAI 事件',
          evidence: [{
            rawItemId: openAiItem.id,
            url: openAiItem.url,
            title: openAiItem.title,
            reason: 'OpenAI keyword',
          }],
        }),
      );
      events.createEvent(
        createEventInput({
          title: 'Claude 事件',
          evidence: [{
            rawItemId: claudeItem.id,
            url: claudeItem.url,
            title: claudeItem.title,
            reason: 'Claude keyword',
          }],
        }),
      );

      const response = await request(app)
        .get('/api/events')
        .query({ keywordValue: 'Claude Code' });

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({
        title: 'Claude 事件',
        evidence: [{ keywordValue: 'Claude Code' }],
      });
    } finally {
      db.close();
    }
  });

  it('searches events by title summary and evidence text', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });
      const events = createEventsRepository(db);

      events.createEvent(createEventInput({ title: 'OpenAI 模型发布' }));
      events.createEvent(
        createEventInput({
          title: 'DeepMind 研究更新',
          summary: 'Gemini 推理能力提升。',
          evidence: [{
            rawItemId: undefined,
            url: 'https://deepmind.google/discover',
            title: 'Gemini source',
            reason: '官方来源',
          }],
        }),
      );

      const response = await request(app)
        .get('/api/events')
        .query({ q: 'Gemini', sort: 'newest' });

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({
        title: 'DeepMind 研究更新',
      });
    } finally {
      db.close();
    }
  });
});
