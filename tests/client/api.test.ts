import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchEvents, triggerScan } from '../../src/client/api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('client api', () => {
  it('returns event items from a valid response', async () => {
    const items = [
      {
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
        evidence: [],
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ items }),
      }),
    );

    await expect(fetchEvents()).resolves.toBe(items);
  });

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

  it('rejects event responses where items is null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ items: null }),
      }),
    );

    await expect(fetchEvents()).rejects.toThrow('热点列表加载失败');
  });

  it('rejects event responses without items', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({}),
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
