import type { RawCandidate } from '../../shared/types.js';

export interface TopicScanInput {
  id: string;
  name: string;
  keywords: string[];
}

export interface CollectorInput {
  topic: TopicScanInput;
  days: number;
}

export interface Collector {
  collect(input: CollectorInput): Promise<RawCandidate[]>;
}
