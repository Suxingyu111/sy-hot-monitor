export type Confidence = 'high' | 'medium' | 'low';
export type SpoofRisk = 'high' | 'medium' | 'low';
export type NotificationLevel = 'immediate' | 'digest' | 'none';
export type EventStatus = 'active' | 'pending_analysis' | 'dismissed';
export type SourceAuthorityLevel = 'official' | 'trusted' | 'community';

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
  url: string;
  authorityLevel: SourceAuthorityLevel;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EventEvidence {
  id: string;
  eventId: string;
  rawItemId?: string;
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
  url: string;
  title: string;
  summary: string;
  publishedAt?: string;
  collectedAt: string;
  score: number;
  keywordValue?: string;
}
