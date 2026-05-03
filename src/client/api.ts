import type { HotEvent } from '../shared/types';

function isEventsResponse(data: unknown): data is { items: HotEvent[] } {
  return typeof data === 'object' && data !== null && Array.isArray((data as { items?: unknown }).items);
}

export async function fetchEvents(): Promise<HotEvent[]> {
  try {
    const response = await fetch('/api/events');
    if (!response.ok) throw new Error('热点列表加载失败');
    const data = (await response.json()) as unknown;
    if (!isEventsResponse(data)) throw new Error('热点列表加载失败');
    return data.items;
  } catch {
    throw new Error('热点列表加载失败');
  }
}

export async function triggerScan(): Promise<void> {
  try {
    const response = await fetch('/api/scans', { method: 'POST' });
    if (!response.ok) throw new Error('扫描触发失败');
  } catch {
    throw new Error('扫描触发失败');
  }
}
