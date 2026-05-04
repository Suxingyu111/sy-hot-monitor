import { describe, expect, it } from 'vitest';
import { seedDefaultSources } from '../../../src/server/storage/defaultSources';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createSourcesRepository } from '../../../src/server/storage/sourcesRepository';

describe('default sources seeding', () => {
  it('creates the default source set only when sources are empty', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      seedDefaultSources(db);

      const sources = createSourcesRepository(db).list();

      expect(sources.map((source) => source.name)).toEqual([
        'OpenAI Blog RSS',
        'Anthropic News RSS',
        'Google DeepMind Blog RSS',
        'Hugging Face Blog RSS',
        'GitHub AI Watchlist',
        'Hacker News AI',
        'Tavily AI News',
        'Tavily 24h Backfill',
        'X/Twitter Early Signals',
        'Bing News RSS Search',
        'Google News RSS Search',
        'arXiv AI Search',
        'SearXNG Meta Search',
        'DuckDuckGo Lite Backfill',
        'Sogou Weixin Articles',
        'Bilibili AI Videos',
        'Weibo Hot Search',
      ]);
      expect(sources.map((source) => source.platform)).toEqual([
        'rss',
        'rss',
        'rss',
        'rss',
        'github',
        'hacker_news',
        'tavily',
        'tavily',
        'x',
        'search_rss',
        'search_rss',
        'search_rss',
        'searxng',
        'duckduckgo_lite',
        'sogou_weixin',
        'bilibili',
        'weibo_hot',
      ]);

      const openAiSource = sources.find((source) => source.name === 'OpenAI Blog RSS');
      expect(openAiSource?.url).toBe('https://openai.com/news/rss.xml');
      expect(openAiSource?.configJson.feedUrl).toBe('https://openai.com/news/rss.xml');

      const anthropicSource = sources.find((source) => source.name === 'Anthropic News RSS');
      expect(anthropicSource).toMatchObject({
        enabled: false,
        url: 'https://www.anthropic.com/news',
      });
      expect(anthropicSource?.configJson).toMatchObject({
        feedUnavailable: true,
        sourcePage: 'https://www.anthropic.com/news',
      });

      const deepMindSource = sources.find((source) => source.name === 'Google DeepMind Blog RSS');
      expect(deepMindSource?.url).toBe('https://deepmind.google/blog/rss.xml');
      expect(deepMindSource?.configJson.feedUrl).toBe('https://deepmind.google/blog/rss.xml');

      const huggingFaceSource = sources.find((source) => source.name === 'Hugging Face Blog RSS');
      expect(huggingFaceSource?.url).toBe('https://huggingface.co/blog/feed.xml');
      expect(huggingFaceSource?.configJson.feedUrl).toBe('https://huggingface.co/blog/feed.xml');

      const githubSource = sources.find((source) => source.name === 'GitHub AI Watchlist');
      expect(githubSource?.configJson.repos).toEqual([]);
      expect(githubSource?.configJson.exampleRepos).toEqual([
        'openai/openai-python',
        'anthropics/anthropic-sdk-typescript',
        'huggingface/transformers',
      ]);

      const backfillSource = sources.find((source) => source.name === 'Tavily 24h Backfill');
      expect(backfillSource?.scanIntervalMinutes).toBe(1440);
      expect(backfillSource?.configJson.windowHours).toBe(24);

      const xSource = sources.find((source) => source.name === 'X/Twitter Early Signals');
      expect(xSource).toMatchObject({
        enabled: false,
        platform: 'x',
        url: 'x://trusted-accounts',
        scanIntervalMinutes: 15,
      });
      expect(xSource?.configJson).toMatchObject({
        mode: 'trusted_accounts',
        maxResults: 10,
        requireLinks: true,
        excludeReplies: true,
        minStoreReliabilityScore: 45,
        minAnalysisReliabilityScore: 65,
        minMomentumAnalysisScore: 85,
        minPriorityAnalysisScore: 55,
      });
      expect(xSource?.configJson.accounts).toEqual(expect.arrayContaining([
        expect.objectContaining({
          handle: 'OpenAI',
          tier: 'official',
          domains: ['openai.com'],
        }),
        expect.objectContaining({
          handle: 'AnthropicAI',
          tier: 'official',
          domains: ['anthropic.com'],
        }),
        expect.objectContaining({
          handle: 'sama',
          tier: 'staff',
        }),
        expect.objectContaining({
          handle: 'TechCrunch',
          tier: 'media',
        }),
        expect.objectContaining({
          handle: 'MIT_CSAIL',
          tier: 'research',
        }),
        expect.objectContaining({
          handle: 'karpathy',
          tier: 'trusted',
        }),
      ]));
      expect(
        (xSource?.configJson.accounts as Array<{ tier: string }>).some(
          (account) => account.tier !== 'official',
        ),
      ).toBe(true);

      const bingSource = sources.find((source) => source.name === 'Bing News RSS Search');
      expect(bingSource).toMatchObject({
        platform: 'search_rss',
        url: 'https://www.bing.com/news/search',
        enabled: true,
      });
      expect(bingSource?.configJson).toMatchObject({
        provider: 'bing_news',
        urlTemplate: 'https://www.bing.com/news/search?q={query}&format=rss',
      });

      const googleSource = sources.find((source) => source.name === 'Google News RSS Search');
      expect(googleSource?.configJson).toMatchObject({
        provider: 'google_news',
        urlTemplate: 'https://news.google.com/rss/search?q={query}&hl=en-US&gl=US&ceid=US:en',
      });

      const arxivSource = sources.find((source) => source.name === 'arXiv AI Search');
      expect(arxivSource?.configJson).toMatchObject({
        provider: 'arxiv',
        urlTemplate:
          'https://export.arxiv.org/api/query?search_query={query}&start=0&max_results=10&sortBy=submittedDate&sortOrder=descending',
      });

      const searxngSource = sources.find((source) => source.name === 'SearXNG Meta Search');
      expect(searxngSource).toMatchObject({
        platform: 'searxng',
        enabled: false,
      });

      const duckDuckGoSource = sources.find((source) => source.name === 'DuckDuckGo Lite Backfill');
      expect(duckDuckGoSource).toMatchObject({
        platform: 'duckduckgo_lite',
        enabled: false,
      });

      const sogouSource = sources.find((source) => source.name === 'Sogou Weixin Articles');
      expect(sogouSource).toMatchObject({
        platform: 'sogou_weixin',
        enabled: false,
      });

      const bilibiliSource = sources.find((source) => source.name === 'Bilibili AI Videos');
      expect(bilibiliSource).toMatchObject({
        platform: 'bilibili',
        enabled: false,
      });

      const weiboSource = sources.find((source) => source.name === 'Weibo Hot Search');
      expect(weiboSource).toMatchObject({
        platform: 'weibo_hot',
        enabled: false,
      });
      expect(weiboSource?.configJson.sourceOnly).toBe(true);

      seedDefaultSources(db);

      expect(createSourcesRepository(db).list()).toHaveLength(17);
    } finally {
      db.close();
    }
  });

  it('backfills missing default sources without duplicating existing defaults', () => {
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
        configJson: {
          feedUrl: 'https://openai.com/news/rss.xml',
        },
        enabled: true,
      });
      sources.create({
        name: 'Custom Private Feed',
        type: 'official',
        platform: 'rss',
        url: 'https://example.com/private.xml',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 60,
        enabled: true,
      });

      seedDefaultSources(db);

      const seededSources = createSourcesRepository(db).list();
      expect(
        seededSources.filter((source) => source.name === 'OpenAI Blog RSS'),
      ).toHaveLength(1);
      expect(seededSources.some((source) => source.name === 'Custom Private Feed')).toBe(true);
      expect(seededSources.some((source) => source.name === 'Bing News RSS Search')).toBe(true);
      expect(seededSources.some((source) => source.name === 'Weibo Hot Search')).toBe(true);
      expect(seededSources).toHaveLength(18);
    } finally {
      db.close();
    }
  });
});
