import { describe, expect, it } from 'vitest';
import { groupCandidates } from '../../../src/server/analysis/dedupe';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createCandidateGroupsRepository } from '../../../src/server/storage/candidateGroupsRepository';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';

function rawCandidate(overrides: {
  url: string;
  title: string;
  platform?: 'x' | 'rss' | 'search_rss';
  score?: number;
}) {
  return {
    sourceType: 'search' as const,
    platform: overrides.platform ?? 'search_rss',
    authorityLevel: 'trusted' as const,
    url: overrides.url,
    title: overrides.title,
    content: 'OpenAI release details',
    publishedAt: '2026-05-04T00:00:00.000Z',
    collectedAt: '2026-05-04T00:05:00.000Z',
    score: overrides.score ?? 0.8,
    rawJson: { keywordValue: 'OpenAI' },
  };
}

describe('candidate groups repository', () => {
  it('queues pending groups with grouped raw item ids and marks analyzed groups', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      const candidateGroups = createCandidateGroupsRepository(db);
      const firstRawItem = rawItems.saveMany([
        rawCandidate({
          url: 'https://example.com/openai-release',
          title: 'OpenAI ships a new model',
          score: 0.7,
        }),
      ])[0];

      const secondRawItem = rawItems.saveMany([
        rawCandidate({
          url: 'https://mirror.example.com/openai-release',
          title: 'OpenAI ships a new model',
          platform: 'x',
          score: 0.9,
        }),
      ])[0];

      candidateGroups.upsertPendingGroups(
        groupCandidates([firstRawItem, secondRawItem]),
        new Date('2026-05-04T00:10:00.000Z'),
      );

      const pending = candidateGroups.listPending({
        now: new Date('2026-05-04T00:30:00.000Z'),
        limit: 10,
      });

      expect(pending).toHaveLength(1);
      expect(pending[0]).toMatchObject({
        title: 'OpenAI ships a new model',
        status: 'pending',
        rawItemIds: [firstRawItem.id, secondRawItem.id],
        sourcePlatforms: ['search_rss', 'x'],
        analysisAttempts: 0,
      });

      candidateGroups.markAnalyzed(pending[0].groupKey, new Date('2026-05-04T00:35:00.000Z'));

      expect(candidateGroups.listPending({
        now: new Date('2026-05-04T00:40:00.000Z'),
        limit: 10,
      })).toEqual([]);
    } finally {
      db.close();
    }
  });
});
