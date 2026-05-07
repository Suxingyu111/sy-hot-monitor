import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSource,
  createKeyword,
  createTopic,
  fetchArticleDetail,
  fetchArticleList,
  fetchArticles,
  fetchEventList,
  fetchEvents,
  fetchKeywords,
  fetchScanRuns,
  fetchSources,
  fetchTopics,
  setItemAction,
  triggerScan,
  updateKeywordEnabled,
  updateSource,
} from '../../src/client/api';

afterEach(() => {
  vi.unstubAllGlobals();
});

const topic = {
  id: 'topic_1',
  name: 'AI 编程',
  description: '',
  scanIntervalMinutes: 120,
  enabled: true,
  createdAt: '2026-05-03T00:00:00.000Z',
  updatedAt: '2026-05-03T00:00:00.000Z',
};

const keyword = {
  id: 'keyword_1',
  value: 'Claude Code',
  matchMode: 'semantic',
  enabled: true,
  createdAt: '2026-05-03T00:00:00.000Z',
  updatedAt: '2026-05-03T00:00:00.000Z',
};

const source = {
  id: 'source_1',
  name: 'HN New',
  type: 'community',
  platform: 'hacker_news',
  url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
  authorityLevel: 'community',
  scanIntervalMinutes: 10,
  configJson: { list: 'newstories', maxItems: 30 },
  cursorJson: {},
  lastScannedAt: '2026-05-04T00:05:00.000Z',
  lastSuccessAt: '2026-05-04T00:00:00.000Z',
  errorCount: 0,
  lastErrorMessage: '',
  enabled: true,
  createdAt: '2026-05-03T00:00:00.000Z',
  updatedAt: '2026-05-03T00:00:00.000Z',
};

const article = {
  id: 'raw_1',
  url: 'https://openai.com/news/model-update',
  title: 'OpenAI announces a model update',
  summary: 'Official model update details',
  publishedAt: '2026-05-03T07:30:00.000Z',
  collectedAt: '2026-05-03T08:00:00.000Z',
  score: 0.92,
  keywordValue: 'OpenAI',
  platform: 'hacker_news',
};

const enrichedArticle = {
  ...article,
  sourceType: 'search',
  authorityLevel: 'trusted',
  engagementJson: { likes: 12, nested: { keptInRaw: true } },
  engagementSummary: { metrics: { likes: 12, reposted: false, label: 'hot' } },
  enrichment: {
    extractedTitle: 'Extracted title',
    fullTextPreview: 'Preview text',
    siteName: 'Example Site',
    status: 'success',
    metadataJson: {},
    fetchedAt: '2026-05-03T08:00:05.000Z',
    missingReasons: [],
  },
  actionState: { read: false, saved: true, ignored: false },
};

const articleDetail = {
  ...enrichedArticle,
  enrichment: {
    ...enrichedArticle.enrichment,
    fullText: 'Complete full text for the article detail.',
  },
};

const event = {
  id: 'event_1',
  title: 'OpenAI 发布新模型',
  summary: '官方来源确认的模型更新。',
  eventType: 'model_release',
  confidence: 'high',
  heatScore: 95,
  spoofRisk: 'low',
  notificationLevel: 'immediate',
  status: 'active',
  firstSeenAt: '2026-05-03T00:00:00.000Z',
  lastSeenAt: '2026-05-03T00:00:00.000Z',
  analysisJson: {},
  actionState: { read: false, saved: true, ignored: false },
  evidence: [
    {
      id: 'evidence_1',
      eventId: 'event_1',
      rawItemId: 'raw_1',
      sourcePlatform: 'rss',
      sourceType: 'official',
      authorityLevel: 'official',
      engagementJson: { likes: 8 },
      engagementSummary: { metrics: { likes: 8 } },
      publishedAt: '2026-05-03T07:30:00.000Z',
      collectedAt: '2026-05-03T08:00:00.000Z',
      publishedAtPrecision: 'exact',
      freshnessStatus: 'fresh',
      enrichment: {
        status: 'success',
        fullTextPreview: 'Evidence preview',
        metadataJson: {},
        missingReasons: [],
      },
      actionState: { read: true, saved: false, ignored: false },
      url: 'https://openai.com/news/model-update',
      title: 'Release notes',
      reason: '可信来源',
      createdAt: '2026-05-03T08:00:00.000Z',
    },
  ],
};

describe('client api', () => {
  it('returns event items from a valid response', async () => {
    const items = [event];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ items }),
      }),
    );

    await expect(fetchEvents()).resolves.toBe(items);
  });

  it('returns event list metadata and facets from a valid response', async () => {
    const items = [event];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          items,
          total: 12,
          limit: 5,
          offset: 10,
          facets: {
            confidence: [{ value: 'high', label: '高可信', count: 8 }],
            sourceGroup: [{ value: 'openai', label: 'OpenAI', count: 3 }],
          },
        }),
      }),
    );

    await expect(fetchEventList({ limit: 5, offset: 10 })).resolves.toEqual({
      items,
      total: 12,
      limit: 5,
      offset: 10,
      facets: {
        confidence: [{ value: 'high', label: '高可信', count: 8 }],
        sourceGroup: [{ value: 'openai', label: 'OpenAI', count: 3 }],
      },
    });
  });

  it('encodes event sorting and filters', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ items: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchEvents({
      q: 'Gemini',
      confidence: 'high',
      platform: 'rss',
      minHeat: 70,
      sort: 'heat',
      direction: 'desc',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/events?q=Gemini&confidence=high&platform=rss&minHeat=70&sort=heat&direction=desc',
    );
  });

  it('encodes event pagination and action filters', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 25 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchEventList({
      q: 'OpenAI',
      action: 'saved',
      limit: 25,
      offset: 25,
      sort: 'updated',
      direction: 'desc',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/events?q=OpenAI&action=saved&sort=updated&direction=desc&limit=25&offset=25',
    );
  });

  it('encodes source platform group filters for events and articles', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ items: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchEvents({
      sourceGroup: 'google',
      keywordValue: 'OpenAI',
      sort: 'newest',
      direction: 'desc',
    } as Parameters<typeof fetchEvents>[0] & { sourceGroup: 'google'; keywordValue: 'OpenAI' });
    await fetchArticles({
      sourceGroup: 'bing',
      keywordValue: 'Claude Code',
      sort: 'score',
      direction: 'desc',
    } as Parameters<typeof fetchArticles>[0] & { sourceGroup: 'bing'; keywordValue: 'Claude Code' });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/events?sourceGroup=google&keywordValue=OpenAI&sort=newest&direction=desc',
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/articles?sourceGroup=bing&keywordValue=Claude%20Code&sort=score&direction=desc',
    );
  });

  it('wraps event HTTP failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('wraps event network failures with a Chinese error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('wraps event JSON parse failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockRejectedValue(new Error('Unexpected token')),
      }),
    );

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('rejects event responses where items is null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ items: null }),
      }),
    );

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('rejects event responses without items', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({}),
      }),
    );

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('rejects event responses with malformed evidence enrichment fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          items: [{
            ...event,
            evidence: [{
              ...event.evidence[0],
              actionState: { read: true, saved: 'yes', ignored: false },
            }],
          }],
        }),
      }),
    );

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('rejects event responses with malformed event action state', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          items: [{
            ...event,
            actionState: { read: true, saved: false, ignored: 'no' },
          }],
        }),
      }),
    );

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('wraps scan HTTP failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(triggerScan()).rejects.toThrow('扫描触发失败');
  });

  it('wraps scan network failures with a Chinese error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    await expect(triggerScan()).rejects.toThrow('扫描触发失败');
  });

  it('posts source-specific scan payload when sourceId is provided', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await expect(triggerScan('source_1')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith('/api/scans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceId: 'source_1' }),
    });
  });

  it('posts force-all scan payload for default manual scans', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await expect(triggerScan()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith('/api/scans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceAllSources: true }),
    });
  });

  it('returns scan runs from a valid response', async () => {
    const items = [
      {
        id: 'scan_1',
        status: 'success',
        startedAt: '2026-05-03T00:00:00.000Z',
        finishedAt: '2026-05-03T00:05:00.000Z',
        candidateCount: 8,
        eventCount: 3,
        notificationCount: 1,
        errorMessage: '',
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ items }),
      }),
    );

    await expect(fetchScanRuns()).resolves.toBe(items);
  });

  it('encodes scan run sorting and filters', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ items: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchScanRuns({
      q: 'timeout',
      status: 'failed',
      sort: 'candidateCount',
      direction: 'desc',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/scans?q=timeout&status=failed&sort=candidateCount&direction=desc',
    );
  });

  it('wraps scan run HTTP failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(fetchScanRuns()).rejects.toThrow('扫描记录加载失败');
  });

  it('rejects malformed scan run responses with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ items: [{ id: 'scan_1', candidateCount: '8' }] }),
      }),
    );

    await expect(fetchScanRuns()).rejects.toThrow('扫描记录加载失败');
  });

  it('returns searched articles from a valid response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ items: [enrichedArticle] }),
      }),
    );

    await expect(fetchArticles()).resolves.toEqual([enrichedArticle]);
  });

  it('returns article list metadata and facets from a valid response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          items: [enrichedArticle],
          total: 101,
          limit: 50,
          offset: 50,
          facets: {
            sourceGroup: [{ value: 'hacker-news', label: 'Hacker News', count: 12 }],
            freshnessStatus: [{ value: 'fresh', label: '新鲜', count: 9 }],
          },
        }),
      }),
    );

    await expect(fetchArticleList({ limit: 50, offset: 50 })).resolves.toEqual({
      items: [enrichedArticle],
      total: 101,
      limit: 50,
      offset: 50,
      facets: {
        sourceGroup: [{ value: 'hacker-news', label: 'Hacker News', count: 12 }],
        freshnessStatus: [{ value: 'fresh', label: '新鲜', count: 9 }],
      },
    });
  });

  it('encodes article search queries', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ items: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchArticles('OpenAI model update');

    expect(fetchMock).toHaveBeenCalledWith('/api/articles?q=OpenAI%20model%20update');
  });

  it('encodes article sorting and filters', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ items: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchArticles({
      q: 'Claude',
      platform: 'hacker_news',
      freshnessStatus: 'fresh',
      minScore: 0.5,
      sort: 'score',
      direction: 'desc',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/articles?q=Claude&platform=hacker_news&freshnessStatus=fresh&minScore=0.5&sort=score&direction=desc',
    );
  });

  it('encodes article scope pagination action and content-status filters', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchArticleList({
      q: 'agent',
      scope: 'title',
      action: ['saved', 'read'],
      hasFullText: true,
      limit: 25,
      offset: 0,
      sort: 'relevance',
      direction: 'desc',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/articles?q=agent&action=saved%2Cread&hasFullText=true&sort=relevance&direction=desc&scope=title&limit=25&offset=0',
    );
  });

  it('returns article detail with full text from a valid response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(articleDetail),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchArticleDetail('raw_1')).resolves.toEqual(articleDetail);
    expect(fetchMock).toHaveBeenCalledWith('/api/articles/raw_1');
  });

  it('wraps article detail HTTP failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(fetchArticleDetail('raw_1')).rejects.toThrow('文章详情加载失败');
  });

  it('rejects malformed article detail full text with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          ...articleDetail,
          enrichment: {
            ...articleDetail.enrichment,
            fullText: 42,
          },
        }),
      }),
    );

    await expect(fetchArticleDetail('raw_1')).rejects.toThrow('文章详情加载失败');
  });

  it('wraps article HTTP failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(fetchArticles()).rejects.toThrow('文章加载失败');
  });

  it('rejects malformed article responses with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          items: [
            {
              id: 'raw_1',
              url: 'https://example.com/no-summary',
              title: '缺少摘要',
              content: '旧版全文字段不应被接受',
              collectedAt: '2026-05-03T08:00:00.000Z',
              score: 0.5,
            },
          ],
        }),
      }),
    );

    await expect(fetchArticles()).rejects.toThrow('文章加载失败');
  });

  it('rejects article responses with malformed optional source platform', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ items: [{ ...article, platform: 'mastodon' }] }),
      }),
    );

    await expect(fetchArticles()).rejects.toThrow('文章加载失败');
  });

  it('rejects article responses with non-object engagement JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ items: [{ ...article, engagementJson: [] }] }),
      }),
    );

    await expect(fetchArticles()).rejects.toThrow('文章加载失败');
  });

  it.each([
    [{ ...enrichedArticle, engagementSummary: { metrics: { likes: [] } } }],
    [{ ...enrichedArticle, enrichment: { status: 'success', missingReasons: [1] } }],
    [{ ...enrichedArticle, actionState: { read: false, saved: 'yes', ignored: false } }],
  ])('rejects article responses with malformed compact optional fields', async (badArticle) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ items: [badArticle] }),
      }),
    );

    await expect(fetchArticles()).rejects.toThrow('文章加载失败');
  });

  it('patches item actions and returns action state', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        actionState: { read: false, saved: true, ignored: false },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      setItemAction({
        targetType: 'raw_item',
        targetId: 'raw 1',
        action: 'saved',
        enabled: true,
      }),
    ).resolves.toEqual({
      actionState: { read: false, saved: true, ignored: false },
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/item-actions/raw_item/raw%201/saved', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    });
  });

  it('wraps item action failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(
      setItemAction({
        targetType: 'event',
        targetId: 'event_1',
        action: 'ignored',
        enabled: true,
      }),
    ).rejects.toThrow('动作更新失败');
  });

  it('rejects malformed item action success responses with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          actionState: { read: false, saved: 'yes', ignored: false },
        }),
      }),
    );

    await expect(
      setItemAction({
        targetType: 'raw_item',
        targetId: 'raw_1',
        action: 'saved',
        enabled: true,
      }),
    ).rejects.toThrow('动作更新失败');
  });

  it('returns topics from a valid response', async () => {
    const topics = [topic];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue(topics),
      }),
    );

    await expect(fetchTopics()).resolves.toBe(topics);
  });

  it('rejects malformed topic arrays with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue([{ ...topic, scanIntervalMinutes: '120' }]),
      }),
    );

    await expect(fetchTopics()).rejects.toThrow('主题加载失败');
  });

  it('wraps topic HTTP failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(fetchTopics()).rejects.toThrow('主题加载失败');
  });

  it('wraps topic network failures with a Chinese error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    await expect(fetchTopics()).rejects.toThrow('主题加载失败');
  });

  it('wraps topic JSON parse failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockRejectedValue(new Error('Unexpected token')),
      }),
    );

    await expect(fetchTopics()).rejects.toThrow('主题加载失败');
  });

  it('posts topic creation payload and returns the created topic', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(topic),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(createTopic('AI 大模型')).resolves.toBe(topic);
    expect(fetchMock).toHaveBeenCalledWith('/api/topics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'AI 大模型', description: '', scanIntervalMinutes: 120 }),
    });
  });

  it('wraps topic creation failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(createTopic('AI 大模型')).rejects.toThrow('主题创建失败');
  });

  it('returns keywords from a valid response', async () => {
    const keywords = [keyword];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue(keywords),
      }),
    );

    await expect(fetchKeywords()).resolves.toBe(keywords);
  });

  it('rejects malformed keyword arrays with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue([{ ...keyword, enabled: 'yes' }]),
      }),
    );

    await expect(fetchKeywords()).rejects.toThrow('关键词加载失败');
  });

  it('wraps keyword HTTP failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(fetchKeywords()).rejects.toThrow('关键词加载失败');
  });

  it('posts standalone keyword creation payload and returns the created keyword', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(keyword),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(createKeyword('Claude Code')).resolves.toBe(keyword);
    expect(fetchMock).toHaveBeenCalledWith('/api/keywords', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: 'Claude Code', matchMode: 'semantic', enabled: true }),
    });
  });

  it('wraps keyword creation failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(createKeyword('Claude Code')).rejects.toThrow('关键词创建失败');
  });

  it('patches keyword enabled state', async () => {
    const disabledKeyword = { ...keyword, enabled: false };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(disabledKeyword),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(updateKeywordEnabled('keyword_1', false)).resolves.toBe(disabledKeyword);
    expect(fetchMock).toHaveBeenCalledWith('/api/keywords/keyword_1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
  });

  it('wraps keyword update failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(updateKeywordEnabled('keyword_1', false)).rejects.toThrow('关键词更新失败');
  });

  it('returns sources with platform config and health metadata', async () => {
    const sources = [source];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue(sources),
      }),
    );

    await expect(fetchSources()).resolves.toBe(sources);
  });

  it('encodes source health sorting and filters', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue([]),
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchSources({
      enabled: true,
      health: 'error',
      platform: 'rss',
      sort: 'errorCount',
      direction: 'desc',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sources?platform=rss&enabled=true&health=error&sort=errorCount&direction=desc',
    );
  });

  it('rejects malformed source arrays with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue([{ ...source, platform: 'mastodon' }]),
      }),
    );

    await expect(fetchSources()).rejects.toThrow('来源加载失败');
  });

  it('posts source creation payload and validates the created source', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(source),
    });
    vi.stubGlobal('fetch', fetchMock);

    const input = {
      name: 'HN New',
      type: 'community' as const,
      platform: 'hacker_news' as const,
      url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
      authorityLevel: 'community' as const,
      scanIntervalMinutes: 10,
      configJson: { list: 'newstories', maxItems: 30 },
      enabled: true,
    };

    await expect(createSource(input)).resolves.toBe(source);
    expect(fetchMock).toHaveBeenCalledWith('/api/sources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  });

  it('patches source config fields and validates the updated source', async () => {
    const updatedSource = {
      ...source,
      enabled: false,
      scanIntervalMinutes: 20,
      configJson: { list: 'topstories', maxItems: 50 },
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(updatedSource),
    });
    vi.stubGlobal('fetch', fetchMock);

    const input = {
      enabled: false,
      scanIntervalMinutes: 20,
      configJson: { list: 'topstories', maxItems: 50 },
    };

    await expect(updateSource('source_1', input)).resolves.toBe(updatedSource);
    expect(fetchMock).toHaveBeenCalledWith('/api/sources/source_1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  });
});
