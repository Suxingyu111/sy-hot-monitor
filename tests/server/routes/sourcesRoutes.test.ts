import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createSourcesRepository } from '../../../src/server/storage/sourcesRepository';

describe('sources routes', () => {
  it('filters enabled error sources and sorts by error count', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      const healthy = sources.create({
        name: 'Healthy RSS',
        type: 'official',
        platform: 'rss',
        url: 'https://example.com/rss.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 60,
        enabled: true,
      });
      const noisy = sources.create({
        name: 'Noisy HN',
        type: 'community',
        platform: 'hacker_news',
        url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
        authorityLevel: 'community',
        scanIntervalMinutes: 60,
        enabled: true,
      });
      const disabled = sources.create({
        name: 'Disabled X',
        type: 'community',
        platform: 'x',
        url: 'x://trusted-accounts',
        authorityLevel: 'community',
        scanIntervalMinutes: 60,
        enabled: false,
      });

      sources.markFailure(noisy.id, {
        scannedAt: '2026-05-04T00:00:00.000Z',
        errorMessage: 'HN API timeout',
      });
      sources.markFailure(noisy.id, {
        scannedAt: '2026-05-04T00:05:00.000Z',
        errorMessage: 'HN API timeout again',
      });
      sources.markFailure(disabled.id, {
        scannedAt: '2026-05-04T00:00:00.000Z',
        errorMessage: 'X disabled error',
      });
      sources.markSuccess(healthy.id, {
        scannedAt: '2026-05-04T00:10:00.000Z',
      });

      const response = await request(createApp({ db }))
        .get('/api/sources')
        .query({
          enabled: 'true',
          health: 'error',
          sort: 'errorCount',
          direction: 'desc',
        });

      expect(response.status).toBe(200);
      expect(response.body.map((item: { name: string }) => item.name)).toEqual([
        'Noisy HN',
      ]);
      expect(response.body[0]).toMatchObject({
        errorCount: 2,
        lastErrorMessage: 'HN API timeout again',
      });
    } finally {
      db.close();
    }
  });

  it('searches source names and filters by platform', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      sources.create({
        name: 'OpenAI Blog RSS',
        type: 'official',
        platform: 'rss',
        url: 'https://openai.com/news/rss.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 60,
        enabled: true,
      });
      sources.create({
        name: 'Bilibili AI Videos',
        type: 'community',
        platform: 'bilibili',
        url: 'https://api.bilibili.com',
        authorityLevel: 'community',
        scanIntervalMinutes: 60,
        enabled: true,
      });

      const response = await request(createApp({ db }))
        .get('/api/sources')
        .query({ platform: 'rss', q: 'OpenAI' });

      expect(response.status).toBe(200);
      expect(response.body).toHaveLength(1);
      expect(response.body[0]).toMatchObject({
        name: 'OpenAI Blog RSS',
        platform: 'rss',
      });
    } finally {
      db.close();
    }
  });
});
