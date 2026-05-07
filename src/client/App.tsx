import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpenCheck,
  ClipboardList,
  Flame,
  KeyRound,
  Newspaper,
  RadioTower,
  RotateCw,
  ScanSearch,
  Settings,
} from 'lucide-react';
import {
  createKeyword as createKeywordRequest,
  fetchArticleList,
  fetchEventList,
  fetchKeywords,
  fetchScanRuns,
  fetchSources,
  setItemAction,
  triggerScan,
  updateKeywordEnabled,
  updateSource as updateSourceRequest,
} from './api';
import { ArticlesPanel } from './components/ArticlesPanel';
import { EventFeed } from './components/EventFeed';
import { ScanRunsPanel } from './components/ScanRunsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { StatusPanel } from './components/StatusPanel';
import {
  BackgroundBeams,
  BentoGrid,
  BentoGridItem,
  MovingBorderButton,
  Spotlight,
} from './components/ui/aceternity';
import type {
  ArticleQueryOptions,
  EventQueryOptions,
  FacetResponse,
  ScanRun,
  ScanRunQueryOptions,
  SourceQueryOptions,
} from './api';
import {
  boundedScanCount,
  runningScanFallback,
  scanCurrentTargetLabel,
  scanPhaseLabel,
  scanProgressPercent,
} from './scanProgress';
import type { HotEvent, Keyword, SearchArticle, SourceConfig } from '../shared/types';

type ActiveTab = 'feed' | 'settings' | 'scans' | 'articles';

const deckTabs = [
  { id: 'feed', label: '热点信号', Icon: RadioTower },
  { id: 'settings', label: '设置', Icon: Settings },
  { id: 'scans', label: '扫描记录', Icon: ClipboardList },
  { id: 'articles', label: '搜索文章', Icon: Newspaper },
] as const;

const snapshotIcons = {
  events: Flame,
  keywords: KeyRound,
  scans: ScanSearch,
  articles: BookOpenCheck,
} as const;

function formatLastUpdated(date: Date) {
  return date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function hasSourceFilters(filters: SourceQueryOptions): boolean {
  return Boolean(
    filters.q ||
      filters.platform ||
      filters.type ||
      filters.authorityLevel ||
      filters.enabled !== undefined ||
      filters.health ||
      filters.sort ||
      filters.direction,
  );
}

function serializeQueryValue(value: string | number | boolean | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  const serialized = Array.isArray(value) ? value.join(',') : String(value);
  return serialized.trim() ? serialized : undefined;
}

function dashboardParams(): URLSearchParams | undefined {
  if (typeof window === 'undefined') return undefined;
  if (globalThis.process?.env?.NODE_ENV === 'test') return undefined;
  return new URLSearchParams(window.location.search);
}

function queryParam(params: URLSearchParams | undefined, key: string): string | undefined {
  const value = params?.get(key)?.trim();
  return value || undefined;
}

function readActiveTabFromUrl(): ActiveTab {
  const tab = queryParam(dashboardParams(), 'tab');
  return deckTabs.some((item) => item.id === tab) ? tab as ActiveTab : 'feed';
}

function readEventFiltersFromUrl(): EventQueryOptions {
  const params = dashboardParams();
  const sort = queryParam(params, 'eventSort') as EventQueryOptions['sort'];
  const filters: EventQueryOptions = {
    q: queryParam(params, 'eventQ'),
    confidence: queryParam(params, 'eventConfidence') as EventQueryOptions['confidence'],
    sourceGroup: queryParam(params, 'eventSourceGroup') as EventQueryOptions['sourceGroup'],
    keywordValue: queryParam(params, 'eventKeyword'),
    action: queryParam(params, 'eventAction') as EventQueryOptions['action'],
    keywordVisibility: queryParam(params, 'eventKeywordVisibility') as EventQueryOptions['keywordVisibility'],
  };
  if (sort) {
    filters.sort = sort;
    filters.direction = 'desc';
  }
  return filters;
}

function readArticleFiltersFromUrl(): ArticleQueryOptions {
  const params = dashboardParams();
  const sort = queryParam(params, 'articleSort') as ArticleQueryOptions['sort'];
  const filters: ArticleQueryOptions = {
    q: queryParam(params, 'articleQ'),
    scope: queryParam(params, 'articleScope') as ArticleQueryOptions['scope'],
    sourceGroup: queryParam(params, 'articleSourceGroup') as ArticleQueryOptions['sourceGroup'],
    keywordValue: queryParam(params, 'articleKeyword'),
    freshnessStatus: queryParam(params, 'articleFreshness') as ArticleQueryOptions['freshnessStatus'],
    action: queryParam(params, 'articleAction') as ArticleQueryOptions['action'],
    keywordVisibility: queryParam(params, 'articleKeywordVisibility') as ArticleQueryOptions['keywordVisibility'],
  };
  if (sort) {
    filters.sort = sort;
    filters.direction = 'desc';
  }
  return filters;
}

function writeDashboardUrl(
  tab: ActiveTab,
  eventFilters: EventQueryOptions,
  articleFilters: ArticleQueryOptions,
) {
  if (typeof window === 'undefined') return;

  const params = new URLSearchParams();
  params.set('tab', tab);
  const entries: Array<[string, string | number | boolean | string[] | undefined]> = [
    ['eventQ', eventFilters.q],
    ['eventConfidence', eventFilters.confidence as string | string[] | undefined],
    ['eventSourceGroup', eventFilters.sourceGroup as string | string[] | undefined],
    ['eventKeyword', eventFilters.keywordValue],
    ['eventAction', eventFilters.action as string | string[] | undefined],
    ['eventKeywordVisibility', eventFilters.keywordVisibility],
    ['eventSort', eventFilters.sort],
    ['articleQ', articleFilters.q],
    ['articleScope', articleFilters.scope],
    ['articleSourceGroup', articleFilters.sourceGroup as string | string[] | undefined],
    ['articleKeyword', articleFilters.keywordValue],
    ['articleFreshness', articleFilters.freshnessStatus as string | string[] | undefined],
    ['articleAction', articleFilters.action as string | string[] | undefined],
    ['articleKeywordVisibility', articleFilters.keywordVisibility],
    ['articleSort', articleFilters.sort],
  ];

  for (const [key, value] of entries) {
    const serialized = serializeQueryValue(value);
    if (serialized) params.set(key, serialized);
  }

  window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
}

export function App() {
  const [events, setEvents] = useState<HotEvent[]>([]);
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [scanRuns, setScanRuns] = useState<ScanRun[]>([]);
  const [activeScanRun, setActiveScanRun] = useState<ScanRun | undefined>();
  const [articles, setArticles] = useState<SearchArticle[]>([]);
  const [eventTotalCount, setEventTotalCount] = useState(0);
  const [articleTotalCount, setArticleTotalCount] = useState(0);
  const [eventAllTotalCount, setEventAllTotalCount] = useState(0);
  const [articleAllTotalCount, setArticleAllTotalCount] = useState(0);
  const [eventHiddenByKeywordCount, setEventHiddenByKeywordCount] = useState(0);
  const [articleHiddenByKeywordCount, setArticleHiddenByKeywordCount] = useState(0);
  const [eventFacets, setEventFacets] = useState<FacetResponse>({});
  const [articleFacets, setArticleFacets] = useState<FacetResponse>({});
  const [sources, setSources] = useState<SourceConfig[]>([]);
  const [sourceRows, setSourceRows] = useState<SourceConfig[]>([]);
  const [articleQuery, setArticleQuery] = useState(() => readArticleFiltersFromUrl().q ?? '');
  const [eventFilters, setEventFilters] = useState<EventQueryOptions>(() => readEventFiltersFromUrl());
  const [articleFilters, setArticleFilters] = useState<ArticleQueryOptions>(() => readArticleFiltersFromUrl());
  const [scanRunFilters, setScanRunFilters] = useState<ScanRunQueryOptions>({});
  const [sourceFilters, setSourceFilters] = useState<SourceQueryOptions>({});
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => readActiveTabFromUrl());
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState('尚未同步');
  const latestEventsRequestId = useRef(0);
  const latestKeywordsRequestId = useRef(0);
  const latestScanRunsRequestId = useRef(0);
  const latestActiveScanRunRequestId = useRef(0);
  const latestArticlesRequestId = useRef(0);
  const latestSourcesRequestId = useRef(0);
  const latestSourceRowsRequestId = useRef(0);
  const scanInFlightRef = useRef(false);
  const initialLoadStartedRef = useRef(false);

  const loadEvents = useCallback(async (
    filters: EventQueryOptions = {},
  ) => {
    const requestId = latestEventsRequestId.current + 1;
    latestEventsRequestId.current = requestId;
    setLoading(true);
    try {
      const nextEvents = await fetchEventList(filters);
      if (requestId !== latestEventsRequestId.current) return;
      setEvents(nextEvents.items);
      setEventTotalCount(nextEvents.total);
      setEventAllTotalCount(nextEvents.allTotal ?? nextEvents.total);
      setEventHiddenByKeywordCount(nextEvents.hiddenByKeywordTotal ?? 0);
      setEventFacets(nextEvents.facets);
      setLastUpdatedLabel(formatLastUpdated(new Date()));
    } catch (loadError) {
      if (requestId !== latestEventsRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '热点列表加载失败');
    } finally {
      if (requestId === latestEventsRequestId.current) setLoading(false);
    }
  }, []);

  const loadKeywords = useCallback(async () => {
    const requestId = latestKeywordsRequestId.current + 1;
    latestKeywordsRequestId.current = requestId;
    try {
      const nextKeywords = await fetchKeywords();
      if (requestId !== latestKeywordsRequestId.current) return;
      setKeywords(nextKeywords);
    } catch (loadError) {
      if (requestId !== latestKeywordsRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '关键词加载失败');
    }
  }, []);

  const loadScanRuns = useCallback(async (
    filters: ScanRunQueryOptions = {},
  ) => {
    const requestId = latestScanRunsRequestId.current + 1;
    latestScanRunsRequestId.current = requestId;
    try {
      const nextScanRuns = await fetchScanRuns(filters);
      if (requestId !== latestScanRunsRequestId.current) return;
      setScanRuns(nextScanRuns);
    } catch (loadError) {
      if (requestId !== latestScanRunsRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '扫描记录加载失败');
    }
  }, []);

  const loadActiveScanRun = useCallback(async () => {
    const requestId = latestActiveScanRunRequestId.current + 1;
    latestActiveScanRunRequestId.current = requestId;
    try {
      const runningRuns = await fetchScanRuns({
        status: 'running',
        sort: 'started',
        direction: 'desc',
      });
      if (requestId !== latestActiveScanRunRequestId.current) return;
      setActiveScanRun(runningRuns.find((run) => run.status === 'running'));
    } catch (loadError) {
      if (requestId !== latestActiveScanRunRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '扫描记录加载失败');
    }
  }, []);

  const loadArticles = useCallback(async (
    filters: ArticleQueryOptions = {},
  ) => {
    const requestId = latestArticlesRequestId.current + 1;
    latestArticlesRequestId.current = requestId;
    try {
      const nextArticles = await fetchArticleList(filters);
      if (requestId !== latestArticlesRequestId.current) return;
      setArticles(nextArticles.items);
      setArticleTotalCount(nextArticles.total);
      setArticleAllTotalCount(nextArticles.allTotal ?? nextArticles.total);
      setArticleHiddenByKeywordCount(nextArticles.hiddenByKeywordTotal ?? 0);
      setArticleFacets(nextArticles.facets);
    } catch (loadError) {
      if (requestId !== latestArticlesRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '文章加载失败');
    }
  }, []);

  const loadSources = useCallback(async (syncRows = false) => {
    const requestId = latestSourcesRequestId.current + 1;
    latestSourcesRequestId.current = requestId;
    const sourceRowsRequestId = syncRows
      ? latestSourceRowsRequestId.current + 1
      : 0;
    if (syncRows) {
      latestSourceRowsRequestId.current = sourceRowsRequestId;
    }
    try {
      const nextSources = await fetchSources();
      if (requestId !== latestSourcesRequestId.current) return;
      setSources(nextSources);
      if (syncRows && sourceRowsRequestId === latestSourceRowsRequestId.current) {
        setSourceRows(nextSources);
      }
    } catch (loadError) {
      if (requestId !== latestSourcesRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '来源加载失败');
    }
  }, []);

  const loadSourceRows = useCallback(async (filters: SourceQueryOptions = sourceFilters) => {
    const requestId = latestSourceRowsRequestId.current + 1;
    latestSourceRowsRequestId.current = requestId;
    try {
      const nextSources = await fetchSources(filters);
      if (requestId !== latestSourceRowsRequestId.current) return;
      setSourceRows(nextSources);
    } catch (loadError) {
      if (requestId !== latestSourceRowsRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '来源加载失败');
    }
  }, [sourceFilters]);

  useEffect(() => {
    if (initialLoadStartedRef.current) return;
    initialLoadStartedRef.current = true;
    void loadEvents(eventFilters);
    void loadKeywords();
    void loadScanRuns();
    void loadActiveScanRun();
    void loadArticles(articleFilters);
    void loadSources(true);
  }, [
    articleFilters,
    eventFilters,
    loadActiveScanRun,
    loadArticles,
    loadEvents,
    loadKeywords,
    loadScanRuns,
    loadSources,
  ]);

  useEffect(() => {
    if (!scanning && activeScanRun?.status !== 'running') {
      return undefined;
    }

    void loadActiveScanRun();
    void loadScanRuns(scanRunFilters);
    const intervalId = window.setInterval(() => {
      void loadActiveScanRun();
      void loadScanRuns(scanRunFilters);
    }, 1_500);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeScanRun?.status, loadActiveScanRun, loadScanRuns, scanRunFilters, scanning]);

  async function handleScan() {
    if (scanning || scanInFlightRef.current) return;
    scanInFlightRef.current = true;
    setScanning(true);
    setError(null);
    try {
      await triggerScan();
      await Promise.all([
        loadEvents(eventFilters),
        loadActiveScanRun(),
        loadScanRuns(scanRunFilters),
        loadArticles(articleFilters),
        hasSourceFilters(sourceFilters)
          ? Promise.all([loadSources(false), loadSourceRows(sourceFilters)])
          : loadSources(true),
      ]);
    } catch (scanError) {
      setError(scanError instanceof Error ? scanError.message : '扫描触发失败');
    } finally {
      scanInFlightRef.current = false;
      setScanning(false);
    }
  }

  async function handleCreateKeyword(value: string) {
    setError(null);
    try {
      await createKeywordRequest(value);
      await loadKeywords();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : '关键词创建失败');
    }
  }

  async function handleToggleKeyword(id: string, enabled: boolean) {
    setError(null);
    try {
      await updateKeywordEnabled(id, enabled);
      await Promise.all([
        loadKeywords(),
        loadEvents(eventFilters),
        loadArticles(articleFilters),
      ]);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : '关键词更新失败');
    }
  }

  async function handleToggleAllKeywords(enabled: boolean, ids: string[]) {
    if (ids.length === 0) return;
    setError(null);
    try {
      await Promise.all(ids.map((id) => updateKeywordEnabled(id, enabled)));
      await Promise.all([
        loadKeywords(),
        loadEvents(eventFilters),
        loadArticles(articleFilters),
      ]);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : '关键词更新失败');
    }
  }

  async function handleToggleSource(id: string, enabled: boolean) {
    setError(null);
    try {
      await updateSourceRequest(id, { enabled });
      await (hasSourceFilters(sourceFilters)
        ? Promise.all([loadSources(false), loadSourceRows(sourceFilters)])
        : loadSources(true));
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : '来源更新失败');
    }
  }

  async function handleToggleAllSources(enabled: boolean, ids: string[]) {
    if (ids.length === 0) return;
    setError(null);
    try {
      await Promise.all(ids.map((id) => updateSourceRequest(id, { enabled })));
      await (hasSourceFilters(sourceFilters)
        ? Promise.all([loadSources(false), loadSourceRows(sourceFilters)])
        : loadSources(true));
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : '来源更新失败');
    }
  }

  async function handleApplyEventFilters(filters: EventQueryOptions) {
    setError(null);
    setEventFilters(filters);
    writeDashboardUrl(activeTab, filters, articleFilters);
    await loadEvents(filters);
  }

  async function handleSearchArticles(filters: ArticleQueryOptions) {
    setError(null);
    setArticleQuery(filters.q ?? '');
    setArticleFilters(filters);
    writeDashboardUrl('articles', eventFilters, filters);
    await loadArticles(filters);
  }

  async function handleSetArticleAction(input: {
    targetType: 'raw_item';
    targetId: string;
    action: 'read' | 'saved' | 'ignored';
    enabled: boolean;
  }) {
    setError(null);
    try {
      const { actionState } = await setItemAction(input);
      setArticles((currentArticles) => {
        if (input.action === 'ignored' && actionState.ignored) {
          return currentArticles.filter((article) => article.id !== input.targetId);
        }

        return currentArticles.map((article) => (
          article.id === input.targetId
            ? { ...article, actionState }
            : article
        ));
      });
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : '动作更新失败');
    }
  }

  async function handleSetEventAction(input: {
    targetType: 'event';
    targetId: string;
    action: 'read' | 'saved' | 'ignored';
    enabled: boolean;
  }) {
    setError(null);
    try {
      const { actionState } = await setItemAction(input);
      setEvents((currentEvents) => {
        if (input.action === 'ignored' && actionState.ignored) {
          return currentEvents.filter((event) => event.id !== input.targetId);
        }

        return currentEvents.map((event) => (
          event.id === input.targetId
            ? { ...event, actionState }
            : event
        ));
      });
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : '动作更新失败');
    }
  }

  async function handleApplyScanFilters(filters: ScanRunQueryOptions) {
    setError(null);
    setScanRunFilters(filters);
    await loadScanRuns(filters);
  }

  async function handleApplySourceFilters(filters: SourceQueryOptions) {
    setError(null);
    setSourceFilters(filters);
    await loadSourceRows(filters);
  }

  function handleTabChange(tab: ActiveTab) {
    setActiveTab(tab);
    writeDashboardUrl(tab, eventFilters, articleFilters);
  }

  function renderActivePanel() {
    if (activeTab === 'settings') {
      return (
        <SettingsPanel
          keywords={keywords}
          onCreateKeyword={handleCreateKeyword}
          onToggleAllKeywords={handleToggleAllKeywords}
          onToggleAllSources={handleToggleAllSources}
          onToggleKeyword={handleToggleKeyword}
          onToggleSource={handleToggleSource}
          sourceFilters={sourceFilters}
          onApplySourceFilters={handleApplySourceFilters}
          sources={sourceRows}
        />
      );
    }

    if (activeTab === 'scans') {
      return (
        <ScanRunsPanel
          filters={scanRunFilters}
          onApplyFilters={handleApplyScanFilters}
          runs={scanRuns}
        />
      );
    }
    if (activeTab === 'articles') {
      return (
        <ArticlesPanel
          articles={articles}
          allTotalCount={articleAllTotalCount}
          facets={articleFacets}
          filters={articleFilters}
          hiddenByKeywordCount={articleHiddenByKeywordCount}
          keywords={keywords}
          onSearch={handleSearchArticles}
          onSetAction={handleSetArticleAction}
          query={articleQuery}
          totalCount={articleTotalCount}
        />
      );
    }
    return (
      <EventFeed
        events={events}
        allTotalCount={eventAllTotalCount}
        facets={eventFacets}
        filters={eventFilters}
        hiddenByKeywordCount={eventHiddenByKeywordCount}
        keywords={keywords}
        loading={loading}
        onApplyFilters={handleApplyEventFilters}
        onSetAction={handleSetEventAction}
        totalCount={eventTotalCount}
      />
    );
  }

  const activeKeywordCount = keywords.filter((keyword) => keyword.enabled).length;
  const visibleScanRun = activeScanRun ?? (scanning ? runningScanFallback() : undefined);
  const activeScanPercent = scanProgressPercent(visibleScanRun);
  const scanActive = Boolean(visibleScanRun);
  const scanButtonLabel = scanActive ? `扫描中 ${activeScanPercent}%` : '快速扫描';
  const latestScanStatus = scanRuns[0]?.status ?? 'standby';
  const snapshot = [
    {
      id: 'events',
      label: '活跃热点',
      value: eventTotalCount || events.length,
      detail: scanActive
        ? `扫描推进中 ${activeScanPercent}%`
        : eventAllTotalCount > eventTotalCount
          ? `当前可见 / 共 ${eventAllTotalCount}`
          : eventTotalCount === 0
            ? '等待新信号'
          : '当前可见',
      Icon: snapshotIcons.events,
    },
    {
      id: 'keywords',
      label: '开启关键词',
      value: activeKeywordCount,
      detail: `${keywords.length} 个已配置`,
      Icon: snapshotIcons.keywords,
    },
    {
      id: 'scans',
      label: '扫描批次',
      value: scanRuns.length,
      detail: latestScanStatus,
      Icon: snapshotIcons.scans,
    },
    {
      id: 'articles',
      label: '文章缓存',
      value: articleTotalCount || articles.length,
      detail: articleQuery
        ? `搜索：${articleQuery}`
        : articleAllTotalCount > articleTotalCount
          ? `当前可见 / 共 ${articleAllTotalCount}`
          : articleTotalCount === 0
            ? '暂无缓存'
          : '当前可见',
      Icon: snapshotIcons.articles,
    },
  ] as const;

  return (
    <main className="app-shell">
      <header className="deck-header">
        <Spotlight />
        <BackgroundBeams />
        <div className="deck-header__copy">
          <p className="eyebrow">AI Hot Monitor / Signal Room</p>
          <h1>AI 热点雷达工作台</h1>
          <p className="deck-subtitle">
            盯住模型发布、AI 编程工具和可信来源，把值得第一时间分享的信号推到眼前。
          </p>
        </div>
        <div className="deck-header__actions">
          <div className="deck-status" aria-label="雷达状态">
            <span className="deck-status__dot" aria-hidden="true" />
            <span>{scanActive ? 'SCAN ACTIVE' : 'WATCHING'}</span>
          </div>
          <MovingBorderButton
            aria-label={scanActive ? scanButtonLabel : '快速扫描热点'}
            className="deck-scan-button"
            disabled={scanActive}
            duration={1800}
            onClick={handleScan}
            type="button"
          >
            <RotateCw
              aria-hidden="true"
              className={scanActive ? 'icon-spin' : undefined}
              size={18}
            />
            {scanButtonLabel}
          </MovingBorderButton>
        </div>
      </header>

      {visibleScanRun ? (
        <section className="global-scan-progress" aria-label="当前扫描进度">
          <div className="global-scan-progress__meta">
            <div>
              <strong>正在扫描 {activeScanPercent}%</strong>
              <span>{scanPhaseLabel(visibleScanRun)}</span>
            </div>
            <div className="global-scan-progress__counts">
              <span>
                来源 {boundedScanCount(visibleScanRun.completedSources)}/{boundedScanCount(visibleScanRun.totalSources)}
              </span>
              <span>
                关键词 {boundedScanCount(visibleScanRun.completedKeywords)}/{boundedScanCount(visibleScanRun.totalKeywords)}
              </span>
              {scanCurrentTargetLabel(visibleScanRun) ? (
                <span>当前：{scanCurrentTargetLabel(visibleScanRun)}</span>
              ) : null}
            </div>
          </div>
          <div
            aria-label="全局扫描进度"
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={activeScanPercent}
            className="scan-progress global-scan-progress__bar"
            role="progressbar"
          >
            <span style={{ width: `${activeScanPercent}%` }} />
          </div>
        </section>
      ) : null}

      <BentoGrid className="signal-snapshot" aria-label="信号概览">
        {snapshot.map(({ detail, Icon, id, label, value }) => (
          <BentoGridItem className={`snapshot-card snapshot-card--${id}`} key={id}>
            <span className="snapshot-card__icon" aria-hidden="true">
              <Icon size={18} />
            </span>
            <div>
              <span className="snapshot-card__label">{label}</span>
              <strong>{value}</strong>
              <span className="snapshot-card__detail">{detail}</span>
            </div>
          </BentoGridItem>
        ))}
      </BentoGrid>

      <nav className="deck-tabs" aria-label="Signal Deck sections">
        {deckTabs.map(({ id, label, Icon }) => (
          <button
            aria-pressed={activeTab === id}
            className={`deck-tab${activeTab === id ? ' deck-tab--active' : ''}`}
            key={id}
            onClick={() => handleTabChange(id)}
            type="button"
          >
            <Icon aria-hidden="true" size={17} />
            {label}
          </button>
        ))}
      </nav>

      {error ? (
        <div className="error-strip" role="alert">
          {error}
        </div>
      ) : null}

      <div className="deck-layout">
        <div className="deck-content">{renderActivePanel()}</div>
        <StatusPanel
          activeScanRun={visibleScanRun}
          eventCount={events.length}
          lastUpdatedLabel={lastUpdatedLabel}
          onScan={handleScan}
          scanning={scanning}
          sources={sources}
        />
      </div>
    </main>
  );
}
