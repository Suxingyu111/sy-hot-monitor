import { describe, expect, it, vi } from 'vitest';
import { createConfiguredTavilyCollector } from '../../../src/server/collector/tavilyCollector';
import type { SourceCollectInput } from '../../../src/server/collector/sourceCollector';
import type { SourceConfig } from '../../../src/shared/types';

function createInput(): SourceCollectInput {
  const source: SourceConfig = {
    id: 'source_tavily',
    name: 'Tavily AI News',
    type: 'search',
    platform: 'tavily',
    url: 'tavily://ai-news',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    configJson: {},
    cursorJson: {},
    errorCount: 0,
    lastErrorMessage: '',
    enabled: true,
    createdAt: '2026-05-04T00:00:00.000Z',
    updatedAt: '2026-05-04T00:00:00.000Z',
  };

  return {
    source,
    keyword: {
      id: 'keyword_openai',
      value: 'OpenAI',
      matchMode: 'semantic',
      enabled: true,
      createdAt: '2026-05-04T00:00:00.000Z',
      updatedAt: '2026-05-04T00:00:00.000Z',
    },
    now: new Date('2026-05-04T00:00:00.000Z'),
    recentHours: 2,
  };
}

describe('configured Tavily collector', () => {
  it('keeps tavily registered as a source-aware failing collector without api key', async () => {
    const collector = createConfiguredTavilyCollector(undefined);

    expect(collector.platform).toBe('tavily');
    await expect(collector.collect(createInput())).rejects.toThrow(
      'TAVILY_API_KEY 未配置，Tavily 来源暂不可用',
    );
  });

  it('returns a source-aware failing collector when Tavily init throws without leaking the key', async () => {
    const collector = createConfiguredTavilyCollector('tvly-secret-key', () => {
      throw new Error('init failed for tvly-secret-key');
    });

    expect(collector.platform).toBe('tavily');
    await expect(collector.collect(createInput())).rejects.toThrow(
      'Tavily 初始化失败：init failed for [redacted]',
    );
  });

  it('creates the real Tavily collector when api key initialization succeeds', async () => {
    const search = vi.fn().mockResolvedValue({ results: [] });
    const collector = createConfiguredTavilyCollector('tvly-secret-key', () => ({
      search,
    }));

    const result = await collector.collect(createInput());

    expect(result).toEqual({
      items: [],
      nextCursor: { lastQueryAt: '2026-05-04T00:00:00.000Z' },
    });
    expect(search).toHaveBeenCalled();
  });
});
