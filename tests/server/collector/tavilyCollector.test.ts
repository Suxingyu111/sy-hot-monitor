import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTavilyCollector } from '../../../src/server/collector/tavilyCollector';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';

afterEach(() => {
  vi.useRealTimers();
});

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
      keyword: { id: 'keyword_1', value: 'OpenAI' },
      recentHours: 2,
    });

    expect(search).toHaveBeenCalledWith('OpenAI latest AI news past 2 hours', {
      topic: 'news',
      days: 1,
      maxResults: 10,
      includeAnswer: true,
      includeRawContent: 'markdown',
    });
    expect(candidates[0]).toMatchObject({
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
      keyword: { id: 'keyword_1', value: 'OpenAI' },
      recentHours: 2,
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
      keyword: { id: 'keyword_1', value: 'OpenAI' },
      recentHours: 2,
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
      keyword: { id: 'keyword_1', value: 'OpenAI' },
      recentHours: 2,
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
      keyword: { id: 'keyword_1', value: 'OpenAI' },
      recentHours: 2,
    });

    expect(candidates[0].score).toBe(0);
  });

  it('filters results with known publish times outside the recent window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-03T10:00:00.000Z'));

    const search = vi.fn().mockResolvedValue({
      results: [
        {
          title: 'Recent OpenAI release',
          url: 'https://example.com/recent',
          content: 'Recent details',
          publishedDate: '2026-05-03T09:10:00.000Z',
        },
        {
          title: 'Stale OpenAI release',
          url: 'https://example.com/stale',
          content: 'Stale details',
          publishedDate: '2026-05-03T07:30:00.000Z',
        },
      ],
    });

    const collector = createTavilyCollector({ search });

    const candidates = await collector.collect({
      keyword: { id: 'keyword_1', value: 'OpenAI' },
      recentHours: 2,
    });

    expect(candidates.map((candidate) => candidate.title)).toEqual(['Recent OpenAI release']);
  });

  it('runs source-aware query templates with include domains', async () => {
    const search = vi.fn().mockResolvedValue({
      results: [
        {
          title: 'OpenAI release notes',
          url: 'https://openai.com/news/release-notes',
          content: 'Release notes',
          score: 0.8,
        },
      ],
    });
    const collector = createTavilyCollector({ search });

    const result = await collector.collect({
      source: {
        id: 'source_tavily',
        name: 'Tavily Official Domains',
        type: 'search',
        platform: 'tavily',
        url: 'tavily://official-domains',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 60,
        configJson: {
          queryTemplates: ['"{keyword}" release', '"{keyword}" changelog'],
          includeDomains: ['openai.com'],
          maxResults: 5,
          topic: 'news',
          searchDepth: 'basic',
          windowHours: 2,
        },
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '2026-05-04T00:00:00.000Z',
        updatedAt: '2026-05-04T00:00:00.000Z',
      },
      keyword: {
        id: 'keyword_1',
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T00:00:00.000Z'),
      recentHours: 2,
    });

    expect(search).toHaveBeenCalledTimes(2);
    expect(search).toHaveBeenNthCalledWith(
      1,
      '"OpenAI" release',
      expect.objectContaining({
        topic: 'news',
        searchDepth: 'basic',
        maxResults: 5,
        includeDomains: ['openai.com'],
      }),
    );
    expect(result.items[0]).toMatchObject({
      sourceId: 'source_tavily',
      sourceType: 'search',
      platform: 'tavily',
      authorityLevel: 'trusted',
    });
    expect(result.nextCursor).toEqual({ lastQueryAt: '2026-05-04T00:00:00.000Z' });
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

  it('stores platform authority external id and engagement metadata', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const rawItems = createRawItemsRepository(db);

    const saved = rawItems.saveMany([
      {
        sourceId: 'source_1',
        sourceType: 'official',
        platform: 'rss',
        authorityLevel: 'official',
        externalId: 'guid-1',
        engagementJson: { comments: 3 },
        url: 'https://openai.com/news/model-update',
        title: 'OpenAI announces a model update',
        content: 'Official details',
        collectedAt: '2026-05-04T00:00:00.000Z',
        score: 0.92,
        rawJson: { provider: 'rss' },
      },
    ]);

    expect(saved[0]).toMatchObject({
      platform: 'rss',
      authorityLevel: 'official',
      externalId: 'guid-1',
      engagementJson: { comments: 3 },
    });

    expect(
      db
        .prepare('SELECT platform, authority_level, external_id, engagement_json FROM raw_items')
        .get(),
    ).toEqual({
      platform: 'rss',
      authority_level: 'official',
      external_id: 'guid-1',
      engagement_json: JSON.stringify({ comments: 3 }),
    });

    expect(rawItems.list()).toEqual([
      expect.objectContaining({
        sourceType: 'official',
        platform: 'rss',
        authorityLevel: 'official',
        externalId: 'guid-1',
        engagementJson: { comments: 3 },
      }),
    ]);

    db.prepare('UPDATE raw_items SET engagement_json = @engagementJson WHERE id = @id').run({
      id: saved[0].id,
      engagementJson: '{malformed',
    });

    expect(rawItems.list()).toEqual([
      expect.objectContaining({
        externalId: 'guid-1',
        engagementJson: {},
      }),
    ]);

    db.close();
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
