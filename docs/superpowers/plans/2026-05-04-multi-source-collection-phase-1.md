# Multi-Source Collection Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the first phase of multi-source AI hot monitoring: RSS, GitHub, Hacker News, and Tavily collectors running through one source-aware scan pipeline.

**Architecture:** Keep the existing modular Node/Express monolith, but replace the single Tavily-only scan dependency with a source registry and source-aware orchestrator. `sources` becomes the runtime control plane for platform config, per-source intervals, cursors, and health; all collectors emit the existing `RawCandidate` shape with additional platform metadata for downstream dedupe, analysis, and UI display.

**Tech Stack:** TypeScript, Node.js `fetch`, Express, SQLite/better-sqlite3, Vitest, Supertest, Tavily JS, fast-xml-parser, React/Vite.

---

## Scope Check

This plan implements only Phase 1 from `docs/superpowers/specs/2026-05-04-multi-source-collection-design.md`.

Included:

- RSS / Atom official source collector.
- GitHub release/event/activity collector for configured repositories.
- Hacker News community collector using the official Firebase API.
- Tavily collector upgraded to source-aware query matrix.
- Source-level schedule, cursor, health, platform metadata, and UI labels.
- X/Twitter platform and config validation as an extension point, with no real X API calls.

Excluded:

- Real `xCollector`.
- Reddit, Product Hunt, arXiv, Discord, Slack, browser scraping, and streaming ingestion.
- Distributed queues or separate worker process.

## File Structure

Create:

- `src/server/collector/sourceCollector.ts`: shared collector interfaces, source errors, due-source helpers.
- `src/server/collector/sourceConfig.ts`: parse and validate platform-specific `configJson`.
- `src/server/collector/collectorRegistry.ts`: platform-to-collector registry, with recoverable error for unsupported `x`.
- `src/server/collector/rssCollector.ts`: fetch and parse RSS/Atom feeds.
- `src/server/collector/githubCollector.ts`: fetch GitHub releases/events/activity.
- `src/server/collector/hackerNewsCollector.ts`: fetch HN story lists and items.
- `src/server/storage/defaultSources.ts`: seed editable default sources when none exist.
- `tests/server/collector/collectorRegistry.test.ts`
- `tests/server/collector/rssCollector.test.ts`
- `tests/server/collector/githubCollector.test.ts`
- `tests/server/collector/hackerNewsCollector.test.ts`
- `tests/server/storage/defaultSources.test.ts`

Modify:

- `package.json`, `package-lock.json`: add `fast-xml-parser`.
- `.env.example`: add `GITHUB_TOKEN`, reserve `X_BEARER_TOKEN`.
- `src/shared/types.ts`: extend `SourceConfig`, `RawCandidate`, `SearchArticle`.
- `src/server/storage/schema.sql`: add new source and raw item columns for fresh databases.
- `src/server/storage/database.ts`: migrate existing SQLite databases by adding missing columns.
- `src/server/storage/sourcesRepository.ts`: create/update config, cursor, health, due-source helpers.
- `src/server/storage/rawItemsRepository.ts`: persist and list platform/source metadata.
- `src/server/routes/sourcesRoutes.ts`: expose platform/config/frequency/health and patch endpoint.
- `src/server/routes/scansRoutes.ts`: accept optional `sourceId` for forced source scan.
- `src/server/routes/index.ts`: pass the updated `runScan` signature.
- `src/server/scanner/scanService.ts`: orchestrate source-aware collection and isolate source failures.
- `src/server/index.ts`: wire collector registry, source seeding, GitHub token, Tavily client.
- `src/server/config/env.ts`: read `GITHUB_TOKEN`; expose non-sensitive status.
- `src/client/api.ts`, `src/client/components/StatusPanel.tsx`, `src/client/components/EventFeed.tsx`, `src/client/components/ArticlesPanel.tsx`, `src/client/components/SettingsPanel.tsx`, `src/client/styles.css`, `src/client/App.tsx`: show source health and platform labels.
- Existing tests under `tests/server/storage`, `tests/server/routes`, `tests/server/scanner`, `tests/server/collector`, and `tests/client`.
- `README.md`: document the new collectors, config, frequencies, and X extension point.

## Documentation Checked

- Tavily Search API via Context7: `topic`, `search_depth`, `time_range`, `include_domains`, `exclude_domains`, `max_results`.
- GitHub REST API via Context7: repo activity and repo events endpoints, release payload fields.
- X API v2 via Context7: recent search and filtered stream are Phase 2 inputs only.
- fast-xml-parser via Context7: `XMLParser` parses XML strings into JS objects in Node.js.
- Hacker News official Firebase API: `newstories`, `topstories`, `beststories`, `item/{id}.json`.

---

### Task 1: Extend Source And Raw Item Storage

**Files:**
- Modify: `src/shared/types.ts`
- Modify: `src/server/storage/schema.sql`
- Modify: `src/server/storage/database.ts`
- Modify: `src/server/storage/sourcesRepository.ts`
- Modify: `src/server/storage/rawItemsRepository.ts`
- Test: `tests/server/storage/configRepositories.test.ts`
- Test: `tests/server/collector/tavilyCollector.test.ts`

- [ ] **Step 1: Write failing repository tests**

Add these cases to `tests/server/storage/configRepositories.test.ts`:

```ts
it('stores source platform config cursor and health fields', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

  const db = createDatabase(':memory:');
  migrateDatabase(db);
  const sources = createSourcesRepository(db);

  const source = sources.create({
    name: 'OpenAI Blog',
    type: 'official',
    platform: 'rss',
    url: 'https://openai.com/blog/rss.xml',
    authorityLevel: 'official',
    scanIntervalMinutes: 15,
    configJson: { feedUrl: 'https://openai.com/blog/rss.xml' },
    enabled: true,
  });

  expect(source).toMatchObject({
    name: 'OpenAI Blog',
    type: 'official',
    platform: 'rss',
    scanIntervalMinutes: 15,
    configJson: { feedUrl: 'https://openai.com/blog/rss.xml' },
    cursorJson: {},
    lastScannedAt: undefined,
    lastSuccessAt: undefined,
    errorCount: 0,
    lastErrorMessage: '',
  });

  const success = sources.markSuccess(source.id, {
    cursorJson: { seen: ['item-1'] },
    scannedAt: '2026-05-04T00:02:00.000Z',
  });

  expect(success).toMatchObject({
    cursorJson: { seen: ['item-1'] },
    lastScannedAt: '2026-05-04T00:02:00.000Z',
    lastSuccessAt: '2026-05-04T00:02:00.000Z',
    errorCount: 0,
    lastErrorMessage: '',
  });

  const failure = sources.markFailure(source.id, {
    scannedAt: '2026-05-04T00:03:00.000Z',
    errorMessage: 'network down',
  });

  expect(failure).toMatchObject({
    lastScannedAt: '2026-05-04T00:03:00.000Z',
    lastSuccessAt: '2026-05-04T00:02:00.000Z',
    errorCount: 1,
    lastErrorMessage: 'network down',
  });

  db.close();
});

it('filters due sources by per-source interval and supports forced source scans', () => {
  const db = createDatabase(':memory:');
  migrateDatabase(db);
  const sources = createSourcesRepository(db);

  const due = sources.create({
    name: 'HN',
    type: 'community',
    platform: 'hacker_news',
    url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
    authorityLevel: 'community',
    scanIntervalMinutes: 10,
    enabled: true,
  });
  const fresh = sources.create({
    name: 'Tavily',
    type: 'search',
    platform: 'tavily',
    url: 'tavily://news',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    enabled: true,
  });
  sources.markSuccess(fresh.id, {
    scannedAt: '2026-05-04T00:30:00.000Z',
    cursorJson: {},
  });

  expect(sources.listDue('2026-05-04T00:39:00.000Z')).toEqual([due]);
  expect(sources.listDue('2026-05-04T01:30:00.000Z')).toEqual([due, fresh]);
  expect(sources.listDue('2026-05-04T00:39:00.000Z', { forceSourceId: fresh.id })).toEqual([fresh]);

  db.close();
});
```

Add this raw item assertion to `tests/server/collector/tavilyCollector.test.ts` inside the `raw items repository` describe block:

```ts
it('stores platform authority external id and engagement metadata', () => {
  const db = createDatabase(':memory:');
  migrateDatabase(db);
  const rawItems = createRawItemsRepository(db);

  const saved = rawItems.saveMany([
    {
      sourceId: 'source_1',
      sourceType: 'official',
      platform: 'rss',
      authorityLevel: 'official',
      externalId: 'guid-1',
      engagementJson: { comments: 3 },
      url: 'https://openai.com/news/model-update',
      title: 'OpenAI announces a model update',
      content: 'Official details',
      collectedAt: '2026-05-04T00:00:00.000Z',
      score: 0.92,
      rawJson: { provider: 'rss' },
    },
  ]);

  expect(saved[0]).toMatchObject({
    platform: 'rss',
    authorityLevel: 'official',
    externalId: 'guid-1',
    engagementJson: { comments: 3 },
  });

  expect(db.prepare('SELECT platform, authority_level, external_id, engagement_json FROM raw_items').get()).toEqual({
    platform: 'rss',
    authority_level: 'official',
    external_id: 'guid-1',
    engagement_json: JSON.stringify({ comments: 3 }),
  });

  db.close();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```bash
npm test -- --run tests/server/storage/configRepositories.test.ts tests/server/collector/tavilyCollector.test.ts
```

Expected: FAIL because `platform`, `configJson`, health methods, and raw item metadata do not exist.

- [ ] **Step 3: Extend shared types**

Update `src/shared/types.ts` with these fields:

```ts
export type SourcePlatform = 'rss' | 'github' | 'hacker_news' | 'tavily' | 'x';

export interface SourceConfig {
  id: string;
  name: string;
  type: 'official' | 'community' | 'search';
  platform: SourcePlatform;
  url: string;
  authorityLevel: SourceAuthorityLevel;
  scanIntervalMinutes: number;
  configJson: Record<string, unknown>;
  cursorJson: Record<string, unknown>;
  lastScannedAt?: string;
  lastSuccessAt?: string;
  errorCount: number;
  lastErrorMessage: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RawCandidate {
  id?: string;
  topicId?: string;
  sourceId?: string;
  sourceType: 'official' | 'community' | 'search';
  platform?: SourcePlatform;
  authorityLevel?: SourceAuthorityLevel;
  externalId?: string;
  engagementJson?: Record<string, unknown>;
  url: string;
  title: string;
  content: string;
  publishedAt?: string;
  collectedAt: string;
  score: number;
  rawJson: Record<string, unknown>;
}

export interface SearchArticle {
  id: string;
  topicId?: string;
  sourceId?: string;
  sourceType?: 'official' | 'community' | 'search';
  platform?: SourcePlatform;
  authorityLevel?: SourceAuthorityLevel;
  url: string;
  title: string;
  summary: string;
  publishedAt?: string;
  collectedAt: string;
  score: number;
  keywordValue?: string;
}
```

- [ ] **Step 4: Update schema and migration**

In `src/server/storage/schema.sql`, add the new columns to fresh `sources` and `raw_items` table definitions.

In `src/server/storage/database.ts`, add a reusable column migration helper:

```ts
function hasColumn(db: AppDatabase, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as TableColumnInfo[];
  return columns.some((item) => item.name === column);
}

function addColumnIfMissing(db: AppDatabase, table: string, definition: string): void {
  const [column] = definition.trim().split(/\s+/);
  if (!column || hasColumn(db, table, column)) {
    return;
  }
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
}

function migrateSourceAndRawItemMetadata(db: AppDatabase): void {
  addColumnIfMissing(db, 'sources', "platform TEXT NOT NULL DEFAULT 'tavily'");
  addColumnIfMissing(db, 'sources', 'scan_interval_minutes INTEGER NOT NULL DEFAULT 60');
  addColumnIfMissing(db, 'sources', "config_json TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(db, 'sources', "cursor_json TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(db, 'sources', 'last_scanned_at TEXT');
  addColumnIfMissing(db, 'sources', 'last_success_at TEXT');
  addColumnIfMissing(db, 'sources', 'error_count INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'sources', "last_error_message TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, 'raw_items', "source_type TEXT NOT NULL DEFAULT 'search'");
  addColumnIfMissing(db, 'raw_items', "platform TEXT NOT NULL DEFAULT 'tavily'");
  addColumnIfMissing(db, 'raw_items', "authority_level TEXT NOT NULL DEFAULT 'community'");
  addColumnIfMissing(db, 'raw_items', 'external_id TEXT');
  addColumnIfMissing(db, 'raw_items', "engagement_json TEXT NOT NULL DEFAULT '{}'");
}
```

Call `migrateSourceAndRawItemMetadata(db)` from `migrateDatabase` after `migrateKeywordsTopicIdNullable(db)`.

- [ ] **Step 5: Update repositories**

In `src/server/storage/sourcesRepository.ts`, extend create/update inputs and row mapping. Add helpers:

```ts
function parseJsonObject(value: string | null): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function minutesElapsed(lastScannedAt: string | undefined, now: string): number {
  if (!lastScannedAt) return Number.POSITIVE_INFINITY;
  return (Date.parse(now) - Date.parse(lastScannedAt)) / 60_000;
}
```

Expose these methods:

```ts
listDue(now: string, options: { forceSourceId?: string } = {}): SourceConfig[];
markSuccess(id: string, input: { scannedAt: string; cursorJson?: Record<string, unknown> }): SourceConfig | undefined;
markFailure(id: string, input: { scannedAt: string; errorMessage: string }): SourceConfig | undefined;
```

In `src/server/storage/rawItemsRepository.ts`, insert and select `source_type`, `platform`, `authority_level`, `external_id`, and `engagement_json`. Map malformed `engagement_json` to `{}`.

- [ ] **Step 6: Run storage tests**

Run:

```bash
npm test -- --run tests/server/storage/configRepositories.test.ts tests/server/collector/tavilyCollector.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 7: Commit storage foundation**

```bash
git add src/shared/types.ts src/server/storage tests/server/storage tests/server/collector/tavilyCollector.test.ts
git commit -m "扩展多源采集存储模型" -m "本次提交扩展 sources 和 raw_items 的数据模型，为多来源采集提供 platform、配置、水位线、健康状态和来源元数据。"
```

### Task 2: Update Source And Scan APIs

**Files:**
- Modify: `src/server/routes/sourcesRoutes.ts`
- Modify: `src/server/routes/scansRoutes.ts`
- Modify: `src/server/routes/index.ts`
- Modify: `src/client/api.ts`
- Test: `tests/server/routes/configRoutes.test.ts`
- Test: `tests/server/routes/scansRoutes.test.ts`
- Test: `tests/client/api.test.ts`

- [ ] **Step 1: Write failing route tests**

Add to `tests/server/routes/configRoutes.test.ts`:

```ts
it('creates and updates source platform config and scan health fields', async () => {
  const { app, db } = createTestApp();

  try {
    const createResponse = await request(app)
      .post('/api/sources')
      .send({
        name: 'HN New',
        type: 'community',
        platform: 'hacker_news',
        url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
        authorityLevel: 'community',
        scanIntervalMinutes: 10,
        configJson: { list: 'newstories', maxItems: 30 },
      });

    expect(createResponse.status).toBe(201);
    expect(createResponse.body).toMatchObject({
      platform: 'hacker_news',
      scanIntervalMinutes: 10,
      configJson: { list: 'newstories', maxItems: 30 },
      cursorJson: {},
      errorCount: 0,
    });

    const patchResponse = await request(app)
      .patch(`/api/sources/${createResponse.body.id}`)
      .send({
        enabled: false,
        scanIntervalMinutes: 20,
        configJson: { list: 'topstories', maxItems: 50 },
      });

    expect(patchResponse.status).toBe(200);
    expect(patchResponse.body).toMatchObject({
      enabled: false,
      scanIntervalMinutes: 20,
      configJson: { list: 'topstories', maxItems: 50 },
    });
  } finally {
    db.close();
  }
});

it('accepts x as a configured platform but rejects unknown source platforms', async () => {
  const { app, db } = createTestApp();

  try {
    const xResponse = await request(app)
      .post('/api/sources')
      .send({
        name: 'X Early Signals',
        type: 'community',
        platform: 'x',
        url: 'x://recent-search',
        authorityLevel: 'community',
      });
    expect(xResponse.status).toBe(201);

    const invalidResponse = await request(app)
      .post('/api/sources')
      .send({
        name: 'Unknown',
        type: 'community',
        platform: 'mastodon',
        url: 'https://example.com',
        authorityLevel: 'community',
      });
    expect(invalidResponse.status).toBe(400);
    expect(invalidResponse.body.error.code).toBe('VALIDATION_ERROR');
  } finally {
    db.close();
  }
});
```

Update `tests/server/routes/scansRoutes.test.ts`:

```ts
const postResponse = await request(app)
  .post('/api/scans')
  .send({ sourceId: 'source_1' });
expect(postResponse.status).toBe(202);
expect(runScan).toHaveBeenCalledWith({ sourceId: 'source_1' });
```

- [ ] **Step 2: Run route tests to verify they fail**

```bash
npm test -- --run tests/server/routes/configRoutes.test.ts tests/server/routes/scansRoutes.test.ts tests/client/api.test.ts
```

Expected: FAIL because route parsing and client validation do not expose source metadata.

- [ ] **Step 3: Implement route parsing**

In `sourcesRoutes.ts`, allow platforms:

```ts
const sourcePlatforms = ['rss', 'github', 'hacker_news', 'tavily', 'x'] as const;

function optionalJsonObject(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
```

For `POST /api/sources`, parse `platform`, `scanIntervalMinutes`, and `configJson`; default `platform` to `tavily` for compatibility. Add `PATCH /api/sources/:id` with partial updates for `name`, `type`, `platform`, `url`, `authorityLevel`, `scanIntervalMinutes`, `configJson`, and `enabled`.

In `scansRoutes.ts`, change the signature to:

```ts
export interface RunScanOptions {
  sourceId?: string;
}

export function createScansRoutes(
  db: AppDatabase,
  runScan: (options?: RunScanOptions) => Promise<unknown>,
) {
  // ...
  router.post('/', async (req, res) => {
    const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId.trim() : undefined;
    const result = await runScan(sourceId ? { sourceId } : undefined);
    res.status(202).json(result);
  });
}
```

Update `routes/index.ts` to share the new `RunScanOptions` type.

- [ ] **Step 4: Update client API validation**

In `src/client/api.ts`, extend `SourceConfig` validation by importing the shared type and checking:

```ts
const sourcePlatforms = ['rss', 'github', 'hacker_news', 'tavily', 'x'];

function isSourcePlatform(value: unknown): value is SourceConfig['platform'] {
  return typeof value === 'string' && sourcePlatforms.includes(value);
}
```

Add `updateSource(id, input)` and change `triggerScan(sourceId?: string)` to send `{ sourceId }` when present.

- [ ] **Step 5: Run route and client tests**

```bash
npm test -- --run tests/server/routes/configRoutes.test.ts tests/server/routes/scansRoutes.test.ts tests/client/api.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 6: Commit API changes**

```bash
git add src/server/routes src/client/api.ts tests/server/routes tests/client/api.test.ts
git commit -m "扩展来源配置和扫描 API" -m "本次提交让来源 API 支持 platform、扫描频率、配置 JSON 和 PATCH 更新，并让手动扫描可以指定单个 source。"
```

### Task 3: Add Collector Contracts And Registry

**Files:**
- Create: `src/server/collector/sourceCollector.ts`
- Create: `src/server/collector/sourceConfig.ts`
- Create: `src/server/collector/collectorRegistry.ts`
- Modify: `src/server/collector/types.ts`
- Test: `tests/server/collector/collectorRegistry.test.ts`

- [ ] **Step 1: Write failing registry tests**

Create `tests/server/collector/collectorRegistry.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createCollectorRegistry, UnsupportedSourcePlatformError } from '../../../src/server/collector/collectorRegistry';
import type { SourceConfig } from '../../../src/shared/types';

function source(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_1',
    name: 'Tavily News',
    type: 'search',
    platform: 'tavily',
    url: 'tavily://news',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    configJson: {},
    cursorJson: {},
    errorCount: 0,
    lastErrorMessage: '',
    enabled: true,
    createdAt: '2026-05-04T00:00:00.000Z',
    updatedAt: '2026-05-04T00:00:00.000Z',
    ...overrides,
  };
}

describe('collector registry', () => {
  it('dispatches to the collector matching the source platform', async () => {
    const tavily = {
      platform: 'tavily' as const,
      collect: vi.fn().mockResolvedValue({ items: [], nextCursor: { lastQueryAt: 'now' } }),
    };
    const registry = createCollectorRegistry([tavily]);

    await expect(registry.collect({ source: source(), now: new Date('2026-05-04T00:00:00.000Z'), recentHours: 2 }))
      .resolves.toEqual({ items: [], nextCursor: { lastQueryAt: 'now' } });
    expect(tavily.collect).toHaveBeenCalledOnce();
  });

  it('throws a recoverable unsupported platform error for x in phase one', async () => {
    const registry = createCollectorRegistry([]);

    await expect(registry.collect({
      source: source({ platform: 'x', url: 'x://recent-search' }),
      now: new Date('2026-05-04T00:00:00.000Z'),
      recentHours: 2,
    })).rejects.toBeInstanceOf(UnsupportedSourcePlatformError);
  });
});
```

- [ ] **Step 2: Run registry test to verify it fails**

```bash
npm test -- --run tests/server/collector/collectorRegistry.test.ts
```

Expected: FAIL because registry modules do not exist.

- [ ] **Step 3: Implement collector contracts**

Create `src/server/collector/sourceCollector.ts`:

```ts
import type { Keyword, RawCandidate, SourceConfig, SourcePlatform } from '../../shared/types.js';

export interface SourceCollectInput {
  source: SourceConfig;
  keyword?: Keyword;
  now: Date;
  recentHours: number;
}

export interface SourceCollectResult {
  items: RawCandidate[];
  nextCursor?: Record<string, unknown>;
}

export interface SourceCollector {
  platform: Exclude<SourcePlatform, 'x'>;
  collect(input: SourceCollectInput): Promise<SourceCollectResult>;
}
```

Create `src/server/collector/collectorRegistry.ts`:

```ts
import type { SourceCollectInput, SourceCollectResult, SourceCollector } from './sourceCollector.js';

export class UnsupportedSourcePlatformError extends Error {
  constructor(platform: string) {
    super(`Collector for platform "${platform}" is not enabled`);
  }
}

export function createCollectorRegistry(collectors: SourceCollector[]) {
  const byPlatform = new Map(collectors.map((collector) => [collector.platform, collector]));

  return {
    async collect(input: SourceCollectInput): Promise<SourceCollectResult> {
      const collector = byPlatform.get(input.source.platform);
      if (!collector) {
        throw new UnsupportedSourcePlatformError(input.source.platform);
      }
      return collector.collect(input);
    },
  };
}
```

Create `src/server/collector/sourceConfig.ts` with small parsers:

```ts
export function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
}

export function positiveInteger(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
```

- [ ] **Step 4: Run registry tests**

```bash
npm test -- --run tests/server/collector/collectorRegistry.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit collector registry**

```bash
git add src/server/collector/sourceCollector.ts src/server/collector/sourceConfig.ts src/server/collector/collectorRegistry.ts tests/server/collector/collectorRegistry.test.ts
git commit -m "新增多源采集器注册表" -m "本次提交定义 SourceCollector 接口和 collector registry，为 RSS、GitHub、HN、Tavily 共用扫描编排提供分发入口，并为 X 平台保留可恢复的扩展点。"
```

### Task 4: Upgrade Tavily Collector To Source-Aware Query Matrix

**Files:**
- Modify: `src/server/collector/tavilyCollector.ts`
- Modify: `tests/server/collector/tavilyCollector.test.ts`

- [ ] **Step 1: Write failing Tavily source collector tests**

Add to `tests/server/collector/tavilyCollector.test.ts`:

```ts
it('runs source-aware query templates with include domains', async () => {
  const search = vi.fn().mockResolvedValue({
    results: [
      {
        title: 'OpenAI release notes',
        url: 'https://openai.com/news/release-notes',
        content: 'Release notes',
        score: 0.8,
      },
    ],
  });
  const collector = createTavilyCollector({ search });

  const result = await collector.collect({
    source: {
      id: 'source_tavily',
      name: 'Tavily Official Domains',
      type: 'search',
      platform: 'tavily',
      url: 'tavily://official-domains',
      authorityLevel: 'trusted',
      scanIntervalMinutes: 60,
      configJson: {
        queryTemplates: ['"{keyword}" release', '"{keyword}" changelog'],
        includeDomains: ['openai.com'],
        maxResults: 5,
        topic: 'news',
        searchDepth: 'basic',
        windowHours: 2,
      },
      cursorJson: {},
      errorCount: 0,
      lastErrorMessage: '',
      enabled: true,
      createdAt: '2026-05-04T00:00:00.000Z',
      updatedAt: '2026-05-04T00:00:00.000Z',
    },
    keyword: { id: 'keyword_1', value: 'OpenAI', matchMode: 'semantic', enabled: true, createdAt: '', updatedAt: '' },
    now: new Date('2026-05-04T00:00:00.000Z'),
    recentHours: 2,
  });

  expect(search).toHaveBeenCalledTimes(2);
  expect(search).toHaveBeenNthCalledWith(1, '"OpenAI" release', expect.objectContaining({
    topic: 'news',
    searchDepth: 'basic',
    maxResults: 5,
    includeDomains: ['openai.com'],
  }));
  expect(result.items[0]).toMatchObject({
    sourceId: 'source_tavily',
    sourceType: 'search',
    platform: 'tavily',
    authorityLevel: 'trusted',
  });
  expect(result.nextCursor).toEqual({ lastQueryAt: '2026-05-04T00:00:00.000Z' });
});
```

- [ ] **Step 2: Run Tavily tests to verify they fail**

```bash
npm test -- --run tests/server/collector/tavilyCollector.test.ts
```

Expected: FAIL because `createTavilyCollector.collect` still expects the old keyword-only input.

- [ ] **Step 3: Implement source-aware Tavily collector while keeping legacy compatibility**

Update `tavilyCollector.ts` so `collect` accepts `SourceCollectInput`. Keep support for old tests by detecting `input.keyword` without `input.source` until scan service tests are migrated.

Core helpers:

```ts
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
```

Each Tavily result maps:

```ts
{
  sourceId: source.id,
  sourceType: source.type,
  platform: 'tavily',
  authorityLevel: source.authorityLevel,
  url: String(result.url),
  title: String(result.title),
  content: String(result.rawContent ?? result.content ?? ''),
  publishedAt: result.publishedDate,
  collectedAt,
  score: Number.isFinite(score) ? score : 0,
  rawJson: { ...result, keywordId: keyword.id, keywordValue: keyword.value },
}
```

Deduplicate within the collector by canonical URL + title so query matrix does not save the same Tavily result seven times.

- [ ] **Step 4: Run Tavily tests**

```bash
npm test -- --run tests/server/collector/tavilyCollector.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit Tavily upgrade**

```bash
git add src/server/collector/tavilyCollector.ts tests/server/collector/tavilyCollector.test.ts
git commit -m "升级 Tavily 多查询采集器" -m "本次提交将 Tavily 采集器接入 SourceCollector 输入，支持 query templates、include domains、来源元数据和查询内去重，同时保留现有测试兼容性。"
```

### Task 5: Add RSS Collector

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `src/server/collector/rssCollector.ts`
- Test: `tests/server/collector/rssCollector.test.ts`

- [ ] **Step 1: Install RSS XML parser**

Run:

```bash
npm install fast-xml-parser
```

Expected: `package.json` and `package-lock.json` include `fast-xml-parser`.

- [ ] **Step 2: Write failing RSS collector tests**

Create `tests/server/collector/rssCollector.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createRssCollector } from '../../../src/server/collector/rssCollector';

describe('rss collector', () => {
  it('maps RSS items into official raw candidates and advances seen cursor', async () => {
    const fetchFeed = vi.fn().mockResolvedValue(`<?xml version="1.0"?>
      <rss version="2.0">
        <channel>
          <item>
            <guid>openai-1</guid>
            <title>OpenAI ships a model update</title>
            <link>https://openai.com/news/model-update</link>
            <description>Official update details</description>
            <pubDate>Mon, 04 May 2026 00:00:00 GMT</pubDate>
          </item>
        </channel>
      </rss>`);

    const collector = createRssCollector({ fetchText: fetchFeed });
    const result = await collector.collect({
      source: {
        id: 'source_rss',
        name: 'OpenAI Blog',
        type: 'official',
        platform: 'rss',
        url: 'https://openai.com/blog/rss.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 15,
        configJson: { feedUrl: 'https://openai.com/blog/rss.xml' },
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      keyword: { id: 'keyword_1', value: 'OpenAI', matchMode: 'semantic', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(fetchFeed).toHaveBeenCalledWith('https://openai.com/blog/rss.xml');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      sourceId: 'source_rss',
      sourceType: 'official',
      platform: 'rss',
      authorityLevel: 'official',
      externalId: 'openai-1',
      title: 'OpenAI ships a model update',
      url: 'https://openai.com/news/model-update',
    });
    expect(result.nextCursor).toEqual({ seen: ['openai-1'] });
  });

  it('maps Atom entries and skips items already present in cursor', async () => {
    const fetchFeed = vi.fn().mockResolvedValue(`<?xml version="1.0"?>
      <feed>
        <entry>
          <id>tag:example.com,2026:model</id>
          <title>Claude model release</title>
          <link href="https://example.com/claude-release" />
          <summary>Release summary</summary>
          <updated>2026-05-04T00:00:00.000Z</updated>
        </entry>
      </feed>`);

    const collector = createRssCollector({ fetchText: fetchFeed });
    const result = await collector.collect({
      source: {
        id: 'source_atom',
        name: 'Anthropic News',
        type: 'official',
        platform: 'rss',
        url: 'https://example.com/feed.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 15,
        configJson: {},
        cursorJson: { seen: ['tag:example.com,2026:model'] },
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(result.items).toEqual([]);
    expect(result.nextCursor).toEqual({ seen: ['tag:example.com,2026:model'] });
  });
});
```

- [ ] **Step 3: Run RSS tests to verify they fail**

```bash
npm test -- --run tests/server/collector/rssCollector.test.ts
```

Expected: FAIL because `rssCollector.ts` does not exist.

- [ ] **Step 4: Implement RSS collector**

Create `src/server/collector/rssCollector.ts` using `XMLParser` from `fast-xml-parser`.

Required behavior:

- Fetch feed URL from `source.configJson.feedUrl` or `source.url`.
- Parse RSS `rss.channel.item` and Atom `feed.entry`.
- Normalize one item into `RawCandidate`.
- Use `guid`, `id`, or `link` as `externalId`.
- Keep `cursorJson.seen` capped to the latest 500 IDs.
- Skip seen items.
- When `keyword` is present, require keyword case-insensitive match in title, content, or URL.

Core constructor:

```ts
export function createRssCollector(
  deps: { fetchText?: (url: string) => Promise<string> } = {},
): SourceCollector {
  const fetchText = deps.fetchText ?? defaultFetchText;
  return {
    platform: 'rss',
    async collect(input) {
      // parse feed, map items, return { items, nextCursor }
    },
  };
}
```

- [ ] **Step 5: Run RSS tests**

```bash
npm test -- --run tests/server/collector/rssCollector.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 6: Commit RSS collector**

```bash
git add package.json package-lock.json src/server/collector/rssCollector.ts tests/server/collector/rssCollector.test.ts
git commit -m "新增 RSS 官方源采集器" -m "本次提交新增 RSS/Atom 采集器，支持官方 feed 解析、关键词过滤、水位线去重和来源元数据映射。"
```

### Task 6: Add GitHub Collector

**Files:**
- Modify: `.env.example`
- Modify: `src/server/config/env.ts`
- Create: `src/server/collector/githubCollector.ts`
- Test: `tests/server/collector/githubCollector.test.ts`
- Test: `tests/server/config/env.test.ts`

- [ ] **Step 1: Write failing GitHub collector and config tests**

Create `tests/server/collector/githubCollector.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createGitHubCollector } from '../../../src/server/collector/githubCollector';

describe('github collector', () => {
  it('collects release events from configured repositories', async () => {
    const requestJson = vi.fn().mockResolvedValue([
      {
        id: 'evt_1',
        type: 'ReleaseEvent',
        created_at: '2026-05-04T00:00:00.000Z',
        repo: { name: 'owner/repo' },
        payload: {
          release: {
            html_url: 'https://github.com/owner/repo/releases/tag/v1',
            tag_name: 'v1',
            name: 'v1 release',
            body: 'Adds agent mode',
            published_at: '2026-05-04T00:00:00.000Z',
            reactions: { total_count: 7 },
          },
        },
      },
    ]);
    const collector = createGitHubCollector({ requestJson });

    const result = await collector.collect({
      source: {
        id: 'source_github',
        name: 'GitHub AI Repos',
        type: 'official',
        platform: 'github',
        url: 'https://github.com/owner/repo',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 15,
        configJson: { repos: ['owner/repo'], eventTypes: ['ReleaseEvent'] },
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      keyword: { id: 'keyword_1', value: 'agent', matchMode: 'semantic', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(requestJson).toHaveBeenCalledWith('/repos/owner/repo/events');
    expect(result.items[0]).toMatchObject({
      sourceId: 'source_github',
      platform: 'github',
      sourceType: 'official',
      title: 'owner/repo v1 release',
      externalId: 'evt_1',
      engagementJson: { reactions: 7 },
    });
    expect(result.nextCursor).toEqual({ seen: ['evt_1'] });
  });
});
```

Add to `tests/server/config/env.test.ts`:

```ts
it('reads optional GitHub token without exposing it in status', () => {
  vi.stubEnv('GITHUB_TOKEN', 'ghp_test');

  const config = getServerConfig();

  expect(config.github).toEqual({ token: 'ghp_test' });
  expect(config.status).toEqual(expect.objectContaining({
    githubConfigured: true,
  }));
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npm test -- --run tests/server/collector/githubCollector.test.ts tests/server/config/env.test.ts
```

Expected: FAIL because GitHub collector and config do not exist.

- [ ] **Step 3: Add GitHub config**

Add to `.env.example`:

```env
GITHUB_TOKEN=
```

In `src/server/config/env.ts`, add:

```ts
github: { token?: string };
```

and status:

```ts
githubConfigured: Boolean(githubToken)
```

- [ ] **Step 4: Implement GitHub collector**

Create `src/server/collector/githubCollector.ts`.

Required behavior:

- Constructor accepts `{ token?: string; requestJson?: (path: string) => Promise<unknown> }`.
- Default requester calls `https://api.github.com${path}` with `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2026-03-10`, and `Authorization` only when token is configured.
- Read `repos` from `source.configJson.repos`.
- Fetch `/repos/{owner}/{repo}/events`.
- Keep only configured `eventTypes`, defaulting to `['ReleaseEvent', 'WatchEvent', 'ForkEvent', 'PushEvent']`.
- Map `ReleaseEvent` release payload to title/content/url.
- Map other events to a conservative title and GitHub repo URL.
- Skip seen event IDs from `source.cursorJson.seen`.
- Apply keyword filtering when keyword is present.
- Return `nextCursor.seen` capped at 500.

- [ ] **Step 5: Run GitHub tests**

```bash
npm test -- --run tests/server/collector/githubCollector.test.ts tests/server/config/env.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 6: Commit GitHub collector**

```bash
git add .env.example src/server/config/env.ts src/server/collector/githubCollector.ts tests/server/collector/githubCollector.test.ts tests/server/config/env.test.ts
git commit -m "新增 GitHub 仓库动态采集器" -m "本次提交新增 GitHub collector 和非必填 GITHUB_TOKEN 配置，用于采集 watchlist 仓库的 release 与公开事件，并保留事件水位线。"
```

### Task 7: Add Hacker News Collector

**Files:**
- Create: `src/server/collector/hackerNewsCollector.ts`
- Test: `tests/server/collector/hackerNewsCollector.test.ts`

- [ ] **Step 1: Write failing HN collector tests**

Create `tests/server/collector/hackerNewsCollector.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createHackerNewsCollector } from '../../../src/server/collector/hackerNewsCollector';

describe('hacker news collector', () => {
  it('collects matching stories from configured story lists', async () => {
    const requestJson = vi
      .fn()
      .mockResolvedValueOnce([101, 102])
      .mockResolvedValueOnce({
        id: 101,
        type: 'story',
        title: 'OpenAI releases a coding agent',
        url: 'https://openai.com/news/agent',
        text: 'Discussion',
        time: 1777852800,
        score: 123,
        descendants: 45,
        by: 'alice',
      })
      .mockResolvedValueOnce({
        id: 102,
        type: 'story',
        title: 'Unrelated database post',
        url: 'https://example.com/db',
        time: 1777852800,
      });

    const collector = createHackerNewsCollector({ requestJson });
    const result = await collector.collect({
      source: {
        id: 'source_hn',
        name: 'HN New',
        type: 'community',
        platform: 'hacker_news',
        url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
        authorityLevel: 'community',
        scanIntervalMinutes: 10,
        configJson: { lists: ['newstories'], maxItems: 2 },
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      keyword: { id: 'keyword_1', value: 'OpenAI', matchMode: 'semantic', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(requestJson).toHaveBeenCalledWith('/newstories.json');
    expect(requestJson).toHaveBeenCalledWith('/item/101.json');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      platform: 'hacker_news',
      sourceType: 'community',
      externalId: '101',
      engagementJson: { score: 123, comments: 45, by: 'alice' },
      url: 'https://news.ycombinator.com/item?id=101',
    });
    expect(result.nextCursor).toEqual({ seen: ['101'] });
  });
});
```

- [ ] **Step 2: Run HN tests to verify they fail**

```bash
npm test -- --run tests/server/collector/hackerNewsCollector.test.ts
```

Expected: FAIL because `hackerNewsCollector.ts` does not exist.

- [ ] **Step 3: Implement HN collector**

Create `src/server/collector/hackerNewsCollector.ts`.

Required behavior:

- Default requester calls `https://hacker-news.firebaseio.com/v0${path}`.
- Supported lists: `newstories`, `topstories`, `beststories`.
- `maxItems` default 30, cap at 100.
- Fetch list IDs, then item details with bounded concurrency of 5.
- Only accept `type === 'story'`, non-deleted, non-dead stories.
- Use HN discussion URL as candidate URL: `https://news.ycombinator.com/item?id=${id}`.
- Put the outbound story URL into `rawJson.url`.
- Score uses `score / 100` capped at 1 plus comment signal capped at 0.5.
- Apply keyword filtering when keyword is present.
- Return `nextCursor.seen` capped to latest 500 IDs.

- [ ] **Step 4: Run HN tests**

```bash
npm test -- --run tests/server/collector/hackerNewsCollector.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit HN collector**

```bash
git add src/server/collector/hackerNewsCollector.ts tests/server/collector/hackerNewsCollector.test.ts
git commit -m "新增 Hacker News 社区采集器" -m "本次提交新增 HN collector，用官方 Firebase API 采集 new/top/best 故事，按关键词过滤并保留 points、comments 和作者等社区热度信号。"
```

### Task 8: Implement Source-Aware Scan Orchestration

**Files:**
- Modify: `src/server/scanner/scanService.ts`
- Modify: `tests/server/scanner/scanService.test.ts`
- Modify: `src/server/storage/scanRunsRepository.ts`

- [ ] **Step 1: Write failing scan service tests**

Add these tests to `tests/server/scanner/scanService.test.ts`:

```ts
it('collects due sources through registry and updates source health', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

  const db = createDatabase(':memory:');
  migrateDatabase(db);

  try {
    const sources = createSourcesRepository(db);
    const source = sources.create({
      name: 'HN',
      type: 'community',
      platform: 'hacker_news',
      url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
      authorityLevel: 'community',
      scanIntervalMinutes: 10,
      enabled: true,
    });
    createKeywordsRepository(db).create({
      value: 'OpenAI',
      matchMode: 'semantic',
      enabled: true,
    });

    const collectorRegistry = {
      collect: vi.fn().mockResolvedValue({
        items: [
          {
            sourceId: source.id,
            sourceType: 'community',
            platform: 'hacker_news',
            authorityLevel: 'community',
            url: 'https://news.ycombinator.com/item?id=1',
            title: 'OpenAI releases new model',
            content: 'Discussion',
            collectedAt: '2026-05-04T00:00:00.000Z',
            score: 0.8,
            rawJson: {},
          },
        ],
        nextCursor: { seen: ['1'] },
      }),
    };
    const analyzer = {
      analyze: vi.fn().mockResolvedValue({
        isRelevant: true,
        eventType: 'product_update',
        confidence: 'medium',
        heatScore: 60,
        spoofRisk: 'low',
        shouldNotify: true,
        notificationLevel: 'digest',
        summary: 'OpenAI 讨论升温。',
        evidence: ['HN discussion'],
      }),
    };
    const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

    const service = createScanService({ db, collectorRegistry, analyzer, notifier });
    const result = await service.runOnce();

    expect(result.status).toBe('success');
    expect(result.candidateCount).toBe(1);
    expect(collectorRegistry.collect).toHaveBeenCalledWith(expect.objectContaining({
      source: expect.objectContaining({ id: source.id }),
      keyword: expect.objectContaining({ value: 'OpenAI' }),
      recentHours: 2,
    }));
    expect(sources.list()[0]).toMatchObject({
      cursorJson: { seen: ['1'] },
      lastScannedAt: '2026-05-04T00:00:00.000Z',
      lastSuccessAt: '2026-05-04T00:00:00.000Z',
      errorCount: 0,
    });
  } finally {
    db.close();
  }
});

it('isolates a failing source and continues scanning other sources', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

  const db = createDatabase(':memory:');
  migrateDatabase(db);

  try {
    const sources = createSourcesRepository(db);
    const failing = sources.create({
      name: 'X placeholder',
      type: 'community',
      platform: 'x',
      url: 'x://recent-search',
      authorityLevel: 'community',
      scanIntervalMinutes: 10,
      enabled: true,
    });
    const working = sources.create({
      name: 'Tavily',
      type: 'search',
      platform: 'tavily',
      url: 'tavily://news',
      authorityLevel: 'trusted',
      scanIntervalMinutes: 60,
      enabled: true,
    });

    const collectorRegistry = {
      collect: vi
        .fn()
        .mockRejectedValueOnce(new Error('Collector for platform "x" is not enabled'))
        .mockResolvedValueOnce({ items: [], nextCursor: {} }),
    };
    const analyzer = { analyze: vi.fn() };
    const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

    const service = createScanService({ db, collectorRegistry, analyzer, notifier });
    const result = await service.runOnce();

    expect(result.status).toBe('success');
    expect(result.candidateCount).toBe(0);
    expect(sources.list().find((item) => item.id === failing.id)).toMatchObject({
      errorCount: 1,
      lastErrorMessage: 'Collector for platform "x" is not enabled',
    });
    expect(sources.list().find((item) => item.id === working.id)).toMatchObject({
      errorCount: 0,
      lastErrorMessage: '',
    });
  } finally {
    db.close();
  }
});
```

- [ ] **Step 2: Run scan tests to verify they fail**

```bash
npm test -- --run tests/server/scanner/scanService.test.ts
```

Expected: FAIL because `scanService` still accepts `collector` instead of `collectorRegistry`.

- [ ] **Step 3: Update scan service dependencies**

Change dependencies:

```ts
export interface CollectorRegistryLike {
  collect(input: SourceCollectInput): Promise<SourceCollectResult>;
}

export interface ScanRunOptions {
  sourceId?: string;
}

export interface ScanServiceDependencies {
  db: AppDatabase;
  collectorRegistry: CollectorRegistryLike;
  analyzer: AnalyzerLike;
  notifier: NotifierLike;
}
```

In `runOnce(options: ScanRunOptions = {})`:

- Start scan run.
- Read due sources with `sources.listDue(nowIso(), { forceSourceId: options.sourceId })`.
- Read enabled keywords.
- For source-only collectors, call once without keyword when `platform` is `rss`, `github`, or `hacker_news` and no keywords exist.
- For keyword-aware matching, call each due source with each enabled keyword.
- Mark source success/failure independently.
- Save all candidates.
- Continue existing grouping, analysis, event creation, and notification logic.

If no source exists, fall back to one in-memory Tavily source only during this task so existing tests still pass:

```ts
const fallbackSource: SourceConfig = {
  id: 'source_legacy_tavily',
  name: 'Tavily News',
  type: 'search',
  platform: 'tavily',
  url: 'tavily://news',
  authorityLevel: 'trusted',
  scanIntervalMinutes: 120,
  configJson: {},
  cursorJson: {},
  errorCount: 0,
  lastErrorMessage: '',
  enabled: true,
  createdAt: now,
  updatedAt: now,
};
```

Remove this fallback in Task 9 after default source seeding is wired into startup.

- [ ] **Step 4: Update existing scan tests**

For existing tests that create `collector`, wrap it:

```ts
const collectorRegistry = {
  collect: vi.fn(({ keyword }) => collector.collect({ keyword, recentHours: 2 })),
};
const service = createScanService({ db, collectorRegistry, analyzer, notifier });
```

Keep the old behavioral assertions but update them to expect registry input containing source and keyword.

- [ ] **Step 5: Run scan tests**

```bash
npm test -- --run tests/server/scanner/scanService.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 6: Commit scan orchestration**

```bash
git add src/server/scanner/scanService.ts tests/server/scanner/scanService.test.ts
git commit -m "改造扫描服务支持多来源编排" -m "本次提交将扫描流水线从单 Tavily collector 改为 source-aware registry 编排，支持来源级 cursor、健康状态、失败隔离和指定 source 手动扫描。"
```

### Task 9: Wire Server Startup And Default Sources

**Files:**
- Create: `src/server/storage/defaultSources.ts`
- Modify: `src/server/index.ts`
- Modify: `src/server/app.ts`
- Test: `tests/server/storage/defaultSources.test.ts`

- [ ] **Step 1: Write failing default source tests**

Create `tests/server/storage/defaultSources.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { seedDefaultSources } from '../../../src/server/storage/defaultSources';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createSourcesRepository } from '../../../src/server/storage/sourcesRepository';

describe('default sources', () => {
  it('seeds editable default RSS GitHub HN and Tavily sources when none exist', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    seedDefaultSources(db);

    const sources = createSourcesRepository(db).list();
    expect(sources.map((source) => source.platform)).toEqual([
      'rss',
      'rss',
      'rss',
      'rss',
      'github',
      'hacker_news',
      'tavily',
      'tavily',
    ]);
    expect(sources.find((source) => source.name === 'Tavily 24h Backfill')).toMatchObject({
      scanIntervalMinutes: 1440,
      configJson: expect.objectContaining({ windowHours: 24 }),
    });

    seedDefaultSources(db);
    expect(createSourcesRepository(db).list()).toHaveLength(sources.length);

    db.close();
  });
});
```

- [ ] **Step 2: Run default source test to verify it fails**

```bash
npm test -- --run tests/server/storage/defaultSources.test.ts
```

Expected: FAIL because `defaultSources.ts` does not exist.

- [ ] **Step 3: Implement default source seeding**

Create `src/server/storage/defaultSources.ts`.

Seed only when `sources.list().length === 0`. Use these source names:

- `OpenAI Blog RSS`
- `Anthropic News RSS`
- `Google DeepMind Blog RSS`
- `Hugging Face Blog RSS`
- `GitHub AI Watchlist`
- `Hacker News AI`
- `Tavily AI News`
- `Tavily 24h Backfill`

Use placeholder-safe feed URLs and editable configs. For GitHub, include an empty default repo list plus example repos in `configJson.exampleRepos` so the collector does not hit arbitrary repos until the user chooses.

- [ ] **Step 4: Wire startup**

In `src/server/index.ts`:

- Create `rssCollector`, `githubCollector`, `hackerNewsCollector`, `tavilyCollector`.
- Create registry with the four Phase 1 collectors.
- Call `seedDefaultSources(db)` after migration and before scheduler starts.
- Pass `collectorRegistry` to `createScanService`.
- Remove the scan-service fallback from Task 8 after this wiring is in place.

In `src/server/app.ts`, call `seedDefaultSources(db)` when app creates its own database, but not when a test injects `deps.db`.

- [ ] **Step 5: Run startup-adjacent tests**

```bash
npm test -- --run tests/server/storage/defaultSources.test.ts tests/server/health.test.ts tests/server/routes/configRoutes.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 6: Commit startup wiring**

```bash
git add src/server/storage/defaultSources.ts src/server/index.ts src/server/app.ts tests/server/storage/defaultSources.test.ts
git commit -m "接入默认多源采集配置" -m "本次提交在服务启动时创建 RSS、GitHub、HN 和 Tavily 的默认可编辑来源，并将四个 Phase 1 collector 注册到扫描流水线。"
```

### Task 10: Add Source Health And Platform Labels To UI

**Files:**
- Modify: `src/client/api.ts`
- Modify: `src/client/App.tsx`
- Modify: `src/client/components/StatusPanel.tsx`
- Modify: `src/client/components/ArticlesPanel.tsx`
- Modify: `src/client/components/EventFeed.tsx`
- Modify: `src/client/components/SettingsPanel.tsx`
- Modify: `src/client/styles.css`
- Test: `tests/client/api.test.ts`
- Test: `tests/client/SettingsPanel.test.tsx`
- Test: `tests/client/EventFeed.test.tsx`

- [ ] **Step 1: Write failing client tests**

In `tests/client/api.test.ts`, add a source response containing:

```ts
platform: 'hacker_news',
scanIntervalMinutes: 10,
configJson: { lists: ['newstories'] },
cursorJson: { seen: ['1'] },
lastScannedAt: '2026-05-04T00:00:00.000Z',
lastSuccessAt: '2026-05-04T00:00:00.000Z',
errorCount: 0,
lastErrorMessage: '',
```

Assert `fetchSources()` returns it and rejects malformed platform values.

In `tests/client/SettingsPanel.test.tsx`, add an assertion that sources show platform and health:

```ts
expect(screen.getByText('HN')).toBeInTheDocument();
expect(screen.getByText('hacker_news')).toBeInTheDocument();
expect(screen.getByText('10 分钟')).toBeInTheDocument();
expect(screen.getByText('最近成功 2026-05-04T00:00:00.000Z')).toBeInTheDocument();
```

In `tests/client/EventFeed.test.tsx`, ensure evidence platform labels render when evidence raw item metadata is available through event evidence reason text:

```ts
expect(screen.getByText(/HN discussion/)).toBeInTheDocument();
```

- [ ] **Step 2: Run client tests to verify they fail**

```bash
npm test -- --run tests/client/api.test.ts tests/client/SettingsPanel.test.tsx tests/client/EventFeed.test.tsx
```

Expected: FAIL because UI does not expose source health fields.

- [ ] **Step 3: Update UI display**

Keep the current layout and add compact metadata, not a new dashboard.

In `SettingsPanel.tsx`, for each source render:

```tsx
<span className="source-platform">{source.platform}</span>
<span>{source.scanIntervalMinutes} 分钟</span>
<span>
  {source.lastSuccessAt ? `最近成功 ${source.lastSuccessAt}` : '尚未成功扫描'}
</span>
{source.errorCount > 0 ? <span className="source-error">{source.lastErrorMessage}</span> : null}
```

In `ArticlesPanel.tsx`, show platform before score:

```tsx
{article.platform ? <span>{article.platform}</span> : null}
```

In `StatusPanel.tsx`, include counts:

- enabled sources
- sources with `errorCount > 0`
- last source success time

Add CSS classes with existing design language:

```css
.source-platform {
  border: 1px solid rgba(103, 232, 249, 0.35);
  color: var(--radar-cyan);
  padding: 2px 6px;
  border-radius: 6px;
}

.source-error {
  color: var(--warning-amber);
}
```

- [ ] **Step 4: Run client tests**

```bash
npm test -- --run tests/client/api.test.ts tests/client/SettingsPanel.test.tsx tests/client/EventFeed.test.tsx
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit UI updates**

```bash
git add src/client tests/client
git commit -m "展示来源平台和健康状态" -m "本次提交在前端展示 source platform、扫描频率、最近成功时间、错误状态和文章平台标签，让多源采集是否正常运行可见。"
```

### Task 11: Final Documentation And Verification

**Files:**
- Modify: `README.md`
- Modify: `.env.example`
- Test: full repository test commands

- [ ] **Step 1: Update README**

Add a “多源采集” section explaining:

```markdown
系统第一期支持 RSS、GitHub、Hacker News 和 Tavily 四类来源。RSS/GitHub/HN 用于官方和社区的较高频扫描，Tavily 用于广域搜索和 24 小时补漏。X/Twitter 已保留 platform/config 扩展点，但当前版本不会调用 X API。
```

Document env vars:

```env
TAVILY_API_KEY=
GITHUB_TOKEN=
OPENROUTER_API_KEY=
OPENROUTER_MODELS=
X_BEARER_TOKEN=
```

Clarify `X_BEARER_TOKEN` is reserved for Phase 2 and unused in Phase 1.

- [ ] **Step 2: Run focused tests**

```bash
npm test -- --run tests/server/storage/configRepositories.test.ts tests/server/storage/defaultSources.test.ts tests/server/collector tests/server/scanner/scanService.test.ts tests/server/routes tests/client
```

Expected: PASS.

- [ ] **Step 3: Run full verification**

```bash
npm run test:run
npm run typecheck
npm run build
git diff --check
```

Expected: all commands PASS.

- [ ] **Step 4: Commit docs and final polish**

```bash
git add README.md .env.example
git commit -m "补充多源采集使用说明" -m "本次提交更新 README 和环境变量示例，说明 RSS、GitHub、Hacker News、Tavily 的采集角色、默认频率和 X/Twitter 第二期扩展边界。"
```

- [ ] **Step 5: Prepare final summary**

Run:

```bash
git status --short
git log --oneline -5
```

Expected: working tree clean except intentional local runtime files, and recent commits correspond to the tasks above.

Final response must include:

- implemented collectors
- new source health behavior
- verification commands run
- X/Twitter extension status
