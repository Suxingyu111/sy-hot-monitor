import { XMLParser } from 'fast-xml-parser';
import type { RawCandidate } from '../../shared/types.js';
import {
  assertSafeRssFeedUrl,
  safeFetchRssText,
  type FetchImpl,
  type ResolveHostname,
} from '../security/safeUrl.js';
import type { SourceCollectResult, SourceCollector } from './sourceCollector.js';
import {
  asArray,
  cleanText,
  configuredMaxResults,
  dedupeKey,
  hasKeywordSignal,
  hostProvider,
  isRecord,
  isWithinRecentWindow,
  optionalStringArray,
  queryTemplates,
  renderQuery,
  renderUrlTemplate,
  stringValue,
} from './webCollectorUtils.js';

type FeedNode = Record<string, unknown>;
type Sleep = (ms: number) => Promise<void>;

interface SearchFeedItem {
  externalId: string;
  title: string;
  url: string;
  content: string;
  publishedAt?: string;
  authors: string[];
  categories: string[];
  rawJson: Record<string, unknown>;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});
const arxivRequestDelayMs = 3_200;

function textFragments(value: unknown): string[] {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const text = String(value).trim();
    return text ? [text] : [];
  }

  if (Array.isArray(value)) {
    return value.flatMap(textFragments);
  }

  if (!isRecord(value)) {
    return [];
  }

  return Object.entries(value).flatMap(([key, item]) =>
    key.startsWith('@_') ? [] : textFragments(item),
  );
}

function nodeText(value: unknown): string {
  return cleanText(textFragments(value).join(' '));
}

function nodeString(value: unknown): string | undefined {
  const text = nodeText(value);
  return text ? text : undefined;
}

function attrValue(value: unknown, name: string): string | undefined {
  return isRecord(value) ? stringValue(value[`@_${name}`]) : undefined;
}

function parseFeed(xml: string): FeedNode {
  const parsed = parser.parse(xml, true);
  if (!isRecord(parsed)) {
    throw new Error('Search RSS response is not an object');
  }
  return parsed;
}

function rssItems(feed: FeedNode): Record<string, unknown>[] {
  const rss = isRecord(feed.rss) ? feed.rss : undefined;
  const channel = isRecord(rss?.channel) ? rss.channel : undefined;

  return asArray(channel?.item)
    .map((item) => (isRecord(item) ? item : undefined))
    .filter((item): item is Record<string, unknown> => item !== undefined);
}

function atomEntries(feed: FeedNode): Record<string, unknown>[] {
  const atomFeed = isRecord(feed.feed) ? feed.feed : undefined;

  return asArray(atomFeed?.entry)
    .map((entry) => (isRecord(entry) ? entry : undefined))
    .filter((entry): entry is Record<string, unknown> => entry !== undefined);
}

function rssLink(item: Record<string, unknown>): string | undefined {
  return nodeString(item.link) ?? attrValue(item.link, 'href');
}

function atomLink(entry: Record<string, unknown>): string | undefined {
  for (const link of asArray(entry.link)) {
    const href = attrValue(link, 'href') ?? nodeString(link);
    const rel = attrValue(link, 'rel');
    if (href && (!rel || rel === 'alternate')) {
      return href;
    }
  }

  return undefined;
}

function atomAuthors(entry: Record<string, unknown>): string[] {
  return asArray(entry.author)
    .map((author) => (isRecord(author) ? nodeString(author.name) : nodeString(author)))
    .filter((author): author is string => Boolean(author));
}

function categories(value: unknown): string[] {
  return asArray(value)
    .map((category) => attrValue(category, 'term') ?? nodeString(category))
    .filter((category): category is string => Boolean(category));
}

function normalizeRssItem(item: Record<string, unknown>): SearchFeedItem | undefined {
  const title = nodeString(item.title);
  const url = rssLink(item);
  const externalId = nodeString(item.guid) ?? nodeString(item.id) ?? url;
  if (!title || !url || !externalId) {
    return undefined;
  }

  return {
    externalId,
    title,
    url,
    content: nodeString(item.description) ?? nodeString(item['content:encoded']) ?? '',
    publishedAt: nodeString(item.pubDate) ?? nodeString(item.published) ?? nodeString(item.updated),
    authors: [],
    categories: categories(item.category),
    rawJson: item,
  };
}

function normalizeAtomEntry(entry: Record<string, unknown>): SearchFeedItem | undefined {
  const title = nodeString(entry.title);
  const url = atomLink(entry);
  const externalId = nodeString(entry.id) ?? url;
  if (!title || !url || !externalId) {
    return undefined;
  }

  return {
    externalId,
    title,
    url,
    content: nodeString(entry.summary) ?? nodeString(entry.content) ?? '',
    publishedAt: nodeString(entry.published) ?? nodeString(entry.updated),
    authors: atomAuthors(entry),
    categories: categories(entry.category),
    rawJson: entry,
  };
}

function normalizeFeedItems(feed: FeedNode): SearchFeedItem[] {
  return [
    ...rssItems(feed).map(normalizeRssItem),
    ...atomEntries(feed).map(normalizeAtomEntry),
  ].filter((item): item is SearchFeedItem => item !== undefined);
}

function configuredProvider(config: Record<string, unknown>, sourceUrl: string): string {
  return stringValue(config.provider) ?? hostProvider(sourceUrl, 'search_rss');
}

function configuredUrlTemplate(config: Record<string, unknown>, sourceUrl: string): string {
  return stringValue(config.urlTemplate) ?? sourceUrl;
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim()
    ? error.message.trim()
    : String(error);
}

function positiveDelay(value: unknown): number | undefined {
  return Number.isInteger(value) && Number(value) > 0 ? Number(value) : undefined;
}

function requestDelayMs(
  provider: string,
  config: Record<string, unknown>,
  usesInjectedFetchText: boolean,
): number {
  const configured = positiveDelay(config.requestDelayMs);
  if (configured !== undefined) {
    return configured;
  }

  return provider === 'arxiv' && !usesInjectedFetchText ? arxivRequestDelayMs : 0;
}

export function createSearchRssCollector(
  deps: {
    fetchImpl?: FetchImpl;
    fetchText?: (url: string) => Promise<string>;
    resolveHostname?: ResolveHostname;
    sleep?: Sleep;
  } = {},
): SourceCollector {
  const injectedFetchText = deps.fetchText;
  const fetchText = injectedFetchText
    ? async (url: string) => {
        await assertSafeRssFeedUrl(url, { resolveHostname: deps.resolveHostname });
        return injectedFetchText(url);
      }
    : (url: string) =>
        safeFetchRssText(url, {
          fetchImpl: deps.fetchImpl,
          resolveHostname: deps.resolveHostname,
        });
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  return {
    platform: 'search_rss',
    async collect(input): Promise<SourceCollectResult> {
      const keyword = input.keyword?.value.trim();
      if (!keyword) {
        return { items: [], nextCursor: input.source.cursorJson };
      }

      const config = input.source.configJson;
      const recentHours = Number.isInteger(config.windowHours)
        ? Number(config.windowHours)
        : input.recentHours;
      const maxResults = configuredMaxResults(config);
      const provider = configuredProvider(config, input.source.url);
      const template = configuredUrlTemplate(config, input.source.url);
      const requireKeywordMatch = config.requireKeywordMatch !== false;
      const renderedQueries = queryTemplates(config).map((item) =>
        renderQuery(item, keyword, recentHours),
      );
      const delayMs = requestDelayMs(provider, config, Boolean(injectedFetchText));
      const queryErrors: string[] = [];
      let successfulRequests = 0;
      const seen = new Set<string>();
      const items: RawCandidate[] = [];

      for (const [index, query] of renderedQueries.entries()) {
        const url = renderUrlTemplate(template, { query, keyword, recentHours });
        let feed: FeedNode;

        try {
          feed = parseFeed(await fetchText(url));
          successfulRequests += 1;
        } catch (error) {
          queryErrors.push(`${query}: ${toErrorMessage(error)}`);
          if (delayMs > 0 && index < renderedQueries.length - 1) {
            await sleep(delayMs);
          }
          continue;
        }

        for (const feedItem of normalizeFeedItems(feed)) {
          if (items.length >= maxResults) {
            break;
          }

          if (!isWithinRecentWindow(feedItem.publishedAt, recentHours, input.now.getTime())) {
            continue;
          }

          if (
            requireKeywordMatch &&
            !hasKeywordSignal([feedItem.title, feedItem.content, feedItem.url], keyword)
          ) {
            continue;
          }

          const key = dedupeKey(feedItem.url);
          if (seen.has(key)) {
            continue;
          }
          seen.add(key);

          items.push({
            sourceId: input.source.id,
            sourceType: input.source.type,
            platform: 'search_rss',
            authorityLevel: input.source.authorityLevel,
            externalId: feedItem.externalId,
            url: feedItem.url,
            title: feedItem.title,
            content: feedItem.content,
            publishedAt: feedItem.publishedAt,
            collectedAt: input.now.toISOString(),
            score: 1,
            rawJson: {
              ...feedItem.rawJson,
              provider,
              query,
              authors: feedItem.authors,
              categories: feedItem.categories,
              keywordId: input.keyword?.id,
              keywordValue: keyword,
              includeDomains: optionalStringArray(config.includeDomains),
              excludeDomains: optionalStringArray(config.excludeDomains),
            },
          });
        }

        if (items.length >= maxResults) {
          break;
        }

        if (delayMs > 0 && index < renderedQueries.length - 1) {
          await sleep(delayMs);
        }
      }

      if (successfulRequests === 0 && queryErrors.length > 0) {
        throw new Error(`Search RSS 所有查询失败: ${queryErrors.slice(0, 3).join('；')}`);
      }

      return {
        items,
        nextCursor: { lastQueryAt: input.now.toISOString() },
      };
    },
  };
}
