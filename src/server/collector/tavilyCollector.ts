import { tavily } from '@tavily/core';
import type { RawCandidate } from '../../shared/types.js';
import { nowIso } from '../storage/database.js';
import type { Collector, CollectorInput } from './types.js';

interface TavilyResult {
  title?: string;
  url?: string;
  content?: string;
  rawContent?: string;
  score?: unknown;
  publishedDate?: string;
}

export interface TavilyClientLike {
  search(
    query: string,
    options: Record<string, unknown>,
  ): Promise<{ results?: unknown }>;
}

export function createTavilyClient(apiKey: string): TavilyClientLike {
  return tavily({ apiKey });
}

export function createTavilyCollector(client: TavilyClientLike): Collector {
  return {
    async collect(input: CollectorInput): Promise<RawCandidate[]> {
      const query =
        `${input.topic.name} ${input.topic.keywords.join(' ')} latest AI news`.trim();
      const response = await client.search(query, {
        topic: 'news',
        days: input.days,
        timeRange: 'week',
        maxResults: 10,
        includeAnswer: true,
        includeRawContent: 'markdown',
      });

      const collectedAt = nowIso();
      const results = Array.isArray(response.results)
        ? (response.results as TavilyResult[])
        : [];

      return results
        .filter((result) => result.url && result.title)
        .map((result) => {
          const score = Number(result.score ?? 0);

          return {
            topicId: input.topic.id,
            sourceType: 'search',
            url: String(result.url),
            title: String(result.title),
            content: String(result.rawContent ?? result.content ?? ''),
            publishedAt: result.publishedDate,
            collectedAt,
            score: Number.isFinite(score) ? score : 0,
            rawJson: result as Record<string, unknown>,
          };
        });
    },
  };
}
