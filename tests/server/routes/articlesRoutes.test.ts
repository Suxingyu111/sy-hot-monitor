import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';
import type { RawCandidate } from '../../../src/shared/types';

function candidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    sourceType: 'search',
    url: 'https://openai.com/news/model-update',
    title: 'OpenAI announces a model update',
    content: 'Official model update details',
    publishedAt: '2026-05-03T07:30:00.000Z',
    collectedAt: '2026-05-03T08:00:00.000Z',
    score: 0.92,
    rawJson: { provider: 'tavily', keywordValue: 'OpenAI' },
    ...overrides,
  };
}

const longContent =
  'Official model update details. '.repeat(30) +
  'This sentence should not be shipped in full article responses.';

describe('articles API', () => {
  it('serves compact searched articles ordered by collection time', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      const older = rawItems.saveMany([
        candidate({
          title: 'Older AI tooling story',
          collectedAt: '2026-05-03T07:00:00.000Z',
        }),
      ])[0];
      const newer = rawItems.saveMany([
        candidate({
          title: 'Newer AI tooling story',
          content: longContent,
          collectedAt: '2026-05-03T09:00:00.000Z',
          rawJson: { provider: 'tavily', keywordValue: 'Claude Code' },
        }),
      ])[0];

      const response = await request(createApp({ db })).get('/api/articles');

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(2);
      expect(response.body.items[0]).toMatchObject({
        id: newer.id,
        title: 'Newer AI tooling story',
        url: 'https://openai.com/news/model-update',
        summary: expect.stringContaining('Official model update details'),
        publishedAt: '2026-05-03T07:30:00.000Z',
        collectedAt: '2026-05-03T09:00:00.000Z',
        score: 0.92,
        keywordValue: 'Claude Code',
      });
      expect(response.body.items[0].summary.length).toBeLessThanOrEqual(283);
      expect(response.body.items[0]).not.toHaveProperty('content');
      expect(response.body.items[0]).not.toHaveProperty('rawJson');
      expect(response.body.items[1]).toMatchObject({
        id: older.id,
        title: 'Older AI tooling story',
      });
    } finally {
      db.close();
    }
  });

  it('searches articles by title content url and keyword metadata', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      rawItems.saveMany([
        candidate({
          title: 'OpenAI release notes',
          content: 'Model capability update',
          rawJson: { provider: 'tavily', keywordValue: 'OpenAI' },
        }),
        candidate({
          url: 'https://anthropic.com/news/claude-code',
          title: 'Anthropic developer workflow',
          content: 'Agent terminal workflows',
          rawJson: { provider: 'tavily', keywordValue: 'Claude Code' },
        }),
      ]);

      const response = await request(createApp({ db })).get(
        '/api/articles?q=Claude%20Code',
      );

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({
        title: 'Anthropic developer workflow',
        url: 'https://anthropic.com/news/claude-code',
        summary: 'Agent terminal workflows',
        keywordValue: 'Claude Code',
      });
    } finally {
      db.close();
    }
  });

  it('does not expose the removed summary report endpoint', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const response = await request(createApp({ db })).get(
        '/api/reports/latest',
      );

      expect(response.status).toBe(404);
    } finally {
      db.close();
    }
  });
});
