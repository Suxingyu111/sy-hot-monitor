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

  it('prefers Tavily raw content when available', async () => {
    const search = vi.fn().mockResolvedValue({
      results: [
        {
          title: 'OpenAI release notes',
          url: 'https://openai.com/news/release-notes',
          content: 'Short snippet',
          rawContent: '# Full release notes',
          score: 0.8,
        },
      ],
    });

    const collector = createTavilyCollector({ search });

    const candidates = await collector.collect({
      topic: { id: 'topic_1', name: 'AI 大模型', keywords: ['OpenAI'] },
      days: 3,
    });

    expect(candidates[0].content).toBe('# Full release notes');
  });

  it('filters Tavily results missing a title or URL', async () => {
    const search = vi.fn().mockResolvedValue({
      results: [
        {
          title: 'No URL',
          content: 'Missing URL',
        },
        {
          url: 'https://example.com/no-title',
          content: 'Missing title',
        },
        {
          title: 'Complete result',
          url: 'https://example.com/complete',
          content: 'Complete content',
        },
      ],
    });

    const collector = createTavilyCollector({ search });

    const candidates = await collector.collect({
      topic: { id: 'topic_1', name: 'AI 大模型', keywords: ['OpenAI'] },
      days: 3,
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      title: 'Complete result',
      url: 'https://example.com/complete',
    });
  });

  it('returns no candidates when Tavily results is missing or malformed', async () => {
    const search = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ results: { title: 'Not an array' } });
    const collector = createTavilyCollector({ search });
    const input = {
      topic: { id: 'topic_1', name: 'AI 大模型', keywords: ['OpenAI'] },
      days: 3,
    };

    await expect(collector.collect(input)).resolves.toEqual([]);
    await expect(collector.collect(input)).resolves.toEqual([]);
  });

  it('defaults non-finite Tavily scores to zero', async () => {
    const search = vi.fn().mockResolvedValue({
      results: [
        {
          title: 'OpenAI release notes',
          url: 'https://openai.com/news/release-notes',
          content: 'Release notes',
          score: 'not-a-score',
        },
      ],
    });

    const collector = createTavilyCollector({ search });

    const candidates = await collector.collect({
      topic: { id: 'topic_1', name: 'AI 大模型', keywords: ['OpenAI'] },
      days: 3,
    });

    expect(candidates[0].score).toBe(0);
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

  it('returns an empty array when there are no raw candidates', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);

      expect(rawItems.saveMany([])).toEqual([]);
      expect(db.prepare('SELECT COUNT(*) AS count FROM raw_items').get()).toEqual(
        {
          count: 0,
        },
      );
    } finally {
      db.close();
    }
  });
});
