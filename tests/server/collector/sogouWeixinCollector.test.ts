import { describe, expect, it, vi } from 'vitest';
import { createSogouWeixinCollector } from '../../../src/server/collector/sogouWeixinCollector';
import type { SourceConfig } from '../../../src/shared/types';

function source(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_sogou',
    name: 'Sogou Weixin',
    type: 'search',
    platform: 'sogou_weixin',
    url: 'https://weixin.sogou.com/weixin',
    authorityLevel: 'community',
    scanIntervalMinutes: 180,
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

describe('Sogou Weixin collector', () => {
  it('parses Weixin article search results and keeps the Sogou redirect URL', async () => {
    const fetchText = vi.fn().mockResolvedValue(`
      <html>
        <body>
          <ul class="news-list">
            <li>
              <h3><a href="/link?url=abc">OpenAI <em>Codex</em> 国内讨论</a></h3>
              <p class="txt-info">公众号文章摘要</p>
              <a class="account">AI 前线</a>
              <span class="s2">2026-05-04</span>
            </li>
          </ul>
        </body>
      </html>`);
    const collector = createSogouWeixinCollector({ fetchText });

    const result = await collector.collect({
      source: source({ configJson: { maxResults: 5, pages: 1 } }),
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
      'https://weixin.sogou.com/weixin?type=2&query=OpenAI%20Codex&page=1',
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      platform: 'sogou_weixin',
      title: 'OpenAI Codex 国内讨论',
      url: 'https://weixin.sogou.com/link?url=abc',
      content: '公众号文章摘要',
      publishedAt: '2026-05-04T23:59:59.999Z',
      rawJson: {
        provider: 'sogou_weixin',
        account: 'AI 前线',
        keywordValue: 'OpenAI Codex',
      },
    });
  });

  it('renders configured Weixin query templates while still requiring the base keyword in results', async () => {
    const fetchText = vi.fn().mockResolvedValue(`
      <html>
        <body>
          <ul class="news-list">
            <li>
              <h3><a href="/link?url=launch">OpenAI Codex 发布</a></h3>
              <p class="txt-info">OpenAI Codex 发布摘要</p>
              <span class="s2">2026-05-04</span>
            </li>
          </ul>
        </body>
      </html>`);
    const collector = createSogouWeixinCollector({ fetchText });

    const result = await collector.collect({
      source: source({
        configJson: {
          maxResults: 1,
          pages: 1,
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

    expect(fetchText).toHaveBeenCalledWith(
      'https://weixin.sogou.com/weixin?type=2&query=%22OpenAI%20Codex%22%20%E5%8F%91%E5%B8%83&page=1',
    );
    expect(result.items[0]?.rawJson.query).toBe('"OpenAI Codex" 发布');
  });

  it('surfaces captcha and frequency blocks as source errors', async () => {
    const fetchText = vi.fn().mockResolvedValue('<html>请输入验证码</html>');
    const collector = createSogouWeixinCollector({ fetchText });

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
    ).rejects.toThrow('搜狗微信触发验证码或访问频率限制');
  });

  it('drops Weixin articles outside the realtime window', async () => {
    const fetchText = vi.fn().mockResolvedValue(`
      <html>
        <body>
          <ul class="news-list">
            <li>
              <h3><a href="/link?url=old">OpenAI Codex 旧文章</a></h3>
              <p class="txt-info">旧文章摘要</p>
              <span class="s2">2026-05-01</span>
            </li>
            <li>
              <h3><a href="/link?url=fresh">OpenAI Codex 新文章</a></h3>
              <p class="txt-info">新文章摘要</p>
              <span class="s2">2026-05-04</span>
            </li>
          </ul>
        </body>
      </html>`);
    const collector = createSogouWeixinCollector({ fetchText });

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
    expect(result.items[0]?.title).toBe('OpenAI Codex 新文章');
  });
});
