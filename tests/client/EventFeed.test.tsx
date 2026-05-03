// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/client/App';
import { EventFeed } from '../../src/client/components/EventFeed';
import { StatusPanel } from '../../src/client/components/StatusPanel';
import type { HotEvent, Topic } from '../../src/shared/types';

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

const topic: Topic = {
  id: 'topic_1',
  name: 'AI 编程',
  description: '',
  scanIntervalMinutes: 120,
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

function topicResponse(items: Topic[]) {
  return {
    ok: true,
    json: vi.fn().mockResolvedValue(items),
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
  it('does not surface topic loading errors during initial feed load', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/events') return Promise.resolve(eventResponse([]));
      if (url === '/api/topics') return Promise.resolve(topicResponse([]));
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    await screen.findByText('等待第一次扫描');

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('switches between Task 14 tabs and exposes the active nav state', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/events') return Promise.resolve(eventResponse([]));
      if (url === '/api/topics') return Promise.resolve(topicResponse([topic]));
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    await screen.findByText('等待第一次扫描');

    const feedTab = screen.getByRole('button', { name: '热点信号' });
    const settingsTab = screen.getByRole('button', { name: '设置' });
    const scansTab = screen.getByRole('button', { name: '扫描记录' });
    const reportsTab = screen.getByRole('button', { name: '汇总报告' });

    expect(feedTab).toHaveAttribute('aria-pressed', 'true');
    expect(settingsTab).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(settingsTab);
    expect(settingsTab).toHaveAttribute('aria-pressed', 'true');
    expect(feedTab).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('主题名称')).toBeInTheDocument();

    fireEvent.click(scansTab);
    expect(scansTab).toHaveAttribute('aria-pressed', 'true');
    expect(settingsTab).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { name: '扫描记录' })).toBeInTheDocument();
    expect(screen.getByText('暂无扫描记录')).toBeInTheDocument();

    fireEvent.click(reportsTab);
    expect(reportsTab).toHaveAttribute('aria-pressed', 'true');
    expect(scansTab).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { name: '汇总报告' })).toBeInTheDocument();
    expect(screen.getByText('暂无报告')).toBeInTheDocument();
  });

  it('keeps the newest event request when scans finish before initial loading', async () => {
    const initialEvents = deferred<ReturnType<typeof eventResponse>>();
    let eventRequestCount = 0;
    const staleEvent: HotEvent = { ...event, id: 'event_stale', title: '过期旧热点' };
    const freshEvent: HotEvent = { ...event, id: 'event_fresh', title: '扫描新热点' };
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/scans') return Promise.resolve({ ok: true });
      if (url === '/api/topics') return Promise.resolve(topicResponse([]));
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
  });

  it('does not trigger duplicate scans while a scan is already in flight', async () => {
    const scanRequest = deferred<{ ok: true }>();
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/scans') return scanRequest.promise;
      if (url === '/api/topics') return Promise.resolve(topicResponse([]));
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

    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/scans')).toHaveLength(1);

    await act(async () => {
      scanRequest.resolve({ ok: true });
    });

    await waitFor(() => expect(screen.getByRole('button', { name: '立即扫描' })).toBeEnabled());
  });
});
