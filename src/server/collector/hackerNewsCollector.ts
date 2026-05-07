import type { RawCandidate } from '../../shared/types.js';
import {
  positiveInteger,
  stringArray,
} from './sourceConfig.js';
import type {
  SourceCollectInput,
  SourceCollectResult,
  SourceCollector,
} from './sourceCollector.js';
import {
  configuredRealtimeWindowHours,
  isFreshPublishedAt,
} from './freshness.js';

const HACKER_NEWS_API_BASE_URL = 'https://hacker-news.firebaseio.com/v0';
const HACKER_NEWS_DISCUSSION_BASE_URL = 'https://news.ycombinator.com/item?id=';
const SUPPORTED_LISTS = new Set([
  'newstories',
  'topstories',
  'beststories',
  'askstories',
  'showstories',
]);
const DEFAULT_LISTS = ['newstories'];
const DEFAULT_MAX_ITEMS = 30;
const MAX_ITEMS = 100;
const MAX_SEEN_IDS = 500;
const ITEM_CONCURRENCY = 5;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 500;

interface HackerNewsCollectorDeps {
  requestJson?: (path: string) => Promise<unknown>;
  requestTimeoutMs?: number;
}

interface NormalizedHackerNewsStory {
  externalId: string;
  title: string;
  discussionUrl: string;
  outboundUrl?: string;
  text: string;
  publishedAt?: string;
  score?: number;
  comments?: number;
  by?: string;
  rawJson: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function configuredLists(input: SourceCollectInput): string[] {
  const seen = new Set<string>();
  const lists: string[] = [];

  for (const list of stringArray(input.source.configJson.lists)) {
    if (!SUPPORTED_LISTS.has(list) || seen.has(list)) {
      continue;
    }

    seen.add(list);
    lists.push(list);
  }

  return lists.length > 0 ? lists : DEFAULT_LISTS;
}

function configuredMaxItems(input: SourceCollectInput): number {
  return Math.min(positiveInteger(input.source.configJson.maxItems, DEFAULT_MAX_ITEMS), MAX_ITEMS);
}

function discussionUrl(id: string): string {
  return `${HACKER_NEWS_DISCUSSION_BASE_URL}${encodeURIComponent(id)}`;
}

function keywordMatches(
  story: NormalizedHackerNewsStory,
  keywordValue: string | undefined,
): boolean {
  const keyword = keywordValue?.trim().toLowerCase();
  if (!keyword) {
    return true;
  }

  return [story.title, story.text, story.outboundUrl ?? '', story.discussionUrl].some((value) =>
    value.toLowerCase().includes(keyword),
  );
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

function normalizeStory(item: unknown): NormalizedHackerNewsStory | undefined {
  const record = asRecord(item);
  if (!record) {
    return undefined;
  }

  if (record.type !== 'story' || record.deleted === true || record.dead === true) {
    return undefined;
  }

  const id = numberValue(record.id);
  const title = stringValue(record.title);
  if (id === undefined || !title) {
    return undefined;
  }

  const externalId = String(id);
  const time = numberValue(record.time);

  return {
    externalId,
    title,
    discussionUrl: discussionUrl(externalId),
    outboundUrl: stringValue(record.url),
    text: stringValue(record.text) ?? '',
    publishedAt: time === undefined ? undefined : new Date(time * 1000).toISOString(),
    score: numberValue(record.score),
    comments: numberValue(record.descendants),
    by: stringValue(record.by),
    rawJson: record,
  };
}

function engagementJson(story: NormalizedHackerNewsStory): Record<string, unknown> | undefined {
  const engagement: Record<string, unknown> = {};

  if (story.score !== undefined) {
    engagement.score = story.score;
  }

  if (story.comments !== undefined) {
    engagement.comments = story.comments;
  }

  if (story.by !== undefined) {
    engagement.by = story.by;
  }

  return Object.keys(engagement).length > 0 ? engagement : undefined;
}

function storyScore(story: NormalizedHackerNewsStory): number {
  const pointsSignal = Math.min(Math.max(story.score ?? 0, 0) / 100, 1);
  const commentsSignal = Math.min(Math.max(story.comments ?? 0, 0) / 100, 0.5);

  return pointsSignal + commentsSignal;
}

function candidateFromStory(
  input: SourceCollectInput,
  story: NormalizedHackerNewsStory,
): RawCandidate {
  return {
    sourceId: input.source.id,
    sourceType: input.source.type,
    platform: 'hacker_news',
    authorityLevel: input.source.authorityLevel,
    externalId: story.externalId,
    engagementJson: engagementJson(story),
    url: story.outboundUrl ?? story.discussionUrl,
    title: story.title,
    content: story.text,
    publishedAt: story.publishedAt,
    collectedAt: input.now.toISOString(),
    score: storyScore(story),
    rawJson: {
      ...story.rawJson,
      url: story.outboundUrl,
      discussionUrl: story.discussionUrl,
      keywordId: input.keyword?.id,
      keywordValue: input.keyword?.value,
    },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim()
    : String(error);
}

async function defaultRequestJson(
  path: string,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<unknown> {
  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= DEFAULT_MAX_ATTEMPTS; attempt += 1) {
    let response: Response;

    try {
      response = await fetchWithTimeout(
        `${HACKER_NEWS_API_BASE_URL}${path}`,
        timeoutMs,
      );
    } catch (error) {
      lastError = new Error(`Hacker News request failed for ${path}: ${errorMessage(error)}`);
      if (attempt < DEFAULT_MAX_ATTEMPTS) {
        await delay(DEFAULT_RETRY_DELAY_MS * attempt);
        continue;
      }
      throw lastError;
    }

    if (!response.ok) {
      lastError = new Error(
        `Hacker News request failed for ${path}: ${response.status} ${response.statusText}`.trim(),
      );
      if (attempt < DEFAULT_MAX_ATTEMPTS && (response.status === 408 || response.status >= 500)) {
        await delay(DEFAULT_RETRY_DELAY_MS * attempt);
        continue;
      }
      throw lastError;
    }

    try {
      return await response.json();
    } catch (error) {
      lastError = new Error(`Hacker News response JSON parse failed for ${path}: ${errorMessage(error)}`);
      if (attempt < DEFAULT_MAX_ATTEMPTS) {
        await delay(DEFAULT_RETRY_DELAY_MS * attempt);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error(`Hacker News request failed for ${path}`);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex]);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return results;
}

function listIds(response: unknown): number[] {
  return Array.isArray(response)
    ? response.filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0)
    : [];
}

function updateIds(response: unknown): number[] {
  const record = asRecord(response);
  return record ? listIds(record.items) : [];
}

export function createHackerNewsCollector(
  deps: HackerNewsCollectorDeps = {},
): SourceCollector {
  const requestJson = deps.requestJson ?? ((path: string) =>
    defaultRequestJson(path, deps.requestTimeoutMs));

  return {
    platform: 'hacker_news',
    async collect(input): Promise<SourceCollectResult> {
      const existingSeen = stringArray(input.source.cursorJson.seen);
      const existingSeenSet = new Set(existingSeen);
      const maxItems = configuredMaxItems(input);
      const recentHours = configuredRealtimeWindowHours(
        input.source.configJson,
        input.recentHours,
      );
      const selectedIds: string[] = [];
      const selectedIdSet = new Set<string>();

      if (input.source.configJson.includeUpdates === true) {
        const response = await requestJson('/updates.json');
        for (const id of updateIds(response)) {
          const externalId = String(id);
          if (selectedIdSet.has(externalId) || existingSeenSet.has(externalId)) {
            continue;
          }

          selectedIdSet.add(externalId);
          selectedIds.push(externalId);

          if (selectedIds.length >= maxItems) {
            break;
          }
        }
      }

      for (const list of configuredLists(input)) {
        if (selectedIds.length >= maxItems) {
          break;
        }

        const response = await requestJson(`/${list}.json`);

        for (const id of listIds(response)) {
          const externalId = String(id);
          if (selectedIdSet.has(externalId) || existingSeenSet.has(externalId)) {
            continue;
          }

          selectedIdSet.add(externalId);
          selectedIds.push(externalId);

          if (selectedIds.length >= maxItems) {
            break;
          }
        }

        if (selectedIds.length >= maxItems) {
          break;
        }
      }

      const stories = await mapWithConcurrency(selectedIds, ITEM_CONCURRENCY, async (id) => {
        try {
          return normalizeStory(await requestJson(`/item/${encodeURIComponent(id)}.json`));
        } catch {
          return undefined;
        }
      });
      const newSeen: string[] = [];
      const items: RawCandidate[] = [];

      for (const story of stories) {
        if (!story) {
          continue;
        }

        if (!isFreshPublishedAt(story.publishedAt, input.now, recentHours)) {
          continue;
        }

        if (!keywordMatches(story, input.keyword?.value)) {
          continue;
        }

        newSeen.push(story.externalId);
        items.push(candidateFromStory(input, story));
      }

      return {
        items,
        nextCursor: { seen: nextSeenIds(existingSeen, newSeen) },
      };
    },
  };
}
