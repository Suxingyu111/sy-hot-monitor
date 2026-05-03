import { describe, expect, it, vi } from 'vitest';
import { createTavilyCollector } from '../../../src/server/collector/tavilyCollector';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';

describe('tavily collector', () => {
  it('maps Tavily results into raw candidates', async () => {
    const search = vi.fn().mockResolvedValue({
      results: [
        {
          title: 'OpenAI announces a model update',
          url: 'https://openai.com/news/model-update',
          content: 'Official model update details',
          score: 0.92,
          publishedDate: '2026-05-03',
        },
      ],
    });

    const collector = createTavilyCollector({ search });

    const candidates = await collector.collect({
      topic: { id: 'topic_1', name: 'AI 大模型', keywords: ['OpenAI'] },
      days: 3,
    });

    expect(search).toHaveBeenCalledWith('AI 大模型 OpenAI latest AI news', {
      topic: 'news',
      days: 3,
      timeRange: 'week',
      maxResults: 10,
      includeAnswer: true,
      includeRawContent: 'markdown',
    });
    expect(candidates[0]).toMatchObject({
      topicId: 'topic_1',
      title: 'OpenAI announces a model update',
      url: 'https://openai.com/news/model-update',
      sourceType: 'search',
    });
  });
});

describe('raw items repository', () => {
  it('stores raw candidates and returns saved ids', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);

      const saved = rawItems.saveMany([
        {
          sourceType: 'search',
          url: 'https://openai.com/news/model-update',
          title: 'OpenAI announces a model update',
          content: 'Official model update details',
          collectedAt: '2026-05-03T08:00:00.000Z',
          score: 0.92,
          rawJson: { provider: 'tavily' },
        },
      ]);

      expect(saved[0]).toMatchObject({
        id: expect.stringMatching(/^raw_/),
        sourceType: 'search',
        url: 'https://openai.com/news/model-update',
      });

      const rows = db.prepare('SELECT * FROM raw_items').all();
      expect(rows).toEqual([
        expect.objectContaining({
          id: saved[0].id,
          source_id: null,
          topic_id: null,
          url: 'https://openai.com/news/model-update',
          title: 'OpenAI announces a model update',
          content: 'Official model update details',
          published_at: null,
          collected_at: '2026-05-03T08:00:00.000Z',
          score: 0.92,
          raw_json: JSON.stringify({ provider: 'tavily' }),
        }),
      ]);
    } finally {
      db.close();
    }
  });
});
