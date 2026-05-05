import { load, type CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';
import type { RawCandidate } from '../../shared/types.js';
import type { SourceCollectResult, SourceCollector } from './sourceCollector.js';
import {
  absoluteUrl,
  cleanText,
  configuredMaxResults,
  dedupeKey,
  errorMessage,
  hasKeywordSignal,
  queryTemplates,
  renderQuery,
  stripHtml,
} from './webCollectorUtils.js';
import {
  configuredRealtimeWindowHours,
  isFreshPublishedAt,
  publishedAtFromText,
  stripLeadingPublishDate,
} from './freshness.js';

interface DuckDuckGoLiteDeps {
  fetchText?: (url: string) => Promise<string>;
  fetchImpl?: typeof fetch;
}

async function defaultFetchText(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  let response: Response;

  try {
    response = await fetchImpl(url, {
      headers: {
        Accept: 'text/html',
        'User-Agent': 'Mozilla/5.0 sy-hot-monitor/0.1',
      },
    });
  } catch (error) {
    throw new Error(`DuckDuckGo Lite request failed: ${errorMessage(error)}`);
  }

  if (!response.ok) {
    throw new Error(
      `DuckDuckGo Lite request failed: ${response.status} ${response.statusText}`.trim(),
    );
  }

  return response.text();
}

function searchUrl(query: string): string {
  return `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
}

function decodeResultUrl(href: string): string | undefined {
  const absolute = absoluteUrl(href, 'https://lite.duckduckgo.com/lite/');
  if (!absolute) {
    return undefined;
  }

  try {
    const url = new URL(absolute);
    const redirected = url.searchParams.get('uddg');
    return redirected ? decodeURIComponent(redirected) : url.toString();
  } catch {
    return absolute;
  }
}

function fallbackSnippets(html: string): string[] {
  return [...html.matchAll(/class=["'][^"']*result-snippet[^"']*["'][^>]*>(.*?)<\/(?:td|div|span|a)>/gis)]
    .map((match) => stripHtml(match[1] ?? ''))
    .filter(Boolean);
}

function siblingSnippet($: CheerioAPI, element: AnyNode): string {
  const row = $(element).closest('tr');
  const snippet = row
    .nextAll('tr')
    .slice(0, 2)
    .find('.result-snippet')
    .first();

  return cleanText(snippet.text());
}

export function createDuckDuckGoLiteCollector(
  deps: DuckDuckGoLiteDeps = {},
): SourceCollector {
  const fetchText = deps.fetchText ?? ((url: string) => defaultFetchText(url, deps.fetchImpl));

  return {
    platform: 'duckduckgo_lite',
    async collect(input): Promise<SourceCollectResult> {
      const keyword = input.keyword?.value.trim();
      if (!keyword) {
        return { items: [], nextCursor: input.source.cursorJson };
      }

      const config = input.source.configJson;
      const recentHours = configuredRealtimeWindowHours(config, input.recentHours);
      const maxResults = configuredMaxResults(config);
      const seen = new Set<string>();
      const items: RawCandidate[] = [];

      for (const query of queryTemplates(config).map((template) =>
        renderQuery(template, keyword, input.recentHours),
      )) {
        const html = await fetchText(searchUrl(query));
        const $ = load(html);
        const parsedSnippets = $('.result-snippet')
          .map((_, element) => cleanText($(element).text()))
          .get();
        const snippets = parsedSnippets.length > 0 ? parsedSnippets : fallbackSnippets(html);

        let organicIndex = 0;
        $('.result-link').each((_, element) => {
          if (items.length >= maxResults) {
            return false;
          }

          const title = cleanText($(element).text());
          if (title.toLowerCase() === 'more info') {
            return;
          }

          if ($(element).closest('tr.result-sponsored').length > 0) {
            return;
          }

          const href = $(element).attr('href');
          const url = href ? decodeResultUrl(href) : undefined;
          if (!title || !url) {
            return;
          }

          const rawContent = siblingSnippet($, element) || snippets[organicIndex] || '';
          organicIndex += 1;
          const publishedAt = publishedAtFromText(rawContent, input.now);
          if (!isFreshPublishedAt(publishedAt, input.now, recentHours)) {
            return;
          }
          const content = stripLeadingPublishDate(rawContent);
          if (!hasKeywordSignal([title, content, url], keyword)) {
            return;
          }

          const key = dedupeKey(url);
          if (seen.has(key)) {
            return;
          }
          seen.add(key);

          items.push({
            sourceId: input.source.id,
            sourceType: input.source.type,
            platform: 'duckduckgo_lite',
            authorityLevel: input.source.authorityLevel,
            url,
            title,
            content,
            publishedAt,
            collectedAt: input.now.toISOString(),
            score: 0,
            rawJson: {
              provider: 'duckduckgo_lite',
              query,
              keywordId: input.keyword?.id,
              keywordValue: keyword,
            },
          });
        });

        if (items.length >= maxResults) {
          break;
        }
      }

      return {
        items,
        nextCursor: { lastQueryAt: input.now.toISOString() },
      };
    },
  };
}
