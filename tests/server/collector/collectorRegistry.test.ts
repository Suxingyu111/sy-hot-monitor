import { describe, expect, it, vi } from 'vitest';
import { createCollectorRegistry, UnsupportedSourcePlatformError } from '../../../src/server/collector/collectorRegistry';
import { positiveInteger, stringArray } from '../../../src/server/collector/sourceConfig';
import type { SourceConfig } from '../../../src/shared/types';

function source(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_1',
    name: 'Search RSS News',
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

describe('collector registry', () => {
  it('dispatches to the collector matching the source platform', async () => {
    const searchRss = {
      platform: 'search_rss' as const,
      collect: vi.fn().mockResolvedValue({ items: [], nextCursor: { lastQueryAt: 'now' } }),
    };
    const registry = createCollectorRegistry([searchRss]);

    await expect(registry.collect({ source: source(), now: new Date('2026-05-04T00:00:00.000Z'), recentHours: 2 }))
      .resolves.toEqual({ items: [], nextCursor: { lastQueryAt: 'now' } });
    expect(searchRss.collect).toHaveBeenCalledOnce();
  });

  it('throws a recoverable unsupported platform error when no x collector is registered', async () => {
    const registry = createCollectorRegistry([]);

    await expect(registry.collect({
      source: source({ platform: 'x', url: 'x://recent-search' }),
      now: new Date('2026-05-04T00:00:00.000Z'),
      recentHours: 2,
    })).rejects.toBeInstanceOf(UnsupportedSourcePlatformError);
  });
});

describe('source config helpers', () => {
  it('returns trimmed non-empty strings from arrays', () => {
    expect(stringArray([' OpenAI ', '', 'Claude', 3])).toEqual(['OpenAI', 'Claude']);
  });

  it('returns an empty array for non-array values', () => {
    expect(stringArray('OpenAI')).toEqual([]);
  });

  it('returns positive integer numbers', () => {
    expect(positiveInteger(5, 10)).toBe(5);
  });

  it('returns fallback for non-positive, non-integer, or non-number values', () => {
    expect(positiveInteger(0, 10)).toBe(10);
    expect(positiveInteger(1.5, 10)).toBe(10);
    expect(positiveInteger('5', 10)).toBe(10);
    expect(positiveInteger(true, 10)).toBe(10);
    expect(positiveInteger(['5'], 10)).toBe(10);
    expect(positiveInteger({}, 10)).toBe(10);
  });
});
