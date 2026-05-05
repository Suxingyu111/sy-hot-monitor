import type { RawCandidate } from '../../shared/types.js';
import { positiveInteger } from './sourceConfig.js';
import type { SourceCollectResult, SourceCollector } from './sourceCollector.js';
import {
  configuredMaxResults,
  configuredPages,
  dedupeKey,
  errorMessage,
  hasKeywordSignal,
  isRecord,
  numberValue,
  optionalStringArray,
  queryTemplates,
  renderQuery,
  stringValue,
  type QueryFailure,
} from './webCollectorUtils.js';
import {
  configuredRealtimeWindowHours,
  isFreshPublishedAt,
} from './freshness.js';

interface SearxngResult {
  title?: unknown;
  url?: unknown;
  content?: unknown;
  engine?: unknown;
  category?: unknown;
  score?: unknown;
  publishedDate?: unknown;
  published_date?: unknown;
}

interface SearxngResponse {
  results?: unknown;
}

interface SearxngCollectorDeps {
  requestJson?: (url: string) => Promise<unknown>;
  fetchImpl?: typeof fetch;
}

function baseSearchUrl(sourceUrl: string, config: Record<string, unknown>): URL {
  const configuredBase = stringValue(config.baseUrl) ?? sourceUrl;
  const url = new URL(configuredBase);
  if (!url.pathname || url.pathname === '/') {
    url.pathname = '/search';
  }
  return url;
}

function appendListParam(url: URL, name: string, values: string[]): void {
  if (values.length > 0) {
    url.searchParams.set(name, values.join(','));
  }
}

function searchUrl(
  sourceUrl: string,
  config: Record<string, unknown>,
  query: string,
  page: number,
): string {
  const url = baseSearchUrl(sourceUrl, config);
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('pageno', String(page));

  appendListParam(url, 'engines', optionalStringArray(config.engines));
  appendListParam(url, 'categories', optionalStringArray(config.categories));

  const language = stringValue(config.language) ?? stringValue(config.lang);
  if (language) {
    url.searchParams.set('language', language);
  }

  const timeRange = stringValue(config.timeRange) ?? stringValue(config.time_range);
  if (timeRange) {
    url.searchParams.set('time_range', timeRange);
  }

  const safesearch = positiveInteger(config.safesearch, 0);
  if (safesearch > 0) {
    url.searchParams.set('safesearch', String(safesearch));
  }

  return url.toString();
}

async function defaultRequestJson(url: string, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  let response: Response;

  try {
    response = await fetchImpl(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'sy-hot-monitor/0.1',
      },
    });
  } catch (error) {
    throw new Error(`SearXNG request failed: ${errorMessage(error)}`);
  }

  if (!response.ok) {
    throw new Error(`SearXNG request failed: ${response.status} ${response.statusText}`.trim());
  }

  try {
    return await response.json();
  } catch (error) {
    throw new Error(`SearXNG response JSON parse failed: ${errorMessage(error)}`);
  }
}

function asResponse(value: unknown): SearxngResponse {
  return isRecord(value) ? (value as SearxngResponse) : {};
}

function resultScore(result: SearxngResult): number {
  const score = numberValue(result.score);
  return score ?? 0;
}

function publishedAt(result: SearxngResult): string | undefined {
  return stringValue(result.publishedDate) ?? stringValue(result.published_date);
}

export function createSearxngCollector(deps: SearxngCollectorDeps = {}): SourceCollector {
  const requestJson =
    deps.requestJson ?? ((url: string) => defaultRequestJson(url, deps.fetchImpl));

  return {
    platform: 'searxng',
    async collect(input): Promise<SourceCollectResult> {
      const keyword = input.keyword?.value.trim();
      if (!keyword) {
        return { items: [], nextCursor: input.source.cursorJson };
      }

      const config = input.source.configJson;
      const recentHours = configuredRealtimeWindowHours(config, input.recentHours);
      const pages = configuredPages(config);
      const maxResults = configuredMaxResults(config);
      const requireKeywordMatch = config.requireKeywordMatch !== false;
      const seen = new Set<string>();
      const items: RawCandidate[] = [];
      const failures: QueryFailure[] = [];
      const queries = queryTemplates(config).map((template) =>
        renderQuery(template, keyword, input.recentHours),
      );
      let attemptedRequests = 0;

      for (const query of queries) {
        for (let page = 1; page <= pages && items.length < maxResults; page += 1) {
          attemptedRequests += 1;
          let response: SearxngResponse;
          try {
            response = asResponse(await requestJson(searchUrl(input.source.url, config, query, page)));
          } catch (error) {
            failures.push({ query, reason: errorMessage(error) });
            continue;
          }

          const results = Array.isArray(response.results)
            ? (response.results as SearxngResult[])
            : [];

          for (const result of results) {
            const title = stringValue(result.title);
            const url = stringValue(result.url);
            if (!title || !url) {
              continue;
            }

            const content = stringValue(result.content) ?? '';
            if (requireKeywordMatch && !hasKeywordSignal([title, content, url], keyword)) {
              continue;
            }

            const normalizedPublishedAt = publishedAt(result);
            if (!isFreshPublishedAt(normalizedPublishedAt, input.now, recentHours)) {
              continue;
            }

            const key = dedupeKey(url);
            if (seen.has(key)) {
              continue;
            }
            seen.add(key);

            items.push({
              sourceId: input.source.id,
              sourceType: input.source.type,
              platform: 'searxng',
              authorityLevel: input.source.authorityLevel,
              url,
              title,
              content,
              publishedAt: normalizedPublishedAt,
              collectedAt: input.now.toISOString(),
              score: resultScore(result),
              rawJson: {
                ...(isRecord(result) ? result : {}),
                provider: 'searxng',
                query,
                keywordId: input.keyword?.id,
                keywordValue: keyword,
              },
            });

            if (items.length >= maxResults) {
              break;
            }
          }
        }
      }

      if (attemptedRequests > 0 && failures.length === attemptedRequests) {
        throw new Error(
          `SearXNG source ${input.source.id} failed all ${failures.length} requests; first failure for "${failures[0]?.query ?? ''}": ${failures[0]?.reason ?? 'unknown error'}`,
        );
      }

      return {
        items,
        nextCursor: { lastQueryAt: input.now.toISOString() },
      };
    },
  };
}
