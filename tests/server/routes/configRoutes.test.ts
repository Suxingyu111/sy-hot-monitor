import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';

function createTestApp() {
  const db = createDatabase(':memory:');
  migrateDatabase(db);

  return { app: createApp({ db }), db };
}

describe('configuration routes', () => {
  it('creates and lists standalone keywords and sources', async () => {
    const { app, db } = createTestApp();

    try {
      const keywordResponse = await request(app)
        .post('/api/keywords')
        .send({
          value: 'Cursor',
          matchMode: 'semantic',
        });

      expect(keywordResponse.status).toBe(201);
      expect(keywordResponse.body).toMatchObject({
        value: 'Cursor',
        enabled: true,
      });

      const sourceResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Search RSS News',
          type: 'search',
          url: 'https://www.bing.com/news/search',
          authorityLevel: 'trusted',
        });

      expect(sourceResponse.status).toBe(201);

      const keywordsResponse = await request(app).get('/api/keywords');
      expect(keywordsResponse.status).toBe(200);
      expect(keywordsResponse.body).toHaveLength(1);

      const sourcesResponse = await request(app).get('/api/sources');
      expect(sourcesResponse.status).toBe(200);
      expect(sourcesResponse.body).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('updates keyword enabled state', async () => {
    const { app, db } = createTestApp();

    try {
      const keywordResponse = await request(app)
        .post('/api/keywords')
        .send({ value: 'Claude Code' });
      expect(keywordResponse.status).toBe(201);

      const toggleResponse = await request(app)
        .patch(`/api/keywords/${keywordResponse.body.id}`)
        .send({ enabled: false });

      expect(toggleResponse.status).toBe(200);
      expect(toggleResponse.body).toMatchObject({
        id: keywordResponse.body.id,
        value: 'Claude Code',
        enabled: false,
      });

      const listResponse = await request(app).get('/api/keywords');
      expect(listResponse.body[0].enabled).toBe(false);
    } finally {
      db.close();
    }
  });

  it('creates and updates source platform config and scan health fields', async () => {
    const { app, db } = createTestApp();

    try {
      const createResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'HN New',
          type: 'community',
          platform: 'hacker_news',
          url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
          authorityLevel: 'community',
          scanIntervalMinutes: 10,
          configJson: { list: 'newstories', maxItems: 30 },
        });

      expect(createResponse.status).toBe(201);
      expect(createResponse.body).toMatchObject({
        platform: 'hacker_news',
        scanIntervalMinutes: 60,
        configJson: { list: 'newstories', maxItems: 30 },
        cursorJson: {},
        errorCount: 0,
      });

      const patchResponse = await request(app)
        .patch(`/api/sources/${createResponse.body.id}`)
        .send({
          enabled: false,
          scanIntervalMinutes: 20,
          configJson: { list: 'topstories', maxItems: 50 },
        });

      expect(patchResponse.status).toBe(200);
      expect(patchResponse.body).toMatchObject({
        enabled: false,
        scanIntervalMinutes: 60,
        configJson: { list: 'topstories', maxItems: 50 },
      });
    } finally {
      db.close();
    }
  });

  it('accepts x as a configured platform but rejects unknown source platforms', async () => {
    const { app, db } = createTestApp();

    try {
      const xResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'X Early Signals',
          type: 'community',
          platform: 'x',
          url: 'x://recent-search',
          authorityLevel: 'community',
        });
      expect(xResponse.status).toBe(201);

      const invalidResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Unknown',
          type: 'community',
          platform: 'mastodon',
          url: 'https://example.com',
          authorityLevel: 'community',
        });
      expect(invalidResponse.status).toBe(400);
      expect(invalidResponse.body.error.code).toBe('VALIDATION_ERROR');
    } finally {
      db.close();
    }
  });

  it('rejects obvious unsafe RSS source URLs while keeping non-RSS URLs allowed', async () => {
    const { app, db } = createTestApp();

    try {
      const unsafeRssResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Unsafe RSS',
          type: 'official',
          platform: 'rss',
          url: 'http://127.0.0.1/feed.xml',
          authorityLevel: 'official',
        });

      expect(unsafeRssResponse.status).toBe(400);
      expect(unsafeRssResponse.body.error.code).toBe('VALIDATION_ERROR');

      const unsafeFeedUrlResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Unsafe RSS Config',
          type: 'official',
          platform: 'rss',
          url: 'https://example.com/feed.xml',
          authorityLevel: 'official',
          configJson: { feedUrl: 'http://169.254.169.254/latest/meta-data' },
        });

      expect(unsafeFeedUrlResponse.status).toBe(400);
      expect(unsafeFeedUrlResponse.body.error.code).toBe('VALIDATION_ERROR');

      const searchRssResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Search RSS News',
          type: 'search',
          platform: 'search_rss',
          url: 'https://www.bing.com/news/search',
          authorityLevel: 'trusted',
        });

      expect(searchRssResponse.status).toBe(201);
    } finally {
      db.close();
    }
  });

  it('rejects PATCH updates that would leave an RSS source with an unsafe URL', async () => {
    const { app, db } = createTestApp();

    try {
      const createResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Safe RSS',
          type: 'official',
          platform: 'rss',
          url: 'https://example.com/feed.xml',
          authorityLevel: 'official',
        });
      expect(createResponse.status).toBe(201);

      const unsafeUrlResponse = await request(app)
        .patch(`/api/sources/${createResponse.body.id}`)
        .send({ url: 'http://localhost/feed.xml' });

      expect(unsafeUrlResponse.status).toBe(400);
      expect(unsafeUrlResponse.body.error.code).toBe('VALIDATION_ERROR');

      const unsafeFeedUrlResponse = await request(app)
        .patch(`/api/sources/${createResponse.body.id}`)
        .send({ configJson: { feedUrl: 'http://10.0.0.1/feed.xml' } });

      expect(unsafeFeedUrlResponse.status).toBe(400);
      expect(unsafeFeedUrlResponse.body.error.code).toBe('VALIDATION_ERROR');

      const searchRssResponse = await request(app)
        .patch(`/api/sources/${createResponse.body.id}`)
        .send({ platform: 'search_rss', url: 'https://www.bing.com/news/search' });

      expect(searchRssResponse.status).toBe(200);
      expect(searchRssResponse.body).toMatchObject({
        platform: 'search_rss',
        url: 'https://www.bing.com/news/search',
      });
    } finally {
      db.close();
    }
  });

  it('returns configuration status without sensitive fields', async () => {
    const { app, db } = createTestApp();

    try {
      const response = await request(app).get('/api/config/status');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        xConfigured: expect.any(Boolean),
        deepSeekConfigured: expect.any(Boolean),
        openRouterConfigured: expect.any(Boolean),
        smtpConfigured: expect.any(Boolean),
      });

      const serialized = JSON.stringify(response.body);
      expect(serialized).not.toContain('apiKey');
      expect(serialized).not.toContain('pass');
    } finally {
      db.close();
    }
  });

  it('rejects invalid topic fields', async () => {
    const { app, db } = createTestApp();

    try {
      const emptyNameResponse = await request(app)
        .post('/api/topics')
        .send({ name: '   ' });

      expect(emptyNameResponse.status).toBe(400);
      expect(emptyNameResponse.body).toEqual({
        error: { code: 'VALIDATION_ERROR', message: '字段不能为空' },
      });

      const invalidIntervalResponse = await request(app)
        .post('/api/topics')
        .send({ name: 'AI 编程', scanIntervalMinutes: 'abc' });

      expect(invalidIntervalResponse.status).toBe(400);
      expect(invalidIntervalResponse.body.error.code).toBe('VALIDATION_ERROR');

      const zeroIntervalResponse = await request(app)
        .post('/api/topics')
        .send({ name: 'AI 编程', scanIntervalMinutes: 0 });

      expect(zeroIntervalResponse.status).toBe(400);
      expect(zeroIntervalResponse.body.error.code).toBe('VALIDATION_ERROR');
    } finally {
      db.close();
    }
  });

  it('rejects invalid keyword fields and maps missing topics', async () => {
    const { app, db } = createTestApp();

    try {
      const topicResponse = await request(app)
        .post('/api/topics')
        .send({ name: 'AI 编程' });
      expect(topicResponse.status).toBe(201);

      const invalidModeResponse = await request(app)
        .post('/api/keywords')
        .send({
          topicId: topicResponse.body.id,
          value: 'Cursor',
          matchMode: 'fuzzy',
        });

      expect(invalidModeResponse.status).toBe(400);
      expect(invalidModeResponse.body.error.code).toBe('VALIDATION_ERROR');

      const missingTopicResponse = await request(app)
        .post('/api/keywords')
        .send({ topicId: 'topic_missing', value: 'Cursor' });

      expect(missingTopicResponse.status).toBe(400);
      expect(missingTopicResponse.body).toEqual({
        error: { code: 'VALIDATION_ERROR', message: '关联数据不存在' },
      });

      const keywordResponse = await request(app)
        .post('/api/keywords')
        .send({ value: 'Claude Code' });
      expect(keywordResponse.status).toBe(201);

      const invalidToggleResponse = await request(app)
        .patch(`/api/keywords/${keywordResponse.body.id}`)
        .send({ enabled: 'yes' });
      expect(invalidToggleResponse.status).toBe(400);
      expect(invalidToggleResponse.body.error.code).toBe('VALIDATION_ERROR');
    } finally {
      db.close();
    }
  });

  it('rejects invalid source fields', async () => {
    const { app, db } = createTestApp();

    try {
      const invalidTypeResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Search RSS News',
          type: 'rss',
          url: 'https://www.bing.com/news/search',
          authorityLevel: 'trusted',
        });

      expect(invalidTypeResponse.status).toBe(400);
      expect(invalidTypeResponse.body.error.code).toBe('VALIDATION_ERROR');

      const invalidAuthorityResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Search RSS News',
          type: 'search',
          url: 'https://www.bing.com/news/search',
          authorityLevel: 'unknown',
        });

      expect(invalidAuthorityResponse.status).toBe(400);
      expect(invalidAuthorityResponse.body.error.code).toBe('VALIDATION_ERROR');

      const invalidIntervalResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Search RSS News',
          type: 'search',
          url: 'https://www.bing.com/news/search',
          authorityLevel: 'trusted',
          scanIntervalMinutes: 0,
        });

      expect(invalidIntervalResponse.status).toBe(400);
      expect(invalidIntervalResponse.body.error.code).toBe('VALIDATION_ERROR');

      const invalidConfigResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Search RSS News',
          type: 'search',
          url: 'https://www.bing.com/news/search',
          authorityLevel: 'trusted',
          configJson: ['news'],
        });

      expect(invalidConfigResponse.status).toBe(400);
      expect(invalidConfigResponse.body.error.code).toBe('VALIDATION_ERROR');

      const invalidEnabledResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Search RSS News',
          type: 'search',
          url: 'https://www.bing.com/news/search',
          authorityLevel: 'trusted',
          enabled: 'false',
        });

      expect(invalidEnabledResponse.status).toBe(400);
      expect(invalidEnabledResponse.body.error.code).toBe('VALIDATION_ERROR');
    } finally {
      db.close();
    }
  });

  it('returns 404 when patching a missing source', async () => {
    const { app, db } = createTestApp();

    try {
      const response = await request(app)
        .patch('/api/sources/source_missing')
        .send({ enabled: false });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
    } finally {
      db.close();
    }
  });

  it('keeps unspecified source fields unchanged when patching', async () => {
    const { app, db } = createTestApp();

    try {
      const createResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'HN New',
          type: 'community',
          platform: 'hacker_news',
          url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
          authorityLevel: 'community',
          scanIntervalMinutes: 10,
          configJson: { list: 'newstories', maxItems: 30 },
          enabled: true,
        });
      expect(createResponse.status).toBe(201);

      const patchResponse = await request(app)
        .patch(`/api/sources/${createResponse.body.id}`)
        .send({ enabled: false });

      expect(patchResponse.status).toBe(200);
      expect(patchResponse.body).toMatchObject({
        name: 'HN New',
        type: 'community',
        platform: 'hacker_news',
        url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
        authorityLevel: 'community',
        scanIntervalMinutes: 60,
        configJson: { list: 'newstories', maxItems: 30 },
        enabled: false,
      });
    } finally {
      db.close();
    }
  });

  it('maps duplicate topic names to conflict errors', async () => {
    const { app, db } = createTestApp();

    try {
      const firstResponse = await request(app)
        .post('/api/topics')
        .send({ name: 'AI 编程' });
      expect(firstResponse.status).toBe(201);

      const duplicateResponse = await request(app)
        .post('/api/topics')
        .send({ name: 'AI 编程' });

      expect(duplicateResponse.status).toBe(409);
      expect(duplicateResponse.body).toEqual({
        error: { code: 'CONFLICT', message: '数据已存在' },
      });
    } finally {
      db.close();
    }
  });
});
