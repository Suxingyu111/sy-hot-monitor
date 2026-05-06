import { describe, expect, it, vi } from 'vitest';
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

      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-05-06T10:05:10.000Z'));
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
      const firstRow = db
        .prepare(
          `SELECT
            created_at,
            updated_at
          FROM raw_item_enrichments
          WHERE raw_item_id = @rawItemId`,
        )
        .get({ rawItemId: rawItem.id }) as {
          created_at: string;
          updated_at: string;
        };

      vi.setSystemTime(new Date('2026-05-06T10:10:00.000Z'));
      enrichments.upsert({
        rawItemId: rawItem.id as string,
        canonicalUrl: 'https://example.com/updated',
        extractedTitle: 'Updated extracted title',
        fullText: 'Updated article text',
        status: 'success',
        metadataJson: { provider: 'reader' },
        fetchedAt: '2026-05-06T10:10:00.000Z',
        contentFingerprint: 'def456',
      });
      const updatedRow = db
        .prepare(
          `SELECT
            created_at,
            updated_at,
            resolved_url,
            author,
            published_at,
            published_at_source
          FROM raw_item_enrichments
          WHERE raw_item_id = @rawItemId`,
        )
        .get({ rawItemId: rawItem.id }) as {
          created_at: string;
          updated_at: string;
          resolved_url: string | null;
          author: string | null;
          published_at: string | null;
          published_at_source: string | null;
        };

      const summary = enrichments.findSummaryByRawItemIds([rawItem.id as string]).get(rawItem.id as string);

      expect(updatedRow.created_at).toBe(firstRow.created_at);
      expect(updatedRow.updated_at).not.toBe(firstRow.updated_at);
      expect(updatedRow).toMatchObject({
        resolved_url: null,
        author: null,
        published_at: null,
        published_at_source: null,
      });
      expect(summary).toMatchObject({
        canonicalUrl: 'https://example.com/updated',
        extractedTitle: 'Updated extracted title',
        resolvedUrl: undefined,
        author: undefined,
        publishedAt: undefined,
        publishedAtSource: undefined,
        metadataJson: { provider: 'reader' },
        status: 'success',
        errorMessage: undefined,
        fetchedAt: '2026-05-06T10:10:00.000Z',
        contentFingerprint: 'def456',
        missingReasons: ['metadata_missing'],
      });
      expect(summary?.fullTextPreview?.length).toBeLessThanOrEqual(603);
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('returns an empty summary map for empty ids', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      expect(createRawItemEnrichmentsRepository(db).findSummaryByRawItemIds([])).toEqual(new Map());
    } finally {
      db.close();
    }
  });

  it('parses invalid or non-object metadata as an empty object', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItem = createRawItemsRepository(db).saveMany([candidate()])[0];
      const enrichments = createRawItemEnrichmentsRepository(db);
      enrichments.upsert({
        rawItemId: rawItem.id as string,
        status: 'success',
        fullText: 'Readable text',
        publishedAt: '2026-05-06T09:59:00.000Z',
      });

      db.prepare(
        `UPDATE raw_item_enrichments
        SET metadata_json = @metadataJson
        WHERE raw_item_id = @rawItemId`,
      ).run({ rawItemId: rawItem.id, metadataJson: '{bad json' });
      expect(enrichments.findSummaryByRawItemIds([rawItem.id as string]).get(rawItem.id as string)?.metadataJson).toEqual({});

      db.prepare(
        `UPDATE raw_item_enrichments
        SET metadata_json = @metadataJson
        WHERE raw_item_id = @rawItemId`,
      ).run({ rawItemId: rawItem.id, metadataJson: '["array"]' });
      expect(enrichments.findSummaryByRawItemIds([rawItem.id as string]).get(rawItem.id as string)?.metadataJson).toEqual({});
    } finally {
      db.close();
    }
  });

  it('marks failed status and blank full text as missing reasons', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItem = createRawItemsRepository(db).saveMany([candidate()])[0];
      const enrichments = createRawItemEnrichmentsRepository(db);
      enrichments.upsert({
        rawItemId: rawItem.id as string,
        status: 'fetch_failed',
        errorMessage: 'network failed',
        fullText: '   ',
      });

      const summary = enrichments.findSummaryByRawItemIds([rawItem.id as string]).get(rawItem.id as string);
      expect(summary).toMatchObject({
        fullTextPreview: undefined,
        missingReasons: ['fetch_failed', 'metadata_missing', 'extract_failed'],
      });
    } finally {
      db.close();
    }
  });

  it('keeps 600 character previews unchanged and truncates 601 characters with ellipsis', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [exactItem, longItem] = createRawItemsRepository(db).saveMany([
        candidate({ url: 'https://example.com/exact' }),
        candidate({ url: 'https://example.com/long' }),
      ]);
      const enrichments = createRawItemEnrichmentsRepository(db);
      enrichments.upsert({
        rawItemId: exactItem.id as string,
        status: 'success',
        publishedAt: '2026-05-06T09:59:00.000Z',
        fullText: 'a'.repeat(600),
      });
      enrichments.upsert({
        rawItemId: longItem.id as string,
        status: 'success',
        publishedAt: '2026-05-06T09:59:00.000Z',
        fullText: 'b'.repeat(601),
      });

      const summaries = enrichments.findSummaryByRawItemIds([
        exactItem.id as string,
        longItem.id as string,
      ]);
      expect(summaries.get(exactItem.id as string)?.fullTextPreview).toBe('a'.repeat(600));
      expect(summaries.get(longItem.id as string)?.fullTextPreview).toHaveLength(603);
      expect(summaries.get(longItem.id as string)?.fullTextPreview?.endsWith('...')).toBe(true);
    } finally {
      db.close();
    }
  });
});
