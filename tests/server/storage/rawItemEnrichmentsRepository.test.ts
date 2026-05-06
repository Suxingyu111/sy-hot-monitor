import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';
import { createRawItemEnrichmentsRepository } from '../../../src/server/storage/rawItemEnrichmentsRepository';
import type { RawCandidate } from '../../../src/shared/types';

function candidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    sourceType: 'search',
    platform: 'search_rss',
    url: 'https://example.com/news',
    title: 'OpenAI model story',
    content: 'Collector summary',
    publishedAt: '2026-05-06T10:00:00.000Z',
    collectedAt: '2026-05-06T10:05:00.000Z',
    score: 0.7,
    rawJson: {},
    ...overrides,
  };
}

describe('raw item enrichments repository', () => {
  it('upserts enrichment records and returns preview summaries', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItem = createRawItemsRepository(db).saveMany([candidate()])[0];
      const enrichments = createRawItemEnrichmentsRepository(db);

      enrichments.upsert({
        rawItemId: rawItem.id as string,
        canonicalUrl: 'https://example.com/news',
        resolvedUrl: 'https://example.com/news',
        extractedTitle: 'Extracted OpenAI model story',
        excerpt: 'Short extracted excerpt',
        fullText: 'Full extracted article text. '.repeat(80),
        author: 'OpenAI',
        siteName: 'Example News',
        language: 'en',
        imageUrl: 'https://example.com/image.jpg',
        publishedAt: '2026-05-06T09:59:00.000Z',
        publishedAtSource: 'json-ld.datePublished',
        metadataJson: { provider: 'json-ld' },
        status: 'success',
        errorMessage: '',
        fetchedAt: '2026-05-06T10:05:10.000Z',
        contentFingerprint: 'abc123',
      });

      const summary = enrichments.findSummaryByRawItemIds([rawItem.id as string]).get(rawItem.id as string);

      expect(summary).toMatchObject({
        canonicalUrl: 'https://example.com/news',
        extractedTitle: 'Extracted OpenAI model story',
        author: 'OpenAI',
        siteName: 'Example News',
        publishedAt: '2026-05-06T09:59:00.000Z',
        publishedAtSource: 'json-ld.datePublished',
        status: 'success',
        missingReasons: [],
      });
      expect(summary?.fullTextPreview?.length).toBeLessThanOrEqual(603);
    } finally {
      db.close();
    }
  });
});
