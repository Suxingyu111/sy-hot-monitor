import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createRawItemEnrichmentsRepository } from '../../../src/server/storage/rawItemEnrichmentsRepository';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';
import { createKeywordsRepository } from '../../../src/server/storage/keywordsRepository';
import { createSourcesRepository } from '../../../src/server/storage/sourcesRepository';
import { createUserActionsRepository } from '../../../src/server/storage/userActionsRepository';
import type { RawCandidate } from '../../../src/shared/types';

function candidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    sourceType: 'search',
    url: 'https://openai.com/news/model-update',
    title: 'OpenAI announces a model update',
    content: 'Official model update details',
    publishedAt: '2026-05-03T07:30:00.000Z',
    collectedAt: '2026-05-03T08:00:00.000Z',
    score: 0.92,
    rawJson: { provider: 'search_rss', keywordValue: 'OpenAI' },
    ...overrides,
  };
}

const longContent =
  'Official model update details. '.repeat(30) +
  'This sentence should not be shipped in full article responses.';

describe('articles API', () => {
  it('serves compact searched articles ordered by collection time', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      const older = rawItems.saveMany([
        candidate({
          url: 'https://openai.com/news/older-model-update',
          title: 'Older AI tooling story',
          collectedAt: '2026-05-03T07:00:00.000Z',
        }),
      ])[0];
      const newer = rawItems.saveMany([
        candidate({
          title: 'Newer AI tooling story',
          content: longContent,
          collectedAt: '2026-05-03T09:00:00.000Z',
          rawJson: { provider: 'search_rss', keywordValue: 'Claude Code' },
        }),
      ])[0];

      const response = await request(createApp({ db })).get('/api/articles');

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        total: 2,
        limit: 100,
        offset: 0,
      });
      expect(response.body.items).toHaveLength(2);
      expect(response.body.items[0]).toMatchObject({
        id: newer.id,
        title: 'Newer AI tooling story',
        url: 'https://openai.com/news/model-update',
        summary: expect.stringContaining('Official model update details'),
        publishedAt: '2026-05-03T07:30:00.000Z',
        collectedAt: '2026-05-03T09:00:00.000Z',
        score: 0.92,
        keywordValue: 'Claude Code',
      });
      expect(response.body.items[0].summary.length).toBeLessThanOrEqual(283);
      expect(response.body.items[0]).not.toHaveProperty('content');
      expect(response.body.items[0]).not.toHaveProperty('rawJson');
      expect(response.body.items[1]).toMatchObject({
        id: older.id,
        title: 'Older AI tooling story',
      });
    } finally {
      db.close();
    }
  });

  it('returns paginated article result metadata and facet counts', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      rawItems.saveMany([
        candidate({
          title: 'OpenAI release notes',
          sourceType: 'official',
          platform: 'rss',
          authorityLevel: 'official',
          rawJson: { keywordValue: 'OpenAI' },
        }),
        candidate({
          url: 'https://news.ycombinator.com/item?id=1',
          title: 'HN discussion about OpenAI',
          sourceType: 'community',
          platform: 'hacker_news',
          authorityLevel: 'community',
          rawJson: { keywordValue: 'OpenAI' },
        }),
        candidate({
          url: 'https://example.com/claude',
          title: 'Claude article',
          rawJson: { keywordValue: 'Claude Code' },
        }),
      ]);

      const response = await request(createApp({ db }))
        .get('/api/articles')
        .query({
          q: 'OpenAI',
          scope: 'title',
          sort: 'relevance',
          limit: '1',
          offset: '1',
        });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        total: 2,
        limit: 1,
        offset: 1,
      });
      expect(response.body.items).toHaveLength(1);
      expect(response.body.facets.sourceGroup).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ value: 'openai', count: 1 }),
          expect.objectContaining({ value: 'hacker-news', count: 1 }),
        ]),
      );
      expect(response.body.facets.keywordValue).toEqual([
        expect.objectContaining({ value: 'OpenAI', count: 2 }),
      ]);
    } finally {
      db.close();
    }
  });

  it('hides indexed articles for disabled keywords by default', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const keywords = createKeywordsRepository(db);
      keywords.create({
        value: 'GLM',
        matchMode: 'semantic',
        enabled: true,
      });
      keywords.create({
        value: 'DeepSeek',
        matchMode: 'semantic',
        enabled: false,
      });
      const rawItems = createRawItemsRepository(db);
      const enabledItem = rawItems.saveMany([
        candidate({
          url: 'https://example.com/glm',
          title: 'GLM enabled article',
          rawJson: { keywordValue: 'GLM' },
        }),
      ])[0];
      rawItems.saveMany([
        candidate({
          url: 'https://example.com/deepseek',
          title: 'DeepSeek disabled article',
          collectedAt: '2026-05-03T09:00:00.000Z',
          rawJson: { keywordValue: 'DeepSeek' },
        }),
      ]);

      const response = await request(createApp({ db })).get('/api/articles');

      expect(response.status).toBe(200);
      expect(response.body.total).toBe(1);
      expect(response.body.allTotal).toBe(2);
      expect(response.body.hiddenByKeywordTotal).toBe(1);
      expect(response.body.keywordVisibility).toBe('enabled');
      expect(response.body.items).toEqual([
        expect.objectContaining({
          id: enabledItem?.id,
          title: 'GLM enabled article',
          keywordValue: 'GLM',
        }),
      ]);
      expect(response.body.facets.keywordValue).toEqual([
        expect.objectContaining({ value: 'GLM', count: 1 }),
      ]);

      const allResponse = await request(createApp({ db }))
        .get('/api/articles')
        .query({ keywordVisibility: 'all' });

      expect(allResponse.status).toBe(200);
      expect(allResponse.body.total).toBe(2);
      expect(allResponse.body.allTotal).toBe(2);
      expect(allResponse.body.hiddenByKeywordTotal).toBe(1);
      expect(allResponse.body.keywordVisibility).toBe('all');
      expect(allResponse.body.items.map((item: { title: string }) => item.title)).toEqual(
        expect.arrayContaining([
          'DeepSeek disabled article',
          'GLM enabled article',
        ]),
      );
    } finally {
      db.close();
    }
  });

  it('filters indexed articles by saved action and full text availability', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      const savedWithFullText = rawItems.saveMany([
        candidate({
          title: 'Saved full text article',
          url: 'https://example.com/saved-full-text',
        }),
      ])[0];
      rawItems.saveMany([
        candidate({
          title: 'Saved missing full text article',
          url: 'https://example.com/saved-missing-full-text',
        }),
      ]);
      createRawItemEnrichmentsRepository(db).upsert({
        rawItemId: savedWithFullText.id as string,
        fullText: 'Full text body',
        status: 'success',
        metadataJson: {},
      });
      createUserActionsRepository(db).setAction({
        targetType: 'raw_item',
        targetId: savedWithFullText.id as string,
        action: 'saved',
        enabled: true,
      });

      const response = await request(createApp({ db }))
        .get('/api/articles')
        .query({ action: 'saved', hasFullText: 'true' });

      expect(response.status).toBe(200);
      expect(response.body.total).toBe(1);
      expect(response.body.items[0]).toMatchObject({
        id: savedWithFullText.id,
        title: 'Saved full text article',
      });
    } finally {
      db.close();
    }
  });

  it('labels articles with the source that scanned them', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const source = createSourcesRepository(db).create({
        name: 'HN New',
        type: 'community',
        platform: 'hacker_news',
        url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
        authorityLevel: 'community',
        scanIntervalMinutes: 10,
        enabled: true,
      });
      createRawItemsRepository(db).saveMany([
        candidate({
          sourceId: source.id,
          sourceType: source.type,
          platform: source.platform,
          authorityLevel: source.authorityLevel,
        }),
      ]);

      const response = await request(createApp({ db })).get('/api/articles');

      expect(response.status).toBe(200);
      expect(response.body.items[0]).toMatchObject({
        sourceId: source.id,
        sourceName: 'HN New',
      });
    } finally {
      db.close();
    }
  });

  it('returns enrichment summaries and action state for compact article cards', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItem = createRawItemsRepository(db).saveMany([
        candidate({
          title: 'Collector title',
          content: 'Collector content',
          engagementJson: {
            likes: 12,
            replies: 3,
            nested: { ignored: true },
            empty: null,
          },
        }),
      ])[0];
      createRawItemEnrichmentsRepository(db).upsert({
        rawItemId: rawItem.id as string,
        fullText: 'Full article body for preview',
        author: 'Example Author',
        siteName: 'Example Site',
        status: 'success',
        metadataJson: {},
        fetchedAt: '2026-05-03T08:00:05.000Z',
      });
      createUserActionsRepository(db).setAction({
        targetType: 'raw_item',
        targetId: rawItem.id as string,
        action: 'saved',
        enabled: true,
      });

      const response = await request(createApp({ db })).get('/api/articles');

      expect(response.status).toBe(200);
      expect(response.body.items[0]).toMatchObject({
        enrichment: {
          author: 'Example Author',
          siteName: 'Example Site',
          status: 'success',
          fullTextPreview: 'Full article body for preview',
        },
        actionState: { read: false, saved: true, ignored: false },
        engagementSummary: {
          metrics: { likes: 12, replies: 3 },
        },
      });
      expect(response.body.items[0].engagementSummary.metrics).not.toHaveProperty('nested');
      expect(response.body.items[0].engagementSummary.metrics).not.toHaveProperty('empty');
      expect(response.body.items[0].enrichment).not.toHaveProperty('fullText');
    } finally {
      db.close();
    }
  });

  it('returns a single article detail with full text on demand', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItem = createRawItemsRepository(db).saveMany([
        candidate({
          title: 'Detail article',
          content: 'Compact collector content',
          engagementJson: { views: 1200, likes: 44 },
        }),
      ])[0];
      createRawItemEnrichmentsRepository(db).upsert({
        rawItemId: rawItem.id as string,
        fullText: 'Full article body. '.repeat(40),
        excerpt: 'Article excerpt from enrichment',
        author: 'Detail Author',
        siteName: 'Detail Site',
        status: 'success',
        metadataJson: { section: 'research' },
        fetchedAt: '2026-05-03T08:00:05.000Z',
      });
      createUserActionsRepository(db).setAction({
        targetType: 'raw_item',
        targetId: rawItem.id as string,
        action: 'read',
        enabled: true,
      });

      const response = await request(createApp({ db })).get(`/api/articles/${rawItem.id}`);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id: rawItem.id,
        title: 'Detail article',
        summary: 'Compact collector content',
        enrichment: {
          excerpt: 'Article excerpt from enrichment',
          fullText: expect.stringContaining('Full article body. Full article body.'),
          fullTextPreview: expect.stringContaining('Full article body.'),
          author: 'Detail Author',
          siteName: 'Detail Site',
          status: 'success',
          metadataJson: { section: 'research' },
        },
        actionState: { read: true, saved: false, ignored: false },
        engagementSummary: {
          metrics: { views: 1200, likes: 44 },
        },
      });
    } finally {
      db.close();
    }
  });

  it('returns 404 for missing article detail', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const response = await request(createApp({ db })).get('/api/articles/raw_missing');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: {
          code: 'ARTICLE_NOT_FOUND',
          message: '文章不存在',
        },
      });
    } finally {
      db.close();
    }
  });

  it('hides ignored articles from the default list', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      const visible = rawItems.saveMany([
        candidate({
          title: 'Visible story',
          url: 'https://example.com/visible',
        }),
      ])[0];
      const ignored = rawItems.saveMany([
        candidate({
          title: 'Ignored story',
          url: 'https://example.com/ignored',
        }),
      ])[0];
      createUserActionsRepository(db).setAction({
        targetType: 'raw_item',
        targetId: ignored.id as string,
        action: 'ignored',
        enabled: true,
      });

      const response = await request(createApp({ db })).get('/api/articles');

      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { id: string }) => item.id)).toEqual([
        visible.id,
      ]);
    } finally {
      db.close();
    }
  });

  it('applies the article limit after excluding ignored items', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      const olderVisible = rawItems.saveMany([
        candidate({
          title: 'Older visible story',
          url: 'https://example.com/older-visible',
          collectedAt: '2026-05-03T08:00:00.000Z',
        }),
      ])[0];
      const newerIgnored = rawItems.saveMany([
        candidate({
          title: 'Newer ignored story',
          url: 'https://example.com/newer-ignored',
          collectedAt: '2026-05-03T09:00:00.000Z',
        }),
      ])[0];
      createUserActionsRepository(db).setAction({
        targetType: 'raw_item',
        targetId: newerIgnored.id as string,
        action: 'ignored',
        enabled: true,
      });

      const response = await request(createApp({ db }))
        .get('/api/articles')
        .query({ limit: '1' });

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({
        id: olderVisible.id,
        title: 'Older visible story',
      });
    } finally {
      db.close();
    }
  });

  it('searches articles by title content url and keyword metadata', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      rawItems.saveMany([
        candidate({
          title: 'OpenAI release notes',
          content: 'Model capability update',
          rawJson: { provider: 'search_rss', keywordValue: 'OpenAI' },
        }),
        candidate({
          url: 'https://anthropic.com/news/claude-code',
          title: 'Anthropic developer workflow',
          content: 'Agent terminal workflows',
          rawJson: { provider: 'search_rss', keywordValue: 'Claude Code' },
        }),
      ]);

      const response = await request(createApp({ db })).get(
        '/api/articles?q=Claude%20Code',
      );

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({
        title: 'Anthropic developer workflow',
        url: 'https://anthropic.com/news/claude-code',
        summary: 'Agent terminal workflows',
        keywordValue: 'Claude Code',
      });
    } finally {
      db.close();
    }
  });

  it('filters articles by platform and freshness then sorts by score', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      rawItems.saveMany([
        candidate({
          title: 'Low score RSS story',
          url: 'https://openai.com/news/low-score',
          platform: 'rss',
          authorityLevel: 'official',
          freshnessStatus: 'fresh',
          score: 0.4,
        }),
        candidate({
          title: 'High score RSS story',
          url: 'https://openai.com/news/high-score',
          platform: 'rss',
          authorityLevel: 'official',
          freshnessStatus: 'fresh',
          score: 0.95,
        }),
        candidate({
          title: 'High score HN story',
          url: 'https://news.ycombinator.com/item?id=1',
          platform: 'hacker_news',
          authorityLevel: 'community',
          freshnessStatus: 'fresh',
          score: 0.99,
        }),
      ]);

      const response = await request(createApp({ db }))
        .get('/api/articles')
        .query({
          platform: 'rss',
          freshnessStatus: 'fresh',
          minScore: '0.5',
          sort: 'score',
          direction: 'desc',
        });

      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { title: string }) => item.title)).toEqual([
        'High score RSS story',
      ]);
    } finally {
      db.close();
    }
  });

  it('filters articles by platform group', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      rawItems.saveMany([
        candidate({
          title: 'Google channel story',
          url: 'https://news.google.com/rss/articles/google-ai',
          platform: 'search_rss',
          rawJson: { provider: 'google_news', keywordValue: 'Gemini' },
        }),
        candidate({
          title: 'Bing channel story',
          url: 'https://www.bing.com/news/search?q=ai',
          platform: 'search_rss',
          rawJson: { provider: 'bing_news', keywordValue: 'Gemini' },
        }),
      ]);

      const response = await request(createApp({ db }))
        .get('/api/articles')
        .query({ sourceGroup: 'google' });

      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { title: string }) => item.title)).toEqual([
        'Google channel story',
      ]);
    } finally {
      db.close();
    }
  });

  it('filters articles by keyword value', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      rawItems.saveMany([
        candidate({
          title: 'OpenAI keyword story',
          rawJson: { provider: 'google_news', keywordValue: 'OpenAI' },
        }),
        candidate({
          title: 'Claude keyword story',
          url: 'https://anthropic.com/news/claude-code-keyword',
          rawJson: { provider: 'google_news', keywordValue: 'Claude Code' },
        }),
      ]);

      const response = await request(createApp({ db }))
        .get('/api/articles')
        .query({ keywordValue: 'Claude Code' });

      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { title: string }) => item.title)).toEqual([
        'Claude keyword story',
      ]);
      expect(response.body.items[0]).toMatchObject({
        keywordValue: 'Claude Code',
      });
    } finally {
      db.close();
    }
  });

  it('filters articles by collected time range', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db);
      rawItems.saveMany([
        candidate({
          title: 'Older item',
          url: 'https://example.com/older',
          collectedAt: '2026-05-03T07:00:00.000Z',
        }),
        candidate({
          title: 'Newer item',
          url: 'https://example.com/newer',
          collectedAt: '2026-05-03T10:00:00.000Z',
        }),
      ]);

      const response = await request(createApp({ db }))
        .get('/api/articles')
        .query({
          collectedAfter: '2026-05-03T09:00:00.000Z',
        });

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({ title: 'Newer item' });
    } finally {
      db.close();
    }
  });

  it('does not expose the removed summary report endpoint', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const response = await request(createApp({ db })).get(
        '/api/reports/latest',
      );

      expect(response.status).toBe(404);
    } finally {
      db.close();
    }
  });
});
