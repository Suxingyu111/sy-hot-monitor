// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/client/App';
import type { ScanRun } from '../../src/client/api';
import { ArticlesPanel } from '../../src/client/components/ArticlesPanel';
import { EventFeed } from '../../src/client/components/EventFeed';
import { StatusPanel } from '../../src/client/components/StatusPanel';
import type { HotEvent, Keyword, SearchArticle, SourceConfig } from '../../src/shared/types';

const event: HotEvent = {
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
  evidence: [
    {
      id: 'evidence_1',
      eventId: 'event_1',
      url: 'https://openai.com/news/model',
      title: 'OpenAI News',
      reason: '官方来源',
      createdAt: '2026-05-03T00:00:00.000Z',
    },
  ],
};

const keyword: Keyword = {
  id: 'keyword_1',
  value: 'Claude Code',
  matchMode: 'semantic',
  enabled: true,
  createdAt: '2026-05-03T00:00:00.000Z',
  updatedAt: '2026-05-03T00:00:00.000Z',
};

const source: SourceConfig = {
  id: 'source_1',
  name: 'HN',
  type: 'community',
  platform: 'hacker_news',
  url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
  authorityLevel: 'community',
  scanIntervalMinutes: 10,
  configJson: { list: 'newstories' },
  cursorJson: {},
  lastScannedAt: '2026-05-04T00:05:00.000Z',
  lastSuccessAt: '2026-05-04T00:00:00.000Z',
  errorCount: 0,
  lastErrorMessage: '',
  enabled: true,
  createdAt: '2026-05-03T00:00:00.000Z',
  updatedAt: '2026-05-03T00:00:00.000Z',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

function eventResponse(items: HotEvent[]) {
  return {
    ok: true,
    json: vi.fn().mockResolvedValue({ items }),
  };
}

function keywordResponse(items: Keyword[]) {
  return {
    ok: true,
    json: vi.fn().mockResolvedValue(items),
  };
}

function sourcesResponse(items: SourceConfig[]) {
  return {
    ok: true,
    json: vi.fn().mockResolvedValue(items),
  };
}

const scanRun: ScanRun = {
  id: 'scan_1',
  status: 'success',
  startedAt: '2026-05-03T00:00:00.000Z',
  candidateCount: 8,
  eventCount: 3,
  notificationCount: 1,
  errorMessage: '',
};

const runningScanRun: ScanRun = {
  ...scanRun,
  id: 'scan_running',
  status: 'running',
  phase: 'collecting',
  candidateCount: 0,
  eventCount: 0,
  notificationCount: 0,
  totalSources: 12,
  completedSources: 5,
  totalKeywords: 45,
  completedKeywords: 18,
  totalCollectTasks: 45,
  completedCollectTasks: 19,
  currentSourceName: '微博热搜',
  currentKeyword: 'OpenAI',
};

const article: SearchArticle = {
  id: 'raw_1',
  sourceId: 'source_1',
  sourceName: 'HN',
  url: 'https://openai.com/news/model-update',
  title: 'OpenAI announces a model update',
  summary: 'Official model update details',
  publishedAt: '2026-05-03T07:30:00.000Z',
  collectedAt: '2026-05-03T08:00:00.000Z',
  score: 0.92,
  keywordValue: 'OpenAI',
  platform: 'hacker_news',
};

const searchedArticle: SearchArticle = {
  ...article,
  id: 'raw_2',
  title: 'Claude Code adds terminal agents',
  url: 'https://anthropic.com/news/claude-code',
  summary: 'Claude Code terminal agent summary',
  keywordValue: 'Claude Code',
};

function scanRunsResponse(items = [scanRun]) {
  return {
    ok: true,
    json: vi.fn().mockResolvedValue({ items }),
  };
}

function articlesResponse(items = [article]) {
  return {
    ok: true,
    json: vi.fn().mockResolvedValue({ items }),
  };
}

function appFetchMock({
  events = [],
  keywords = [],
  scanRuns = [],
  articles = [article],
  searchedArticles = [searchedArticle],
  sources = [source],
}: {
  events?: HotEvent[];
  keywords?: Keyword[];
  scanRuns?: ScanRun[];
  articles?: SearchArticle[];
  searchedArticles?: SearchArticle[];
  sources?: SourceConfig[];
} = {}) {
  return vi.fn((url: string, init?: RequestInit) => {
    if (url.startsWith('/api/events')) return Promise.resolve(eventResponse(events));
    if (url === '/api/keywords') return Promise.resolve(keywordResponse(keywords));
    if (url.startsWith('/api/sources')) return Promise.resolve(sourcesResponse(sources));
    if (url === '/api/scans' && init?.method === 'POST') return Promise.resolve({ ok: true });
    if (url.startsWith('/api/scans')) return Promise.resolve(scanRunsResponse(scanRuns));
    if (url === '/api/articles') return Promise.resolve(articlesResponse(articles));
    if (url === '/api/articles?q=Claude') return Promise.resolve(articlesResponse(searchedArticles));
    if (url.startsWith('/api/articles')) return Promise.resolve(articlesResponse(articles));
    throw new Error(`Unexpected URL: ${url}`);
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('EventFeed', () => {
  it('renders event summary and trust signals', () => {
    render(<EventFeed events={[event]} loading={false} />);

    expect(screen.getByText('OpenAI 发布新模型')).toBeInTheDocument();
    expect(screen.getByText('可信度：高可信')).toBeInTheDocument();
    expect(screen.getByText('OpenAI News')).toBeInTheDocument();
    expect(screen.queryByText('官方来源')).not.toBeInTheDocument();
  });

  it('shows result summary active filter chips and clears event filters', () => {
    const onApplyFilters = vi.fn();

    render(
      <EventFeed
        events={[event]}
        filters={{ q: 'Gemini', confidence: 'high', sourceGroup: 'google', sort: 'heat' }}
        loading={false}
        onApplyFilters={onApplyFilters}
        totalCount={12}
      />,
    );

    expect(screen.getByText('显示 1-1 / 12 个热点，搜索 “Gemini”，按热度最高排序')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除筛选：搜索 Gemini' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除筛选：可信度 高可信' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除筛选：平台 Google' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '清空热点筛选' }));

    expect(onApplyFilters).toHaveBeenCalledWith({
      sort: 'newest',
      direction: 'desc',
    });
  });

  it('explains hidden disabled-keyword events and can include them explicitly', () => {
    const onApplyFilters = vi.fn();

    render(
      <EventFeed
        events={[event]}
        filters={{ sort: 'newest', direction: 'desc' }}
        hiddenByKeywordCount={6}
        loading={false}
        onApplyFilters={onApplyFilters}
        totalCount={3}
        allTotalCount={9}
      />,
    );

    expect(
      screen.getByText('显示 1-1 / 3 个热点，另有 6 个已关闭关键词历史，按最新发现排序'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('包含已关闭关键词热点'));
    fireEvent.click(screen.getByRole('button', { name: '应用热点筛选' }));

    expect(onApplyFilters).toHaveBeenCalledWith(expect.objectContaining({
      keywordVisibility: 'all',
      sort: 'newest',
      direction: 'desc',
    }));
  });

  it('shows evidence platform badges and applies platform group filters', () => {
    const onApplyFilters = vi.fn();
    const platformEvent: HotEvent = {
      ...event,
      evidence: [
        {
          ...event.evidence[0],
          sourceName: 'X/Twitter Official Accounts',
          sourcePlatform: 'x',
        } as HotEvent['evidence'][number] & {
          sourceName: string;
          sourcePlatform: 'x';
        },
      ],
    };

    render(
      <EventFeed
        events={[platformEvent]}
        loading={false}
        onApplyFilters={onApplyFilters}
      />,
    );

    const xLogos = screen.getAllByLabelText('平台：X/Twitter');
    expect(xLogos.length).toBeGreaterThan(0);
    expect(xLogos[0].querySelector('img')).toHaveAttribute('src', 'https://x.com/favicon.ico');

    fireEvent.change(screen.getByLabelText('热点平台'), {
      target: { value: 'google' },
    });
    fireEvent.click(screen.getByRole('button', { name: '应用热点筛选' }));

    expect(onApplyFilters).toHaveBeenCalledWith(expect.objectContaining({
      sourceGroup: 'google',
    }));
  });

  it('only offers real platform choices in the event platform filter', () => {
    render(<EventFeed events={[event]} loading={false} />);

    const platformOptions = Array.from(
      screen.getByLabelText('热点平台').querySelectorAll('option'),
    ).map((option) => option.textContent);

    expect(platformOptions).toContain('X/Twitter');
    expect(platformOptions).toContain('Google');
    expect(platformOptions).toContain('Bing');
    expect(platformOptions).toContain('搜狗');
    expect(platformOptions).not.toContain('搜狗微信');
    expect(platformOptions).not.toContain('DuckDuckGo');
    expect(platformOptions).not.toContain('SearXNG');
    expect(platformOptions).not.toContain('RSS');
    expect(platformOptions).not.toContain('搜索 RSS');
  });

  it('applies event keyword filters from configured keywords', () => {
    const onApplyFilters = vi.fn();

    render(
      <EventFeed
        events={[event]}
        keywords={[keyword]}
        loading={false}
        onApplyFilters={onApplyFilters}
      />,
    );

    fireEvent.change(screen.getByLabelText('热点关键字'), {
      target: { value: 'Claude Code' },
    });
    fireEvent.click(screen.getByRole('button', { name: '应用热点筛选' }));

    expect(onApplyFilters).toHaveBeenCalledWith(expect.objectContaining({
      keywordValue: 'Claude Code',
    }));
  });

  it('does not offer disabled keywords in the event keyword filter', () => {
    render(
      <EventFeed
        events={[event]}
        keywords={[
          keyword,
          {
            ...keyword,
            id: 'keyword_disabled',
            value: 'DeepSeek',
            enabled: false,
          },
        ]}
        loading={false}
      />,
    );

    const options = Array.from(
      screen.getByLabelText('热点关键字').querySelectorAll('option'),
    ).map((option) => option.textContent);

    expect(options).toContain('Claude Code');
    expect(options).not.toContain('DeepSeek');
  });

  it('renders unsafe evidence URLs without clickable hrefs', () => {
    const unsafeEvent: HotEvent = {
      ...event,
      evidence: [
        {
          ...event.evidence[0],
          id: 'evidence_unsafe',
          title: 'Suspicious Source',
          url: 'javascript:alert(1)',
        },
      ],
    };

    render(<EventFeed events={[unsafeEvent]} loading={false} />);

    expect(screen.getByText('Suspicious Source')).toBeInTheDocument();
    expect(screen.getByText('Suspicious Source').closest('a')).not.toBeInTheDocument();
  });

  it('uses enriched canonical URLs for source article original links', () => {
    const canonicalEvent: HotEvent = {
      ...event,
      evidence: [
        {
          ...event.evidence[0],
          url: 'https://news.google.com/rss/articles/wrapped?oc=5',
          enrichment: {
            canonicalUrl: 'https://publisher.example.com/evidence-story',
            resolvedUrl: 'https://publisher.example.com/resolved-evidence',
            status: 'success',
            missingReasons: [],
          },
        },
      ],
    };

    render(<EventFeed events={[canonicalEvent]} loading={false} />);

    expect(screen.getByRole('link', { name: /打开原文/ })).toHaveAttribute(
      'href',
      'https://publisher.example.com/evidence-story',
    );
  });

  it('renders compact source article rows and no global reason expander', () => {
    const enrichedEvent: HotEvent = {
      ...event,
      evidence: [
        {
          ...event.evidence[0],
          rawItemId: 'raw_1',
          sourcePlatform: 'rss',
          sourceType: 'official',
          authorityLevel: 'official',
          publishedAt: '2026-05-03T07:30:00.000Z',
          collectedAt: '2026-05-03T08:00:00.000Z',
          score: 0.88,
          engagementSummary: { metrics: { likes: 10 } },
          enrichment: {
            excerpt: 'Official source summary under the article title.',
            fullTextPreview: 'Official source full text preview.',
            status: 'success',
            missingReasons: [],
          },
        },
        {
          id: 'evidence_2',
          eventId: event.id,
          url: 'https://news.ycombinator.com/item?id=1',
          title: 'HN discussion',
          reason: '社区热议',
          createdAt: event.firstSeenAt,
          sourcePlatform: 'hacker_news',
          sourceType: 'community',
          authorityLevel: 'community',
        },
      ],
    };

    render(<EventFeed events={[enrichedEvent]} loading={false} />);

    expect(screen.queryByRole('button', { name: '展开全部理由' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '折叠全部理由' })).not.toBeInTheDocument();
    expect(screen.getByText('来源：2')).toBeInTheDocument();
    expect(screen.getByText('平台：2')).toBeInTheDocument();
    expect(screen.getByText('官方/可信：1')).toBeInTheDocument();
    expect(screen.getByText('Official source summary under the article title.')).toBeInTheDocument();
    expect(screen.getByText('传播分 0.88')).toBeInTheDocument();
    expect(screen.getByText('赞 10')).toBeInTheDocument();
    expect(screen.queryByText('官方来源')).not.toBeInTheDocument();
    expect(screen.queryByText('社区热议')).not.toBeInTheDocument();
  });

  it('loads a single source article detail and shows full text plus reason', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        ...article,
        id: 'raw_1',
        enrichment: {
          status: 'success',
          fullText: 'Complete article body from the detail endpoint.',
          fullTextPreview: 'Preview body',
          metadataJson: {},
          missingReasons: [],
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const detailEvent: HotEvent = {
      ...event,
      evidence: [
        {
          ...event.evidence[0],
          rawItemId: 'raw_1',
          reason: 'AI reason for this source',
          enrichment: {
            excerpt: 'A compact source summary.',
            status: 'success',
            missingReasons: [],
          },
        },
      ],
    };

    render(<EventFeed events={[detailEvent]} loading={false} />);

    fireEvent.click(screen.getByRole('button', { name: '展开详情' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/articles/raw_1'));
    expect(await screen.findByText('Complete article body from the detail endpoint.')).toBeInTheDocument();
    expect(screen.getByText('AI reason for this source')).toBeInTheDocument();
  });

  it('omits empty source summaries', () => {
    render(<EventFeed events={[event]} loading={false} />);

    expect(screen.queryByTestId('source-article-summary')).not.toBeInTheDocument();
  });

  it('filters event evidence to official or trusted sources', () => {
    const mixedEvent: HotEvent = {
      ...event,
      evidence: [
        {
          ...event.evidence[0],
          title: 'Official RSS source',
          sourcePlatform: 'rss',
          sourceType: 'official',
          authorityLevel: 'official',
        },
        {
          id: 'evidence_2',
          eventId: event.id,
          url: 'https://news.ycombinator.com/item?id=2',
          title: 'Community HN source',
          reason: '社区补充讨论',
          createdAt: event.firstSeenAt,
          sourcePlatform: 'hacker_news',
          sourceType: 'community',
          authorityLevel: 'community',
        },
      ],
    };
    const communityOnlyEvent: HotEvent = {
      ...event,
      id: 'event_community_only',
      evidence: [
        {
          id: 'evidence_community_only',
          eventId: 'event_community_only',
          url: 'https://news.ycombinator.com/item?id=3',
          title: 'Only community source',
          reason: '只有社区讨论',
          createdAt: event.firstSeenAt,
          sourcePlatform: 'hacker_news',
          sourceType: 'community',
          authorityLevel: 'community',
        },
      ],
    };

    const { rerender } = render(<EventFeed events={[mixedEvent]} loading={false} />);

    fireEvent.click(screen.getByRole('button', { name: '只看官方/可信来源' }));

    expect(screen.getByRole('button', { name: '显示全部来源' })).toBeInTheDocument();
    expect(screen.getByText('Official RSS source')).toBeInTheDocument();
    expect(screen.queryByText('Community HN source')).not.toBeInTheDocument();

    rerender(<EventFeed events={[communityOnlyEvent]} loading={false} />);

    expect(screen.getByText('暂无官方/可信来源')).toBeInTheDocument();
  });

  it('calls event action callback for read, saved and ignored actions', () => {
    const onSetAction = vi.fn();

    render(
      <EventFeed
        events={[event]}
        loading={false}
        onSetAction={onSetAction}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /标记已读热点/ }));
    fireEvent.click(screen.getByRole('button', { name: /收藏热点/ }));
    fireEvent.click(screen.getByRole('button', { name: /忽略热点/ }));

    expect(onSetAction).toHaveBeenCalledWith({
      targetType: 'event',
      targetId: 'event_1',
      action: 'read',
      enabled: true,
    });
    expect(onSetAction).toHaveBeenCalledWith({
      targetType: 'event',
      targetId: 'event_1',
      action: 'saved',
      enabled: true,
    });
    expect(onSetAction).toHaveBeenCalledWith({
      targetType: 'event',
      targetId: 'event_1',
      action: 'ignored',
      enabled: true,
    });
  });

  it('uses event action state to render active action buttons and disable active actions', () => {
    const onSetAction = vi.fn();

    render(
      <EventFeed
        events={[{
          ...event,
          actionState: { read: true, saved: true, ignored: false },
        }]}
        loading={false}
        onSetAction={onSetAction}
      />,
    );

    const readButton = screen.getByRole('button', { name: /标记已读热点/ });
    const savedButton = screen.getByRole('button', { name: /收藏热点/ });

    expect(readButton).toHaveAttribute('aria-pressed', 'true');
    expect(savedButton).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(readButton);

    expect(onSetAction).toHaveBeenCalledWith({
      targetType: 'event',
      targetId: 'event_1',
      action: 'read',
      enabled: false,
    });
  });

  it('handles rejected event action callbacks without surfacing unhandled rejections', async () => {
    const onSetAction = vi.fn().mockRejectedValue(new Error('action failed'));

    render(
      <EventFeed
        events={[event]}
        loading={false}
        onSetAction={onSetAction}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /标记已读热点/ }));

    await waitFor(() => expect(onSetAction).toHaveBeenCalled());
  });
});

describe('ArticlesPanel', () => {
  it('shows article result summary active filters and clears filters', () => {
    const onSearch = vi.fn();

    render(
      <ArticlesPanel
        articles={[article]}
        filters={{
          q: 'agent',
          scope: 'title',
          sourceGroup: 'google',
          freshnessStatus: 'fresh',
          action: 'saved',
          sort: 'score',
        }}
        onSearch={onSearch}
        query="agent"
        totalCount={42}
      />,
    );

    expect(screen.getByText('显示 1-1 / 42 篇文章，搜索 “agent”，仅标题，按分数最高排序')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除筛选：范围 仅标题' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除筛选：平台 Google' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除筛选：新鲜度 新鲜' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除筛选：状态 已收藏' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '清空文章筛选' }));

    expect(onSearch).toHaveBeenCalledWith({
      sort: 'collected',
      direction: 'desc',
    });
  });

  it('explains hidden disabled-keyword articles and can include them explicitly', async () => {
    const onSearch = vi.fn();

    render(
      <ArticlesPanel
        articles={[article]}
        hiddenByKeywordCount={23}
        onSearch={onSearch}
        query=""
        totalCount={6}
        allTotalCount={29}
      />,
    );

    expect(
      screen.getByText('显示 1-1 / 6 篇文章，另有 23 篇已关闭关键词历史，按最新采集排序'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('包含已关闭关键词文章'));
    fireEvent.click(screen.getByRole('button', { name: '应用文章筛选' }));

    await waitFor(() =>
      expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({
        keywordVisibility: 'all',
      })),
    );
  });

  it('renders compact article decision signals and expandable enrichment details', () => {
    render(
      <ArticlesPanel
        articles={[
          {
            ...article,
            engagementSummary: { metrics: { views: 1200, likes: 42, replies: 7 } },
            enrichment: {
              author: 'Example Author',
              siteName: 'Example Site',
              publishedAt: '2026-05-06T09:00:00.000Z',
              publishedAtSource: 'meta.published_time',
              fullTextPreview: 'Full text preview for this article.',
              status: 'skipped',
              missingReasons: ['skipped'],
            },
            actionState: { read: false, saved: false, ignored: false },
          },
        ]}
        onSearch={vi.fn()}
        query=""
      />,
    );

    expect(screen.getByText(/浏览 1.2K/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '展开详情' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '展开详情' }));

    expect(screen.getByText('Example Author')).toBeInTheDocument();
    expect(screen.getByText('2026-05-06T09:00:00.000Z')).toBeInTheDocument();
    expect(screen.getByText('meta.published_time')).toBeInTheDocument();
    expect(screen.getByText('Full text preview for this article.')).toBeInTheDocument();
    expect(screen.getByText('已有足够数据，本次跳过补采')).toBeInTheDocument();
  });

  it('loads full article detail when an indexed article is expanded', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        ...article,
        enrichment: {
          status: 'success',
          fullText: 'Complete indexed article body loaded on demand.',
          fullTextPreview: 'Preview before full text',
          metadataJson: {},
          missingReasons: [],
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ArticlesPanel
        articles={[article]}
        onSearch={vi.fn()}
        query=""
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '展开详情' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/articles/raw_1'));
    expect(await screen.findByText('Complete indexed article body loaded on demand.')).toBeInTheDocument();
  });

  it('uses enriched canonical URLs for article title and original links', () => {
    render(
      <ArticlesPanel
        articles={[
          {
            ...article,
            url: 'https://news.google.com/rss/articles/wrapped?oc=5',
            enrichment: {
              canonicalUrl: 'https://publisher.example.com/canonical-story',
              resolvedUrl: 'https://publisher.example.com/resolved-story',
              status: 'success',
              missingReasons: [],
            },
          },
        ]}
        onSearch={vi.fn()}
        query=""
      />,
    );

    expect(screen.getByRole('link', { name: article.title })).toHaveAttribute(
      'href',
      'https://publisher.example.com/canonical-story',
    );
    expect(screen.getByRole('link', { name: /打开原文/ })).toHaveAttribute(
      'href',
      'https://publisher.example.com/canonical-story',
    );
  });

  it('uses enrichment preview as the article card summary when raw summary is empty', () => {
    render(
      <ArticlesPanel
        articles={[
          {
            ...article,
            summary: '暂无摘要',
            enrichment: {
              fullTextPreview: 'Fetched body preview for a title-only item.',
              status: 'success',
              missingReasons: [],
            },
          },
        ]}
        onSearch={vi.fn()}
        query=""
      />,
    );

    expect(screen.getByText('Fetched body preview for a title-only item.')).toBeInTheDocument();
    expect(screen.queryByText('暂无摘要')).not.toBeInTheDocument();
  });

  it('calls article action callback for read, saved and ignored actions', () => {
    const onSetAction = vi.fn();

    const { rerender } = render(
      <ArticlesPanel
        articles={[
          {
            ...article,
            actionState: { read: false, saved: false, ignored: false },
          },
        ]}
        onSearch={vi.fn()}
        onSetAction={onSetAction}
        query=""
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /标记已读文章/ }));
    fireEvent.click(screen.getByRole('button', { name: /收藏文章/ }));
    fireEvent.click(screen.getByRole('button', { name: /忽略文章/ }));

    expect(onSetAction).toHaveBeenCalledWith({
      targetType: 'raw_item',
      targetId: 'raw_1',
      action: 'read',
      enabled: true,
    });
    expect(onSetAction).toHaveBeenCalledWith({
      targetType: 'raw_item',
      targetId: 'raw_1',
      action: 'saved',
      enabled: true,
    });
    expect(onSetAction).toHaveBeenCalledWith({
      targetType: 'raw_item',
      targetId: 'raw_1',
      action: 'ignored',
      enabled: true,
    });

    onSetAction.mockClear();
    rerender(
      <ArticlesPanel
        articles={[
          {
            ...article,
            actionState: { read: true, saved: false, ignored: false },
          },
        ]}
        onSearch={vi.fn()}
        onSetAction={onSetAction}
        query=""
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /标记已读文章/ }));

    expect(onSetAction).toHaveBeenCalledWith({
      targetType: 'raw_item',
      targetId: 'raw_1',
      action: 'read',
      enabled: false,
    });
  });

  it('handles rejected clipboard writes when copying article summaries', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('clipboard denied'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <ArticlesPanel
        articles={[article]}
        onSearch={vi.fn()}
        query=""
      />,
    );

    expect(() => {
      fireEvent.click(screen.getByRole('button', { name: /复制摘要/ }));
    }).not.toThrow();

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(
      [
        article.title,
        article.summary,
        article.url,
      ].join('\n\n'),
    ));
  });

  it('shows article platform badges and applies platform group filters', async () => {
    const onSearch = vi.fn();

    render(
      <ArticlesPanel
        articles={[article]}
        keywords={[keyword]}
        onSearch={onSearch}
        query=""
      />,
    );

    expect(screen.getByLabelText('平台：Hacker News').querySelector('img')).toHaveAttribute(
      'src',
      'https://news.ycombinator.com/y18.svg',
    );
    expect(screen.queryByText('平台：Hacker News')).not.toBeInTheDocument();
    expect(screen.queryByText(/扫描来源/)).not.toBeInTheDocument();
    expect(screen.queryByText(/网页来源/)).not.toBeInTheDocument();
    expect(screen.queryByText('hacker_news')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('文章平台'), {
      target: { value: 'google' },
    });
    fireEvent.click(screen.getByRole('button', { name: '应用文章筛选' }));

    await waitFor(() =>
      expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({
        sourceGroup: 'google',
      })),
    );
  });

  it('only offers real platform choices in the article platform filter', () => {
    render(
      <ArticlesPanel
        articles={[article]}
        keywords={[keyword]}
        onSearch={() => undefined}
        query=""
      />,
    );

    const platformOptions = Array.from(
      screen.getByLabelText('文章平台').querySelectorAll('option'),
    ).map((option) => option.textContent);

    expect(platformOptions).toContain('X/Twitter');
    expect(platformOptions).toContain('Google');
    expect(platformOptions).toContain('Bing');
    expect(platformOptions).toContain('搜狗');
    expect(platformOptions).not.toContain('搜狗微信');
    expect(platformOptions).not.toContain('DuckDuckGo');
    expect(platformOptions).not.toContain('SearXNG');
    expect(platformOptions).not.toContain('RSS');
    expect(platformOptions).not.toContain('搜索 RSS');

    fireEvent.click(screen.getByRole('button', { name: '全部平台' }));
    const googleOption = within(screen.getByRole('listbox')).getByRole('option', { name: 'Google' });
    expect(googleOption.querySelector('img')).toHaveAttribute(
      'src',
      'https://www.google.com/favicon.ico',
    );
  });

  it('applies article keyword filters from configured keywords', async () => {
    const onSearch = vi.fn();

    render(
      <ArticlesPanel
        articles={[article]}
        keywords={[keyword]}
        onSearch={onSearch}
        query=""
      />,
    );

    fireEvent.change(screen.getByLabelText('文章关键字'), {
      target: { value: 'Claude Code' },
    });
    fireEvent.click(screen.getByRole('button', { name: '应用文章筛选' }));

    await waitFor(() =>
      expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({
        keywordValue: 'Claude Code',
      })),
    );
  });

  it('does not offer disabled keywords in the article keyword filter', () => {
    render(
      <ArticlesPanel
        articles={[article]}
        keywords={[
          keyword,
          {
            ...keyword,
            id: 'keyword_disabled',
            value: 'DeepSeek',
            enabled: false,
          },
        ]}
        onSearch={vi.fn()}
        query=""
      />,
    );

    const options = Array.from(
      screen.getByLabelText('文章关键字').querySelectorAll('option'),
    ).map((option) => option.textContent);

    expect(options).toContain('Claude Code');
    expect(options).not.toContain('DeepSeek');
  });
});

describe('StatusPanel', () => {
  it('renders baseline notification policy signals', () => {
    render(<StatusPanel eventCount={1} onScan={() => undefined} sources={[]} />);

    expect(screen.getByText('高可信事件')).toBeInTheDocument();
    expect(screen.getByText('邮件通知')).toBeInTheDocument();
    expect(screen.getByText('中等信号')).toBeInTheDocument();
    expect(screen.getByText('信息流/文章')).toBeInTheDocument();
    expect(screen.getByText('假冒高风险')).toBeInTheDocument();
    expect(screen.getByText('静默过滤')).toBeInTheDocument();
  });

  it('renders source health summary metrics', () => {
    render(
      <StatusPanel
        eventCount={0}
        onScan={() => undefined}
        sources={[
          source,
          {
            ...source,
            id: 'source_2',
            name: 'RSS',
            platform: 'rss',
            enabled: false,
            errorCount: 3,
            lastSuccessAt: '2026-05-03T00:00:00.000Z',
          },
        ]}
      />,
    );

    expect(screen.getByText('启用来源')).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(screen.getByText('异常来源')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('最近来源成功')).toBeInTheDocument();
    expect(screen.getByText('2026-05-04T00:00:00.000Z')).toBeInTheDocument();
  });

  it('renders running scan progress details', () => {
    render(
      <StatusPanel
        activeScanRun={runningScanRun}
        eventCount={0}
        onScan={() => undefined}
        sources={[source]}
      />,
    );

    expect(screen.getByText('扫描阶段')).toBeInTheDocument();
    expect(screen.getByText('采集中')).toBeInTheDocument();
    expect(screen.getByText('信息源')).toBeInTheDocument();
    expect(screen.getByText('5 / 12')).toBeInTheDocument();
    expect(screen.getByText('关键词')).toBeInTheDocument();
    expect(screen.getByText('18 / 45')).toBeInTheDocument();
    expect(screen.getByText('采集任务')).toBeInTheDocument();
    expect(screen.getByText('19 / 45')).toBeInTheDocument();
    expect(screen.getByText('当前信息源')).toBeInTheDocument();
    expect(screen.getByText('微博热搜')).toBeInTheDocument();
    expect(screen.getByText('当前关键词')).toBeInTheDocument();
    expect(screen.getByText('OpenAI')).toBeInTheDocument();
  });
});

describe('App', () => {
  it('shows global scan progress and disables scan actions while a scan is running', async () => {
    const fetchMock = appFetchMock({
      keywords: [keyword],
      scanRuns: [runningScanRun],
      sources: [source],
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(await screen.findByText('正在扫描 42%')).toBeInTheDocument();
    expect(screen.getByText('来源 5/12')).toBeInTheDocument();
    expect(screen.getByText('关键词 18/45')).toBeInTheDocument();
    expect(screen.getByText('当前：微博热搜 / OpenAI')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '全局扫描进度' })).toHaveAttribute(
      'aria-valuenow',
      '42',
    );
    expect(screen.getAllByRole('button', { name: /扫描中 42%/ })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /扫描中 42%/ })[0]).toBeDisabled();
  });

  it('does not surface keyword loading errors during initial feed load', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/events') return Promise.resolve(eventResponse([]));
      if (url === '/api/keywords') return Promise.resolve(keywordResponse([]));
      if (url === '/api/sources') return Promise.resolve(sourcesResponse([]));
      if (url.startsWith('/api/scans')) return Promise.resolve(scanRunsResponse([]));
      if (url === '/api/articles') return Promise.resolve(articlesResponse([]));
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    await screen.findByText('等待第一次扫描');

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('keeps source loading errors after events finish loading', async () => {
    const eventsRequest = deferred<ReturnType<typeof eventResponse>>();
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/events') return eventsRequest.promise;
      if (url === '/api/keywords') return Promise.resolve(keywordResponse([]));
      if (url === '/api/sources') return Promise.resolve({ ok: false });
      if (url.startsWith('/api/scans')) return Promise.resolve(scanRunsResponse([]));
      if (url === '/api/articles') return Promise.resolve(articlesResponse([]));
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(await screen.findByRole('alert')).toHaveTextContent('来源加载失败');

    await act(async () => {
      eventsRequest.resolve(eventResponse([]));
    });

    await screen.findByText('等待第一次扫描');
    expect(screen.getByRole('alert')).toHaveTextContent('来源加载失败');
  });

  it('switches between tabs and searches collected articles', async () => {
    const fetchMock = appFetchMock({ keywords: [keyword], scanRuns: [scanRun], articles: [article] });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    await screen.findByText('等待第一次扫描');

    const feedTab = screen.getByRole('button', { name: '热点信号' });
    const settingsTab = screen.getByRole('button', { name: '设置' });
    const scansTab = screen.getByRole('button', { name: '扫描记录' });
    const articlesTab = screen.getByRole('button', { name: '搜索文章' });

    expect(feedTab).toHaveAttribute('aria-pressed', 'true');
    expect(settingsTab).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(settingsTab);
    expect(settingsTab).toHaveAttribute('aria-pressed', 'true');
    expect(feedTab).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('搜索关键字')).toBeInTheDocument();
    expect(screen.queryByLabelText('主题名称')).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: '关闭 Claude Code 搜索' })).toBeChecked();
    expect(screen.getByRole('button', { name: '展开 Hacker News 来源策略' })).toBeInTheDocument();
    expect(screen.getByText('最近成功 2026-05-04T00:00:00.000Z')).toBeInTheDocument();

    fireEvent.click(scansTab);
    expect(scansTab).toHaveAttribute('aria-pressed', 'true');
    expect(settingsTab).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { name: '扫描记录' })).toBeInTheDocument();
    expect(screen.getByText('候选：8')).toBeInTheDocument();
    expect(screen.getByText('事件：3')).toBeInTheDocument();
    expect(screen.queryByText('暂无扫描记录')).not.toBeInTheDocument();

    fireEvent.click(articlesTab);
    expect(articlesTab).toHaveAttribute('aria-pressed', 'true');
    expect(scansTab).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { name: '搜索文章' })).toBeInTheDocument();
    expect(screen.getByLabelText('平台：Hacker News')).toBeInTheDocument();
    expect(screen.getByText('OpenAI announces a model update')).toBeInTheDocument();
    expect(screen.getByText(/Official model update details/)).toBeInTheDocument();
    expect(screen.queryByText('暂无搜索文章')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('搜索文章'), {
      target: { value: 'Claude' },
    });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));

    await screen.findByText('Claude Code adds terminal agents');
    expect(fetchMock).toHaveBeenCalledWith('/api/articles?q=Claude');
  });

  it('applies sorting and filters across dashboard panels', async () => {
    const fetchMock = appFetchMock({
      keywords: [keyword],
      scanRuns: [scanRun],
      articles: [article],
      sources: [
        source,
        {
          ...source,
          id: 'source_2',
          name: 'RSS',
          platform: 'rss',
          errorCount: 2,
          lastErrorMessage: 'RSS timeout',
        },
      ],
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    await screen.findByText('等待第一次扫描');

    fireEvent.change(screen.getByLabelText('筛选热点'), {
      target: { value: 'Gemini' },
    });
    fireEvent.change(screen.getByLabelText('热点排序'), {
      target: { value: 'heat' },
    });
    fireEvent.change(screen.getByLabelText('热点可信度'), {
      target: { value: 'high' },
    });
    fireEvent.click(screen.getByRole('button', { name: '应用热点筛选' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/events?q=Gemini&confidence=high&sort=heat&direction=desc',
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: '搜索文章' }));
    fireEvent.change(screen.getByLabelText('文章平台'), {
      target: { value: 'google' },
    });
    fireEvent.change(screen.getByLabelText('文章排序'), {
      target: { value: 'score' },
    });
    fireEvent.click(screen.getByRole('button', { name: '应用文章筛选' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/articles?sourceGroup=google&sort=score&direction=desc',
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: '扫描记录' }));
    fireEvent.change(screen.getByLabelText('扫描状态'), {
      target: { value: 'failed' },
    });
    fireEvent.change(screen.getByLabelText('扫描排序'), {
      target: { value: 'candidateCount' },
    });
    fireEvent.click(screen.getByRole('button', { name: '应用扫描筛选' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/scans?status=failed&sort=candidateCount&direction=desc',
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.change(screen.getByLabelText('来源健康筛选'), {
      target: { value: 'error' },
    });
    fireEvent.change(screen.getByLabelText('来源排序'), {
      target: { value: 'errorCount' },
    });
    fireEvent.click(screen.getByRole('button', { name: '应用来源筛选' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/sources?health=error&sort=errorCount&direction=desc',
      ),
    );
  });

  it('toggles source collection from settings', async () => {
    const disabledSource: SourceConfig = {
      ...source,
      enabled: false,
      lastScannedAt: undefined,
      lastSuccessAt: undefined,
    };
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/events') return Promise.resolve(eventResponse([]));
      if (url === '/api/keywords') return Promise.resolve(keywordResponse([keyword]));
      if (url === '/api/sources/source_1' && init?.method === 'PATCH') {
        return Promise.resolve({
          ok: true,
          json: vi.fn().mockResolvedValue({ ...disabledSource, enabled: true }),
        });
      }
      if (url === '/api/sources') return Promise.resolve(sourcesResponse([disabledSource]));
      if (url.startsWith('/api/scans')) return Promise.resolve(scanRunsResponse([]));
      if (url === '/api/articles') return Promise.resolve(articlesResponse([]));
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    await screen.findByText('等待第一次扫描');

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('switch', { name: '开启 Hacker News 来源组' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/sources/source_1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true }),
      }),
    );
  });

  it('refreshes feed and article lists after keyword switches change', async () => {
    const disabledKeyword = { ...keyword, enabled: false };
    let keywordsResponse = [keyword];
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/events') return Promise.resolve(eventResponse([]));
      if (url === '/api/articles') return Promise.resolve(articlesResponse([]));
      if (url === '/api/keywords') return Promise.resolve(keywordResponse(keywordsResponse));
      if (url === '/api/keywords/keyword_1' && init?.method === 'PATCH') {
        keywordsResponse = [disabledKeyword];
        return Promise.resolve({
          ok: true,
          json: vi.fn().mockResolvedValue(disabledKeyword),
        });
      }
      if (url === '/api/sources') return Promise.resolve(sourcesResponse([]));
      if (url.startsWith('/api/scans')) return Promise.resolve(scanRunsResponse([]));
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    await screen.findByText('等待第一次扫描');

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('switch', { name: '关闭 Claude Code 搜索' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/keywords/keyword_1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      }),
    );
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url]) => url === '/api/events')).toHaveLength(2);
      expect(fetchMock.mock.calls.filter(([url]) => url === '/api/articles')).toHaveLength(2);
    });
  });

  it('keeps the newest event request when scans finish before initial loading', async () => {
    const initialEvents = deferred<ReturnType<typeof eventResponse>>();
    let eventRequestCount = 0;
    let scanRunRequestCount = 0;
    let sourceRequestCount = 0;
    const staleEvent: HotEvent = { ...event, id: 'event_stale', title: '过期旧热点' };
    const freshEvent: HotEvent = { ...event, id: 'event_fresh', title: '扫描新热点' };
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/scans' && init?.method === 'POST') return Promise.resolve({ ok: true });
      if (url.startsWith('/api/scans?status=running')) {
        return Promise.resolve(scanRunsResponse([]));
      }
      if (url === '/api/scans') {
        scanRunRequestCount += 1;
        return Promise.resolve(
          scanRunsResponse(
            scanRunRequestCount === 1
              ? []
              : [{ ...scanRun, id: 'scan_fresh', candidateCount: 12, eventCount: 4 }],
          ),
        );
      }
      if (url === '/api/keywords') return Promise.resolve(keywordResponse([]));
      if (url === '/api/sources') {
        sourceRequestCount += 1;
        return Promise.resolve(sourcesResponse([source]));
      }
      if (url === '/api/articles') return Promise.resolve(articlesResponse([]));
      if (url !== '/api/events') throw new Error(`Unexpected URL: ${url}`);
      eventRequestCount += 1;
      if (eventRequestCount === 1) return initialEvents.promise;
      return Promise.resolve(eventResponse([freshEvent]));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '立即扫描' }));

    await screen.findByText('扫描新热点');

    await act(async () => {
      initialEvents.resolve(eventResponse([staleEvent]));
    });

    expect(screen.getByText('扫描新热点')).toBeInTheDocument();
    expect(screen.queryByText('过期旧热点')).not.toBeInTheDocument();
    expect(sourceRequestCount).toBe(2);

    fireEvent.click(screen.getByRole('button', { name: '扫描记录' }));
    expect(screen.getByText('候选：12')).toBeInTheDocument();
    expect(screen.getByText('事件：4')).toBeInTheDocument();
  });

  it('does not trigger duplicate scans while a scan is already in flight', async () => {
    const scanRequest = deferred<{ ok: true }>();
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/scans' && init?.method === 'POST') return scanRequest.promise;
      if (url.startsWith('/api/scans')) return Promise.resolve(scanRunsResponse([]));
      if (url === '/api/keywords') return Promise.resolve(keywordResponse([]));
      if (url === '/api/sources') return Promise.resolve(sourcesResponse([]));
      if (url === '/api/articles') return Promise.resolve(articlesResponse([]));
      if (url !== '/api/events') throw new Error(`Unexpected URL: ${url}`);
      return Promise.resolve(eventResponse([]));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    await screen.findByText('等待第一次扫描');

    const scanButton = screen.getByRole('button', { name: '立即扫描' });
    await act(async () => {
      scanButton.click();
      scanButton.click();
    });

    expect(fetchMock.mock.calls.filter(([url, init]) => url === '/api/scans' && init?.method === 'POST')).toHaveLength(
      1,
    );

    await act(async () => {
      scanRequest.resolve({ ok: true });
    });

    await waitFor(() => expect(screen.getByRole('button', { name: '立即扫描' })).toBeEnabled());
  });
});
