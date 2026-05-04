import type { Keyword, RawCandidate, SourceConfig, SourcePlatform } from '../../shared/types.js';

export interface SourceCollectInput {
  source: SourceConfig;
  keyword?: Keyword;
  now: Date;
  recentHours: number;
}

export interface SourceCollectResult {
  items: RawCandidate[];
  nextCursor?: Record<string, unknown>;
}

export interface SourceCollector {
  platform: Exclude<SourcePlatform, 'x'>;
  collect(input: SourceCollectInput): Promise<SourceCollectResult>;
}
