// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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

describe('EventFeed', () => {
  it('renders event summary and trust signals', () => {
    render(<EventFeed events={[event]} loading={false} />);

    expect(screen.getByText('OpenAI 发布新模型')).toBeInTheDocument();
    expect(screen.getByText('可信度：high')).toBeInTheDocument();
    expect(screen.getByText('邮件通知')).toBeInTheDocument();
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
