import type { HotEvent } from '../shared/types';

export async function fetchEvents(): Promise<HotEvent[]> {
  const response = await fetch('/api/events');
  if (!response.ok) throw new Error('热点列表加载失败');
  const data = (await response.json()) as { items: HotEvent[] };
  return data.items;
}

export async function triggerScan(): Promise<void> {
  const response = await fetch('/api/scans', { method: 'POST' });
  if (!response.ok) throw new Error('扫描触发失败');
}
