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
  it('searches realtime Weibo posts by keyword and filters stale posts', async () => {
    const fetchText = vi.fn().mockResolvedValue(`
      <html>
        <body>
          <div class="card-wrap" mid="fresh_mid">
            <p class="txt">OpenAI Codex 发布实时讨论，AI 编程工具更新</p>
            <p class="from"><a href="/u/ai">AI 科技号</a><a href="/123/fresh">05月04日 12:30</a></p>
            <a action-type="feed_list_forward">转发 20</a>
            <a action-type="feed_list_comment">评论 5</a>
            <a action-type="feed_list_like">赞 50</a>
          </div>
          <div class="card-wrap" mid="old_mid">
            <p class="txt">OpenAI Codex 旧讨论</p>
            <p class="from"><a href="/u/ai">AI 科技号</a><a href="/123/old">05月01日 10:00</a></p>
          </div>
          <div class="card-wrap" mid="noise_mid">
            <p class="txt">无关体育新闻</p>
            <p class="from"><a href="/u/sports">体育号</a><a href="/123/noise">05月04日 12:00</a></p>
          </div>
        </body>
      </html>`);
    const collector = createWeiboHotCollector({ fetchText });

    const result = await collector.collect({
      source: source({
        configJson: {
          mode: 'search',
          queryTemplates: ['"{keyword}"'],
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
      now: new Date('2026-05-04T13:00:00.000Z'),
      recentHours: 24,
    });

    expect(fetchText).toHaveBeenCalledOnce();
    const searchUrl = new URL(fetchText.mock.calls[0]?.[0] as string);
    expect(searchUrl.hostname).toBe('s.weibo.com');
    expect(searchUrl.searchParams.get('q')).toBe('"OpenAI Codex"');
    expect(searchUrl.searchParams.get('timescope')).toBe('custom:2026-05-03-13:2026-05-04-13');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      platform: 'weibo_hot',
      externalId: 'fresh_mid',
      title: 'OpenAI Codex 发布实时讨论，AI 编程工具更新',
      publishedAt: '2026-05-04T12:30:00.000Z',
      engagementJson: {
        reposts: 20,
        comments: 5,
        likes: 50,
      },
      rawJson: {
        provider: 'weibo_search',
        keywordValue: 'OpenAI Codex',
      },
    });
  });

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
