import type { HotEvent, Keyword, SearchArticle, Topic } from '../shared/types';

export interface ScanRun {
  id: string;
  status: string;
  startedAt?: string;
  finishedAt?: string;
  candidateCount: number;
  eventCount: number;
  notificationCount?: number;
  errorMessage?: string;
}

function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null;
}

function isEventsResponse(data: unknown): data is { items: HotEvent[] } {
  return typeof data === 'object' && data !== null && Array.isArray((data as { items?: unknown }).items);
}

function isFiniteNumber(data: unknown): data is number {
  return typeof data === 'number' && Number.isFinite(data);
}

function isOptionalString(data: unknown): data is string | undefined {
  return data === undefined || typeof data === 'string';
}

function isOptionalNumber(data: unknown): data is number | undefined {
  return data === undefined || isFiniteNumber(data);
}

function isScanRun(data: unknown): data is ScanRun {
  if (!isRecord(data)) return false;

  return (
    typeof data.id === 'string' &&
    typeof data.status === 'string' &&
    isOptionalString(data.startedAt) &&
    isOptionalString(data.finishedAt) &&
    isFiniteNumber(data.candidateCount) &&
    isFiniteNumber(data.eventCount) &&
    isOptionalNumber(data.notificationCount) &&
    isOptionalString(data.errorMessage)
  );
}

function isScanRunsResponse(data: unknown): data is { items: ScanRun[] } {
  return isRecord(data) && Array.isArray(data.items) && data.items.every(isScanRun);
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

function isKeyword(data: unknown): data is Keyword {
  if (typeof data !== 'object' || data === null) return false;
  const keyword = data as Partial<Keyword>;

  return (
    typeof keyword.id === 'string' &&
    (keyword.topicId === undefined || typeof keyword.topicId === 'string') &&
    typeof keyword.value === 'string' &&
    (keyword.matchMode === 'exact' || keyword.matchMode === 'semantic') &&
    typeof keyword.enabled === 'boolean' &&
    typeof keyword.createdAt === 'string' &&
    typeof keyword.updatedAt === 'string'
  );
}

function isKeywordsResponse(data: unknown): data is Keyword[] {
  return Array.isArray(data) && data.every(isKeyword);
}

function isSearchArticle(data: unknown): data is SearchArticle {
  if (!isRecord(data)) return false;

  return (
    typeof data.id === 'string' &&
    isOptionalString(data.topicId) &&
    isOptionalString(data.sourceId) &&
    typeof data.url === 'string' &&
    typeof data.title === 'string' &&
    typeof data.summary === 'string' &&
    isOptionalString(data.publishedAt) &&
    typeof data.collectedAt === 'string' &&
    isFiniteNumber(data.score) &&
    isOptionalString(data.keywordValue)
  );
}

function isArticlesResponse(data: unknown): data is { items: SearchArticle[] } {
  return isRecord(data) && Array.isArray(data.items) && data.items.every(isSearchArticle);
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

export async function fetchKeywords(): Promise<Keyword[]> {
  try {
    const response = await fetch('/api/keywords');
    if (!response.ok) throw new Error('关键词加载失败');
    const data = (await response.json()) as unknown;
    if (!isKeywordsResponse(data)) throw new Error('关键词加载失败');
    return data;
  } catch {
    throw new Error('关键词加载失败');
  }
}

export async function createKeyword(value: string): Promise<Keyword> {
  try {
    const response = await fetch('/api/keywords', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value, matchMode: 'semantic', enabled: true }),
    });
    if (!response.ok) throw new Error('关键词创建失败');
    const data = (await response.json()) as unknown;
    if (!isKeyword(data)) throw new Error('关键词创建失败');
    return data;
  } catch {
    throw new Error('关键词创建失败');
  }
}

export async function updateKeywordEnabled(id: string, enabled: boolean): Promise<Keyword> {
  try {
    const response = await fetch(`/api/keywords/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (!response.ok) throw new Error('关键词更新失败');
    const data = (await response.json()) as unknown;
    if (!isKeyword(data)) throw new Error('关键词更新失败');
    return data;
  } catch {
    throw new Error('关键词更新失败');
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

export async function fetchScanRuns(): Promise<ScanRun[]> {
  try {
    const response = await fetch('/api/scans');
    if (!response.ok) throw new Error('扫描记录加载失败');
    const data = (await response.json()) as unknown;
    if (!isScanRunsResponse(data)) throw new Error('扫描记录加载失败');
    return data.items;
  } catch {
    throw new Error('扫描记录加载失败');
  }
}

export async function fetchArticles(query = ''): Promise<SearchArticle[]> {
  try {
    const trimmedQuery = query.trim();
    const path = trimmedQuery
      ? `/api/articles?q=${encodeURIComponent(trimmedQuery)}`
      : '/api/articles';
    const response = await fetch(path);
    if (!response.ok) throw new Error('文章加载失败');
    const data = (await response.json()) as unknown;
    if (!isArticlesResponse(data)) throw new Error('文章加载失败');
    return data.items;
  } catch {
    throw new Error('文章加载失败');
  }
}
