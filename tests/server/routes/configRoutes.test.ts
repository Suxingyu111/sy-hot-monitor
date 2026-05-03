import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';

describe('configuration routes', () => {
  it('creates and lists topics, keywords, and sources', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const app = createApp({ db });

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

    db.close();
  });
});
