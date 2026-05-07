import { describe, expect, it, vi } from 'vitest';
import type { SourceConfig } from '../../../src/shared/types';
import { createHackerNewsCollector } from '../../../src/server/collector/hackerNewsCollector';

function hackerNewsSource(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_hn',
    name: 'HN New',
    type: 'community',
    platform: 'hacker_news',
    url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
    authorityLevel: 'community',
    scanIntervalMinutes: 10,
    configJson: {},
    cursorJson: {},
    errorCount: 0,
    lastErrorMessage: '',
    enabled: true,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

describe('hacker news collector', () => {
  it('uses Hacker News updates as a high-priority incremental source when configured', async () => {
    const requestJson = vi
      .fn()
      .mockResolvedValueOnce({ items: [301, 302], profiles: ['alice'] })
      .mockResolvedValueOnce([302, 303])
      .mockResolvedValueOnce({
        id: 301,
        type: 'story',
        title: 'OpenAI realtime model discussion',
        url: 'https://openai.com/realtime',
        time: 1777852800,
        score: 80,
        descendants: 20,
      })
      .mockResolvedValueOnce({
        id: 302,
        type: 'story',
        title: 'OpenAI launches agent mode',
        url: 'https://example.com/openai-agent',
        time: 1777852800,
        score: 120,
        descendants: 50,
      })
      .mockResolvedValueOnce({
        id: 303,
        type: 'story',
        title: 'Unrelated database thread',
        url: 'https://example.com/db',
        time: 1777852800,
      });

    const collector = createHackerNewsCollector({ requestJson });
    const result = await collector.collect({
      source: hackerNewsSource({
        configJson: { includeUpdates: true, lists: ['newstories'], maxItems: 3 },
      }),
      keyword: { id: 'keyword_1', value: 'OpenAI', matchMode: 'semantic', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(requestJson).toHaveBeenNthCalledWith(1, '/updates.json');
    expect(requestJson).toHaveBeenNthCalledWith(2, '/newstories.json');
    expect(result.items.map((item) => item.externalId)).toEqual(['301', '302']);
    expect(result.nextCursor).toEqual({ seen: ['301', '302'] });
  });

  it('collects matching stories from configured story lists', async () => {
    const requestJson = vi
      .fn()
      .mockResolvedValueOnce([101, 102])
      .mockResolvedValueOnce({
        id: 101,
        type: 'story',
        title: 'OpenAI releases a coding agent',
        url: 'https://openai.com/news/agent',
        text: 'Discussion',
        time: 1777852800,
        score: 123,
        descendants: 45,
        by: 'alice',
      })
      .mockResolvedValueOnce({
        id: 102,
        type: 'story',
        title: 'Unrelated database post',
        url: 'https://example.com/db',
        time: 1777852800,
      });

    const collector = createHackerNewsCollector({ requestJson });
    const result = await collector.collect({
      source: hackerNewsSource({ configJson: { lists: ['newstories'], maxItems: 2 } }),
      keyword: { id: 'keyword_1', value: 'OpenAI', matchMode: 'semantic', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(requestJson).toHaveBeenCalledWith('/newstories.json');
    expect(requestJson).toHaveBeenCalledWith('/item/101.json');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      platform: 'hacker_news',
      sourceType: 'community',
      externalId: '101',
      engagementJson: { score: 123, comments: 45, by: 'alice' },
      url: 'https://openai.com/news/agent',
      rawJson: {
        url: 'https://openai.com/news/agent',
        discussionUrl: 'https://news.ycombinator.com/item?id=101',
      },
    });
    expect(result.nextCursor).toEqual({ seen: ['101'] });
  });

  it('falls back to newstories for invalid lists and caps maxItems to 100', async () => {
    const ids = Array.from({ length: 101 }, (_, index) => index + 1);
    const requestJson = vi.fn(async (path: string) => {
      if (path === '/newstories.json') {
        return ids;
      }

      const id = Number(path.match(/\/item\/(\d+)\.json/)?.[1]);
      return {
        id,
        type: 'story',
        title: `Story ${id}`,
        time: 1777852800,
      };
    });

    const collector = createHackerNewsCollector({ requestJson });
    const result = await collector.collect({
      source: hackerNewsSource({
        configJson: { lists: ['jobstories', ''], maxItems: 150 },
      }),
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(requestJson).toHaveBeenCalledWith('/newstories.json');
    expect(requestJson).not.toHaveBeenCalledWith('/item/101.json');
    expect(result.items).toHaveLength(100);
    expect(result.nextCursor?.seen).toHaveLength(100);
  });

  it('skips malformed unavailable stories and advances seen only for emitted candidates', async () => {
    const requestJson = vi.fn(async (path: string) => {
      if (path === '/newstories.json') {
        return [1, 2, 3, 4, 5];
      }

      const stories: Record<string, unknown> = {
        '/item/1.json': { id: 1, type: 'story', title: 'Deleted story', deleted: true },
        '/item/2.json': { id: 2, type: 'story', title: 'Dead story', dead: true },
        '/item/3.json': { id: 3, type: 'comment', text: 'OpenAI comment' },
        '/item/4.json': { id: 4, type: 'story', title: 'Database update' },
        '/item/5.json': {
          id: 5,
          type: 'story',
          title: 'OpenAI launch',
          url: 'https://openai.com/launch',
          time: Date.parse('2026-05-04T00:00:00.000Z') / 1000,
        },
      };
      return stories[path];
    });

    const collector = createHackerNewsCollector({ requestJson });
    const result = await collector.collect({
      source: hackerNewsSource({ configJson: { maxItems: 5 } }),
      keyword: { id: 'keyword_openai', value: 'OpenAI', matchMode: 'exact', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(result.items.map((item) => item.externalId)).toEqual(['5']);
    expect(result.nextCursor).toEqual({ seen: ['5'] });
  });

  it('skips item detail request failures instead of failing the whole source', async () => {
    const requestJson = vi.fn(async (path: string) => {
      if (path === '/newstories.json') {
        return [11, 12];
      }

      if (path === '/item/11.json') {
        throw new Error('Hacker News request failed for /item/11.json: fetch failed');
      }

      return {
        id: 12,
        type: 'story',
        title: 'OpenAI launch discussion',
        time: 1777852800,
      };
    });

    const collector = createHackerNewsCollector({ requestJson });
    const result = await collector.collect({
      source: hackerNewsSource({ configJson: { maxItems: 2 } }),
      keyword: { id: 'keyword_openai', value: 'OpenAI', matchMode: 'exact', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(result.items.map((item) => item.externalId)).toEqual(['12']);
    expect(result.nextCursor).toEqual({ seen: ['12'] });
  });

  it('keeps existing cursor entries and does not fetch item details for seen ids', async () => {
    const requestJson = vi
      .fn()
      .mockResolvedValueOnce([7, 8])
      .mockResolvedValueOnce({
        id: 8,
        type: 'story',
        title: 'Fresh source-only story',
        time: 1777852800,
      });

    const collector = createHackerNewsCollector({ requestJson });
    const result = await collector.collect({
      source: hackerNewsSource({
        configJson: { maxItems: 2 },
        cursorJson: { seen: ['7'] },
      }),
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(requestJson).not.toHaveBeenCalledWith('/item/7.json');
    expect(result.items.map((item) => item.externalId)).toEqual(['8']);
    expect(result.nextCursor).toEqual({ seen: ['8', '7'] });
  });

  it('uses HN discussion URL when the story has no outbound URL', async () => {
    const requestJson = vi
      .fn()
      .mockResolvedValueOnce([201])
      .mockResolvedValueOnce({
        id: 201,
        type: 'story',
        title: 'OpenAI asks HN',
        text: 'Launch discussion',
        time: 1777852800,
        score: 250,
        descendants: 70,
      });

    const collector = createHackerNewsCollector({ requestJson });
    const result = await collector.collect({
      source: hackerNewsSource({ configJson: { maxItems: 1 } }),
      keyword: { id: 'keyword_openai', value: 'OpenAI', matchMode: 'exact', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(result.items[0]).toMatchObject({
      externalId: '201',
      url: 'https://news.ycombinator.com/item?id=201',
      score: 1.5,
      rawJson: { url: undefined },
    });
  });
});
