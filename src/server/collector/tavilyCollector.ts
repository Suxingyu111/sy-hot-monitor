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

interface QueryFailure {
  query: string;
  reason: string;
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

type TavilyClientFactory = (apiKey: string) => TavilyClientLike;

function isWithinRecentWindow(
  publishedDate: string | undefined,
  recentHours: number,
  now = Date.now(),
): boolean {
  if (!publishedDate) {
    return true;
  }

  const trimmedDate = publishedDate.trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmedDate);
  if (dateOnlyMatch && recentHours < 24) {
    const currentDate = new Date(now);
    const currentUtcDate = [
      currentDate.getUTCFullYear(),
      String(currentDate.getUTCMonth() + 1).padStart(2, '0'),
      String(currentDate.getUTCDate()).padStart(2, '0'),
    ].join('-');

    return trimmedDate === currentUtcDate;
  }

  const publishedAt = dateOnlyMatch
    ? Date.UTC(
        Number(dateOnlyMatch[1]),
        Number(dateOnlyMatch[2]) - 1,
        Number(dateOnlyMatch[3]),
        23,
        59,
        59,
        999,
      )
    : Date.parse(trimmedDate);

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

function booleanConfig(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function enumStringConfig(
  value: unknown,
  allowed: readonly string[],
  fallback: string,
): string {
  if (typeof value !== 'string') {
    return fallback;
  }

  const trimmedValue = value.trim();
  return allowed.includes(trimmedValue) ? trimmedValue : fallback;
}

function includeRawContentConfig(value: unknown): false | 'markdown' | 'text' {
  if (value === false || value === 'markdown' || value === 'text') {
    return value;
  }

  return 'markdown';
}

function sourceSearchOptions(
  config: Record<string, unknown>,
  recentHours: number,
): Record<string, unknown> {
  const includeDomains = stringArray(config.includeDomains);
  const excludeDomains = stringArray(config.excludeDomains);
  const options: Record<string, unknown> = {
    topic: enumStringConfig(config.topic, ['general', 'news', 'finance'], 'news'),
    searchDepth: enumStringConfig(config.searchDepth, ['basic', 'advanced'], 'basic'),
    days: Math.max(1, Math.ceil(recentHours / 24)),
    maxResults: positiveInteger(config.maxResults, 10),
    includeRawContent: includeRawContentConfig(config.includeRawContent),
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

  try {
    return canonicalizeUrl(rawUrl);
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

function keywordTokens(keyword: string): string[] {
  const normalizedKeyword = keyword.trim().toLowerCase();
  if (!normalizedKeyword) {
    return [];
  }

  const tokens = normalizedKeyword
    .split(/[^a-z0-9\u4e00-\u9fff]+/i)
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length > 0);

  return tokens.length > 0 ? tokens : [normalizedKeyword];
}

function hasKeywordSignal(
  result: TavilyResult,
  keyword: string,
  options: { allowContentOnly?: boolean } = {},
): boolean {
  const normalizedKeyword = keyword.trim().toLowerCase();
  if (!normalizedKeyword) {
    return true;
  }

  const strongHaystack = [
    result.title,
    result.url,
  ]
    .map((value) => String(value ?? '').toLowerCase())
    .join('\n');

  if (strongHaystack.includes(normalizedKeyword)) {
    return true;
  }

  const tokens = keywordTokens(keyword);
  if (tokens.length > 0 && tokens.every((token) => strongHaystack.includes(token))) {
    return true;
  }

  if (!options.allowContentOnly) {
    return false;
  }

  const contentHaystack = [
    result.content,
  ]
    .map((value) => String(value ?? '').toLowerCase())
    .join('\n');

  if (contentHaystack.includes(normalizedKeyword)) {
    return true;
  }

  return tokens.length > 0 && tokens.every((token) => contentHaystack.includes(token));
}

function errorSummary(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }

  return String(error);
}

export function createTavilyClient(apiKey: string): TavilyClientLike {
  return tavily({ apiKey });
}

function sanitizeApiKey(message: string, apiKey: string | undefined): string {
  const trimmedKey = apiKey?.trim();

  if (!trimmedKey) {
    return message;
  }

  return message.replaceAll(trimmedKey, '[redacted]');
}

function createFailingTavilyCollector(errorMessage: string): SourceCollector {
  return {
    platform: 'tavily',
    async collect(): Promise<SourceCollectResult> {
      throw new Error(errorMessage);
    },
  };
}

export function createConfiguredTavilyCollector(
  apiKey: string | undefined,
  createClient: TavilyClientFactory = createTavilyClient,
): SourceCollector {
  const trimmedApiKey = apiKey?.trim();

  if (!trimmedApiKey) {
    return createFailingTavilyCollector(
      'TAVILY_API_KEY 未配置，Tavily 来源暂不可用',
    );
  }

  try {
    return createTavilyCollector(createClient(trimmedApiKey));
  } catch (error) {
    const message = errorSummary(error);
    return createFailingTavilyCollector(
      `Tavily 初始化失败：${sanitizeApiKey(message, trimmedApiKey)}`,
    );
  }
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

  const keyword = input.keyword;
  const config = input.source.configJson;
  const recentHours = positiveInteger(config.windowHours, input.recentHours);
  const options = sourceSearchOptions(config, recentHours);
  const requireKeywordMatch = booleanConfig(config.requireKeywordMatch, true);
  const allowContentOnlyKeywordMatch = booleanConfig(
    config.allowContentOnlyKeywordMatch,
    false,
  );
  const collectedAt = input.now.toISOString();
  const seen = new Set<string>();
  const items: RawCandidate[] = [];
  const failures: QueryFailure[] = [];
  const queries = queryTemplates(config).map((template) =>
    renderQuery(template, keyword.value, recentHours),
  );

  for (const query of queries) {
    let response: { results?: unknown };

    try {
      response = await client.search(query, options);
    } catch (error) {
      failures.push({ query, reason: errorSummary(error) });
      continue;
    }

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

      if (
        requireKeywordMatch &&
        !hasKeywordSignal(result, keyword.value, {
          allowContentOnly: allowContentOnlyKeywordMatch,
        })
      ) {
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
          keywordId: keyword.id,
          keywordValue: keyword.value,
        },
      });
    }
  }

  if (failures.length === queries.length) {
    throw new Error(
      `Tavily source ${input.source.id} failed all ${failures.length} queries; first failure for "${failures[0]?.query ?? ''}": ${failures[0]?.reason ?? 'unknown error'}`,
    );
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
