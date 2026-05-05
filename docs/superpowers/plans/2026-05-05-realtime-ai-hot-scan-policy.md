# 实时 AI 热点扫描策略 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现“24 小时实时窗口 + 48 小时硬截止 + 跨源去重 + 热度评分”的实时 AI 热点扫描策略。

**Architecture:** 采集器继续负责源内解析和基础过滤，扫描服务统一执行候选 freshness policy、late 候选降级和入库前过滤。`raw_items` 增加去重和 freshness 元数据，数据库使用唯一 `dedupe_key` 阻止重复扫描反复入库；事件分组使用 canonical URL/native id 合并跨源候选，热度评分用于分析优先级排序。

**Tech Stack:** TypeScript、Vitest、better-sqlite3、Express、现有 collector/scanner/storage 分层。

---

### Task 1: CandidateFreshnessPolicy

**Files:**
- Modify: `src/server/collector/freshness.ts`
- Test: `tests/server/collector/freshness.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { evaluateCandidateFreshness } from '../../../src/server/collector/freshness';

describe('CandidateFreshnessPolicy', () => {
  const now = new Date('2026-05-04T12:00:00.000Z');

  it('classifies exact timestamps into fresh late and stale buckets', () => {
    expect(evaluateCandidateFreshness('2026-05-04T00:30:00.000Z', now)).toMatchObject({
      status: 'fresh',
      precision: 'exact',
    });
    expect(evaluateCandidateFreshness('2026-05-03T05:00:00.000Z', now)).toMatchObject({
      status: 'late',
      precision: 'exact',
    });
    expect(evaluateCandidateFreshness('2026-05-01T12:00:00.000Z', now)).toMatchObject({
      status: 'stale',
      precision: 'exact',
    });
  });

  it('keeps date-only values conservative and marks unknown dates', () => {
    expect(evaluateCandidateFreshness('2026-05-04', now)).toMatchObject({
      status: 'fresh',
      precision: 'date',
      publishedAt: '2026-05-04T23:59:59.999Z',
    });
    expect(evaluateCandidateFreshness(undefined, now)).toMatchObject({
      status: 'unknown',
      precision: 'unknown',
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:run -- tests/server/collector/freshness.test.ts`

Expected: FAIL because `evaluateCandidateFreshness` is not exported.

- [ ] **Step 3: Write minimal implementation**

Add `PublishedAtPrecision`, `FreshnessStatus`, `CandidateFreshness`, and `evaluateCandidateFreshness()` to `freshness.ts`. It must classify `age <= 24h` as `fresh`, `24h < age <= 48h` as `late`, `age > 48h` as `stale`, and missing/unparseable times as `unknown`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:run -- tests/server/collector/freshness.test.ts`

Expected: PASS.

### Task 2: raw_items 去重和 freshness 元数据

**Files:**
- Modify: `src/shared/types.ts`
- Modify: `src/server/storage/schema.sql`
- Modify: `src/server/storage/database.ts`
- Modify: `src/server/storage/rawItemsRepository.ts`
- Test: `tests/server/storage/rawItemsRepository.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';
import type { RawCandidate } from '../../../src/shared/types';

function candidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    sourceType: 'search',
    platform: 'tavily',
    url: 'https://example.com/news?id=1&utm_source=x',
    title: 'OpenAI announces realtime model updates',
    content: 'OpenAI released realtime model updates for developers.',
    publishedAt: '2026-05-04T10:00:00.000Z',
    collectedAt: '2026-05-04T12:00:00.000Z',
    score: 0.9,
    rawJson: {},
    ...overrides,
  };
}

describe('raw items repository dedupe metadata', () => {
  it('stores canonical dedupe metadata and ignores duplicate canonical urls', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const rawItems = createRawItemsRepository(db);

    const saved = rawItems.saveMany([
      candidate(),
      candidate({
        url: 'https://example.com/news?id=1&utm_campaign=y',
        title: 'Different source title for the same article',
      }),
    ]);

    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      dedupeKey: 'https://example.com/news?id=1',
      publishedAtPrecision: 'exact',
      freshnessStatus: 'fresh',
    });
    expect(
      db.prepare('SELECT dedupe_key, content_fingerprint, published_at_precision, freshness_status FROM raw_items').all(),
    ).toEqual([
      {
        dedupe_key: 'https://example.com/news?id=1',
        content_fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
        published_at_precision: 'exact',
        freshness_status: 'fresh',
      },
    ]);

    expect(rawItems.saveMany([candidate({ url: 'https://example.com/news?id=1' })])).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS count FROM raw_items').get()).toEqual({ count: 1 });
    db.close();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:run -- tests/server/storage/rawItemsRepository.test.ts`

Expected: FAIL because the metadata columns and return fields do not exist.

- [ ] **Step 3: Write minimal implementation**

Add `dedupe_key`, `content_fingerprint`, `published_at_precision`, `freshness_status` columns and a unique index on `raw_items(dedupe_key)`. Compute defaults in `rawItemsRepository.saveMany()` from canonical URL/native external id and `evaluateCandidateFreshness()`, then use `INSERT OR IGNORE`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:run -- tests/server/storage/rawItemsRepository.test.ts`

Expected: PASS.

### Task 3: 跨源事件去重和热度评分

**Files:**
- Modify: `src/server/analysis/dedupe.ts`
- Create: `src/server/analysis/heatScore.ts`
- Test: `tests/server/analysis/dedupe.test.ts`
- Test: `tests/server/analysis/heatScore.test.ts`

- [ ] **Step 1: Write the failing tests**

Add tests proving canonical URL ignores tracking params/mobile subdomain and groups the same canonical URL even when source titles differ. Add heat score tests proving fresh official high-engagement candidates outrank late community candidates and cross-source groups get a boost.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:run -- tests/server/analysis/dedupe.test.ts tests/server/analysis/heatScore.test.ts`

Expected: FAIL because grouping still includes title in the URL key and heat score module does not exist.

- [ ] **Step 3: Write minimal implementation**

Use URL/native id as the primary group key. Add `scoreCandidateHeat()` and `scoreGroupHeat()` with recency, engagement velocity, source trust, keyword strength, and cross-source evidence boost.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:run -- tests/server/analysis/dedupe.test.ts tests/server/analysis/heatScore.test.ts`

Expected: PASS.

### Task 4: 扫描服务统一 policy

**Files:**
- Modify: `src/server/scanner/scanService.ts`
- Test: `tests/server/scanner/scanService.test.ts`

- [ ] **Step 1: Write the failing tests**

Add one test that stores 24-48h `late` candidates but keeps them out of immediate analysis, and one test that drops `stale` and `unknown` candidates before storage.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:run -- tests/server/scanner/scanService.test.ts`

Expected: FAIL because scan service does not centrally apply freshness status.

- [ ] **Step 3: Write minimal implementation**

Normalize candidates after collection with `evaluateCandidateFreshness()`. Drop `stale` and `unknown`; save `fresh` and `late`; only send `fresh` candidates into analyzer. Sort groups by `scoreGroupHeat()` instead of raw collector score.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:run -- tests/server/scanner/scanService.test.ts`

Expected: PASS.

### Task 5: 调度默认值和全量验证

**Files:**
- Modify: `src/server/storage/defaultSources.ts`
- Test: `tests/server/storage/defaultSources.test.ts`

- [ ] **Step 1: Write the failing test**

Assert realtime sources use at least 60 minutes, Bilibili/Sogou/DuckDuckGo/arXiv use 60 minutes, and Tavily 48h backfill uses 360 minutes.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:run -- tests/server/storage/defaultSources.test.ts`

Expected: FAIL because some default sources still use 120/180/240/1440.

- [ ] **Step 3: Write minimal implementation**

Update default scan intervals and rename Tavily backfill config to a 48h delayed evidence source where appropriate.

- [ ] **Step 4: Run full verification**

Run: `npm run test:run`

Run: `npm run typecheck`

Expected: all tests and typecheck pass.
