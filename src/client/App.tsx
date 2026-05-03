import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchEvents, triggerScan } from './api';
import { EventFeed } from './components/EventFeed';
import { StatusPanel } from './components/StatusPanel';
import type { HotEvent } from '../shared/types';

function formatLastUpdated(date: Date) {
  return date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function App() {
  const [events, setEvents] = useState<HotEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState('尚未同步');
  const latestEventsRequestId = useRef(0);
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

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  async function handleScan() {
    if (scanning || scanInFlightRef.current) return;
    scanInFlightRef.current = true;
    setScanning(true);
    setError(null);
    try {
      await triggerScan();
      await loadEvents();
    } catch (scanError) {
      setError(scanError instanceof Error ? scanError.message : '扫描触发失败');
    } finally {
      scanInFlightRef.current = false;
      setScanning(false);
    }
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

      {error ? (
        <div className="error-strip" role="alert">
          {error}
        </div>
      ) : null}

      <div className="deck-layout">
        <EventFeed events={events} loading={loading} />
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
