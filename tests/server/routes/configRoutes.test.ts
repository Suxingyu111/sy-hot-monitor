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
  it('creates and lists topics, keywords, and sources', async () => {
    const { app, db } = createTestApp();

    try {
      const topicResponse = await request(app)
        .post('/api/topics')
        .send({
          name: 'AI 编程',
          description: 'AI coding',
          scanIntervalMinutes: 120,
        });

      expect(topicResponse.status).toBe(201);
      expect(topicResponse.body.name).toBe('AI 编程');

      const keywordResponse = await request(app)
        .post('/api/keywords')
        .send({
          topicId: topicResponse.body.id,
          value: 'Cursor',
          matchMode: 'semantic',
        });

      expect(keywordResponse.status).toBe(201);

      const sourceResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Tavily News',
          type: 'search',
          url: 'tavily://news',
          authorityLevel: 'trusted',
        });

      expect(sourceResponse.status).toBe(201);

      const listResponse = await request(app).get('/api/topics');
      expect(listResponse.body).toHaveLength(1);

      const keywordsResponse = await request(app)
        .get('/api/keywords')
        .query({ topicId: topicResponse.body.id });
      expect(keywordsResponse.status).toBe(200);
      expect(keywordsResponse.body).toHaveLength(1);

      const sourcesResponse = await request(app).get('/api/sources');
      expect(sourcesResponse.status).toBe(200);
      expect(sourcesResponse.body).toHaveLength(1);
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
        tavilyConfigured: expect.any(Boolean),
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

      const missingQueryResponse = await request(app).get('/api/keywords');
      expect(missingQueryResponse.status).toBe(400);
      expect(missingQueryResponse.body.error.code).toBe('VALIDATION_ERROR');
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
          name: 'Tavily News',
          type: 'rss',
          url: 'tavily://news',
          authorityLevel: 'trusted',
        });

      expect(invalidTypeResponse.status).toBe(400);
      expect(invalidTypeResponse.body.error.code).toBe('VALIDATION_ERROR');

      const invalidAuthorityResponse = await request(app)
        .post('/api/sources')
        .send({
          name: 'Tavily News',
          type: 'search',
          url: 'tavily://news',
          authorityLevel: 'unknown',
        });

      expect(invalidAuthorityResponse.status).toBe(400);
      expect(invalidAuthorityResponse.body.error.code).toBe('VALIDATION_ERROR');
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
