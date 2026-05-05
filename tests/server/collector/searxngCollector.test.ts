import { describe, expect, it, vi } from 'vitest';
import { createSearxngCollector } from '../../../src/server/collector/searxngCollector';
import type { SourceConfig } from '../../../src/shared/types';

function source(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_searxng',
    name: 'SearXNG',
    type: 'search',
    platform: 'searxng',
    url: 'http://127.0.0.1:8080/search',
    authorityLevel: 'community',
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

describe('SearXNG collector', () => {
  it('queries JSON search API and maps results into candidates', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      results: [
        {
          title: 'OpenAI Codex update',
          url: 'https://example.com/codex',
          content: 'SearXNG result summary',
          engine: 'duckduckgo',
          category: 'general',
          score: 0.87,
          publishedDate: '2026-05-04',
        },
      ],
    });
    const collector = createSearxngCollector({ requestJson });

    const result = await collector.collect({
      source: source({
        configJson: {
          baseUrl: 'http://127.0.0.1:8080',
          engines: ['duckduckgo', 'bing'],
          categories: ['general', 'news'],
          language: 'zh-CN',
          timeRange: 'day',
          pages: 2,
          maxResults: 10,
          queryTemplates: ['"{keyword}" release'],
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

    expect(requestJson).toHaveBeenCalledTimes(2);
    const firstUrl = new URL(requestJson.mock.calls[0]?.[0] as string);
    expect(firstUrl.pathname).toBe('/search');
    expect(firstUrl.searchParams.get('q')).toBe('"OpenAI Codex" release');
    expect(firstUrl.searchParams.get('format')).toBe('json');
    expect(firstUrl.searchParams.get('engines')).toBe('duckduckgo,bing');
    expect(firstUrl.searchParams.get('categories')).toBe('general,news');
    expect(firstUrl.searchParams.get('language')).toBe('zh-CN');
    expect(firstUrl.searchParams.get('time_range')).toBe('day');
    expect(firstUrl.searchParams.get('pageno')).toBe('1');

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      sourceId: 'source_searxng',
      sourceType: 'search',
      platform: 'searxng',
      title: 'OpenAI Codex update',
      url: 'https://example.com/codex',
      content: 'SearXNG result summary',
      publishedAt: '2026-05-04',
      score: 0.87,
      rawJson: {
        provider: 'searxng',
        engine: 'duckduckgo',
        category: 'general',
        keywordValue: 'OpenAI Codex',
      },
    });
    expect(result.nextCursor).toEqual({ lastQueryAt: '2026-05-04T01:00:00.000Z' });
  });

  it('throws only when every query page fails', async () => {
    const requestJson = vi.fn().mockRejectedValue(new Error('SearXNG down'));
    const collector = createSearxngCollector({ requestJson });

    await expect(
      collector.collect({
        source: source(),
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
    ).rejects.toThrow('SearXNG source source_searxng failed all');
  });

  it('drops SearXNG results outside the realtime window', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      results: [
        {
          title: 'OpenAI Codex old update',
          url: 'https://example.com/old',
          content: 'OpenAI Codex old summary',
          publishedDate: '2026-05-01',
        },
        {
          title: 'OpenAI Codex fresh update',
          url: 'https://example.com/fresh',
          content: 'OpenAI Codex fresh summary',
          publishedDate: '2026-05-04',
        },
      ],
    });
    const collector = createSearxngCollector({ requestJson });

    const result = await collector.collect({
      source: source({ configJson: { queryTemplates: ['"{keyword}" release'] } }),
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

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.url).toBe('https://example.com/fresh');
  });
});
