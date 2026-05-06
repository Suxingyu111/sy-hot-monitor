import type {
  HotEvent,
  Keyword,
  SearchArticle,
  SourceConfig,
  SourcePlatformGroup,
  Topic,
} from '../shared/types';

export interface ScanRun {
  id: string;
  status: string;
  phase?: string;
  startedAt?: string;
  finishedAt?: string;
  candidateCount: number;
  eventCount: number;
  notificationCount?: number;
  totalSources?: number;
  completedSources?: number;
  totalKeywords?: number;
  completedKeywords?: number;
  totalCollectTasks?: number;
  completedCollectTasks?: number;
  currentSourceName?: string;
  currentKeyword?: string;
  errorMessage?: string;
}

export type CreateSourceInput = Pick<
  SourceConfig,
  'name' | 'type' | 'platform' | 'url' | 'authorityLevel'
> &
  Partial<Pick<SourceConfig, 'scanIntervalMinutes' | 'configJson' | 'enabled'>>;

export type UpdateSourceInput = Partial<
  Pick<
    SourceConfig,
    | 'name'
    | 'type'
    | 'platform'
    | 'url'
    | 'authorityLevel'
    | 'scanIntervalMinutes'
    | 'configJson'
    | 'enabled'
  >
>;

type SortDirection = 'asc' | 'desc';

type QueryValue = string | number | boolean | string[] | undefined;

export interface EventQueryOptions {
  q?: string;
  confidence?: HotEvent['confidence'] | HotEvent['confidence'][];
  spoofRisk?: HotEvent['spoofRisk'] | HotEvent['spoofRisk'][];
  notificationLevel?: HotEvent['notificationLevel'] | HotEvent['notificationLevel'][];
  status?: HotEvent['status'] | HotEvent['status'][];
  eventType?: string;
  minHeat?: number;
  maxHeat?: number;
  platform?: SourceConfig['platform'] | SourceConfig['platform'][];
  sourceGroup?: SourcePlatformGroup | SourcePlatformGroup[];
  keywordValue?: string;
  sourceType?: SourceConfig['type'] | SourceConfig['type'][];
  authorityLevel?: SourceConfig['authorityLevel'] | SourceConfig['authorityLevel'][];
  freshnessStatus?: SearchArticle['freshnessStatus'] | NonNullable<SearchArticle['freshnessStatus']>[];
  seenAfter?: string;
  seenBefore?: string;
  sort?: 'newest' | 'updated' | 'heat' | 'confidence' | 'risk' | 'notification' | 'evidence';
  direction?: SortDirection;
}

export interface ArticleQueryOptions {
  q?: string;
  platform?: SourceConfig['platform'] | SourceConfig['platform'][];
  sourceGroup?: SourcePlatformGroup | SourcePlatformGroup[];
  keywordValue?: string;
  sourceType?: SourceConfig['type'] | SourceConfig['type'][];
  authorityLevel?: SourceConfig['authorityLevel'] | SourceConfig['authorityLevel'][];
  freshnessStatus?: SearchArticle['freshnessStatus'] | NonNullable<SearchArticle['freshnessStatus']>[];
  sourceId?: string;
  minScore?: number;
  maxScore?: number;
  collectedAfter?: string;
  collectedBefore?: string;
  publishedAfter?: string;
  publishedBefore?: string;
  hasPublishedAt?: boolean;
  sort?: 'collected' | 'published' | 'score' | 'authority' | 'freshness' | 'platform';
  direction?: SortDirection;
}

export interface ScanRunQueryOptions {
  q?: string;
  status?: ScanRun['status'] | ScanRun['status'][];
  startedAfter?: string;
  startedBefore?: string;
  minCandidateCount?: number;
  minEventCount?: number;
  minNotificationCount?: number;
  sort?: 'started' | 'finished' | 'candidateCount' | 'eventCount' | 'notificationCount' | 'status';
  direction?: SortDirection;
}

export interface SourceQueryOptions {
  q?: string;
  platform?: SourceConfig['platform'] | SourceConfig['platform'][];
  type?: SourceConfig['type'] | SourceConfig['type'][];
  authorityLevel?: SourceConfig['authorityLevel'] | SourceConfig['authorityLevel'][];
  enabled?: boolean;
  health?: 'error' | 'healthy' | 'never_success';
  sort?: 'created' | 'name' | 'platform' | 'scanInterval' | 'lastSuccess' | 'errorCount' | 'enabled';
  direction?: SortDirection;
}

const sourceTypes = [
  'official',
  'community',
  'search',
] as const satisfies readonly SourceConfig['type'][];
const sourceAuthorityLevels = [
  'official',
  'trusted',
  'community',
] as const satisfies readonly SourceConfig['authorityLevel'][];
const sourcePlatforms = [
  'rss',
  'hacker_news',
  'x',
  'search_rss',
  'searxng',
  'duckduckgo_lite',
  'sogou_weixin',
  'bilibili',
  'weibo_hot',
] as const satisfies readonly SourceConfig['platform'][];

function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null;
}

function isJsonObject(data: unknown): data is Record<string, unknown> {
  return isRecord(data) && !Array.isArray(data);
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

function isSourceType(value: unknown): value is SourceConfig['type'] {
  return (
    typeof value === 'string' &&
    sourceTypes.includes(value as SourceConfig['type'])
  );
}

function isSourceAuthorityLevel(
  value: unknown,
): value is SourceConfig['authorityLevel'] {
  return (
    typeof value === 'string' &&
    sourceAuthorityLevels.includes(value as SourceConfig['authorityLevel'])
  );
}

function isSourcePlatform(value: unknown): value is SourceConfig['platform'] {
  return (
    typeof value === 'string' &&
    sourcePlatforms.includes(value as SourceConfig['platform'])
  );
}

function isScanRun(data: unknown): data is ScanRun {
  if (!isRecord(data)) return false;

  return (
    typeof data.id === 'string' &&
    typeof data.status === 'string' &&
    isOptionalString(data.phase) &&
    isOptionalString(data.startedAt) &&
    isOptionalString(data.finishedAt) &&
    isFiniteNumber(data.candidateCount) &&
    isFiniteNumber(data.eventCount) &&
    isOptionalNumber(data.notificationCount) &&
    isOptionalNumber(data.totalSources) &&
    isOptionalNumber(data.completedSources) &&
    isOptionalNumber(data.totalKeywords) &&
    isOptionalNumber(data.completedKeywords) &&
    isOptionalNumber(data.totalCollectTasks) &&
    isOptionalNumber(data.completedCollectTasks) &&
    isOptionalString(data.currentSourceName) &&
    isOptionalString(data.currentKeyword) &&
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

function isSourceConfig(data: unknown): data is SourceConfig {
  if (!isRecord(data)) return false;

  return (
    typeof data.id === 'string' &&
    typeof data.name === 'string' &&
    isSourceType(data.type) &&
    isSourcePlatform(data.platform) &&
    typeof data.url === 'string' &&
    isSourceAuthorityLevel(data.authorityLevel) &&
    isFiniteNumber(data.scanIntervalMinutes) &&
    data.scanIntervalMinutes > 0 &&
    isJsonObject(data.configJson) &&
    isJsonObject(data.cursorJson) &&
    isOptionalString(data.lastScannedAt) &&
    isOptionalString(data.lastSuccessAt) &&
    isFiniteNumber(data.errorCount) &&
    typeof data.lastErrorMessage === 'string' &&
    typeof data.enabled === 'boolean' &&
    typeof data.createdAt === 'string' &&
    typeof data.updatedAt === 'string'
  );
}

function isSourcesResponse(data: unknown): data is SourceConfig[] {
  return Array.isArray(data) && data.every(isSourceConfig);
}

function withQuery(path: string, entries: Array<[string, QueryValue]>): string {
  const params: string[] = [];
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    const normalized = Array.isArray(value) ? value.join(',') : String(value);
    if (!normalized.trim()) continue;
    params.push(`${encodeURIComponent(key)}=${encodeURIComponent(normalized)}`);
  }
  const query = params.join('&');
  return query ? `${path}?${query}` : path;
}

function isSearchArticle(data: unknown): data is SearchArticle {
  if (!isRecord(data)) return false;

  return (
    typeof data.id === 'string' &&
    isOptionalString(data.topicId) &&
    isOptionalString(data.sourceId) &&
    isOptionalString(data.sourceName) &&
    (data.sourceType === undefined || isSourceType(data.sourceType)) &&
    (data.platform === undefined || isSourcePlatform(data.platform)) &&
    (data.authorityLevel === undefined || isSourceAuthorityLevel(data.authorityLevel)) &&
    isOptionalString(data.externalId) &&
    (data.engagementJson === undefined || isJsonObject(data.engagementJson)) &&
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

export async function fetchEvents(options: EventQueryOptions = {}): Promise<HotEvent[]> {
  try {
    const response = await fetch(
      withQuery('/api/events', [
        ['q', options.q],
        ['confidence', options.confidence],
        ['spoofRisk', options.spoofRisk],
        ['notificationLevel', options.notificationLevel],
        ['status', options.status],
        ['eventType', options.eventType],
        ['platform', options.platform],
        ['sourceGroup', options.sourceGroup],
        ['keywordValue', options.keywordValue],
        ['sourceType', options.sourceType],
        ['authorityLevel', options.authorityLevel],
        ['freshnessStatus', options.freshnessStatus],
        ['minHeat', options.minHeat],
        ['maxHeat', options.maxHeat],
        ['seenAfter', options.seenAfter],
        ['seenBefore', options.seenBefore],
        ['sort', options.sort],
        ['direction', options.direction],
      ]),
    );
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

export async function fetchSources(options: SourceQueryOptions = {}): Promise<SourceConfig[]> {
  try {
    const response = await fetch(
      withQuery('/api/sources', [
        ['q', options.q],
        ['platform', options.platform],
        ['type', options.type],
        ['authorityLevel', options.authorityLevel],
        ['enabled', options.enabled],
        ['health', options.health],
        ['sort', options.sort],
        ['direction', options.direction],
      ]),
    );
    if (!response.ok) throw new Error('来源加载失败');
    const data = (await response.json()) as unknown;
    if (!isSourcesResponse(data)) throw new Error('来源加载失败');
    return data;
  } catch {
    throw new Error('来源加载失败');
  }
}

export async function createSource(input: CreateSourceInput): Promise<SourceConfig> {
  try {
    const response = await fetch('/api/sources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!response.ok) throw new Error('来源创建失败');
    const data = (await response.json()) as unknown;
    if (!isSourceConfig(data)) throw new Error('来源创建失败');
    return data;
  } catch {
    throw new Error('来源创建失败');
  }
}

export async function updateSource(
  id: string,
  input: UpdateSourceInput,
): Promise<SourceConfig> {
  try {
    const response = await fetch(`/api/sources/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!response.ok) throw new Error('来源更新失败');
    const data = (await response.json()) as unknown;
    if (!isSourceConfig(data)) throw new Error('来源更新失败');
    return data;
  } catch {
    throw new Error('来源更新失败');
  }
}

export async function triggerScan(sourceId?: string): Promise<void> {
  try {
    const trimmedSourceId = sourceId?.trim();
    const response = await fetch(
      '/api/scans',
      trimmedSourceId
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceId: trimmedSourceId }),
          }
        : { method: 'POST' },
    );
    if (!response.ok) throw new Error('扫描触发失败');
  } catch {
    throw new Error('扫描触发失败');
  }
}

export async function fetchScanRuns(options: ScanRunQueryOptions = {}): Promise<ScanRun[]> {
  try {
    const response = await fetch(
      withQuery('/api/scans', [
        ['q', options.q],
        ['status', options.status],
        ['startedAfter', options.startedAfter],
        ['startedBefore', options.startedBefore],
        ['minCandidateCount', options.minCandidateCount],
        ['minEventCount', options.minEventCount],
        ['minNotificationCount', options.minNotificationCount],
        ['sort', options.sort],
        ['direction', options.direction],
      ]),
    );
    if (!response.ok) throw new Error('扫描记录加载失败');
    const data = (await response.json()) as unknown;
    if (!isScanRunsResponse(data)) throw new Error('扫描记录加载失败');
    return data.items;
  } catch {
    throw new Error('扫描记录加载失败');
  }
}

export async function fetchArticles(
  queryOrOptions: string | ArticleQueryOptions = '',
): Promise<SearchArticle[]> {
  try {
    const options =
      typeof queryOrOptions === 'string'
        ? { q: queryOrOptions }
        : queryOrOptions;
    const path = withQuery('/api/articles', [
      ['q', options.q],
      ['platform', options.platform],
      ['sourceGroup', options.sourceGroup],
      ['keywordValue', options.keywordValue],
      ['sourceType', options.sourceType],
      ['authorityLevel', options.authorityLevel],
      ['freshnessStatus', options.freshnessStatus],
      ['sourceId', options.sourceId],
      ['minScore', options.minScore],
      ['maxScore', options.maxScore],
      ['collectedAfter', options.collectedAfter],
      ['collectedBefore', options.collectedBefore],
      ['publishedAfter', options.publishedAfter],
      ['publishedBefore', options.publishedBefore],
      ['hasPublishedAt', options.hasPublishedAt],
      ['sort', options.sort],
      ['direction', options.direction],
    ]);
    const response = await fetch(path);
    if (!response.ok) throw new Error('文章加载失败');
    const data = (await response.json()) as unknown;
    if (!isArticlesResponse(data)) throw new Error('文章加载失败');
    return data.items;
  } catch {
    throw new Error('文章加载失败');
  }
}
