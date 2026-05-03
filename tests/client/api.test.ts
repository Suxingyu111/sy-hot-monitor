import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchEvents, triggerScan } from '../../src/client/api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('client api', () => {
  it('wraps event HTTP failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('wraps event network failures with a Chinese error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('wraps event JSON parse failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockRejectedValue(new Error('Unexpected token')),
      }),
    );

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('wraps scan HTTP failures with a Chinese error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );

    await expect(triggerScan()).rejects.toThrow('扫描触发失败');
  });

  it('wraps scan network failures with a Chinese error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    await expect(triggerScan()).rejects.toThrow('扫描触发失败');
  });
});
