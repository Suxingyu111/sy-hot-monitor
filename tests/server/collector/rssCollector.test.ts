import { describe, expect, it, vi } from 'vitest';
import { createRssCollector } from '../../../src/server/collector/rssCollector';

const resolvePublicHost = vi.fn().mockResolvedValue(['93.184.216.34']);

describe('rss collector', () => {
  it('maps RSS items into official raw candidates and advances seen cursor', async () => {
    const fetchFeed = vi.fn().mockResolvedValue(`<?xml version="1.0"?>
      <rss version="2.0">
        <channel>
          <item>
            <guid>openai-1</guid>
            <title>OpenAI ships a model update</title>
            <link>https://openai.com/news/model-update</link>
            <description>Official update details</description>
            <pubDate>Mon, 04 May 2026 00:00:00 GMT</pubDate>
          </item>
        </channel>
      </rss>`);

    const collector = createRssCollector({
      fetchText: fetchFeed,
      resolveHostname: resolvePublicHost,
    });
    const result = await collector.collect({
      source: {
        id: 'source_rss',
        name: 'OpenAI Blog',
        type: 'official',
        platform: 'rss',
        url: 'https://openai.com/blog/rss.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 15,
        configJson: { feedUrl: 'https://openai.com/blog/rss.xml' },
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      keyword: { id: 'keyword_1', value: 'OpenAI', matchMode: 'semantic', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(fetchFeed).toHaveBeenCalledWith('https://openai.com/blog/rss.xml');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      sourceId: 'source_rss',
      sourceType: 'official',
      platform: 'rss',
      authorityLevel: 'official',
      externalId: 'openai-1',
      title: 'OpenAI ships a model update',
      url: 'https://openai.com/news/model-update',
    });
    expect(result.nextCursor).toEqual({ seen: ['openai-1'] });
  });

  it('maps Atom entries and skips items already present in cursor', async () => {
    const fetchFeed = vi.fn().mockResolvedValue(`<?xml version="1.0"?>
      <feed>
        <entry>
          <id>tag:example.com,2026:model</id>
          <title>Claude model release</title>
          <link href="https://example.com/claude-release" />
          <summary>Release summary</summary>
          <updated>2026-05-04T00:00:00.000Z</updated>
        </entry>
      </feed>`);

    const collector = createRssCollector({
      fetchText: fetchFeed,
      resolveHostname: resolvePublicHost,
    });
    const result = await collector.collect({
      source: {
        id: 'source_atom',
        name: 'Anthropic News',
        type: 'official',
        platform: 'rss',
        url: 'https://example.com/feed.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 15,
        configJson: {},
        cursorJson: { seen: ['tag:example.com,2026:model'] },
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(result.items).toEqual([]);
    expect(result.nextCursor).toEqual({ seen: ['tag:example.com,2026:model'] });
  });

  it('matches keyword inside nested Atom XHTML content and keeps nested text as content', async () => {
    const fetchFeed = vi.fn().mockResolvedValue(`<?xml version="1.0"?>
      <feed>
        <entry>
          <id>tag:example.com,2026:nested</id>
          <title>Release notes</title>
          <link href="https://example.com/releases/nested" />
          <content type="xhtml">
            <div xmlns="http://www.w3.org/1999/xhtml">
              <p>Official nested keyword details</p>
              <p>Second paragraph</p>
            </div>
          </content>
          <updated>2026-05-04T00:00:00.000Z</updated>
        </entry>
      </feed>`);

    const collector = createRssCollector({
      fetchText: fetchFeed,
      resolveHostname: resolvePublicHost,
    });
    const result = await collector.collect({
      source: {
        id: 'source_atom_nested',
        name: 'Example Releases',
        type: 'official',
        platform: 'rss',
        url: 'https://example.com/feed.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 15,
        configJson: {},
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      keyword: {
        id: 'keyword_nested',
        value: 'NESTED KEYWORD',
        matchMode: 'exact',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.content).toContain('Official nested keyword details');
    expect(result.items[0]?.content).toContain('Second paragraph');
    expect(result.nextCursor).toEqual({ seen: ['tag:example.com,2026:nested'] });
  });

  it('does not advance seen cursor for items filtered out by keyword', async () => {
    const fetchFeed = vi.fn().mockResolvedValue(`<?xml version="1.0"?>
      <rss version="2.0">
        <channel>
          <item>
            <guid>unmatched-1</guid>
            <title>Unrelated release</title>
            <link>https://example.com/releases/unrelated</link>
            <description>No requested phrase here</description>
            <pubDate>Mon, 04 May 2026 00:00:00 GMT</pubDate>
          </item>
          <item>
            <guid>matched-1</guid>
            <title>New MODEL capability</title>
            <link>https://example.com/releases/model</link>
            <description>Release details</description>
            <pubDate>Mon, 04 May 2026 00:01:00 GMT</pubDate>
          </item>
        </channel>
      </rss>`);

    const collector = createRssCollector({
      fetchText: fetchFeed,
      resolveHostname: resolvePublicHost,
    });
    const result = await collector.collect({
      source: {
        id: 'source_rss_keyword',
        name: 'Example RSS',
        type: 'official',
        platform: 'rss',
        url: 'https://example.com/rss.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 15,
        configJson: {},
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      keyword: {
        id: 'keyword_model',
        value: 'model',
        matchMode: 'exact',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.externalId).toBe('matched-1');
    expect(result.nextCursor).toEqual({ seen: ['matched-1'] });
  });

  it.each([
    'http://127.0.0.1/feed.xml',
    'http://localhost/feed.xml',
    'http://169.254.169.254/latest/meta-data',
  ])('rejects unsafe feed URL %s before calling injected fetchText', async (url) => {
    const fetchFeed = vi.fn().mockResolvedValue('<rss><channel /></rss>');
    const collector = createRssCollector({
      fetchText: fetchFeed,
      resolveHostname: resolvePublicHost,
    });

    await expect(
      collector.collect({
        source: {
          id: 'source_unsafe',
          name: 'Unsafe RSS',
          type: 'official',
          platform: 'rss',
          url,
          authorityLevel: 'official',
          scanIntervalMinutes: 15,
          configJson: {},
          cursorJson: {},
          errorCount: 0,
          lastErrorMessage: '',
          enabled: true,
          createdAt: '',
          updatedAt: '',
        },
        now: new Date('2026-05-04T00:05:00.000Z'),
        recentHours: 2,
      }),
    ).rejects.toThrow(/RSS feed URL 不安全/);

    expect(fetchFeed).not.toHaveBeenCalled();
  });

  it('rejects feed URLs whose DNS result resolves to a private address', async () => {
    const fetchFeed = vi.fn().mockResolvedValue('<rss><channel /></rss>');
    const resolvePrivateHost = vi.fn().mockResolvedValue(['10.0.0.1']);
    const collector = createRssCollector({
      fetchText: fetchFeed,
      resolveHostname: resolvePrivateHost,
    });

    await expect(
      collector.collect({
        source: {
          id: 'source_private_dns',
          name: 'Private DNS RSS',
          type: 'official',
          platform: 'rss',
          url: 'https://feeds.example.com/rss.xml',
          authorityLevel: 'official',
          scanIntervalMinutes: 15,
          configJson: {},
          cursorJson: {},
          errorCount: 0,
          lastErrorMessage: '',
          enabled: true,
          createdAt: '',
          updatedAt: '',
        },
        now: new Date('2026-05-04T00:05:00.000Z'),
        recentHours: 2,
      }),
    ).rejects.toThrow(/RSS feed URL 不安全/);

    expect(fetchFeed).not.toHaveBeenCalled();
  });

  it('fetches a legal RSS URL after safety validation', async () => {
    const fetchFeed = vi.fn().mockResolvedValue('<rss><channel /></rss>');
    const collector = createRssCollector({
      fetchText: fetchFeed,
      resolveHostname: resolvePublicHost,
    });

    const result = await collector.collect({
      source: {
        id: 'source_safe',
        name: 'Safe RSS',
        type: 'official',
        platform: 'rss',
        url: 'https://example.com/feed.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 15,
        configJson: {},
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(fetchFeed).toHaveBeenCalledWith('https://example.com/feed.xml');
    expect(result.items).toEqual([]);
  });

  it('keeps RSS items inside the recent window and skips older dated items', async () => {
    const fetchFeed = vi.fn().mockResolvedValue(`<?xml version="1.0"?>
      <rss version="2.0">
        <channel>
          <item>
            <guid>recent-item</guid>
            <title>OpenAI recent update</title>
            <link>https://example.com/recent</link>
            <description>Fresh update</description>
            <pubDate>Mon, 04 May 2026 00:04:00 GMT</pubDate>
          </item>
          <item>
            <guid>old-item</guid>
            <title>OpenAI old update</title>
            <link>https://example.com/old</link>
            <description>Old update</description>
            <pubDate>Sun, 03 May 2026 20:00:00 GMT</pubDate>
          </item>
        </channel>
      </rss>`);
    const collector = createRssCollector({
      fetchText: fetchFeed,
      resolveHostname: resolvePublicHost,
    });

    const result = await collector.collect({
      source: {
        id: 'source_recent',
        name: 'Recent RSS',
        type: 'official',
        platform: 'rss',
        url: 'https://example.com/feed.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 15,
        configJson: {},
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      keyword: { id: 'keyword_1', value: 'OpenAI', matchMode: 'semantic', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0].externalId).toBe('recent-item');
    expect(result.nextCursor).toEqual({ seen: ['recent-item'] });
  });

  it('rejects redirects to private URLs before following them', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(
      new Response('', {
        status: 302,
        headers: { Location: 'http://127.0.0.1/feed.xml' },
      }),
    );
    const collector = createRssCollector({
      fetchImpl,
      resolveHostname: resolvePublicHost,
    });

    await expect(
      collector.collect({
        source: {
          id: 'source_redirect',
          name: 'Redirect RSS',
          type: 'official',
          platform: 'rss',
          url: 'https://example.com/feed.xml',
          authorityLevel: 'official',
          scanIntervalMinutes: 15,
          configJson: {},
          cursorJson: {},
          errorCount: 0,
          lastErrorMessage: '',
          enabled: true,
          createdAt: '',
          updatedAt: '',
        },
        now: new Date('2026-05-04T00:05:00.000Z'),
        recentHours: 2,
      }),
    ).rejects.toThrow(/RSS feed URL 不安全/);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.com/feed.xml',
      expect.objectContaining({
        redirect: 'manual',
        headers: expect.objectContaining({
          Accept: expect.stringContaining('application/rss+xml'),
          'User-Agent': expect.stringContaining('sy-hot-monitor'),
        }),
        signal: expect.any(AbortSignal),
      }),
    );
  });
});
