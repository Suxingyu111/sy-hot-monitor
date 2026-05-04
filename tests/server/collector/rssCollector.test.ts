import { describe, expect, it, vi } from 'vitest';
import { createRssCollector } from '../../../src/server/collector/rssCollector';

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

    const collector = createRssCollector({ fetchText: fetchFeed });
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

    const collector = createRssCollector({ fetchText: fetchFeed });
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
});
