import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';
import type { RawCandidate } from '../../../src/shared/types';

function candidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    sourceType: 'search',
    platform: 'search_rss',
    url: 'https://example.com/news?id=1&utm_source=x',
    title: 'OpenAI announces realtime model updates',
    content: 'OpenAI released realtime model updates for developers.',
    publishedAt: '2026-05-04T10:00:00.000Z',
    collectedAt: '2026-05-04T12:00:00.000Z',
    score: 0.9,
    rawJson: {},
    ...overrides,
  };
}

describe('raw items repository dedupe metadata', () => {
  it('stores canonical dedupe metadata and ignores duplicate canonical urls', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);

      const saved = rawItems.saveMany([
        candidate(),
        candidate({
          url: 'https://example.com/news?id=1&utm_campaign=y',
          title: 'Different source title for the same article',
        }),
      ]);

      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({
        dedupeKey: 'https://example.com/news?id=1',
        publishedAt: '2026-05-04T10:00:00.000Z',
        publishedAtPrecision: 'exact',
        freshnessStatus: 'fresh',
      });
      expect(
        db
          .prepare(
            `SELECT
              dedupe_key,
              content_fingerprint,
              published_at_precision,
              freshness_status
            FROM raw_items`,
          )
          .all(),
      ).toEqual([
        {
          dedupe_key: 'https://example.com/news?id=1',
          content_fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
          published_at_precision: 'exact',
          freshness_status: 'fresh',
        },
      ]);

      expect(rawItems.saveMany([candidate({ url: 'https://example.com/news?id=1' })])).toEqual([]);
      expect(db.prepare('SELECT COUNT(*) AS count FROM raw_items').get()).toEqual({ count: 1 });
    } finally {
      db.close();
    }
  });

  it('hides legacy x items from article lists when the stored title and content do not contain the configured keyword', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);

      rawItems.saveMany([
        candidate({
          platform: 'x',
          url: 'https://x.com/OpenAI/status/1',
          externalId: '1',
          title: '@OpenAI: Codex helps with pull requests',
          content: 'Codex helps with pull requests',
          rawJson: { keywordValue: 'OpenAI' },
        }),
        candidate({
          platform: 'x',
          url: 'https://x.com/OpenAI/status/2',
          externalId: '2',
          title: '@OpenAI: OpenAI updates developer tools',
          content: 'OpenAI updates developer tools',
          rawJson: { keywordValue: 'OpenAI' },
        }),
        candidate({
          platform: 'search_rss',
          url: 'https://example.com/other',
          title: 'Codex article from search source',
          content: 'Search source results are not filtered by X keyword rules.',
          rawJson: { keywordValue: 'OpenAI' },
        }),
      ]);

      expect(rawItems.list().map((item) => item.url).sort()).toEqual([
        'https://example.com/other',
        'https://x.com/OpenAI/status/2',
      ]);
      expect(rawItems.list({ query: 'Codex' }).map((item) => item.url)).toEqual([
        'https://example.com/other',
      ]);
    } finally {
      db.close();
    }
  });

  it('keeps source-only official x posts visible even when no keyword is attached', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);

      rawItems.saveMany([
        candidate({
          platform: 'x',
          url: 'https://x.com/OpenAI/status/3',
          externalId: '3',
          title: '@OpenAI: Introducing a faster realtime model',
          content: 'Introducing a faster realtime model for developers',
          rawJson: {
            contentFilter: {
              matched: true,
              mode: 'source_only',
              matchedTerms: [],
            },
          },
        }),
      ]);

      expect(rawItems.list().map((item) => item.url)).toEqual([
        'https://x.com/OpenAI/status/3',
      ]);
    } finally {
      db.close();
    }
  });
});
