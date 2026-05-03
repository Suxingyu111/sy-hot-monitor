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

function isWithinRecentWindow(publishedDate: string | undefined, recentHours: number): boolean {
  if (!publishedDate) {
    return true;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(publishedDate.trim())) {
    return true;
  }

  const publishedAt = Date.parse(publishedDate);

  if (!Number.isFinite(publishedAt)) {
    return true;
  }

  const windowMs = recentHours * 60 * 60 * 1000;
  return publishedAt >= Date.now() - windowMs;
}

export function createTavilyClient(apiKey: string): TavilyClientLike {
  return tavily({ apiKey });
}

export function createTavilyCollector(client: TavilyClientLike): Collector {
  return {
    async collect(input: CollectorInput): Promise<RawCandidate[]> {
      const query =
        `${input.keyword.value} latest AI news past ${input.recentHours} hours`.trim();
      const response = await client.search(query, {
        topic: 'news',
        days: 1,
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
        .filter((result) =>
          isWithinRecentWindow(result.publishedDate, input.recentHours),
        )
        .map((result) => {
          const score = Number(result.score ?? 0);

          return {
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
