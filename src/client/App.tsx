import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardList, FileText, RadioTower, Settings } from 'lucide-react';
import {
  createKeyword as createKeywordRequest,
  fetchEvents,
  fetchKeywords,
  fetchLatestReport,
  fetchScanRuns,
  triggerScan,
  updateKeywordEnabled,
} from './api';
import { EventFeed } from './components/EventFeed';
import { ReportsPanel } from './components/ReportsPanel';
import { ScanRunsPanel } from './components/ScanRunsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { StatusPanel } from './components/StatusPanel';
import type { LatestReport, ScanRun } from './api';
import type { HotEvent, Keyword } from '../shared/types';

type ActiveTab = 'feed' | 'settings' | 'scans' | 'reports';

const deckTabs = [
  { id: 'feed', label: '热点信号', Icon: RadioTower },
  { id: 'settings', label: '设置', Icon: Settings },
  { id: 'scans', label: '扫描记录', Icon: ClipboardList },
  { id: 'reports', label: '汇总报告', Icon: FileText },
] as const;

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
  const [latestReport, setLatestReport] = useState<LatestReport | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('feed');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState('尚未同步');
  const latestEventsRequestId = useRef(0);
  const latestKeywordsRequestId = useRef(0);
  const latestScanRunsRequestId = useRef(0);
  const latestReportRequestId = useRef(0);
  const scanInFlightRef = useRef(false);

  const loadEvents = useCallback(async () => {
    const requestId = latestEventsRequestId.current + 1;
    latestEventsRequestId.current = requestId;
    setLoading(true);
    try {
      const nextEvents = await fetchEvents();
      if (requestId !== latestEventsRequestId.current) return;
      setEvents(nextEvents);
      setError(null);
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

  const loadLatestReport = useCallback(async () => {
    const requestId = latestReportRequestId.current + 1;
    latestReportRequestId.current = requestId;
    try {
      const nextReport = await fetchLatestReport();
      if (requestId !== latestReportRequestId.current) return;
      setLatestReport(nextReport);
    } catch (loadError) {
      if (requestId !== latestReportRequestId.current) return;
      setError(loadError instanceof Error ? loadError.message : '汇总报告加载失败');
    }
  }, []);

  useEffect(() => {
    void loadEvents();
    void loadKeywords();
    void loadScanRuns();
    void loadLatestReport();
  }, [loadEvents, loadKeywords, loadLatestReport, loadScanRuns]);

  async function handleScan() {
    if (scanning || scanInFlightRef.current) return;
    scanInFlightRef.current = true;
    setScanning(true);
    setError(null);
    try {
      await triggerScan();
      await Promise.all([loadEvents(), loadScanRuns(), loadLatestReport()]);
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

  function renderActivePanel() {
    if (activeTab === 'settings') {
      return (
        <SettingsPanel
          keywords={keywords}
          onCreateKeyword={handleCreateKeyword}
          onToggleKeyword={handleToggleKeyword}
        />
      );
    }

    if (activeTab === 'scans') return <ScanRunsPanel runs={scanRuns} />;
    if (activeTab === 'reports') return <ReportsPanel reports={latestReport ? [latestReport] : []} />;
    return <EventFeed events={events} loading={loading} />;
  }

  return (
    <main className="app-shell">
      <header className="deck-header">
        <div>
          <p className="eyebrow">AI Hot Monitor</p>
          <h1>Signal Deck</h1>
        </div>
        <div className="deck-status" aria-label="雷达状态">
          <span className="deck-status__dot" aria-hidden="true" />
          <span>{scanning ? 'SCAN ACTIVE' : 'WATCHING'}</span>
        </div>
      </header>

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
        />
      </div>
    </main>
  );
}
