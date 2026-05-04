import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSerializedRunScan,
  startScheduler,
} from '../../../src/server/scheduler/scheduler';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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

  it('does not start overlapping scheduled scans', async () => {
    vi.useFakeTimers();
    let resolveFirstScan: (value: { status: string }) => void = () => {};
    const firstScan = new Promise<{ status: string }>((resolve) => {
      resolveFirstScan = resolve;
    });
    const runScan = vi
      .fn()
      .mockReturnValueOnce(firstScan)
      .mockResolvedValue({ status: 'success' });

    const scheduler = startScheduler({
      intervalMinutes: 1,
      runScan,
    });

    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3 * 60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(1);

    resolveFirstScan({ status: 'success' });
    await firstScan;
    await Promise.resolve();

    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(2);

    scheduler.stop();
  });

  it('continues after rejected scheduled scans', async () => {
    vi.useFakeTimers();
    const error = new Error('scan failed');
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const runScan = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValue({ status: 'success' });

    const scheduler = startScheduler({
      intervalMinutes: 1,
      runScan,
    });

    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith('scheduled scan failed', error);

    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(2);

    scheduler.stop();
  });

  it('continues after synchronously thrown scheduled scans', async () => {
    vi.useFakeTimers();
    const error = new Error('sync scan failed');
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const runScan = vi
      .fn()
      .mockImplementationOnce(() => {
        throw error;
      })
      .mockResolvedValue({ status: 'success' });

    const scheduler = startScheduler({
      intervalMinutes: 1,
      runScan,
    });

    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith('scheduled scan failed', error);

    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(2);

    scheduler.stop();
  });

  it.each([0, Number.NaN, -1, 1.5, 10_081])(
    'rejects invalid interval %s',
    (intervalMinutes) => {
      expect(() =>
        startScheduler({
          intervalMinutes,
          runScan: vi.fn(),
        }),
      ).toThrow('调度间隔必须是 1 到 10080 的整数分钟');
    },
  );
});

describe('serialized run scan', () => {
  it('forwards arguments to the underlying scan function', async () => {
    const runOnce = vi.fn().mockResolvedValue({ status: 'success' });
    const runScan = createSerializedRunScan(runOnce);

    await expect(runScan({ sourceId: 'source_1' })).resolves.toEqual({
      status: 'success',
    });

    expect(runOnce).toHaveBeenCalledWith({ sourceId: 'source_1' });
  });

  it('returns skipped while another scan is still running', async () => {
    let resolveFirstScan: (value: { status: string }) => void = () => {};
    const firstScan = new Promise<{ status: string }>((resolve) => {
      resolveFirstScan = resolve;
    });
    const runOnce = vi
      .fn()
      .mockReturnValueOnce(firstScan)
      .mockResolvedValue({ status: 'success' });
    const runScan = createSerializedRunScan(runOnce);

    const firstResult = runScan();
    expect(runOnce).toHaveBeenCalledTimes(1);

    await expect(runScan()).resolves.toEqual({
      status: 'skipped',
      reason: 'scan_in_progress',
    });
    expect(runOnce).toHaveBeenCalledTimes(1);

    resolveFirstScan({ status: 'success' });
    await expect(firstResult).resolves.toEqual({ status: 'success' });

    await expect(runScan()).resolves.toEqual({ status: 'success' });
    expect(runOnce).toHaveBeenCalledTimes(2);
  });
});
