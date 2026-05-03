// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/client/App';
import { EventFeed } from '../../src/client/components/EventFeed';
import { StatusPanel } from '../../src/client/components/StatusPanel';
import type { HotEvent } from '../../src/shared/types';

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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('EventFeed', () => {
  it('renders event summary and trust signals', () => {
    render(<EventFeed events={[event]} loading={false} />);

    expect(screen.getByText('OpenAI 发布新模型')).toBeInTheDocument();
    expect(screen.getByText('可信度：high')).toBeInTheDocument();
    expect(screen.getByText('邮件通知')).toBeInTheDocument();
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
});

describe('StatusPanel', () => {
  it('renders baseline notification policy signals', () => {
    render(<StatusPanel eventCount={1} onScan={() => undefined} />);

    expect(screen.getByText('高可信事件')).toBeInTheDocument();
    expect(screen.getByText('邮件通知')).toBeInTheDocument();
    expect(screen.getByText('中等信号')).toBeInTheDocument();
    expect(screen.getByText('信息流/汇总')).toBeInTheDocument();
    expect(screen.getByText('假冒高风险')).toBeInTheDocument();
    expect(screen.getByText('静默过滤')).toBeInTheDocument();
  });
});

describe('App', () => {
  it('keeps the newest event request when scans finish before initial loading', async () => {
    const initialEvents = deferred<ReturnType<typeof eventResponse>>();
    let eventRequestCount = 0;
    const staleEvent: HotEvent = { ...event, id: 'event_stale', title: '过期旧热点' };
    const freshEvent: HotEvent = { ...event, id: 'event_fresh', title: '扫描新热点' };
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/scans') return Promise.resolve({ ok: true });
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
  });

  it('does not trigger duplicate scans while a scan is already in flight', async () => {
    const scanRequest = deferred<{ ok: true }>();
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/scans') return scanRequest.promise;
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

    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/scans')).toHaveLength(1);

    await act(async () => {
      scanRequest.resolve({ ok: true });
    });

    await waitFor(() => expect(screen.getByRole('button', { name: '立即扫描' })).toBeEnabled());
  });
});
