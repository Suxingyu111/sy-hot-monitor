import { describe, expect, it, vi } from 'vitest';
import { createSearchRssCollector } from '../../../src/server/collector/searchRssCollector';
import type { SourceConfig } from '../../../src/shared/types';

const resolvePublicHost = vi.fn().mockResolvedValue(['93.184.216.34']);

function source(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_search_rss',
    name: 'Search RSS',
    type: 'search',
    platform: 'search_rss',
    url: 'https://www.bing.com/news/search',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    configJson: {},
    cursorJson: {},
    errorCount: 0,
    lastErrorMessage: '',
    enabled: true,
    createdAt: '2026-05-04T00:00:00.000Z',
    updatedAt: '2026-05-04T00:00:00.000Z',
    ...overrides,
  };
}

describe('search RSS collector', () => {
  it('renders search URLs and maps RSS news items into candidates', async () => {
    const fetchText = vi.fn().mockResolvedValue(`<?xml version="1.0"?>
      <rss version="2.0">
        <channel>
          <item>
            <guid>bing-1</guid>
            <title>OpenAI Codex launches new feature</title>
            <link>https://example.com/codex</link>
            <description>News summary</description>
            <pubDate>Mon, 04 May 2026 00:00:00 GMT</pubDate>
          </item>
        </channel>
      </rss>`);
    const collector = createSearchRssCollector({
      fetchText,
      resolveHostname: resolvePublicHost,
    });

    const result = await collector.collect({
      source: source({
        configJson: {
          provider: 'bing_news',
          urlTemplate: 'https://www.bing.com/news/search?q={query}&format=rss',
          queryTemplates: ['"{keyword}" launch'],
          maxResults: 10,
        },
      }),
      keyword: {
        id: 'keyword_codex',
        value: 'OpenAI Codex',
        matchMode: 'semantic',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T01:00:00.000Z'),
      recentHours: 24,
    });

    expect(fetchText).toHaveBeenCalledWith(
      'https://www.bing.com/news/search?q=%22OpenAI%20Codex%22%20launch&format=rss',
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      sourceId: 'source_search_rss',
      sourceType: 'search',
      platform: 'search_rss',
      authorityLevel: 'trusted',
      externalId: 'bing-1',
      title: 'OpenAI Codex launches new feature',
      url: 'https://example.com/codex',
      content: 'News summary',
      rawJson: {
        provider: 'bing_news',
        keywordId: 'keyword_codex',
        keywordValue: 'OpenAI Codex',
        query: '"OpenAI Codex" launch',
      },
    });
    expect(result.nextCursor).toEqual({ lastQueryAt: '2026-05-04T01:00:00.000Z' });
  });

  it('maps arXiv Atom entries and deduplicates repeated URLs across queries', async () => {
    const fetchText = vi.fn().mockResolvedValue(`<?xml version="1.0"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <id>http://arxiv.org/abs/2605.00001v1</id>
          <title>Agentic coding with verification</title>
          <summary>OpenAI Codex verification workflow.</summary>
          <published>2026-05-04T00:00:00Z</published>
          <updated>2026-05-04T00:10:00Z</updated>
          <author><name>Ada Example</name></author>
          <link href="http://arxiv.org/abs/2605.00001v1" rel="alternate" type="text/html" />
          <category term="cs.AI" />
        </entry>
      </feed>`);
    const collector = createSearchRssCollector({
      fetchText,
      resolveHostname: resolvePublicHost,
    });

    const result = await collector.collect({
      source: source({
        url: 'https://export.arxiv.org/api/query',
        configJson: {
          provider: 'arxiv',
          urlTemplate:
            'https://export.arxiv.org/api/query?search_query={query}&start=0&max_results=5&sortBy=submittedDate&sortOrder=descending',
          queryTemplates: ['all:"{keyword}"', 'ti:"{keyword}"'],
          maxResults: 10,
        },
      }),
      keyword: {
        id: 'keyword_agent',
        value: 'OpenAI Codex',
        matchMode: 'semantic',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T01:00:00.000Z'),
      recentHours: 24,
    });

    expect(fetchText).toHaveBeenCalledTimes(2);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      externalId: 'http://arxiv.org/abs/2605.00001v1',
      url: 'http://arxiv.org/abs/2605.00001v1',
      title: 'Agentic coding with verification',
      content: 'OpenAI Codex verification workflow.',
      publishedAt: '2026-05-04T00:00:00Z',
    });
    expect(result.items[0]?.rawJson).toMatchObject({
      provider: 'arxiv',
      authors: ['Ada Example'],
      categories: ['cs.AI'],
    });
  });

  it('continues with later query templates when one search RSS request fails', async () => {
    const fetchText = vi
      .fn()
      .mockRejectedValueOnce(new Error('RSS feed request failed: 429 Unknown Error'))
      .mockResolvedValueOnce(`<?xml version="1.0"?>
      <rss version="2.0">
        <channel>
          <item>
            <guid>bing-retry-1</guid>
            <title>OpenAI Codex ships a scanner fix</title>
            <link>https://example.com/scanner-fix</link>
            <description>Scanner reliability update</description>
            <pubDate>Mon, 04 May 2026 00:00:00 GMT</pubDate>
          </item>
        </channel>
      </rss>`);
    const collector = createSearchRssCollector({
      fetchText,
      resolveHostname: resolvePublicHost,
    });

    const result = await collector.collect({
      source: source({
        configJson: {
          provider: 'bing_news',
          urlTemplate: 'https://www.bing.com/news/search?q={query}&format=rss',
          queryTemplates: ['"{keyword}" launch', '"{keyword}" release'],
          maxResults: 10,
        },
      }),
      keyword: {
        id: 'keyword_codex',
        value: 'OpenAI Codex',
        matchMode: 'semantic',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T01:00:00.000Z'),
      recentHours: 24,
    });

    expect(fetchText).toHaveBeenCalledTimes(2);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.externalId).toBe('bing-retry-1');
    expect(result.nextCursor).toEqual({ lastQueryAt: '2026-05-04T01:00:00.000Z' });
  });

  it('throws when every search RSS query fails', async () => {
    const fetchText = vi
      .fn()
      .mockRejectedValueOnce(new Error('first request failed'))
      .mockRejectedValueOnce(new Error('second request failed'));
    const collector = createSearchRssCollector({
      fetchText,
      resolveHostname: resolvePublicHost,
    });

    await expect(
      collector.collect({
        source: source({
          configJson: {
            provider: 'bing_news',
            urlTemplate: 'https://www.bing.com/news/search?q={query}&format=rss',
            queryTemplates: ['"{keyword}" launch', '"{keyword}" release'],
          },
        }),
        keyword: {
          id: 'keyword_codex',
          value: 'OpenAI Codex',
          matchMode: 'semantic',
          enabled: true,
          createdAt: '',
          updatedAt: '',
        },
        now: new Date('2026-05-04T01:00:00.000Z'),
        recentHours: 24,
      }),
    ).rejects.toThrow('Search RSS 所有查询失败');
  });

  it('returns no items and keeps cursor when no keyword is available', async () => {
    const fetchText = vi.fn();
    const collector = createSearchRssCollector({ fetchText });

    await expect(
      collector.collect({
        source: source({ cursorJson: { lastQueryAt: 'previous' } }),
        now: new Date('2026-05-04T01:00:00.000Z'),
        recentHours: 24,
      }),
    ).resolves.toEqual({
      items: [],
      nextCursor: { lastQueryAt: 'previous' },
    });
    expect(fetchText).not.toHaveBeenCalled();
  });
});
