import { afterEach, describe, expect, it, vi } from 'vitest';
import { startScheduler } from '../../../src/server/scheduler/scheduler';

afterEach(() => {
  vi.useRealTimers();
});

describe('scheduler', () => {
  it('runs scan on interval and can stop', async () => {
    vi.useFakeTimers();
    const runScan = vi.fn().mockResolvedValue({ status: 'success' });

    const scheduler = startScheduler({
      intervalMinutes: 120,
      runScan,
    });

    await vi.advanceTimersByTimeAsync(120 * 60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(1);

    scheduler.stop();
    await vi.advanceTimersByTimeAsync(120 * 60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(1);
  });
});
