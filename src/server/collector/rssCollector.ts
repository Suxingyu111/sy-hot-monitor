import { XMLParser } from 'fast-xml-parser';
import type { RawCandidate } from '../../shared/types.js';
import {
  assertSafeRssFeedUrl,
  safeFetchRssText,
  type FetchImpl,
  type ResolveHostname,
} from '../security/safeUrl.js';
import { stringArray } from './sourceConfig.js';
import type {
  SourceCollectInput,
  SourceCollectResult,
  SourceCollector,
} from './sourceCollector.js';

const MAX_SEEN_IDS = 500;

type FeedNode = Record<string, unknown>;

interface NormalizedFeedItem {
  externalId: string;
  title: string;
  url: string;
  content: string;
  publishedAt?: string;
  rawJson: Record<string, unknown>;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
}

function textFragments(value: unknown): string[] {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const text = String(value).trim();
    return text.length > 0 ? [text] : [];
  }

  if (Array.isArray(value)) {
    return value.flatMap(textFragments);
  }

  const record = asRecord(value);
  if (!record) {
    return [];
  }

  return Object.entries(record).flatMap(([key, item]) =>
    key.startsWith('@_') ? [] : textFragments(item),
  );
}

function nodeText(value: unknown): string {
  return textFragments(value).join(' ');
}

function stringValue(value: unknown): string | undefined {
  const text = nodeText(value);
  return text.length > 0 ? text : undefined;
}

function attrValue(value: unknown, name: string): string | undefined {
  const record = asRecord(value);
  const attr = record?.[`@_${name}`];

  return typeof attr === 'string' && attr.trim().length > 0 ? attr.trim() : undefined;
}

function feedUrl(input: SourceCollectInput): string {
  const configuredFeedUrl = input.source.configJson.feedUrl;
  if (typeof configuredFeedUrl === 'string' && configuredFeedUrl.trim().length > 0) {
    return configuredFeedUrl.trim();
  }

  return input.source.url;
}

function parseFeed(xml: string, sourceId: string): FeedNode {
  try {
    const parsed = parser.parse(xml, true);
    const root = asRecord(parsed);
    if (!root) {
      throw new Error('parsed feed root is not an object');
    }

    return root;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse RSS feed for source ${sourceId}: ${message}`);
  }
}

function rssItems(feed: FeedNode): Record<string, unknown>[] {
  const rss = asRecord(feed.rss);
  const channel = asRecord(rss?.channel);

  return asArray(channel?.item)
    .map(asRecord)
    .filter((item): item is Record<string, unknown> => item !== undefined);
}

function atomEntries(feed: FeedNode): Record<string, unknown>[] {
  const atomFeed = asRecord(feed.feed);

  return asArray(atomFeed?.entry)
    .map(asRecord)
    .filter((entry): entry is Record<string, unknown> => entry !== undefined);
}

function rssLink(item: Record<string, unknown>): string | undefined {
  return stringValue(item.link) ?? attrValue(item.link, 'href');
}

function atomLink(entry: Record<string, unknown>): string | undefined {
  const links = asArray(entry.link);

  for (const link of links) {
    const href = attrValue(link, 'href') ?? stringValue(link);
    const rel = attrValue(link, 'rel');

    if (href && (!rel || rel === 'alternate')) {
      return href;
    }
  }

  return undefined;
}

function normalizeRssItem(item: Record<string, unknown>): NormalizedFeedItem | undefined {
  const title = stringValue(item.title);
  const url = rssLink(item);
  const externalId = stringValue(item.guid) ?? stringValue(item.id) ?? url;

  if (!title || !url || !externalId) {
    return undefined;
  }

  return {
    externalId,
    title,
    url,
    content: stringValue(item.description) ?? stringValue(item['content:encoded']) ?? '',
    publishedAt: stringValue(item.pubDate) ?? stringValue(item.published) ?? stringValue(item.updated),
    rawJson: item,
  };
}

function normalizeAtomEntry(entry: Record<string, unknown>): NormalizedFeedItem | undefined {
  const title = stringValue(entry.title);
  const url = atomLink(entry);
  const externalId = stringValue(entry.id) ?? url;

  if (!title || !url || !externalId) {
    return undefined;
  }

  return {
    externalId,
    title,
    url,
    content: stringValue(entry.summary) ?? stringValue(entry.content) ?? '',
    publishedAt: stringValue(entry.published) ?? stringValue(entry.updated),
    rawJson: entry,
  };
}

function matchesKeyword(item: NormalizedFeedItem, keywordValue: string | undefined): boolean {
  const keyword = keywordValue?.trim().toLowerCase();
  if (!keyword) {
    return true;
  }

  return [item.title, item.content, item.url].some((value) =>
    value.toLowerCase().includes(keyword),
  );
}

function isWithinRecentWindow(
  publishedAt: string | undefined,
  recentHours: number,
  now: number,
): boolean {
  if (!publishedAt) {
    return true;
  }

  const parsedAt = Date.parse(publishedAt);
  if (!Number.isFinite(parsedAt)) {
    return true;
  }

  return parsedAt >= now - recentHours * 60 * 60 * 1000;
}

function normalizeFeedItems(feed: FeedNode): NormalizedFeedItem[] {
  return [
    ...rssItems(feed).map(normalizeRssItem),
    ...atomEntries(feed).map(normalizeAtomEntry),
  ].filter((item): item is NormalizedFeedItem => item !== undefined);
}

function nextSeenIds(existingSeen: string[], newSeen: string[]): string[] {
  const seen = new Set<string>();
  const next: string[] = [];

  for (const id of [...newSeen, ...existingSeen]) {
    if (seen.has(id)) {
      continue;
    }

    seen.add(id);
    next.push(id);

    if (next.length >= MAX_SEEN_IDS) {
      break;
    }
  }

  return next;
}

export function createRssCollector(
  deps: {
    fetchImpl?: FetchImpl;
    fetchText?: (url: string) => Promise<string>;
    resolveHostname?: ResolveHostname;
  } = {},
): SourceCollector {
  const injectedFetchText = deps.fetchText;
  const fetchText = injectedFetchText
    ? async (url: string) => {
        await assertSafeRssFeedUrl(url, {
          resolveHostname: deps.resolveHostname,
        });
        return injectedFetchText(url);
      }
    : (url: string) =>
        safeFetchRssText(url, {
          fetchImpl: deps.fetchImpl,
          resolveHostname: deps.resolveHostname,
        });

  return {
    platform: 'rss',
    async collect(input): Promise<SourceCollectResult> {
      const url = feedUrl(input);
      const xml = await fetchText(url);
      const feed = parseFeed(xml, input.source.id);
      const existingSeen = stringArray(input.source.cursorJson.seen);
      const existingSeenSet = new Set(existingSeen);
      const collectedAt = input.now.toISOString();
      const nowMs = input.now.getTime();
      const newSeen: string[] = [];
      const items: RawCandidate[] = [];

      for (const feedItem of normalizeFeedItems(feed)) {
        if (existingSeenSet.has(feedItem.externalId)) {
          continue;
        }

        if (!isWithinRecentWindow(feedItem.publishedAt, input.recentHours, nowMs)) {
          continue;
        }

        if (!matchesKeyword(feedItem, input.keyword?.value)) {
          continue;
        }

        newSeen.push(feedItem.externalId);

        items.push({
          sourceId: input.source.id,
          sourceType: input.source.type,
          platform: 'rss',
          authorityLevel: input.source.authorityLevel,
          externalId: feedItem.externalId,
          url: feedItem.url,
          title: feedItem.title,
          content: feedItem.content,
          publishedAt: feedItem.publishedAt,
          collectedAt,
          score: 1,
          rawJson: {
            ...feedItem.rawJson,
            keywordId: input.keyword?.id,
            keywordValue: input.keyword?.value,
          },
        });
      }

      return {
        items,
        nextCursor: { seen: nextSeenIds(existingSeen, newSeen) },
      };
    },
  };
}
