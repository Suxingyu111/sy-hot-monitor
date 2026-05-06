# 信息价值展示与同步补采 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在扫描阶段同步补采原文正文和元数据，并把文章/帖子卡片与热点事件证据卡片升级为默认紧凑、可展开研判的信息价值展示。

**Architecture:** 新增 `raw_item_enrichments` 存储补采正文与元数据，新增 `item_user_actions` 存储单用户快速动作。扫描服务在 collector 输出候选后执行受控同步补采，再保存候选、补采结果和事件；API 返回紧凑字段与展开预览；前端以折叠状态展示文章/帖子和热点证据链。

**Tech Stack:** TypeScript、Express、better-sqlite3、Cheerio、React 19、Vitest、Testing Library、Lucide React。

---

## Scope Check

本规格包含数据补采、存储、API、前端交互和测试五块内容。它们共享同一条数据链路，不能拆成互相独立的功能包；本计划按可测试阶段切分，每个阶段都能在不依赖后续 UI 的情况下验证。

## File Map

- Modify `src/shared/types.ts`: 新增补采状态、补采摘要、快速动作状态，并扩展 `SearchArticle` 和 `EventEvidence`。
- Modify `src/server/storage/schema.sql`: 新增 `raw_item_enrichments` 和 `item_user_actions` 表。
- Modify `src/server/storage/database.ts`: 旧库迁移时补建新表和索引。
- Create `src/server/storage/rawItemEnrichmentsRepository.ts`: 负责补采结果写入、查询和预览裁剪。
- Create `src/server/storage/userActionsRepository.ts`: 负责已读、收藏、忽略状态写入和批量查询。
- Create `src/server/enrichment/contentEnricher.ts`: 负责 URL 安全校验、HTML 拉取、正文和元数据提取、超时与失败状态。
- Modify `src/server/notifications/articleContentFetcher.ts`: 复用正文提取能力，保持邮件全文抓取接口兼容。
- Modify `src/server/scanner/scanService.ts`: 在保存 `raw_items` 前同步补采，并保存补采结果。
- Modify `src/server/index.ts`: 注入真实 content enricher。
- Modify `src/server/storage/rawItemsRepository.ts`: 文章列表返回补采摘要和动作状态。
- Modify `src/server/storage/eventsRepository.ts`: 事件证据返回原始候选、补采摘要、互动摘要和动作状态。
- Modify `src/server/routes/articlesRoutes.ts`: 支持隐藏忽略项和传递动作状态。
- Modify `src/server/routes/eventsRoutes.ts`: 支持隐藏忽略事件和证据补采字段。
- Create `src/server/routes/itemActionsRoutes.ts`: 提供已读、收藏、忽略动作接口。
- Modify `src/server/routes/index.ts`: 挂载动作路由。
- Modify `src/client/api.ts`: 校验新增 DTO 字段，新增 `setItemAction`。
- Create `src/client/signalFormat.ts`: 格式化时间、新鲜度、互动摘要、缺失原因和复制摘要。
- Modify `src/client/components/ArticlesPanel.tsx`: 紧凑文章卡片、展开层和快速动作。
- Modify `src/client/components/EventFeed.tsx`: 证据链强度指标、证据展开层和全部理由开关。
- Modify `src/client/App.tsx`: 接入动作回调并更新本地状态。
- Modify `src/client/styles.css`: 增加紧凑指标、展开区、证据矩阵和图标按钮样式。
- Add/modify tests under `tests/server/**` and `tests/client/**` listed in each task.

---

### Task 1: Shared Types And Database Schema

**Files:**
- Modify: `src/shared/types.ts`
- Modify: `src/server/storage/schema.sql`
- Modify: `src/server/storage/database.ts`
- Test: `tests/server/storage/database.test.ts`

- [ ] **Step 1: Write failing database migration and type tests**

Add this test to `tests/server/storage/database.test.ts`:

```ts
it('migrates enrichment and item action tables for existing databases', () => {
  const db = createDatabase(':memory:');
  try {
    migrateDatabase(db);

    const enrichmentColumns = db
      .prepare('PRAGMA table_info(raw_item_enrichments)')
      .all() as Array<{ name: string }>;
    const actionColumns = db
      .prepare('PRAGMA table_info(item_user_actions)')
      .all() as Array<{ name: string }>;

    expect(enrichmentColumns.map((column) => column.name)).toEqual([
      'id',
      'raw_item_id',
      'canonical_url',
      'resolved_url',
      'extracted_title',
      'excerpt',
      'full_text',
      'author',
      'site_name',
      'language',
      'image_url',
      'published_at',
      'published_at_source',
      'metadata_json',
      'status',
      'error_message',
      'fetched_at',
      'content_fingerprint',
      'created_at',
      'updated_at',
    ]);
    expect(actionColumns.map((column) => column.name)).toEqual([
      'id',
      'target_type',
      'target_id',
      'action',
      'created_at',
      'updated_at',
    ]);
  } finally {
    db.close();
  }
});
```

- [ ] **Step 2: Run the migration test and verify it fails**

Run:

```bash
npm run test:run -- tests/server/storage/database.test.ts -t "migrates enrichment and item action tables"
```

Expected: FAIL because `raw_item_enrichments` and `item_user_actions` do not exist.

- [ ] **Step 3: Extend shared types**

In `src/shared/types.ts`, add these types near the existing freshness types:

```ts
export type EnrichmentStatus =
  | 'success'
  | 'not_provided'
  | 'fetch_timeout'
  | 'fetch_failed'
  | 'metadata_missing'
  | 'extract_failed'
  | 'blocked'
  | 'skipped';

export type UserActionTargetType = 'raw_item' | 'event';
export type UserActionKind = 'read' | 'saved' | 'ignored';

export interface UserActionState {
  read: boolean;
  saved: boolean;
  ignored: boolean;
}

export interface ContentEnrichmentSummary {
  canonicalUrl?: string;
  resolvedUrl?: string;
  extractedTitle?: string;
  excerpt?: string;
  fullTextPreview?: string;
  author?: string;
  siteName?: string;
  language?: string;
  imageUrl?: string;
  publishedAt?: string;
  publishedAtSource?: string;
  metadataJson?: Record<string, unknown>;
  status: EnrichmentStatus;
  errorMessage?: string;
  fetchedAt?: string;
  contentFingerprint?: string;
  missingReasons: string[];
}

export interface EngagementSummary {
  metrics: Record<string, number | string | boolean>;
  label?: string;
}
```

Extend `EventEvidence`:

```ts
  sourceType?: 'official' | 'community' | 'search';
  authorityLevel?: SourceAuthorityLevel;
  engagementJson?: Record<string, unknown>;
  engagementSummary?: EngagementSummary;
  publishedAt?: string;
  collectedAt?: string;
  publishedAtPrecision?: PublishedAtPrecision;
  freshnessStatus?: FreshnessStatus;
  enrichment?: ContentEnrichmentSummary;
  actionState?: UserActionState;
```

Extend `SearchArticle`:

```ts
  engagementSummary?: EngagementSummary;
  enrichment?: ContentEnrichmentSummary;
  actionState?: UserActionState;
```

- [ ] **Step 4: Add tables to schema**

Append to `src/server/storage/schema.sql` after `raw_items`:

```sql
CREATE TABLE IF NOT EXISTS raw_item_enrichments (
  id TEXT PRIMARY KEY,
  raw_item_id TEXT NOT NULL UNIQUE,
  canonical_url TEXT,
  resolved_url TEXT,
  extracted_title TEXT,
  excerpt TEXT,
  full_text TEXT,
  author TEXT,
  site_name TEXT,
  language TEXT,
  image_url TEXT,
  published_at TEXT,
  published_at_source TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL,
  error_message TEXT NOT NULL DEFAULT '',
  fetched_at TEXT,
  content_fingerprint TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (raw_item_id) REFERENCES raw_items(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS raw_item_enrichments_canonical_url_idx
ON raw_item_enrichments(canonical_url);

CREATE TABLE IF NOT EXISTS item_user_actions (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(target_type, target_id, action)
);

CREATE INDEX IF NOT EXISTS item_user_actions_target_idx
ON item_user_actions(target_type, target_id);
```

- [ ] **Step 5: Ensure migrations create the new tables**

In `src/server/storage/database.ts`, add this function:

```ts
function migrateEnrichmentAndActions(db: AppDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS raw_item_enrichments (
      id TEXT PRIMARY KEY,
      raw_item_id TEXT NOT NULL UNIQUE,
      canonical_url TEXT,
      resolved_url TEXT,
      extracted_title TEXT,
      excerpt TEXT,
      full_text TEXT,
      author TEXT,
      site_name TEXT,
      language TEXT,
      image_url TEXT,
      published_at TEXT,
      published_at_source TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL,
      error_message TEXT NOT NULL DEFAULT '',
      fetched_at TEXT,
      content_fingerprint TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (raw_item_id) REFERENCES raw_items(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS raw_item_enrichments_canonical_url_idx
    ON raw_item_enrichments(canonical_url);

    CREATE TABLE IF NOT EXISTS item_user_actions (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      action TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(target_type, target_id, action)
    );

    CREATE INDEX IF NOT EXISTS item_user_actions_target_idx
    ON item_user_actions(target_type, target_id);
  `);
}
```

Call it from `migrateDatabase` after `migrateScanRunProgress(db);`:

```ts
  migrateEnrichmentAndActions(db);
```

- [ ] **Step 6: Run the migration test and verify it passes**

Run:

```bash
npm run test:run -- tests/server/storage/database.test.ts -t "migrates enrichment and item action tables"
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/shared/types.ts src/server/storage/schema.sql src/server/storage/database.ts tests/server/storage/database.test.ts
git commit -m "新增补采和快速动作基础数据模型" -m "新增 raw_item_enrichments 与 item_user_actions 表，补齐共享类型，为后续同步补采、卡片展开层和单用户处置动作提供基础。"
```

---

### Task 2: Enrichment And Action Repositories

**Files:**
- Create: `src/server/storage/rawItemEnrichmentsRepository.ts`
- Create: `src/server/storage/userActionsRepository.ts`
- Test: `tests/server/storage/rawItemEnrichmentsRepository.test.ts`
- Test: `tests/server/storage/userActionsRepository.test.ts`

- [ ] **Step 1: Write failing enrichment repository tests**

Create `tests/server/storage/rawItemEnrichmentsRepository.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';
import { createRawItemEnrichmentsRepository } from '../../../src/server/storage/rawItemEnrichmentsRepository';
import type { RawCandidate } from '../../../src/shared/types';

function candidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    sourceType: 'search',
    platform: 'search_rss',
    url: 'https://example.com/news',
    title: 'OpenAI model story',
    content: 'Collector summary',
    publishedAt: '2026-05-06T10:00:00.000Z',
    collectedAt: '2026-05-06T10:05:00.000Z',
    score: 0.7,
    rawJson: {},
    ...overrides,
  };
}

describe('raw item enrichments repository', () => {
  it('upserts enrichment records and returns preview summaries', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItem = createRawItemsRepository(db).saveMany([candidate()])[0];
      const enrichments = createRawItemEnrichmentsRepository(db);

      enrichments.upsert({
        rawItemId: rawItem.id as string,
        canonicalUrl: 'https://example.com/news',
        resolvedUrl: 'https://example.com/news',
        extractedTitle: 'Extracted OpenAI model story',
        excerpt: 'Short extracted excerpt',
        fullText: 'Full extracted article text. '.repeat(80),
        author: 'OpenAI',
        siteName: 'Example News',
        language: 'en',
        imageUrl: 'https://example.com/image.jpg',
        publishedAt: '2026-05-06T09:59:00.000Z',
        publishedAtSource: 'json-ld.datePublished',
        metadataJson: { provider: 'json-ld' },
        status: 'success',
        errorMessage: '',
        fetchedAt: '2026-05-06T10:05:10.000Z',
        contentFingerprint: 'abc123',
      });

      const summary = enrichments.findSummaryByRawItemIds([rawItem.id as string]).get(rawItem.id as string);

      expect(summary).toMatchObject({
        canonicalUrl: 'https://example.com/news',
        extractedTitle: 'Extracted OpenAI model story',
        author: 'OpenAI',
        siteName: 'Example News',
        publishedAt: '2026-05-06T09:59:00.000Z',
        publishedAtSource: 'json-ld.datePublished',
        status: 'success',
        missingReasons: [],
      });
      expect(summary?.fullTextPreview?.length).toBeLessThanOrEqual(603);
    } finally {
      db.close();
    }
  });
});
```

- [ ] **Step 2: Write failing user action repository tests**

Create `tests/server/storage/userActionsRepository.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createUserActionsRepository } from '../../../src/server/storage/userActionsRepository';

describe('user actions repository', () => {
  it('sets and clears read saved ignored states for a target', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const actions = createUserActionsRepository(db);

      actions.setAction({
        targetType: 'raw_item',
        targetId: 'raw_1',
        action: 'read',
        enabled: true,
      });
      actions.setAction({
        targetType: 'raw_item',
        targetId: 'raw_1',
        action: 'saved',
        enabled: true,
      });
      actions.setAction({
        targetType: 'raw_item',
        targetId: 'raw_1',
        action: 'read',
        enabled: false,
      });

      expect(actions.statesForTargets('raw_item', ['raw_1', 'raw_2'])).toEqual(new Map([
        ['raw_1', { read: false, saved: true, ignored: false }],
        ['raw_2', { read: false, saved: false, ignored: false }],
      ]));
    } finally {
      db.close();
    }
  });
});
```

- [ ] **Step 3: Run the new repository tests and verify they fail**

Run:

```bash
npm run test:run -- tests/server/storage/rawItemEnrichmentsRepository.test.ts tests/server/storage/userActionsRepository.test.ts
```

Expected: FAIL because both repository modules are missing.

- [ ] **Step 4: Implement raw item enrichments repository**

Create `src/server/storage/rawItemEnrichmentsRepository.ts`:

```ts
import type {
  ContentEnrichmentSummary,
  EnrichmentStatus,
} from '../../shared/types.js';
import { createId, nowIso, type AppDatabase } from './database.js';

export interface UpsertRawItemEnrichmentInput {
  rawItemId: string;
  canonicalUrl?: string;
  resolvedUrl?: string;
  extractedTitle?: string;
  excerpt?: string;
  fullText?: string;
  author?: string;
  siteName?: string;
  language?: string;
  imageUrl?: string;
  publishedAt?: string;
  publishedAtSource?: string;
  metadataJson?: Record<string, unknown>;
  status: EnrichmentStatus;
  errorMessage?: string;
  fetchedAt?: string;
  contentFingerprint?: string;
}

interface EnrichmentRow {
  raw_item_id: string;
  canonical_url: string | null;
  resolved_url: string | null;
  extracted_title: string | null;
  excerpt: string | null;
  full_text: string | null;
  author: string | null;
  site_name: string | null;
  language: string | null;
  image_url: string | null;
  published_at: string | null;
  published_at_source: string | null;
  metadata_json: string;
  status: EnrichmentStatus;
  error_message: string;
  fetched_at: string | null;
  content_fingerprint: string | null;
}

const previewCharacters = 600;

function parseJsonObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function preview(value: string | null): string | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  return text.length <= previewCharacters ? text : `${text.slice(0, previewCharacters)}...`;
}

function missingReasons(row: EnrichmentRow): string[] {
  const reasons: string[] = [];
  if (row.status !== 'success') reasons.push(row.status);
  if (!row.published_at) reasons.push('metadata_missing');
  if (!row.full_text?.trim()) reasons.push('extract_failed');
  return Array.from(new Set(reasons));
}

function toSummary(row: EnrichmentRow): ContentEnrichmentSummary {
  return {
    canonicalUrl: row.canonical_url ?? undefined,
    resolvedUrl: row.resolved_url ?? undefined,
    extractedTitle: row.extracted_title ?? undefined,
    excerpt: row.excerpt ?? undefined,
    fullTextPreview: preview(row.full_text),
    author: row.author ?? undefined,
    siteName: row.site_name ?? undefined,
    language: row.language ?? undefined,
    imageUrl: row.image_url ?? undefined,
    publishedAt: row.published_at ?? undefined,
    publishedAtSource: row.published_at_source ?? undefined,
    metadataJson: parseJsonObject(row.metadata_json),
    status: row.status,
    errorMessage: row.error_message || undefined,
    fetchedAt: row.fetched_at ?? undefined,
    contentFingerprint: row.content_fingerprint ?? undefined,
    missingReasons: missingReasons(row),
  };
}

export function createRawItemEnrichmentsRepository(db: AppDatabase) {
  const upsertStatement = db.prepare(
    `INSERT INTO raw_item_enrichments (
      id,
      raw_item_id,
      canonical_url,
      resolved_url,
      extracted_title,
      excerpt,
      full_text,
      author,
      site_name,
      language,
      image_url,
      published_at,
      published_at_source,
      metadata_json,
      status,
      error_message,
      fetched_at,
      content_fingerprint,
      created_at,
      updated_at
    ) VALUES (
      @id,
      @rawItemId,
      @canonicalUrl,
      @resolvedUrl,
      @extractedTitle,
      @excerpt,
      @fullText,
      @author,
      @siteName,
      @language,
      @imageUrl,
      @publishedAt,
      @publishedAtSource,
      @metadataJson,
      @status,
      @errorMessage,
      @fetchedAt,
      @contentFingerprint,
      @timestamp,
      @timestamp
    )
    ON CONFLICT(raw_item_id) DO UPDATE SET
      canonical_url = excluded.canonical_url,
      resolved_url = excluded.resolved_url,
      extracted_title = excluded.extracted_title,
      excerpt = excluded.excerpt,
      full_text = excluded.full_text,
      author = excluded.author,
      site_name = excluded.site_name,
      language = excluded.language,
      image_url = excluded.image_url,
      published_at = excluded.published_at,
      published_at_source = excluded.published_at_source,
      metadata_json = excluded.metadata_json,
      status = excluded.status,
      error_message = excluded.error_message,
      fetched_at = excluded.fetched_at,
      content_fingerprint = excluded.content_fingerprint,
      updated_at = excluded.updated_at`,
  );

  return {
    upsert(input: UpsertRawItemEnrichmentInput): void {
      const timestamp = nowIso();
      upsertStatement.run({
        id: createId('enrichment'),
        rawItemId: input.rawItemId,
        canonicalUrl: input.canonicalUrl ?? null,
        resolvedUrl: input.resolvedUrl ?? null,
        extractedTitle: input.extractedTitle ?? null,
        excerpt: input.excerpt ?? null,
        fullText: input.fullText ?? null,
        author: input.author ?? null,
        siteName: input.siteName ?? null,
        language: input.language ?? null,
        imageUrl: input.imageUrl ?? null,
        publishedAt: input.publishedAt ?? null,
        publishedAtSource: input.publishedAtSource ?? null,
        metadataJson: JSON.stringify(input.metadataJson ?? {}),
        status: input.status,
        errorMessage: input.errorMessage ?? '',
        fetchedAt: input.fetchedAt ?? null,
        contentFingerprint: input.contentFingerprint ?? null,
        timestamp,
      });
    },

    findSummaryByRawItemIds(ids: string[]): Map<string, ContentEnrichmentSummary> {
      const summaries = new Map<string, ContentEnrichmentSummary>();
      if (ids.length === 0) return summaries;

      const placeholders = ids.map((_, index) => `@id${index}`).join(', ');
      const params = Object.fromEntries(ids.map((id, index) => [`id${index}`, id]));
      const rows = db.prepare(
        `SELECT
          raw_item_id,
          canonical_url,
          resolved_url,
          extracted_title,
          excerpt,
          full_text,
          author,
          site_name,
          language,
          image_url,
          published_at,
          published_at_source,
          metadata_json,
          status,
          error_message,
          fetched_at,
          content_fingerprint
        FROM raw_item_enrichments
        WHERE raw_item_id IN (${placeholders})`,
      ).all(params) as EnrichmentRow[];

      for (const row of rows) {
        summaries.set(row.raw_item_id, toSummary(row));
      }

      return summaries;
    },
  };
}
```

- [ ] **Step 5: Implement user actions repository**

Create `src/server/storage/userActionsRepository.ts`:

```ts
import type {
  UserActionKind,
  UserActionState,
  UserActionTargetType,
} from '../../shared/types.js';
import { createId, nowIso, type AppDatabase } from './database.js';

interface UserActionRow {
  target_id: string;
  action: UserActionKind;
}

const emptyState = (): UserActionState => ({
  read: false,
  saved: false,
  ignored: false,
});

function applyAction(state: UserActionState, action: UserActionKind): void {
  if (action === 'read') state.read = true;
  if (action === 'saved') state.saved = true;
  if (action === 'ignored') state.ignored = true;
}

export function createUserActionsRepository(db: AppDatabase) {
  const insertAction = db.prepare(
    `INSERT INTO item_user_actions (
      id,
      target_type,
      target_id,
      action,
      created_at,
      updated_at
    ) VALUES (
      @id,
      @targetType,
      @targetId,
      @action,
      @timestamp,
      @timestamp
    )
    ON CONFLICT(target_type, target_id, action) DO UPDATE SET
      updated_at = excluded.updated_at`,
  );
  const deleteAction = db.prepare(
    `DELETE FROM item_user_actions
    WHERE target_type = @targetType
      AND target_id = @targetId
      AND action = @action`,
  );

  return {
    setAction(input: {
      targetType: UserActionTargetType;
      targetId: string;
      action: UserActionKind;
      enabled: boolean;
    }): UserActionState {
      if (input.enabled) {
        insertAction.run({
          id: createId('action'),
          targetType: input.targetType,
          targetId: input.targetId,
          action: input.action,
          timestamp: nowIso(),
        });
      } else {
        deleteAction.run(input);
      }

      return this.statesForTargets(input.targetType, [input.targetId]).get(input.targetId) ?? emptyState();
    },

    statesForTargets(
      targetType: UserActionTargetType,
      targetIds: string[],
    ): Map<string, UserActionState> {
      const states = new Map<string, UserActionState>(
        targetIds.map((id) => [id, emptyState()]),
      );
      if (targetIds.length === 0) return states;

      const placeholders = targetIds.map((_, index) => `@id${index}`).join(', ');
      const params = {
        targetType,
        ...Object.fromEntries(targetIds.map((id, index) => [`id${index}`, id])),
      };
      const rows = db.prepare(
        `SELECT target_id, action
        FROM item_user_actions
        WHERE target_type = @targetType
          AND target_id IN (${placeholders})`,
      ).all(params) as UserActionRow[];

      for (const row of rows) {
        const state = states.get(row.target_id) ?? emptyState();
        applyAction(state, row.action);
        states.set(row.target_id, state);
      }

      return states;
    },
  };
}
```

- [ ] **Step 6: Run repository tests and verify they pass**

Run:

```bash
npm run test:run -- tests/server/storage/rawItemEnrichmentsRepository.test.ts tests/server/storage/userActionsRepository.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/server/storage/rawItemEnrichmentsRepository.ts src/server/storage/userActionsRepository.ts tests/server/storage/rawItemEnrichmentsRepository.test.ts tests/server/storage/userActionsRepository.test.ts
git commit -m "新增补采结果和用户动作仓储" -m "新增 raw_item_enrichments 与 item_user_actions 的仓储封装，支持补采摘要预览、缺失原因生成，以及已读、收藏、忽略状态的批量查询。"
```

---

### Task 3: Content Enricher

**Files:**
- Create: `src/server/enrichment/contentEnricher.ts`
- Modify: `src/server/notifications/articleContentFetcher.ts`
- Test: `tests/server/enrichment/contentEnricher.test.ts`
- Test: `tests/server/notifications/articleContentFetcher.test.ts`

- [ ] **Step 1: Write failing content enricher tests**

Create `tests/server/enrichment/contentEnricher.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import {
  createHttpContentEnricher,
  extractArticleEnrichment,
} from '../../../src/server/enrichment/contentEnricher';

describe('content enricher', () => {
  it('extracts JSON-LD, Open Graph, canonical metadata and readable text', () => {
    const html = `<!doctype html>
      <html>
        <head>
          <link rel="canonical" href="https://publisher.example.com/story">
          <meta property="og:title" content="OG model story">
          <meta property="og:description" content="OG summary">
          <meta property="og:site_name" content="Publisher">
          <meta property="og:image" content="https://publisher.example.com/image.jpg">
          <meta property="article:published_time" content="2026-05-06T09:00:00Z">
          <meta name="author" content="Jane Reporter">
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "NewsArticle",
              "headline": "JSON-LD model story",
              "datePublished": "2026-05-06T08:59:00Z",
              "author": { "name": "OpenAI" },
              "publisher": { "name": "OpenAI News" },
              "inLanguage": "en"
            }
          </script>
        </head>
        <body>
          <article>
            <h1>Article heading</h1>
            <p>First useful paragraph.</p>
            <p>Second useful paragraph.</p>
          </article>
        </body>
      </html>`;

    const result = extractArticleEnrichment(html, 'https://wrapper.example.com/story');

    expect(result).toMatchObject({
      canonicalUrl: 'https://publisher.example.com/story',
      extractedTitle: 'JSON-LD model story',
      excerpt: 'OG summary',
      author: 'OpenAI',
      siteName: 'OpenAI News',
      language: 'en',
      imageUrl: 'https://publisher.example.com/image.jpg',
      publishedAt: '2026-05-06T08:59:00.000Z',
      publishedAtSource: 'json-ld.datePublished',
      status: 'success',
    });
    expect(result.fullText).toContain('First useful paragraph.');
  });

  it('returns fetch_timeout when the request exceeds the timeout', async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl = vi.fn(() => new Promise<Response>(() => undefined));
      const enricher = createHttpContentEnricher({
        fetchImpl: fetchImpl as unknown as typeof fetch,
        timeoutMs: 50,
      });

      const promise = enricher.enrich({
        url: 'https://example.com/slow',
        title: 'Slow article',
        content: '',
        collectedAt: '2026-05-06T10:00:00.000Z',
        score: 0,
        sourceType: 'search',
        platform: 'search_rss',
        rawJson: {},
      });

      await vi.advanceTimersByTimeAsync(60);
      await expect(promise).resolves.toMatchObject({
        enrichment: { status: 'fetch_timeout' },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips unsafe URLs without calling fetch', async () => {
    const fetchImpl = vi.fn();
    const enricher = createHttpContentEnricher({ fetchImpl });

    await expect(
      enricher.enrich({
        url: 'file:///etc/passwd',
        title: 'Unsafe',
        content: '',
        collectedAt: '2026-05-06T10:00:00.000Z',
        score: 0,
        sourceType: 'search',
        rawJson: {},
      }),
    ).resolves.toMatchObject({
      enrichment: { status: 'blocked' },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the content enricher test and verify it fails**

Run:

```bash
npm run test:run -- tests/server/enrichment/contentEnricher.test.ts
```

Expected: FAIL because `src/server/enrichment/contentEnricher.ts` does not exist.

- [ ] **Step 3: Implement content enricher module**

Create `src/server/enrichment/contentEnricher.ts`:

```ts
import { createHash } from 'node:crypto';
import { load, type CheerioAPI } from 'cheerio';
import type { RawCandidate } from '../../shared/types.js';
import {
  cleanReadableText,
  extractReadableText,
} from '../notifications/articleContentFetcher.js';
import type { UpsertRawItemEnrichmentInput } from '../storage/rawItemEnrichmentsRepository.js';

export interface ContentEnrichmentResult {
  candidate: RawCandidate;
  enrichment: Omit<UpsertRawItemEnrichmentInput, 'rawItemId'>;
}

export interface ContentEnricher {
  enrich(candidate: RawCandidate): Promise<ContentEnrichmentResult>;
}

export interface HttpContentEnricherOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxCharacters?: number;
}

const defaultTimeoutMs = 6_000;
const defaultMaxCharacters = 80_000;

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function absoluteUrl(value: string | undefined, baseUrl: string): string | undefined {
  if (!value?.trim()) return undefined;
  try {
    const url = new URL(value, baseUrl);
    return isSafeHttpUrl(url.toString()) ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function meta($: CheerioAPI, selector: string): string | undefined {
  return $(selector).first().attr('content')?.trim() || undefined;
}

function text($: CheerioAPI, selector: string): string | undefined {
  return $(selector).first().text().trim() || undefined;
}

function normalizedDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

function jsonLdRecords($: CheerioAPI): Record<string, unknown>[] {
  const records: Record<string, unknown>[] = [];
  $('script[type="application/ld+json"]').each((_index, element) => {
    try {
      const parsed = JSON.parse($(element).text()) as unknown;
      const values = Array.isArray(parsed) ? parsed : [parsed];
      for (const value of values) {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          const record = value as Record<string, unknown>;
          if (Array.isArray(record['@graph'])) {
            for (const graphItem of record['@graph']) {
              if (graphItem && typeof graphItem === 'object' && !Array.isArray(graphItem)) {
                records.push(graphItem as Record<string, unknown>);
              }
            }
          }
          records.push(record);
        }
      }
    } catch {
      return;
    }
  });
  return records;
}

function stringFromJsonLd(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const name = (value as { name?: unknown }).name;
    return typeof name === 'string' && name.trim() ? name.trim() : undefined;
  }
  if (Array.isArray(value)) {
    return value.map(stringFromJsonLd).find(Boolean);
  }
  return undefined;
}

function primaryArticleRecord(records: Record<string, unknown>[]): Record<string, unknown> | undefined {
  return records.find((record) => {
    const rawType = record['@type'];
    const types = Array.isArray(rawType) ? rawType : [rawType];
    return types.some((type) =>
      typeof type === 'string' &&
      ['article', 'newsarticle', 'blogposting', 'report'].includes(type.toLowerCase()),
    );
  }) ?? records[0];
}

export function extractArticleEnrichment(
  html: string,
  url: string,
  maxCharacters = defaultMaxCharacters,
): Omit<UpsertRawItemEnrichmentInput, 'rawItemId'> {
  const $ = load(html);
  const record = primaryArticleRecord(jsonLdRecords($));
  const canonicalUrl = absoluteUrl($('link[rel~="canonical"]').first().attr('href'), url);
  const imageUrl = absoluteUrl(
    stringFromJsonLd(record?.image) ??
      meta($, 'meta[property="og:image"]') ??
      meta($, 'meta[name="twitter:image"]'),
    url,
  );
  const jsonLdPublishedAt = normalizedDate(stringFromJsonLd(record?.datePublished));
  const metaPublishedAt = normalizedDate(
    meta($, 'meta[property="article:published_time"]') ??
      meta($, 'meta[name="date"]') ??
      meta($, 'meta[name="pubdate"]'),
  );
  const fullText = cleanReadableText(extractReadableText(html, maxCharacters));
  const excerpt =
    stringFromJsonLd(record?.description) ??
    meta($, 'meta[property="og:description"]') ??
    meta($, 'meta[name="description"]') ??
    undefined;
  const extractedTitle =
    stringFromJsonLd(record?.headline) ??
    meta($, 'meta[property="og:title"]') ??
    text($, 'title');
  const contentFingerprint = createHash('sha256')
    .update(`${extractedTitle ?? ''}\n${fullText}`)
    .digest('hex');

  return {
    canonicalUrl,
    resolvedUrl: url,
    extractedTitle,
    excerpt,
    fullText: fullText || undefined,
    author: stringFromJsonLd(record?.author) ?? meta($, 'meta[name="author"]'),
    siteName:
      stringFromJsonLd(record?.publisher) ??
      meta($, 'meta[property="og:site_name"]'),
    language:
      stringFromJsonLd(record?.inLanguage) ??
      $('html').first().attr('lang')?.trim(),
    imageUrl,
    publishedAt: jsonLdPublishedAt ?? metaPublishedAt,
    publishedAtSource: jsonLdPublishedAt
      ? 'json-ld.datePublished'
      : metaPublishedAt
        ? 'meta.published_time'
        : undefined,
    metadataJson: {
      canonicalUrl,
      ogTitle: meta($, 'meta[property="og:title"]'),
      ogDescription: meta($, 'meta[property="og:description"]'),
      jsonLdType: record?.['@type'],
    },
    status: fullText ? 'success' : 'extract_failed',
    errorMessage: '',
    fetchedAt: new Date().toISOString(),
    contentFingerprint,
  };
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'user-agent': 'sy-hot-monitor/0.1 enrichment bot',
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}

export function createHttpContentEnricher(
  options: HttpContentEnricherOptions = {},
): ContentEnricher {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  const maxCharacters = options.maxCharacters ?? defaultMaxCharacters;

  return {
    async enrich(candidate: RawCandidate): Promise<ContentEnrichmentResult> {
      if (!isSafeHttpUrl(candidate.url)) {
        return {
          candidate,
          enrichment: {
            status: 'blocked',
            errorMessage: 'URL 协议不允许补采',
            fetchedAt: new Date().toISOString(),
            metadataJson: {},
          },
        };
      }

      try {
        const response = await fetchWithTimeout(fetchImpl, candidate.url, timeoutMs);
        if (!response.ok) {
          return {
            candidate,
            enrichment: {
              status: response.status === 401 || response.status === 403 ? 'blocked' : 'fetch_failed',
              errorMessage: `HTTP ${response.status}`,
              fetchedAt: new Date().toISOString(),
              metadataJson: {},
            },
          };
        }

        const html = await response.text();
        const enrichment = extractArticleEnrichment(html, response.url || candidate.url, maxCharacters);
        return {
          candidate: {
            ...candidate,
            title: enrichment.extractedTitle ?? candidate.title,
            content: enrichment.fullText ?? candidate.content,
            publishedAt: enrichment.publishedAt ?? candidate.publishedAt,
            rawJson: {
              ...candidate.rawJson,
              enrichment: {
                canonicalUrl: enrichment.canonicalUrl,
                author: enrichment.author,
                siteName: enrichment.siteName,
                status: enrichment.status,
              },
            },
          },
          enrichment,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const aborted = error instanceof Error && error.name === 'AbortError';
        return {
          candidate,
          enrichment: {
            status: aborted ? 'fetch_timeout' : 'fetch_failed',
            errorMessage: message,
            fetchedAt: new Date().toISOString(),
            metadataJson: {},
          },
        };
      }
    },
  };
}
```

- [ ] **Step 4: Keep article content fetcher tests passing**

Do not remove `extractReadableText`, `cleanReadableText`, or `createHttpArticleContentFetcher` exports from `src/server/notifications/articleContentFetcher.ts`. If the new module needs shared helpers, import them instead of moving them.

- [ ] **Step 5: Run enrichment and legacy fetcher tests**

Run:

```bash
npm run test:run -- tests/server/enrichment/contentEnricher.test.ts tests/server/notifications/articleContentFetcher.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/server/enrichment/contentEnricher.ts src/server/notifications/articleContentFetcher.ts tests/server/enrichment/contentEnricher.test.ts tests/server/notifications/articleContentFetcher.test.ts
git commit -m "新增原文正文和元数据补采器" -m "新增同步补采模块，支持安全 URL 校验、HTML 拉取、JSON-LD 与 Open Graph 元数据提取、正文纯文本提取、超时和失败状态记录，并保持邮件正文抓取接口兼容。"
```

---

### Task 4: Scan Service Enrichment Integration

**Files:**
- Modify: `src/server/scanner/scanService.ts`
- Modify: `src/server/index.ts`
- Test: `tests/server/scanner/scanService.test.ts`

- [ ] **Step 1: Write failing scan service enrichment test**

Add to `tests/server/scanner/scanService.test.ts`:

```ts
it('enriches collected candidates before saving and stores enrichment summaries', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-05-06T10:00:00.000Z'));

  const db = createDatabase(':memory:');
  migrateDatabase(db);

  try {
    const source = createDueSearchSource(db);
    createKeywordsRepository(db).create({
      value: 'OpenAI',
      matchMode: 'semantic',
      enabled: true,
    });
    const collectorRegistry = {
      collect: vi.fn().mockResolvedValue({
        items: [{
          sourceId: source.id,
          sourceType: 'search',
          platform: 'search_rss',
          authorityLevel: 'trusted',
          url: 'https://example.com/openai',
          title: 'Collector title',
          content: 'Collector summary',
          publishedAt: '2026-05-06T09:50:00.000Z',
          collectedAt: '2026-05-06T10:00:00.000Z',
          score: 0.8,
          rawJson: {},
        }],
        nextCursor: {},
      }),
    };
    const contentEnricher = {
      enrich: vi.fn().mockResolvedValue({
        candidate: {
          sourceId: source.id,
          sourceType: 'search',
          platform: 'search_rss',
          authorityLevel: 'trusted',
          url: 'https://example.com/openai',
          title: 'Enriched title',
          content: 'Full enriched article text',
          publishedAt: '2026-05-06T09:45:00.000Z',
          collectedAt: '2026-05-06T10:00:00.000Z',
          score: 0.8,
          rawJson: {},
        },
        enrichment: {
          canonicalUrl: 'https://example.com/openai',
          resolvedUrl: 'https://example.com/openai',
          extractedTitle: 'Enriched title',
          excerpt: 'Enriched excerpt',
          fullText: 'Full enriched article text',
          author: 'Example Author',
          siteName: 'Example',
          publishedAt: '2026-05-06T09:45:00.000Z',
          publishedAtSource: 'json-ld.datePublished',
          metadataJson: {},
          status: 'success',
          errorMessage: '',
          fetchedAt: '2026-05-06T10:00:05.000Z',
          contentFingerprint: 'fingerprint',
        },
      }),
    };
    const analyzer = {
      analyze: vi.fn().mockResolvedValue({
        isRelevant: true,
        eventType: 'product_update',
        confidence: 'high',
        heatScore: 70,
        spoofRisk: 'low',
        shouldNotify: false,
        notificationLevel: 'digest',
        summary: 'OpenAI 更新。',
        evidence: ['补采正文确认相关'],
      }),
    };
    const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

    const service = createScanService({
      db,
      collectorRegistry,
      analyzer,
      notifier,
      contentEnricher,
    });
    const result = await service.runOnce();

    expect(result.status).toBe('success');
    expect(contentEnricher.enrich).toHaveBeenCalled();
    expect(createRawItemsRepository(db).list()[0]).toMatchObject({
      title: 'Enriched title',
      summary: 'Full enriched article text',
      publishedAt: '2026-05-06T09:45:00.000Z',
      enrichment: expect.objectContaining({
        author: 'Example Author',
        status: 'success',
      }),
    });
  } finally {
    vi.useRealTimers();
    db.close();
  }
});
```

- [ ] **Step 2: Run the scan service enrichment test and verify it fails**

Run:

```bash
npm run test:run -- tests/server/scanner/scanService.test.ts -t "enriches collected candidates"
```

Expected: FAIL because `createScanService` does not accept `contentEnricher` and repositories do not attach enrichment summaries yet.

- [ ] **Step 3: Add scan service dependency and no-op fallback**

In `src/server/scanner/scanService.ts`, import:

```ts
import type { ContentEnricher } from '../enrichment/contentEnricher.js';
import { createRawItemEnrichmentsRepository } from '../storage/rawItemEnrichmentsRepository.js';
```

Extend `ScanServiceDependencies`:

```ts
  contentEnricher?: ContentEnricher;
```

Add a no-op fallback near constants:

```ts
const noopContentEnricher: ContentEnricher = {
  async enrich(candidate) {
    return {
      candidate,
      enrichment: {
        status: 'skipped',
        errorMessage: '未配置原文补采器',
        fetchedAt: new Date().toISOString(),
        metadataJson: {},
      },
    };
  },
};
```

- [ ] **Step 4: Save enrichment results during scan**

Inside `createScanService`, initialize:

```ts
  const rawItemEnrichments = createRawItemEnrichmentsRepository(db);
  const enricher = contentEnricher ?? noopContentEnricher;
```

Add helper inside `createScanService` before `return`:

```ts
async function enrichCandidates(candidates: RawCandidate[]): Promise<{
  candidates: RawCandidate[];
  enrichmentByUrl: Map<string, Omit<Parameters<typeof rawItemEnrichments.upsert>[0], 'rawItemId'>>;
}> {
  const enrichedCandidates: RawCandidate[] = [];
  const enrichmentByUrl = new Map<string, Omit<Parameters<typeof rawItemEnrichments.upsert>[0], 'rawItemId'>>();

  await runConcurrently(candidates, maxConcurrentSourceCollections, async (candidate) => {
    const result = await enricher.enrich(candidate);
    enrichedCandidates.push(result.candidate);
    enrichmentByUrl.set(result.candidate.url, result.enrichment);
  });

  return { candidates: enrichedCandidates, enrichmentByUrl };
}
```

Replace the `rawItems.saveMany(sourceCandidates...)` block with:

```ts
              const {
                candidates: enrichedSourceCandidates,
                enrichmentByUrl,
              } = sourceCandidates.length > 0
                ? await enrichCandidates(sourceCandidates)
                : { candidates: [], enrichmentByUrl: new Map() };
              const savedSourceCandidates = enrichedSourceCandidates.length > 0
                ? rawItems.saveMany(
                    enrichedSourceCandidates
                      .map((candidate) => candidateWithFreshness(candidate, now))
                      .filter((candidate): candidate is RawCandidate => Boolean(candidate))
                      .filter(shouldStoreCandidate),
                  )
                : [];

              for (const savedCandidate of savedSourceCandidates) {
                if (!savedCandidate.id) continue;
                const enrichment = enrichmentByUrl.get(savedCandidate.url);
                if (enrichment) {
                  rawItemEnrichments.upsert({
                    rawItemId: savedCandidate.id,
                    ...enrichment,
                  });
                }
              }
```

- [ ] **Step 5: Inject real enricher in server startup**

In `src/server/index.ts`, import:

```ts
import { createHttpContentEnricher } from './enrichment/contentEnricher.js';
```

Create it near collectors:

```ts
const contentEnricher = createHttpContentEnricher();
```

Pass it into scan service:

```ts
const scanService = createScanService({
  db,
  collectorRegistry,
  analyzer,
  notifier,
  contentEnricher,
});
```

- [ ] **Step 6: Run scan service tests**

Run:

```bash
npm run test:run -- tests/server/scanner/scanService.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/server/scanner/scanService.ts src/server/index.ts tests/server/scanner/scanService.test.ts
git commit -m "扫描流程接入同步原文补采" -m "在 collector 输出候选后执行受控补采，将补采后的标题、正文和发布时间用于候选入库与 AI 分析，并把补采摘要写入 raw_item_enrichments。"
```

---

### Task 5: API DTOs And Item Actions

**Files:**
- Modify: `src/server/storage/rawItemsRepository.ts`
- Modify: `src/server/storage/eventsRepository.ts`
- Modify: `src/server/routes/articlesRoutes.ts`
- Modify: `src/server/routes/eventsRoutes.ts`
- Create: `src/server/routes/itemActionsRoutes.ts`
- Modify: `src/server/routes/index.ts`
- Modify: `src/client/api.ts`
- Test: `tests/server/routes/articlesRoutes.test.ts`
- Test: `tests/server/routes/eventsRoutes.test.ts`
- Test: `tests/server/routes/itemActionsRoutes.test.ts`
- Test: `tests/client/api.test.ts`

- [ ] **Step 1: Write failing API route tests for enriched articles**

Add to `tests/server/routes/articlesRoutes.test.ts`:

```ts
it('returns enrichment summaries and action state for compact article cards', async () => {
  const db = createDatabase(':memory:');
  migrateDatabase(db);

  try {
    const rawItem = createRawItemsRepository(db).saveMany([
      candidate({
        title: 'Collector title',
        content: 'Collector content',
        engagementJson: { likes: 12, replies: 3 },
      }),
    ])[0];
    createRawItemEnrichmentsRepository(db).upsert({
      rawItemId: rawItem.id as string,
      fullText: 'Full article body for preview',
      author: 'Example Author',
      siteName: 'Example Site',
      status: 'success',
      metadataJson: {},
      fetchedAt: '2026-05-03T08:00:05.000Z',
    });
    createUserActionsRepository(db).setAction({
      targetType: 'raw_item',
      targetId: rawItem.id as string,
      action: 'saved',
      enabled: true,
    });

    const response = await request(createApp({ db })).get('/api/articles');

    expect(response.status).toBe(200);
    expect(response.body.items[0]).toMatchObject({
      enrichment: {
        author: 'Example Author',
        siteName: 'Example Site',
        status: 'success',
        fullTextPreview: 'Full article body for preview',
      },
      actionState: { read: false, saved: true, ignored: false },
      engagementSummary: {
        metrics: { likes: 12, replies: 3 },
      },
    });
  } finally {
    db.close();
  }
});
```

- [ ] **Step 2: Write failing item action route tests**

Create `tests/server/routes/itemActionsRoutes.test.ts`:

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';

describe('item action routes', () => {
  it('sets and clears item actions', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });

      const setResponse = await request(app)
        .patch('/api/item-actions/raw_item/raw_1/saved')
        .send({ enabled: true });
      expect(setResponse.status).toBe(200);
      expect(setResponse.body).toEqual({
        targetType: 'raw_item',
        targetId: 'raw_1',
        actionState: { read: false, saved: true, ignored: false },
      });

      const clearResponse = await request(app)
        .patch('/api/item-actions/raw_item/raw_1/saved')
        .send({ enabled: false });
      expect(clearResponse.status).toBe(200);
      expect(clearResponse.body.actionState).toEqual({
        read: false,
        saved: false,
        ignored: false,
      });
    } finally {
      db.close();
    }
  });
});
```

- [ ] **Step 3: Run route tests and verify they fail**

Run:

```bash
npm run test:run -- tests/server/routes/articlesRoutes.test.ts -t "returns enrichment summaries" tests/server/routes/itemActionsRoutes.test.ts
```

Expected: FAIL because repositories are not wired to article DTOs and item action route is missing.

- [ ] **Step 4: Attach enrichment and action state in raw items repository**

In `src/server/storage/rawItemsRepository.ts`, import:

```ts
import { createRawItemEnrichmentsRepository } from './rawItemEnrichmentsRepository.js';
import { createUserActionsRepository } from './userActionsRepository.js';
import type { EngagementSummary, UserActionState } from '../../shared/types.js';
```

Add helpers:

```ts
function actionStateOrDefault(value: UserActionState | undefined): UserActionState {
  return value ?? { read: false, saved: false, ignored: false };
}

function engagementSummary(value: Record<string, unknown>): EngagementSummary | undefined {
  const metrics: Record<string, number | string | boolean> = {};
  for (const [key, metric] of Object.entries(value)) {
    if (
      typeof metric === 'number' ||
      typeof metric === 'string' ||
      typeof metric === 'boolean'
    ) {
      metrics[key] = metric;
    }
  }
  return Object.keys(metrics).length > 0 ? { metrics } : undefined;
}
```

Inside `createRawItemsRepository`, create:

```ts
  const enrichments = createRawItemEnrichmentsRepository(db);
  const userActions = createUserActionsRepository(db);
```

In `list`, after rows are loaded:

```ts
      const articles = (rows as RawItemRow[]).map(toSearchArticle);
      const ids = articles.map((article) => article.id);
      const enrichmentById = enrichments.findSummaryByRawItemIds(ids);
      const actionById = userActions.statesForTargets('raw_item', ids);

      return articles
        .map((article) => ({
          ...article,
          engagementSummary: engagementSummary(article.engagementJson ?? {}),
          enrichment: enrichmentById.get(article.id),
          actionState: actionStateOrDefault(actionById.get(article.id)),
        }))
        .filter((article) => article.actionState.ignored !== true);
```

- [ ] **Step 5: Attach evidence enrichment in events repository**

In `src/server/storage/eventsRepository.ts`, extend `EventEvidenceRow` with raw item fields:

```ts
  source_type: 'official' | 'community' | 'search' | null;
  authority_level: SourceAuthorityLevel | null;
  engagement_json: string | null;
  published_at: string | null;
  collected_at: string | null;
  published_at_precision: string | null;
  freshness_status: string | null;
```

Import enrichment and actions repositories, then in `getById` join:

```sql
raw_items.source_type,
raw_items.authority_level,
raw_items.engagement_json,
raw_items.published_at,
raw_items.collected_at,
raw_items.published_at_precision,
raw_items.freshness_status
```

After evidence rows are mapped, attach:

```ts
    const evidence = evidenceRows.map(mapEvidence);
    const rawItemIds = evidence
      .map((item) => item.rawItemId)
      .filter((id): id is string => Boolean(id));
    const enrichmentById = createRawItemEnrichmentsRepository(db)
      .findSummaryByRawItemIds(rawItemIds);
    const actionById = createUserActionsRepository(db)
      .statesForTargets('raw_item', rawItemIds);
    const enrichedEvidence = evidence.map((item) => ({
      ...item,
      enrichment: item.rawItemId ? enrichmentById.get(item.rawItemId) : undefined,
      actionState: item.rawItemId ? actionById.get(item.rawItemId) : undefined,
    }));

    return mapEvent(row, enrichedEvidence);
```

Keep the existing order stable.

- [ ] **Step 6: Implement item actions route**

Create `src/server/routes/itemActionsRoutes.ts`:

```ts
import { Router } from 'express';
import type {
  UserActionKind,
  UserActionTargetType,
} from '../../shared/types.js';
import type { AppDatabase } from '../storage/database.js';
import { createUserActionsRepository } from '../storage/userActionsRepository.js';

const targetTypes = ['raw_item', 'event'] as const satisfies readonly UserActionTargetType[];
const actions = ['read', 'saved', 'ignored'] as const satisfies readonly UserActionKind[];

function isTargetType(value: string): value is UserActionTargetType {
  return targetTypes.includes(value as UserActionTargetType);
}

function isAction(value: string): value is UserActionKind {
  return actions.includes(value as UserActionKind);
}

export function createItemActionsRoutes(db: AppDatabase) {
  const router = Router();
  const userActions = createUserActionsRepository(db);

  router.patch('/:targetType/:targetId/:action', (req, res) => {
    const { targetType, targetId, action } = req.params;
    const enabled = (req.body as { enabled?: unknown }).enabled;

    if (!isTargetType(targetType) || !isAction(action) || typeof enabled !== 'boolean') {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: '动作参数无效' },
      });
      return;
    }

    res.json({
      targetType,
      targetId,
      actionState: userActions.setAction({
        targetType,
        targetId,
        action,
        enabled,
      }),
    });
  });

  return router;
}
```

In `src/server/routes/index.ts`, import and mount:

```ts
import { createItemActionsRoutes } from './itemActionsRoutes.js';
```

```ts
  router.use('/item-actions', createItemActionsRoutes(db));
```

- [ ] **Step 7: Update client API validation and action function**

In `src/client/api.ts`, add validators for `enrichment`, `engagementSummary`, `actionState`, and:

```ts
export async function setItemAction(input: {
  targetType: 'raw_item' | 'event';
  targetId: string;
  action: 'read' | 'saved' | 'ignored';
  enabled: boolean;
}): Promise<{ actionState: UserActionState }> {
  try {
    const response = await fetch(
      `/api/item-actions/${encodeURIComponent(input.targetType)}/${encodeURIComponent(input.targetId)}/${encodeURIComponent(input.action)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: input.enabled }),
      },
    );
    if (!response.ok) throw new Error('动作更新失败');
    const data = (await response.json()) as unknown;
    if (!isRecord(data) || !isUserActionState(data.actionState)) {
      throw new Error('动作更新失败');
    }
    return { actionState: data.actionState };
  } catch {
    throw new Error('动作更新失败');
  }
}
```

- [ ] **Step 8: Run API tests**

Run:

```bash
npm run test:run -- tests/server/routes/articlesRoutes.test.ts tests/server/routes/eventsRoutes.test.ts tests/server/routes/itemActionsRoutes.test.ts tests/client/api.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/server/storage/rawItemsRepository.ts src/server/storage/eventsRepository.ts src/server/routes/articlesRoutes.ts src/server/routes/eventsRoutes.ts src/server/routes/itemActionsRoutes.ts src/server/routes/index.ts src/client/api.ts tests/server/routes/articlesRoutes.test.ts tests/server/routes/eventsRoutes.test.ts tests/server/routes/itemActionsRoutes.test.ts tests/client/api.test.ts
git commit -m "扩展文章和热点证据 API 数据" -m "文章列表和热点事件证据返回补采摘要、互动摘要和快速动作状态，新增单用户动作接口支持已读、收藏和忽略，为前端紧凑情报卡片提供数据。"
```

---

### Task 6: Article Card UI

**Files:**
- Create: `src/client/signalFormat.ts`
- Modify: `src/client/components/ArticlesPanel.tsx`
- Modify: `src/client/App.tsx`
- Modify: `src/client/styles.css`
- Test: `tests/client/EventFeed.test.tsx`

- [ ] **Step 1: Write failing article UI tests**

In `tests/client/EventFeed.test.tsx`, add:

```tsx
it('renders compact article decision signals and expandable enrichment details', () => {
  render(
    <ArticlesPanel
      articles={[{
        ...article,
        engagementSummary: { metrics: { likes: 42, replies: 7, views: 1200 } },
        enrichment: {
          author: 'Example Author',
          siteName: 'Example Site',
          fullTextPreview: 'Full text preview for this article.',
          status: 'success',
          missingReasons: [],
        },
        actionState: { read: false, saved: false, ignored: false },
      }]}
      query=""
      onSearch={vi.fn()}
    />,
  );

  expect(screen.getByText(/浏览 1.2K/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '展开详情' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '展开详情' }));

  expect(screen.getByText('Example Author')).toBeInTheDocument();
  expect(screen.getByText('Full text preview for this article.')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run the article UI test and verify it fails**

Run:

```bash
npm run test:run -- tests/client/EventFeed.test.tsx -t "renders compact article decision signals"
```

Expected: FAIL because article cards do not render expandable enrichment details.

- [ ] **Step 3: Add signal formatting helpers**

Create `src/client/signalFormat.ts`:

```ts
import type {
  ContentEnrichmentSummary,
  EngagementSummary,
  SearchArticle,
} from '../shared/types';

export function compactNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(value);
}

const metricLabels = new Map<string, string>([
  ['views', '浏览'],
  ['likes', '赞'],
  ['replies', '回复'],
  ['comments', '评论'],
  ['retweets', '转发'],
  ['reposts', '转发'],
  ['quotes', '引用'],
  ['bookmarks', '收藏'],
  ['plays', '播放'],
  ['danmaku', '弹幕'],
  ['favorites', '收藏'],
  ['score', '分数'],
]);

export function engagementLabel(summary: EngagementSummary | undefined): string | undefined {
  if (!summary) return undefined;
  const parts = Object.entries(summary.metrics)
    .filter(([, value]) => typeof value === 'number' || typeof value === 'string')
    .slice(0, 4)
    .map(([key, value]) => {
      const label = metricLabels.get(key) ?? key;
      return typeof value === 'number' ? `${label} ${compactNumber(value)}` : `${label} ${value}`;
    });
  return parts.length > 0 ? parts.join(' / ') : undefined;
}

export function enrichmentMissingLabel(enrichment: ContentEnrichmentSummary | undefined): string | undefined {
  if (!enrichment?.missingReasons.length) return undefined;
  const labels = new Map<string, string>([
    ['not_provided', '来源未提供'],
    ['fetch_timeout', '补采超时'],
    ['fetch_failed', '补采失败'],
    ['metadata_missing', '页面未暴露发布时间或作者'],
    ['extract_failed', '正文提取失败'],
    ['blocked', '平台拦截或需要登录'],
    ['skipped', '已有足够数据，本次跳过补采'],
  ]);
  return enrichment.missingReasons.map((reason) => labels.get(reason) ?? reason).join('；');
}

export function copyArticleSummary(article: SearchArticle): string {
  return [
    article.title,
    article.summary,
    article.enrichment?.fullTextPreview,
    article.url,
  ].filter(Boolean).join('\n\n');
}
```

- [ ] **Step 4: Update `ArticlesPanel` props and state**

In `src/client/components/ArticlesPanel.tsx`, add optional callback:

```ts
  onSetAction?: (input: {
    targetType: 'raw_item';
    targetId: string;
    action: 'read' | 'saved' | 'ignored';
    enabled: boolean;
  }) => void | Promise<void>;
```

Add local expanded state:

```ts
  const [expandedArticleIds, setExpandedArticleIds] = useState<Set<string>>(() => new Set());

  function toggleExpandedArticle(id: string) {
    setExpandedArticleIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
```

- [ ] **Step 5: Render compact metrics and expandable details**

Inside each article card, compute:

```ts
            const expanded = expandedArticleIds.has(article.id);
            const engagementText = engagementLabel(article.engagementSummary);
            const missingText = enrichmentMissingLabel(article.enrichment);
```

In meta area, render only present fields:

```tsx
                  {engagementText ? (
                    <span>
                      <Gauge aria-hidden="true" size={14} />
                      {engagementText}
                    </span>
                  ) : null}
                  <button
                    className="article-card__open"
                    onClick={() => toggleExpandedArticle(article.id)}
                    type="button"
                  >
                    {expanded ? '折叠详情' : '展开详情'}
                  </button>
```

After meta area:

```tsx
                {expanded ? (
                  <div className="article-card__details">
                    {article.enrichment?.author ? <span>作者：{article.enrichment.author}</span> : null}
                    {article.enrichment?.siteName ? <span>站点：{article.enrichment.siteName}</span> : null}
                    {article.enrichment?.fullTextPreview ? (
                      <p className="article-card__fulltext">{article.enrichment.fullTextPreview}</p>
                    ) : null}
                    {missingText ? <p className="article-card__missing">{missingText}</p> : null}
                  </div>
                ) : null}
```

Add action buttons for read, saved, ignored, copy:

```tsx
                  <button
                    aria-label={article.actionState?.read ? '取消已读' : '标记已读'}
                    className="icon-action-button"
                    onClick={() => onSetAction?.({
                      targetType: 'raw_item',
                      targetId: article.id,
                      action: 'read',
                      enabled: !(article.actionState?.read ?? false),
                    })}
                    type="button"
                  >
                    <CheckCheck aria-hidden="true" size={15} />
                  </button>
```

Use `Bookmark`, `ArchiveX`, `Copy`, `CheckCheck` from `lucide-react`. For copy:

```ts
void navigator.clipboard?.writeText(copyArticleSummary(article));
```

- [ ] **Step 6: Wire actions in `App`**

Import `setItemAction` and add:

```ts
  async function handleSetArticleAction(input: {
    targetType: 'raw_item';
    targetId: string;
    action: 'read' | 'saved' | 'ignored';
    enabled: boolean;
  }) {
    const { actionState } = await setItemAction(input);
    setArticles((current) =>
      current
        .map((item) =>
          item.id === input.targetId ? { ...item, actionState } : item,
        )
        .filter((item) => item.actionState?.ignored !== true),
    );
  }
```

Pass `onSetAction={handleSetArticleAction}` to `ArticlesPanel`.

- [ ] **Step 7: Add CSS**

In `src/client/styles.css`, add:

```css
.article-card__details {
  display: grid;
  gap: 8px;
  margin-top: var(--space-md);
  border-top: 1px solid rgba(148, 163, 184, 0.14);
  padding-top: var(--space-md);
  color: var(--color-muted-strong);
  font-size: 13px;
  line-height: 1.55;
}

.article-card__fulltext {
  margin: 0;
  max-width: 78ch;
  color: var(--color-muted-strong);
  font-size: 14px;
  line-height: 1.65;
}

.article-card__missing {
  margin: 0;
  color: var(--color-watching);
  font-size: 12px;
}

.icon-action-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 1px solid rgba(93, 228, 255, 0.22);
  border-radius: var(--radius-panel);
  background: rgba(93, 228, 255, 0.07);
  color: var(--color-ring);
  cursor: pointer;
  transition: background 180ms ease, border-color 180ms ease, color 180ms ease;
}

.icon-action-button:hover,
.icon-action-button:focus-visible {
  border-color: rgba(93, 228, 255, 0.64);
  background: rgba(93, 228, 255, 0.12);
  color: var(--color-on-primary);
}
```

- [ ] **Step 8: Run article UI tests**

Run:

```bash
npm run test:run -- tests/client/EventFeed.test.tsx -t "article"
```

Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/client/signalFormat.ts src/client/components/ArticlesPanel.tsx src/client/App.tsx src/client/styles.css tests/client/EventFeed.test.tsx
git commit -m "升级文章卡片为紧凑情报展示" -m "文章/帖子卡片新增互动摘要、补采详情展开层、缺失原因展示和已读、收藏、忽略、复制摘要动作，减少人工跳转原站判断信息价值的时间。"
```

---

### Task 7: Event Evidence Chain UI

**Files:**
- Modify: `src/client/components/EventFeed.tsx`
- Modify: `src/client/App.tsx`
- Modify: `src/client/styles.css`
- Test: `tests/client/EventFeed.test.tsx`

- [ ] **Step 1: Write failing event evidence UI tests**

Add to `tests/client/EventFeed.test.tsx`:

```tsx
it('renders evidence chain strength and toggles all evidence reasons', () => {
  const enrichedEvent: HotEvent = {
    ...event,
    evidence: [
      {
        ...event.evidence[0],
        rawItemId: 'raw_1',
        sourcePlatform: 'rss',
        sourceType: 'official',
        authorityLevel: 'official',
        publishedAt: '2026-05-03T07:30:00.000Z',
        collectedAt: '2026-05-03T08:00:00.000Z',
        engagementSummary: { metrics: { likes: 10 } },
        enrichment: {
          fullTextPreview: 'Official source full text preview.',
          status: 'success',
          missingReasons: [],
        },
      },
      {
        id: 'evidence_2',
        eventId: event.id,
        url: 'https://news.ycombinator.com/item?id=1',
        title: 'HN discussion',
        reason: '社区热议',
        createdAt: event.firstSeenAt,
        sourcePlatform: 'hacker_news',
        sourceType: 'community',
        authorityLevel: 'community',
      },
    ],
  };

  render(<EventFeed events={[enrichedEvent]} loading={false} />);

  expect(screen.getByText('证据：2')).toBeInTheDocument();
  expect(screen.getByText('平台：2')).toBeInTheDocument();
  expect(screen.getByText('官方/可信：1')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '展开全部理由' }));

  expect(screen.getByText('Official source full text preview.')).toBeInTheDocument();
  expect(screen.getByText('社区热议')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run event UI test and verify it fails**

Run:

```bash
npm run test:run -- tests/client/EventFeed.test.tsx -t "renders evidence chain strength"
```

Expected: FAIL because event card does not render platform count, official evidence count, or global reason toggle.

- [ ] **Step 3: Add event evidence helpers**

In `src/client/components/EventFeed.tsx`, add:

```ts
function trustedEvidenceCount(event: HotEvent): number {
  return event.evidence.filter((item) =>
    item.authorityLevel === 'official' ||
    item.authorityLevel === 'trusted' ||
    item.sourceType === 'official',
  ).length;
}

function evidencePlatformCount(event: HotEvent): number {
  return eventPlatformGroups(event).length;
}
```

Add state:

```ts
  const [allReasonsExpanded, setAllReasonsExpanded] = useState(false);
  const [trustedOnly, setTrustedOnly] = useState(false);
```

- [ ] **Step 4: Render chain strength pills and global controls**

In `signal-grid`, add:

```tsx
              <span className="signal-pill signal-pill--evidence">
                <Link2 aria-hidden="true" size={16} />
                平台：{evidencePlatformCount(event)}
              </span>
              <span className="signal-pill signal-pill--verified">
                <ShieldCheck aria-hidden="true" size={16} />
                官方/可信：{trustedEvidenceCount(event)}
              </span>
```

Above mapped events, add:

```tsx
      <div className="reason-toolbar">
        <button type="button" onClick={() => setAllReasonsExpanded((value) => !value)}>
          {allReasonsExpanded ? '折叠全部理由' : '展开全部理由'}
        </button>
        <button type="button" onClick={() => setTrustedOnly((value) => !value)}>
          {trustedOnly ? '显示全部证据' : '只看官方/可信证据'}
        </button>
      </div>
```

- [ ] **Step 5: Render enriched evidence details**

Before evidence map:

```ts
                const visibleEvidence = trustedOnly
                  ? event.evidence.filter((item) =>
                      item.authorityLevel === 'official' ||
                      item.authorityLevel === 'trusted' ||
                      item.sourceType === 'official',
                    )
                  : event.evidence;
```

Map `visibleEvidence.slice(0, allReasonsExpanded ? visibleEvidence.length : 3)`. Inside `sourceContent`, add:

```tsx
                        {allReasonsExpanded && evidence.enrichment?.fullTextPreview ? (
                          <span className="source-link__reason">
                            {evidence.enrichment.fullTextPreview}
                          </span>
                        ) : null}
```

Keep existing `evidence.reason` visible when expanded.

- [ ] **Step 6: Wire event-level actions**

If quick actions are desired on event cards, add `onSetAction` to `EventFeed` props:

```ts
  onSetAction?: (input: {
    targetType: 'event';
    targetId: string;
    action: 'read' | 'saved' | 'ignored';
    enabled: boolean;
  }) => void | Promise<void>;
```

In `App.tsx`, add `handleSetEventAction` mirroring article actions and pass it to `EventFeed`.

- [ ] **Step 7: Add CSS for reason toolbar and expanded evidence**

In `src/client/styles.css`, add:

```css
.reason-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-sm);
  margin: 0 0 var(--space-md);
  padding: var(--space-sm) var(--space-md);
  border-bottom: 1px solid rgba(148, 163, 184, 0.14);
}

.reason-toolbar button {
  min-height: 34px;
  border: 1px solid rgba(93, 228, 255, 0.24);
  border-radius: var(--radius-panel);
  background: rgba(93, 228, 255, 0.07);
  color: var(--color-ring);
  padding: 7px 10px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
  transition: background 180ms ease, border-color 180ms ease, color 180ms ease;
}

.reason-toolbar button:hover,
.reason-toolbar button:focus-visible {
  border-color: rgba(93, 228, 255, 0.64);
  color: var(--color-on-primary);
}
```

- [ ] **Step 8: Run event UI tests**

Run:

```bash
npm run test:run -- tests/client/EventFeed.test.tsx -t "event"
```

Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/client/components/EventFeed.tsx src/client/App.tsx src/client/styles.css tests/client/EventFeed.test.tsx
git commit -m "增强热点事件证据链展示" -m "热点事件卡片新增平台数、官方可信证据数、全局 AI 理由展开折叠和官方可信证据过滤，帮助用户快速判断热点证据链强度。"
```

---

### Task 8: Full Verification And Build

**Files:**
- Modify only files required by failures found in this task.
- Test: existing full test suite.

- [ ] **Step 1: Run server and client tests**

Run:

```bash
npm run test:run
```

Expected: PASS.

- [ ] **Step 2: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected: PASS.

- [ ] **Step 3: Run production build**

Run:

```bash
npm run build
```

Expected: PASS.

- [ ] **Step 4: Run diff hygiene check**

Run:

```bash
git diff --check
```

Expected: no output.

- [ ] **Step 5: Start dev server for manual browser verification**

Run:

```bash
npm run dev
```

Expected: Vite serves `http://127.0.0.1:5173` and API serves `http://127.0.0.1:3001`.

Check manually at 375px, 768px, 1024px, and 1440px:

- 文章卡片首层不显示空白字段。
- 展开层显示补采正文预览和缺失原因。
- 快速动作可点击且不会造成布局跳动。
- 热点事件显示证据数、平台数、官方/可信数。
- 展开全部理由和只看官方/可信证据能切换。
- 页面没有水平滚动和文本重叠。

- [ ] **Step 6: Commit final polish if needed**

If Step 1-5 required fixes, commit them:

```bash
git add src tests
git commit -m "完善信息价值展示补采验证" -m "修复最终验证中发现的类型、测试或响应式细节问题，确保测试、类型检查、构建和浏览器验证通过。"
```

If no fixes were needed, do not create an empty commit.

---

## Self-Review

Spec coverage:

- 同步补采正文和元数据：Task 3、Task 4。
- `raw_item_enrichments` 数据模型：Task 1、Task 2。
- 文章/帖子紧凑展示和展开层：Task 5、Task 6。
- 热点事件证据链强度展示：Task 5、Task 7。
- 快速动作：Task 2、Task 5、Task 6、Task 7。
- 缺失字段首层隐藏、展开层说明：Task 2、Task 6、Task 7。
- 不保存 HTML、不逐篇 AI 分析、不新增复杂详情页：计划没有相关任务。
- 测试和验证：Task 1-8 均有测试命令，Task 8 覆盖全量验证。

Placeholder scan:

- 本计划不包含未完成标记。
- 每个任务包含文件范围、测试、实现片段、验证命令和提交命令。

Type consistency:

- 补采状态统一使用 `EnrichmentStatus`。
- 快速动作统一使用 `UserActionTargetType`、`UserActionKind` 和 `UserActionState`。
- API、前端和仓储字段统一使用 `enrichment`、`engagementSummary` 和 `actionState`。
