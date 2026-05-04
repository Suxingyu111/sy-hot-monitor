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

      seedDefaultSources(db);

      expect(createSourcesRepository(db).list()).toHaveLength(9);
    } finally {
      db.close();
    }
  });
});
