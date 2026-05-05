import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpenCheck,
  ClipboardList,
  Flame,
  KeyRound,
  Newspaper,
  RadioTower,
  ScanSearch,
  Settings,
} from 'lucide-react';
import {
  createKeyword as createKeywordRequest,
  fetchArticles,
  fetchEvents,
  fetchKeywords,
  fetchScanRuns,
  fetchSources,
  triggerScan,
  updateKeywordEnabled,
  updateSource as updateSourceRequest,
} from './api';
import { ArticlesPanel } from './components/ArticlesPanel';
import { EventFeed } from './components/EventFeed';
import { ScanRunsPanel } from './components/ScanRunsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { StatusPanel } from './components/StatusPanel';
import { BackgroundBeams, Spotlight } from './components/ui/aceternity';
import type { ScanRun } from './api';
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

export function App() {
  const [events, setEvents] = useState<HotEvent[]>([]);
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [scanRuns, setScanRuns] = useState<ScanRun[]>([]);
  const [articles, setArticles] = useState<SearchArticle[]>([]);
  const [sources, setSources] = useState<SourceConfig[]>([]);
  const [articleQuery, setArticleQuery] = useState('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('feed');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState('尚未同步');
  const latestEventsRequestId = useRef(0);
  const latestKeywordsRequestId = useRef(0);
  const latestScanRunsRequestId = useRef(0);
  const latestArticlesRequestId = useRef(0);
  const latestSourcesRequestId = useRef(0);
  const scanInFlightRef = useRef(false);

  const loadEvents = useCallback(async () => {
    const requestId = latestEventsRequestId.current + 1;
    latestEventsRequestId.current = requestId;
    setLoading(true);
    try {
      const nextEvents = await fetchEvents();
      if (requestId !== latestEventsRequestId.current) return;
      setEvents(nextEvents);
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

  const loadScanRuns = useCallback(async () => {
    const requestId = latestScanRunsRequestId.current + 1;
    latestScanRunsRequestId.current = requestId;
    try {
      const nextScanRuns = await fetchScanRuns();
      if (requestId !== latestScanRunsRequestId.current) return;
      setScanRuns(nextScanRuns);
    } catch (loadError) {
      if (requestId !== latestScanRunsRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '扫描记录加载失败');
    }
  }, []);

  const loadArticles = useCallback(async (query = '') => {
    const requestId = latestArticlesRequestId.current + 1;
    latestArticlesRequestId.current = requestId;
    try {
      const nextArticles = await fetchArticles(query);
      if (requestId !== latestArticlesRequestId.current) return;
      setArticles(nextArticles);
    } catch (loadError) {
      if (requestId !== latestArticlesRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '文章加载失败');
    }
  }, []);

  const loadSources = useCallback(async () => {
    const requestId = latestSourcesRequestId.current + 1;
    latestSourcesRequestId.current = requestId;
    try {
      const nextSources = await fetchSources();
      if (requestId !== latestSourcesRequestId.current) return;
      setSources(nextSources);
    } catch (loadError) {
      if (requestId !== latestSourcesRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '来源加载失败');
    }
  }, []);

  useEffect(() => {
    void loadEvents();
    void loadKeywords();
    void loadScanRuns();
    void loadArticles();
    void loadSources();
  }, [loadArticles, loadEvents, loadKeywords, loadScanRuns, loadSources]);

  async function handleScan() {
    if (scanning || scanInFlightRef.current) return;
    scanInFlightRef.current = true;
    setScanning(true);
    setError(null);
    try {
      await triggerScan();
      await Promise.all([loadEvents(), loadScanRuns(), loadArticles(articleQuery), loadSources()]);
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
      await loadKeywords();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : '关键词更新失败');
    }
  }

  async function handleToggleSource(id: string, enabled: boolean) {
    setError(null);
    try {
      await updateSourceRequest(id, { enabled });
      await loadSources();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : '来源更新失败');
    }
  }

  async function handleSearchArticles(query: string) {
    setError(null);
    setArticleQuery(query);
    await loadArticles(query);
  }

  function renderActivePanel() {
    if (activeTab === 'settings') {
      return (
        <SettingsPanel
          keywords={keywords}
          onCreateKeyword={handleCreateKeyword}
          onToggleKeyword={handleToggleKeyword}
          onToggleSource={handleToggleSource}
          sources={sources}
        />
      );
    }

    if (activeTab === 'scans') return <ScanRunsPanel runs={scanRuns} />;
    if (activeTab === 'articles') {
      return (
        <ArticlesPanel
          articles={articles}
          onSearch={handleSearchArticles}
          query={articleQuery}
        />
      );
    }
    return <EventFeed events={events} loading={loading} />;
  }

  const activeKeywordCount = keywords.filter((keyword) => keyword.enabled).length;
  const latestScanStatus = scanRuns[0]?.status ?? 'standby';
  const snapshot = [
    {
      id: 'events',
      label: '活跃热点',
      value: events.length,
      detail: scanning ? '扫描推进中' : '等待新信号',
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
      value: articles.length,
      detail: articleQuery || '全量索引',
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
        <div className="deck-status" aria-label="雷达状态">
          <span className="deck-status__dot" aria-hidden="true" />
          <span>{scanning ? 'SCAN ACTIVE' : 'WATCHING'}</span>
        </div>
      </header>

      <section className="signal-snapshot" aria-label="信号概览">
        {snapshot.map(({ detail, Icon, id, label, value }) => (
          <article className={`snapshot-card snapshot-card--${id}`} key={id}>
            <span className="snapshot-card__icon" aria-hidden="true">
              <Icon size={18} />
            </span>
            <div>
              <span className="snapshot-card__label">{label}</span>
              <strong>{value}</strong>
              <span className="snapshot-card__detail">{detail}</span>
            </div>
          </article>
        ))}
      </section>

      <nav className="deck-tabs" aria-label="Signal Deck sections">
        {deckTabs.map(({ id, label, Icon }) => (
          <button
            aria-pressed={activeTab === id}
            className={`deck-tab${activeTab === id ? ' deck-tab--active' : ''}`}
            key={id}
            onClick={() => setActiveTab(id)}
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
