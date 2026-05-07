import { describe, expect, it, vi } from 'vitest';
import { createBilibiliCollector } from '../../../src/server/collector/bilibiliCollector';
import type { SourceConfig } from '../../../src/shared/types';

function source(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_bilibili',
    name: 'Bilibili Search',
    type: 'community',
    platform: 'bilibili',
    url: 'https://api.bilibili.com/x/web-interface/wbi/search/type',
    authorityLevel: 'community',
    scanIntervalMinutes: 120,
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

describe('Bilibili collector', () => {
  it('signs WBI search params and maps video results', async () => {
    const signParams = vi.fn(async (params: Record<string, string>) => ({
      ...params,
      wts: '1777900000',
      w_rid: 'signed',
    }));
    const requestJson = vi.fn().mockResolvedValue({
      code: 0,
      message: '0',
      data: {
        result: [
          {
            type: 'video',
            bvid: 'BV1codex',
            aid: 123,
            title: 'OpenAI <em class="keyword">Codex</em> 发布解读',
            description: '视频摘要',
            arcurl: 'http://www.bilibili.com/video/BV1codex',
            author: 'AI 科技',
            play: 12345,
            video_review: 67,
            favorites: 89,
            review: 10,
            pubdate: 1777896000,
            tag: 'OpenAI,Codex,AI',
          },
        ],
      },
    });
    const collector = createBilibiliCollector({ requestJson, signParams });

    const result = await collector.collect({
      source: source({ configJson: { order: 'pubdate', maxResults: 5 } }),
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

    expect(signParams).toHaveBeenCalledWith(expect.objectContaining({
      keyword: 'OpenAI Codex',
      search_type: 'video',
      order: 'pubdate',
      page: '1',
    }));
    expect(requestJson).toHaveBeenCalledWith(expect.stringContaining('w_rid=signed'));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      platform: 'bilibili',
      externalId: 'BV1codex',
      title: 'OpenAI Codex 发布解读',
      url: 'https://www.bilibili.com/video/BV1codex',
      content: '视频摘要',
      publishedAt: '2026-05-04T12:00:00.000Z',
      engagementJson: {
        plays: 12345,
        danmaku: 67,
        favorites: 89,
        reviews: 10,
        author: 'AI 科技',
      },
    });
  });

  it('renders configured Bilibili query templates while scoring the original keyword match', async () => {
    const signParams = vi.fn(async (params: Record<string, string>) => ({
      ...params,
      wts: '1777900000',
      w_rid: 'signed',
    }));
    const requestJson = vi.fn().mockResolvedValue({
      code: 0,
      message: '0',
      data: {
        result: [
          {
            type: 'video',
            bvid: 'BV1template',
            aid: 456,
            title: 'OpenAI <em class="keyword">Codex</em> 发布',
            description: 'OpenAI Codex 发布摘要',
            arcurl: 'http://www.bilibili.com/video/BV1template',
            author: 'AI 科技',
            play: 2000,
            video_review: 10,
            favorites: 20,
            review: 3,
            pubdate: 1777896000,
          },
        ],
      },
    });
    const collector = createBilibiliCollector({ requestJson, signParams });

    const result = await collector.collect({
      source: source({
        configJson: {
          maxResults: 1,
          queryTemplates: ['"{keyword}" 发布'],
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

    expect(signParams).toHaveBeenCalledWith(expect.objectContaining({
      keyword: '"OpenAI Codex" 发布',
    }));
    expect(result.items[0]?.rawJson.query).toBe('"OpenAI Codex" 发布');
  });

  it('reports Bilibili voucher responses as a recoverable source error', async () => {
    const collector = createBilibiliCollector({
      signParams: async (params) => params,
      requestJson: vi.fn().mockResolvedValue({
        code: 0,
        message: 'OK',
        data: { v_voucher: 'voucher-id' },
      }),
    });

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
    ).rejects.toThrow('Bilibili 返回风控 voucher');
  });

  it('refreshes the session once when Bilibili returns a voucher', async () => {
    const resetSession = vi.fn();
    const requestJson = vi
      .fn()
      .mockResolvedValueOnce({
        code: 0,
        message: 'OK',
        data: { v_voucher: 'voucher-id' },
      })
      .mockResolvedValueOnce({
        code: 0,
        message: '0',
        data: {
          result: [
            {
              bvid: 'BVretry',
              title: 'Bilibili AI workflow',
              description: 'AI workflow demo',
              play: 100,
              pubdate: 1777896000,
              tag: 'Bilibili,AI',
            },
          ],
        },
      });
    const collector = createBilibiliCollector({
      signParams: async (params) => params,
      requestJson,
      resetSession,
    });

    const result = await collector.collect({
      source: source(),
      keyword: {
        id: 'keyword_bilibili',
        value: 'Bilibili AI',
        matchMode: 'semantic',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T01:00:00.000Z'),
      recentHours: 24,
    });

    expect(resetSession).toHaveBeenCalledOnce();
    expect(requestJson).toHaveBeenCalledTimes(2);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      externalId: 'BVretry',
      title: 'Bilibili AI workflow',
    });
  });

  it('falls back to the public all search endpoint when WBI search keeps returning vouchers', async () => {
    const resetSession = vi.fn();
    const requestJson = vi
      .fn()
      .mockResolvedValueOnce({
        code: 0,
        message: 'OK',
        data: { v_voucher: 'voucher-id' },
      })
      .mockResolvedValueOnce({
        code: 0,
        message: 'OK',
        data: { v_voucher: 'voucher-id' },
      })
      .mockResolvedValueOnce({
        code: 0,
        message: 'OK',
        data: {
          result: [
            {
              result_type: 'video',
              data: [
                {
                  bvid: 'BVfallback',
                  title: 'OpenAI <em class="keyword">Codex</em> 热点解读',
                  description: 'Codex 更新视频',
                  arcurl: 'http://www.bilibili.com/video/BVfallback',
                  author: 'AI 科技',
                  play: 1200,
                  video_review: 8,
                  favorites: 20,
                  review: 6,
                  pubdate: Date.parse('2026-05-04T00:30:00.000Z') / 1000,
                  tag: 'OpenAI,Codex,AI',
                },
              ],
            },
          ],
        },
      });
    const collector = createBilibiliCollector({
      signParams: async (params) => params,
      requestJson,
      resetSession,
    });

    const result = await collector.collect({
      source: source({ configJson: { order: 'pubdate', maxResults: 5 } }),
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

    expect(resetSession).toHaveBeenCalledOnce();
    expect(requestJson).toHaveBeenCalledTimes(3);
    expect(requestJson.mock.calls[2]?.[0]).toContain('/search/all/v2');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      externalId: 'BVfallback',
      title: 'OpenAI Codex 热点解读',
      url: 'https://www.bilibili.com/video/BVfallback',
    });
  });

  it('drops videos published outside the realtime window', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      code: 0,
      message: '0',
      data: {
        result: [
          {
            bvid: 'BVold',
            title: 'OpenAI Codex old analysis',
            description: 'old AI video',
            pubdate: Date.parse('2026-05-02T00:00:00.000Z') / 1000,
            tag: 'OpenAI,Codex,AI',
          },
          {
            bvid: 'BVfresh',
            title: 'OpenAI Codex fresh analysis',
            description: 'fresh AI video',
            pubdate: Date.parse('2026-05-04T00:30:00.000Z') / 1000,
            tag: 'OpenAI,Codex,AI',
          },
        ],
      },
    });
    const collector = createBilibiliCollector({
      signParams: async (params) => params,
      requestJson,
    });

    const result = await collector.collect({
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
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.externalId).toBe('BVfresh');
  });

  it('drops Bilibili videos that only match the keyword in tags', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      code: 0,
      message: '0',
      data: {
        result: [
          {
            bvid: 'BVnoise',
            title: 'WhatsApp 验证绕过教程',
            description: '无关视频摘要',
            pubdate: Date.parse('2026-05-04T00:30:00.000Z') / 1000,
            tag: 'OpenAI,教程',
          },
          {
            bvid: 'BVopenai',
            title: 'OpenAI Codex 发布解读',
            description: 'OpenAI Codex 新功能解析',
            pubdate: Date.parse('2026-05-04T00:30:00.000Z') / 1000,
            tag: 'OpenAI,Codex,AI',
          },
        ],
      },
    });
    const collector = createBilibiliCollector({
      signParams: async (params) => params,
      requestJson,
    });

    const result = await collector.collect({
      source: source(),
      keyword: {
        id: 'keyword_codex',
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T01:00:00.000Z'),
      recentHours: 24,
    });

    expect(result.items.map((item) => item.externalId)).toEqual(['BVopenai']);
  });
});
