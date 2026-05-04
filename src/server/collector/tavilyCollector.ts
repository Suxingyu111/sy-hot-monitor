import { tavily } from '@tavily/core';
import type { RawCandidate } from '../../shared/types.js';
import { canonicalizeUrl } from '../analysis/dedupe.js';
import { nowIso } from '../storage/database.js';
import {
  positiveInteger,
  stringArray,
} from './sourceConfig.js';
import type {
  SourceCollectInput,
  SourceCollectResult,
  SourceCollector,
} from './sourceCollector.js';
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

interface TavilyCollector extends Collector, SourceCollector {
  platform: 'tavily';
  collect(input: CollectorInput): Promise<RawCandidate[]>;
  collect(input: SourceCollectInput): Promise<SourceCollectResult>;
}

function isWithinRecentWindow(
  publishedDate: string | undefined,
  recentHours: number,
  now = Date.now(),
): boolean {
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
  return publishedAt >= now - windowMs;
}

function queryTemplates(config: Record<string, unknown>): string[] {
  const configured = stringArray(config.queryTemplates);
  return configured.length
    ? configured
    : [
        '"{keyword}" latest AI news',
        '"{keyword}" announcement',
        '"{keyword}" release',
        '"{keyword}" launch',
        '"{keyword}" changelog',
        '"{keyword}" benchmark',
        '"{keyword}" GitHub release',
      ];
}

function renderQuery(template: string, keyword: string, recentHours: number): string {
  return template
    .replaceAll('{keyword}', keyword)
    .replaceAll('{recentHours}', String(recentHours))
    .trim();
}

function stringConfig(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
}

function sourceSearchOptions(config: Record<string, unknown>): Record<string, unknown> {
  const includeDomains = stringArray(config.includeDomains);
  const excludeDomains = stringArray(config.excludeDomains);
  const options: Record<string, unknown> = {
    topic: stringConfig(config.topic, 'news'),
    searchDepth: stringConfig(config.searchDepth, 'basic'),
    maxResults: positiveInteger(config.maxResults, 10),
    includeRawContent: stringConfig(config.includeRawContent, 'markdown'),
  };

  if (includeDomains.length > 0) {
    options.includeDomains = includeDomains;
  }

  if (excludeDomains.length > 0) {
    options.excludeDomains = excludeDomains;
  }

  return options;
}

function dedupeKey(result: TavilyResult): string {
  const rawUrl = String(result.url ?? '');
  let urlKey: string;

  try {
    urlKey = canonicalizeUrl(rawUrl);
  } catch {
    urlKey = rawUrl.trim().toLowerCase();
  }

  return `${urlKey}:${String(result.title ?? '').trim().toLowerCase()}`;
}

export function createTavilyClient(apiKey: string): TavilyClientLike {
  return tavily({ apiKey });
}

async function collectLegacy(
  client: TavilyClientLike,
  input: CollectorInput,
): Promise<RawCandidate[]> {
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
}

async function collectSourceAware(
  client: TavilyClientLike,
  input: SourceCollectInput,
): Promise<SourceCollectResult> {
  const lastQueryAt = input.now.toISOString();

  if (!input.keyword) {
    return { items: [], nextCursor: { lastQueryAt } };
  }

  const config = input.source.configJson;
  const recentHours = positiveInteger(config.windowHours, input.recentHours);
  const options = sourceSearchOptions(config);
  const collectedAt = input.now.toISOString();
  const seen = new Set<string>();
  const items: RawCandidate[] = [];

  for (const template of queryTemplates(config)) {
    const query = renderQuery(template, input.keyword.value, recentHours);
    const response = await client.search(query, options);
    const results = Array.isArray(response.results)
      ? (response.results as TavilyResult[])
      : [];

    for (const result of results) {
      if (!result.url || !result.title) {
        continue;
      }

      if (!isWithinRecentWindow(result.publishedDate, recentHours, input.now.getTime())) {
        continue;
      }

      const key = dedupeKey(result);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);

      const score = Number(result.score ?? 0);

      items.push({
        sourceId: input.source.id,
        sourceType: input.source.type,
        platform: 'tavily',
        authorityLevel: input.source.authorityLevel,
        url: String(result.url),
        title: String(result.title),
        content: String(result.rawContent ?? result.content ?? ''),
        publishedAt: result.publishedDate,
        collectedAt,
        score: Number.isFinite(score) ? score : 0,
        rawJson: {
          ...(result as Record<string, unknown>),
          keywordId: input.keyword.id,
          keywordValue: input.keyword.value,
        },
      });
    }
  }

  return { items, nextCursor: { lastQueryAt } };
}

export function createTavilyCollector(client: TavilyClientLike): TavilyCollector {
  function collect(input: CollectorInput): Promise<RawCandidate[]>;
  function collect(input: SourceCollectInput): Promise<SourceCollectResult>;
  function collect(
    input: CollectorInput | SourceCollectInput,
  ): Promise<RawCandidate[] | SourceCollectResult> {
    if ('source' in input) {
      return collectSourceAware(client, input);
    }

    return collectLegacy(client, input);
  }

  return {
    platform: 'tavily',
    collect,
  };
}
