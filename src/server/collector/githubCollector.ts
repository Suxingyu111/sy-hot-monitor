import type { RawCandidate } from '../../shared/types.js';
import { stringArray } from './sourceConfig.js';
import {
  configuredRealtimeWindowHours,
  isFreshPublishedAt,
} from './freshness.js';
import type {
  SourceCollectInput,
  SourceCollectResult,
  SourceCollector,
} from './sourceCollector.js';

const DEFAULT_EVENT_TYPES = ['ReleaseEvent', 'WatchEvent', 'ForkEvent', 'PushEvent'];
const GITHUB_API_BASE_URL = 'https://api.github.com';
const GITHUB_API_VERSION = '2026-03-10';
const MAX_SEEN_IDS = 500;

interface GitHubCollectorDeps {
  token?: string;
  requestJson?: (path: string) => Promise<unknown>;
}

interface NormalizedGitHubEvent {
  externalId: string;
  type: string;
  repoName: string;
  url: string;
  title: string;
  content: string;
  publishedAt?: string;
  engagementJson?: Record<string, unknown>;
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

function validRepoName(repo: string): boolean {
  if (!repo.includes('/') || repo.includes('..')) {
    return false;
  }

  const parts = repo.split('/');
  if (parts.length !== 2) {
    return false;
  }

  const [owner, name] = parts;
  return /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(owner) && /^[A-Za-z0-9._-]+$/.test(name);
}

function configuredRepos(input: SourceCollectInput): string[] {
  const seen = new Set<string>();
  const repos: string[] = [];

  for (const repo of stringArray(input.source.configJson.repos)) {
    if (!validRepoName(repo) || seen.has(repo)) {
      continue;
    }

    seen.add(repo);
    repos.push(repo);
  }

  return repos;
}

function configuredEventTypes(input: SourceCollectInput): Set<string> {
  const eventTypes = stringArray(input.source.configJson.eventTypes);
  return new Set(eventTypes.length > 0 ? eventTypes : DEFAULT_EVENT_TYPES);
}

function repoEventsPath(repo: string): string {
  const [owner, name] = repo.split('/');
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/events`;
}

function repoUrl(repoName: string): string {
  const [owner, name] = repoName.split('/');
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

function keywordMatches(event: NormalizedGitHubEvent, keywordValue: string | undefined): boolean {
  const keyword = keywordValue?.trim().toLowerCase();
  if (!keyword) {
    return true;
  }

  const rawText = JSON.stringify(event.rawJson).toLowerCase();

  return [event.title, event.content, event.url, event.repoName, event.type, rawText].some((value) =>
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

function normalizeReleaseEvent(
  event: Record<string, unknown>,
  repoName: string,
): NormalizedGitHubEvent | undefined {
  const payload = asRecord(event.payload);
  const release = asRecord(payload?.release);
  const externalId = stringValue(event.id);
  const tagName = stringValue(release?.tag_name);
  const releaseName = stringValue(release?.name) ?? tagName;
  const url = stringValue(release?.html_url);

  if (!externalId || !releaseName || !url) {
    return undefined;
  }

  const reactions = numberValue(asRecord(release?.reactions)?.total_count);

  return {
    externalId,
    type: 'ReleaseEvent',
    repoName,
    url,
    title: `${repoName} ${releaseName}`,
    content: stringValue(release?.body) ?? '',
    publishedAt: stringValue(release?.published_at) ?? stringValue(event.created_at),
    engagementJson: reactions === undefined ? undefined : { reactions },
    rawJson: event,
  };
}

function normalizeGenericEvent(
  event: Record<string, unknown>,
  repoName: string,
  eventType: string,
): NormalizedGitHubEvent | undefined {
  const externalId = stringValue(event.id);

  if (!externalId) {
    return undefined;
  }

  return {
    externalId,
    type: eventType,
    repoName,
    url: repoUrl(repoName),
    title: `${repoName} ${eventType}`,
    content: `GitHub ${eventType} on ${repoName}`,
    publishedAt: stringValue(event.created_at),
    rawJson: event,
  };
}

function normalizeEvent(event: unknown): NormalizedGitHubEvent | undefined {
  const record = asRecord(event);
  if (!record) {
    return undefined;
  }

  const eventType = stringValue(record.type);
  const repoName = stringValue(asRecord(record.repo)?.name);

  if (!eventType || !repoName || !validRepoName(repoName)) {
    return undefined;
  }

  if (eventType === 'ReleaseEvent') {
    return normalizeReleaseEvent(record, repoName);
  }

  return normalizeGenericEvent(record, repoName, eventType);
}

function candidateFromEvent(
  input: SourceCollectInput,
  event: NormalizedGitHubEvent,
): RawCandidate {
  return {
    sourceId: input.source.id,
    sourceType: input.source.type,
    platform: 'github',
    authorityLevel: input.source.authorityLevel,
    externalId: event.externalId,
    engagementJson: event.engagementJson,
    url: event.url,
    title: event.title,
    content: event.content,
    publishedAt: event.publishedAt,
    collectedAt: input.now.toISOString(),
    score: 1,
    rawJson: {
      ...event.rawJson,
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

function redactToken(message: string, token?: string): string {
  let redactedMessage = message.replace(/Bearer\s+[^\s,;)}\]]+/g, 'Bearer [redacted]');

  if (token) {
    redactedMessage = redactedMessage.split(token).join('[redacted]');
  }

  return redactedMessage;
}

async function defaultRequestJson(path: string, token?: string): Promise<unknown> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;

  try {
    response = await fetch(`${GITHUB_API_BASE_URL}${path}`, { headers });
  } catch (error) {
    throw new Error(
      `GitHub request failed for ${path}: ${redactToken(errorMessage(error), token)}`,
    );
  }

  if (!response.ok) {
    throw new Error(
      `GitHub request failed for ${path}: ${response.status} ${redactToken(response.statusText, token)}`.trim(),
    );
  }

  try {
    return await response.json();
  } catch (error) {
    throw new Error(
      `GitHub response JSON parse failed for ${path}: ${redactToken(errorMessage(error), token)}`,
    );
  }
}

export function createGitHubCollector(deps: GitHubCollectorDeps = {}): SourceCollector {
  const requestJson = deps.requestJson ?? ((path: string) => defaultRequestJson(path, deps.token));

  return {
    platform: 'github',
    async collect(input): Promise<SourceCollectResult> {
      const existingSeen = stringArray(input.source.cursorJson.seen);
      const existingSeenSet = new Set(existingSeen);
      const repos = configuredRepos(input);
      const recentHours = configuredRealtimeWindowHours(
        input.source.configJson,
        input.recentHours,
      );

      if (repos.length === 0) {
        return {
          items: [],
          nextCursor: Object.keys(input.source.cursorJson).length > 0 ? input.source.cursorJson : {},
        };
      }

      const eventTypes = configuredEventTypes(input);
      const newSeen: string[] = [];
      const items: RawCandidate[] = [];

      for (const repo of repos) {
        const response = await requestJson(repoEventsPath(repo));
        const events = Array.isArray(response) ? response : [];

        for (const event of events) {
          const normalizedEvent = normalizeEvent(event);
          if (!normalizedEvent) {
            continue;
          }

          if (!eventTypes.has(normalizedEvent.type)) {
            continue;
          }

          if (existingSeenSet.has(normalizedEvent.externalId)) {
            continue;
          }

          if (!isFreshPublishedAt(normalizedEvent.publishedAt, input.now, recentHours)) {
            continue;
          }

          if (!keywordMatches(normalizedEvent, input.keyword?.value)) {
            continue;
          }

          newSeen.push(normalizedEvent.externalId);
          items.push(candidateFromEvent(input, normalizedEvent));
        }
      }

      return {
        items,
        nextCursor: { seen: nextSeenIds(existingSeen, newSeen) },
      };
    },
  };
}
