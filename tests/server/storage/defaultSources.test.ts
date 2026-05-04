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
      ]);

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

      seedDefaultSources(db);

      expect(createSourcesRepository(db).list()).toHaveLength(8);
    } finally {
      db.close();
    }
  });
});
