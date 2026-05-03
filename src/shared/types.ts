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
  topicId: string;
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
