import { describe, expect, it, vi } from 'vitest';
import { createWeiboHotCollector } from '../../../src/server/collector/weiboHotCollector';
import type { SourceConfig } from '../../../src/shared/types';

function source(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_weibo',
    name: 'Weibo Hot',
    type: 'community',
    platform: 'weibo_hot',
    url: 'https://weibo.com/ajax/statuses/hot_band',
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

describe('Weibo hot collector', () => {
  it('maps hot band items and filters by keyword when present', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      ok: 1,
      data: {
        band_list: [
          {
            word: 'OpenAI Codex 发布',
            note: 'OpenAI Codex 发布',
            raw_hot: 1737081,
            realpos: 1,
            category: '科技',
            onboard_time: 1777896000,
          },
          {
            word: '体育新闻',
            note: '体育新闻',
            raw_hot: 100,
            realpos: 2,
          },
        ],
      },
    });
    const collector = createWeiboHotCollector({ requestJson });

    const result = await collector.collect({
      source: source({ configJson: { maxResults: 20 } }),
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

    expect(requestJson).toHaveBeenCalledWith('https://weibo.com/ajax/statuses/hot_band');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      platform: 'weibo_hot',
      externalId: 'OpenAI Codex 发布',
      title: 'OpenAI Codex 发布',
      url: 'https://s.weibo.com/weibo?q=OpenAI%20Codex%20%E5%8F%91%E5%B8%83',
      score: 1737081,
      engagementJson: {
        rawHot: 1737081,
        rank: 1,
        category: '科技',
      },
      rawJson: {
        provider: 'weibo_hot',
        keywordValue: 'OpenAI Codex',
      },
    });
  });

  it('also supports side hotSearch realtime response shape', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      ok: 1,
      data: {
        realtime: [
          {
            word: 'Claude Code 新功能',
            note: 'Claude Code 新功能',
            num: 5000,
            realpos: 3,
          },
        ],
      },
    });
    const collector = createWeiboHotCollector({ requestJson });

    const result = await collector.collect({
      source: source({ url: 'https://weibo.com/ajax/side/hotSearch' }),
      now: new Date('2026-05-04T01:00:00.000Z'),
      recentHours: 24,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      title: 'Claude Code 新功能',
      score: 5000,
    });
  });
});
