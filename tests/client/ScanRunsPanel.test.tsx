// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ScanRunsPanel } from '../../src/client/components/ScanRunsPanel';

afterEach(() => {
  cleanup();
});

describe('ScanRunsPanel', () => {
  it('shows progress details for a running scan', () => {
    render(
      <ScanRunsPanel
        runs={[
          {
            id: 'scan_1',
            status: 'running',
            candidateCount: 0,
            eventCount: 0,
            notificationCount: 0,
            startedAt: '2026-05-03T00:00:00.000Z',
            phase: 'collecting',
            totalSources: 3,
            completedSources: 1,
            totalKeywords: 6,
            completedKeywords: 2,
            totalCollectTasks: 6,
            completedCollectTasks: 2,
            currentSourceName: 'Search RSS',
            currentKeyword: 'OpenAI',
          },
        ]}
      />,
    );

    expect(screen.getByText('采集进度：33%')).toBeInTheDocument();
    expect(screen.getByText('来源：1/3')).toBeInTheDocument();
    expect(screen.getByText('关键词：2/6')).toBeInTheDocument();
    expect(screen.getByText('当前：Search RSS / OpenAI')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '扫描进度' })).toHaveAttribute(
      'aria-valuenow',
      '33',
    );
  });

  it('truncates very long scan error messages', () => {
    const longError = `OpenRouter 返回错误：${'validation error '.repeat(30)}`;

    render(
      <ScanRunsPanel
        runs={[
          {
            id: 'scan_1',
            status: 'failed',
            candidateCount: 0,
            eventCount: 0,
            notificationCount: 0,
            startedAt: '2026-05-03T00:00:00.000Z',
            errorMessage: longError,
          },
        ]}
      />,
    );

    const error = screen.getByText(/^错误：/);

    expect(error).toHaveTextContent('...');
    expect(error.textContent?.length).toBeLessThan(longError.length);
    expect(error).toHaveAttribute('title', longError);
  });
});
