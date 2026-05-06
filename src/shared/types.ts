export type Confidence = 'high' | 'medium' | 'low';
export type SpoofRisk = 'high' | 'medium' | 'low';
export type NotificationLevel = 'immediate' | 'digest' | 'none';
export type EventStatus = 'active' | 'pending_analysis' | 'dismissed';
export type SourceAuthorityLevel = 'official' | 'trusted' | 'community';
export type SourcePlatformGroup =
  | 'x-twitter'
  | 'google'
  | 'bing'
  | 'openai'
  | 'hugging-face'
  | 'hacker-news'
  | 'arxiv'
  | 'duckduckgo'
  | 'sogou-weixin'
  | 'bilibili'
  | 'weibo'
  | 'searxng'
  | 'rss'
  | 'search-rss';
export type PublishedAtPrecision = 'exact' | 'date' | 'relative' | 'unknown';
export type FreshnessStatus = 'fresh' | 'late' | 'stale' | 'unknown';
export type SourcePlatform =
  | 'rss'
  | 'hacker_news'
  | 'x'
  | 'search_rss'
  | 'searxng'
  | 'duckduckgo_lite'
  | 'sogou_weixin'
  | 'bilibili'
  | 'weibo_hot';

export interface Topic {
  id: string;
  name: string;
  description: string;
  scanIntervalMinutes: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Keyword {
  id: string;
  topicId?: string;
  value: string;
  matchMode: 'exact' | 'semantic';
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SourceConfig {
  id: string;
  name: string;
  type: 'official' | 'community' | 'search';
  platform: SourcePlatform;
  url: string;
  authorityLevel: SourceAuthorityLevel;
  scanIntervalMinutes: number;
  configJson: Record<string, unknown>;
  cursorJson: Record<string, unknown>;
  lastScannedAt?: string;
  lastSuccessAt?: string;
  errorCount: number;
  lastErrorMessage: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EventEvidence {
  id: string;
  eventId: string;
  rawItemId?: string;
  sourceName?: string;
  sourcePlatform?: SourcePlatform;
  keywordValue?: string;
  url: string;
  title: string;
  reason: string;
  createdAt: string;
}

export interface HotEvent {
  id: string;
  topicId?: string;
  title: string;
  summary: string;
  eventType: string;
  confidence: Confidence;
  heatScore: number;
  spoofRisk: SpoofRisk;
  notificationLevel: NotificationLevel;
  status: EventStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  analysisJson: Record<string, unknown>;
  evidence: EventEvidence[];
}

export interface RawCandidate {
  id?: string;
  topicId?: string;
  sourceId?: string;
  sourceType: 'official' | 'community' | 'search';
  platform?: SourcePlatform;
  authorityLevel?: SourceAuthorityLevel;
  externalId?: string;
  engagementJson?: Record<string, unknown>;
  dedupeKey?: string;
  contentFingerprint?: string;
  publishedAtPrecision?: PublishedAtPrecision;
  freshnessStatus?: FreshnessStatus;
  url: string;
  title: string;
  content: string;
  publishedAt?: string;
  collectedAt: string;
  score: number;
  rawJson: Record<string, unknown>;
}

export interface SearchArticle {
  id: string;
  topicId?: string;
  sourceId?: string;
  sourceName?: string;
  sourceType?: 'official' | 'community' | 'search';
  platform?: SourcePlatform;
  authorityLevel?: SourceAuthorityLevel;
  externalId?: string;
  engagementJson?: Record<string, unknown>;
  dedupeKey?: string;
  contentFingerprint?: string;
  publishedAtPrecision?: PublishedAtPrecision;
  freshnessStatus?: FreshnessStatus;
  url: string;
  title: string;
  summary: string;
  publishedAt?: string;
  collectedAt: string;
  score: number;
  keywordValue?: string;
}
