// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ScanRunsPanel } from '../../src/client/components/ScanRunsPanel';

afterEach(() => {
  cleanup();
});

describe('ScanRunsPanel', () => {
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
