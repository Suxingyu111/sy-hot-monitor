import type { HotEvent, Keyword, Topic } from '../shared/types';

function isEventsResponse(data: unknown): data is { items: HotEvent[] } {
  return typeof data === 'object' && data !== null && Array.isArray((data as { items?: unknown }).items);
}

function isTopic(data: unknown): data is Topic {
  if (typeof data !== 'object' || data === null) return false;
  const topic = data as Partial<Topic>;

  return (
    typeof topic.id === 'string' &&
    typeof topic.name === 'string' &&
    typeof topic.description === 'string' &&
    typeof topic.scanIntervalMinutes === 'number' &&
    Number.isFinite(topic.scanIntervalMinutes) &&
    topic.scanIntervalMinutes > 0 &&
    typeof topic.enabled === 'boolean' &&
    typeof topic.createdAt === 'string' &&
    typeof topic.updatedAt === 'string'
  );
}

function isTopicsResponse(data: unknown): data is Topic[] {
  return Array.isArray(data) && data.every(isTopic);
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

export async function fetchTopics(): Promise<Topic[]> {
  try {
    const response = await fetch('/api/topics');
    if (!response.ok) throw new Error('主题加载失败');
    const data = (await response.json()) as unknown;
    if (!isTopicsResponse(data)) throw new Error('主题加载失败');
    return data;
  } catch {
    throw new Error('主题加载失败');
  }
}

export async function createTopic(name: string): Promise<Topic> {
  try {
    const response = await fetch('/api/topics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description: '', scanIntervalMinutes: 120 }),
    });
    if (!response.ok) throw new Error('主题创建失败');
    return (await response.json()) as Topic;
  } catch {
    throw new Error('主题创建失败');
  }
}

export async function createKeyword(topicId: string, value: string): Promise<Keyword> {
  try {
    const response = await fetch('/api/keywords', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topicId, value, matchMode: 'semantic' }),
    });
    if (!response.ok) throw new Error('关键词创建失败');
    return (await response.json()) as Keyword;
  } catch {
    throw new Error('关键词创建失败');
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
