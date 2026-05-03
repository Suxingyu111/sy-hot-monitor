// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/client/App';
import { EventFeed } from '../../src/client/components/EventFeed';
import { StatusPanel } from '../../src/client/components/StatusPanel';
import type { HotEvent, Keyword } from '../../src/shared/types';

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

const scanRun = {
  id: 'scan_1',
  status: 'success',
  startedAt: '2026-05-03T00:00:00.000Z',
  candidateCount: 8,
  eventCount: 3,
  notificationCount: 1,
  errorMessage: '',
};

const latestReport = {
  id: 'report_latest',
  title: 'AI 热点汇总｜2026-05-03',
  body: '1. OpenAI 发布新模型\n可信度：high｜热度：95',
};

function scanRunsResponse(items = [scanRun]) {
  return {
    ok: true,
    json: vi.fn().mockResolvedValue({ items }),
  };
}

function latestReportResponse(report = latestReport) {
  return {
    ok: true,
    json: vi.fn().mockResolvedValue(report),
  };
}

function appFetchMock({
  events = [],
  keywords = [],
  scanRuns = [],
  report = latestReport,
}: {
  events?: HotEvent[];
  keywords?: Keyword[];
  scanRuns?: typeof scanRun[];
  report?: typeof latestReport;
} = {}) {
  return vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/events') return Promise.resolve(eventResponse(events));
    if (url === '/api/keywords') return Promise.resolve(keywordResponse(keywords));
    if (url === '/api/scans' && init?.method === 'POST') return Promise.resolve({ ok: true });
    if (url === '/api/scans') return Promise.resolve(scanRunsResponse(scanRuns));
    if (url === '/api/reports/latest') return Promise.resolve(latestReportResponse(report));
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
  it('does not surface keyword loading errors during initial feed load', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/events') return Promise.resolve(eventResponse([]));
      if (url === '/api/keywords') return Promise.resolve(keywordResponse([]));
      if (url === '/api/scans') return Promise.resolve(scanRunsResponse([]));
      if (url === '/api/reports/latest') return Promise.resolve(latestReportResponse());
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    await screen.findByText('等待第一次扫描');

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('switches between Task 14 tabs and exposes the active nav state', async () => {
    const fetchMock = appFetchMock({ keywords: [keyword], scanRuns: [scanRun], report: latestReport });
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
    expect(screen.getByLabelText('搜索关键字')).toBeInTheDocument();
    expect(screen.queryByLabelText('主题名称')).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: '关闭 Claude Code 搜索' })).toBeChecked();

    fireEvent.click(scansTab);
    expect(scansTab).toHaveAttribute('aria-pressed', 'true');
    expect(settingsTab).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { name: '扫描记录' })).toBeInTheDocument();
    expect(screen.getByText('候选：8')).toBeInTheDocument();
    expect(screen.getByText('事件：3')).toBeInTheDocument();
    expect(screen.queryByText('暂无扫描记录')).not.toBeInTheDocument();

    fireEvent.click(reportsTab);
    expect(reportsTab).toHaveAttribute('aria-pressed', 'true');
    expect(scansTab).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { name: '汇总报告' })).toBeInTheDocument();
    expect(screen.getByText('AI 热点汇总｜2026-05-03')).toBeInTheDocument();
    expect(screen.getByText(/OpenAI 发布新模型/)).toBeInTheDocument();
    expect(screen.queryByText('暂无报告')).not.toBeInTheDocument();
  });

  it('keeps the newest event request when scans finish before initial loading', async () => {
    const initialEvents = deferred<ReturnType<typeof eventResponse>>();
    let eventRequestCount = 0;
    let scanRunRequestCount = 0;
    const staleEvent: HotEvent = { ...event, id: 'event_stale', title: '过期旧热点' };
    const freshEvent: HotEvent = { ...event, id: 'event_fresh', title: '扫描新热点' };
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/scans' && init?.method === 'POST') return Promise.resolve({ ok: true });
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
      if (url === '/api/reports/latest') return Promise.resolve(latestReportResponse());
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

    fireEvent.click(screen.getByRole('button', { name: '扫描记录' }));
    expect(screen.getByText('候选：12')).toBeInTheDocument();
    expect(screen.getByText('事件：4')).toBeInTheDocument();
  });

  it('does not trigger duplicate scans while a scan is already in flight', async () => {
    const scanRequest = deferred<{ ok: true }>();
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/scans' && init?.method === 'POST') return scanRequest.promise;
      if (url === '/api/scans') return Promise.resolve(scanRunsResponse([]));
      if (url === '/api/keywords') return Promise.resolve(keywordResponse([]));
      if (url === '/api/reports/latest') return Promise.resolve(latestReportResponse());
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
