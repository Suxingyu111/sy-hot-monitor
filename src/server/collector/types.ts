import type { RawCandidate } from '../../shared/types.js';

export interface KeywordScanInput {
  id: string;
  value: string;
}

export interface CollectorInput {
  keyword: KeywordScanInput;
  recentHours: number;
}

export interface Collector {
  collect(input: CollectorInput): Promise<RawCandidate[]>;
}
