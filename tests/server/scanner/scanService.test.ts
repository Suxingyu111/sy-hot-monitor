import { describe, expect, it, vi } from 'vitest';
import type { SourceCollectInput } from '../../../src/server/collector/sourceCollector';
import type { Collector } from '../../../src/server/collector/types';
import { createScanService } from '../../../src/server/scanner/scanService';
import {
  createDatabase,
  migrateDatabase,
  type AppDatabase,
} from '../../../src/server/storage/database';
import {
  createEventsRepository,
  type CreateEventInput,
} from '../../../src/server/storage/eventsRepository';
import { createKeywordsRepository } from '../../../src/server/storage/keywordsRepository';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';
import { createSourcesRepository } from '../../../src/server/storage/sourcesRepository';
import { createTopicsRepository } from '../../../src/server/storage/topicsRepository';

function createDueTavilySource(db: AppDatabase) {
  return createSourcesRepository(db).create({
    name: 'Tavily',
    type: 'search',
    platform: 'tavily',
    url: 'tavily://news',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    enabled: true,
  });
}

function createLegacyCollectorRegistry(collector: Collector) {
  return {
    collect: vi.fn(async ({ keyword }: SourceCollectInput) => {
      if (!keyword) {
        return { items: [], nextCursor: {} };
      }

      return {
        items: await collector.collect({
          keyword: {
            id: keyword.id,
            value: keyword.value,
          },
          recentHours: 2,
        }),
        nextCursor: {},
      };
    }),
  };
}

function createEventInput(
  overrides: Partial<CreateEventInput> = {},
): CreateEventInput {
  return {
    topicId: undefined,
    title: '历史热点事件',
    summary: '历史扫描已确认的热点事件。',
    eventType: 'product_update',
    confidence: 'high',
    heatScore: 80,
    spoofRisk: 'low',
    notificationLevel: 'immediate',
    status: 'active',
    evidence: [
      {
        rawItemId: undefined,
        url: 'https://example.com/history',
        title: 'History',
        reason: '历史来源',
      },
    ],
    analysisJson: { shouldNotify: true },
    ...overrides,
  };
}

describe('scan service', () => {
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
      createSourcesRepository(db).create({
        name: 'Disabled RSS',
        type: 'official',
        platform: 'rss',
        url: 'https://example.com/feed.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 60,
        enabled: false,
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
      vi.useRealTimers();
      db.close();
    }
  });

  it('force scans a requested source even when it is not due', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      const source = sources.create({
        name: 'Tavily',
        type: 'search',
        platform: 'tavily',
        url: 'tavily://news',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 60,
        enabled: true,
      });
      sources.markSuccess(source.id, {
        scannedAt: '2026-05-04T00:00:00.000Z',
        cursorJson: {},
      });
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({ items: [], nextCursor: {} }),
      };
      const analyzer = { analyze: vi.fn() };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce({ sourceId: source.id });

      expect(result.status).toBe('success');
      expect(collectorRegistry.collect).toHaveBeenCalledWith(expect.objectContaining({
        source: expect.objectContaining({ id: source.id }),
        keyword: expect.objectContaining({ value: 'OpenAI' }),
      }));
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('force scans all enabled sources even when they are not due', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      const firstSource = sources.create({
        name: 'Tavily',
        type: 'search',
        platform: 'tavily',
        url: 'tavily://news',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 60,
        enabled: true,
      });
      const secondSource = sources.create({
        name: 'HN',
        type: 'community',
        platform: 'hacker_news',
        url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
        authorityLevel: 'community',
        scanIntervalMinutes: 30,
        enabled: true,
      });
      sources.markSuccess(firstSource.id, {
        scannedAt: '2026-05-04T00:00:00.000Z',
        cursorJson: {},
      });
      sources.markSuccess(secondSource.id, {
        scannedAt: '2026-05-04T00:00:00.000Z',
        cursorJson: {},
      });
      createKeywordsRepository(db).create({
        value: 'DeepSeek',
        matchMode: 'semantic',
        enabled: true,
      });

      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({ items: [], nextCursor: {} }),
      };
      const analyzer = { analyze: vi.fn() };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce({ forceAllSources: true });

      expect(result.status).toBe('success');
      expect(collectorRegistry.collect).toHaveBeenCalledTimes(2);
      expect(collectorRegistry.collect).toHaveBeenCalledWith(expect.objectContaining({
        source: expect.objectContaining({ id: firstSource.id }),
        keyword: expect.objectContaining({ value: 'DeepSeek' }),
      }));
      expect(collectorRegistry.collect).toHaveBeenCalledWith(expect.objectContaining({
        source: expect.objectContaining({ id: secondSource.id }),
        keyword: expect.objectContaining({ value: 'DeepSeek' }),
      }));
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('scans platform-only feeds once even when keywords are enabled', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      const source = sources.create({
        name: 'Weibo Hot',
        type: 'community',
        platform: 'weibo_hot',
        url: 'https://weibo.com/ajax/statuses/hot_band',
        authorityLevel: 'community',
        scanIntervalMinutes: 60,
        configJson: {},
        enabled: true,
      });
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });
      createKeywordsRepository(db).create({
        value: 'Claude',
        matchMode: 'semantic',
        enabled: true,
      });

      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({ items: [], nextCursor: { hot: true } }),
      };
      const analyzer = { analyze: vi.fn() };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(collectorRegistry.collect).toHaveBeenCalledOnce();
      expect(collectorRegistry.collect).toHaveBeenCalledWith(expect.objectContaining({
        source: expect.objectContaining({ id: source.id }),
        keyword: undefined,
      }));
      expect(sources.list().find((item) => item.id === source.id)?.cursorJson).toEqual({
        hot: true,
      });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('passes accumulated source cursors between keyword-driven collector calls', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      const source = sources.create({
        name: 'X Early Signals',
        type: 'community',
        platform: 'x',
        url: 'x://recent-search',
        authorityLevel: 'community',
        scanIntervalMinutes: 15,
        configJson: {},
        cursorJson: { newestIdsByQuery: { existing: '50' } },
        enabled: true,
      });
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });
      createKeywordsRepository(db).create({
        value: 'Claude',
        matchMode: 'semantic',
        enabled: true,
      });

      const collectorRegistry = {
        collect: vi.fn(async ({ source: collectSource, keyword }: SourceCollectInput) => ({
          items: [],
          nextCursor: {
            newestIdsByQuery: {
              ...(collectSource.cursorJson.newestIdsByQuery as Record<string, string>),
              [keyword?.value ?? 'source-only']: keyword?.value === 'OpenAI' ? '101' : '202',
            },
          },
        })),
      };
      const analyzer = { analyze: vi.fn() };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(collectorRegistry.collect).toHaveBeenCalledTimes(2);
      const firstKeyword = collectorRegistry.collect.mock.calls[0]?.[0].keyword?.value;
      const firstCursorValue = firstKeyword === 'OpenAI' ? '101' : '202';
      expect(collectorRegistry.collect.mock.calls[1]?.[0].source.cursorJson).toEqual({
        newestIdsByQuery: {
          existing: '50',
          [firstKeyword ?? '']: firstCursorValue,
        },
      });
      expect(sources.list().find((item) => item.id === source.id)?.cursorJson).toEqual({
        newestIdsByQuery: {
          existing: '50',
          OpenAI: '101',
          Claude: '202',
        },
      });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('downgrades x-only early signals from immediate notifications to digest', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createSourcesRepository(db).create({
        name: 'X Early Signals',
        type: 'community',
        platform: 'x',
        url: 'x://recent-search',
        authorityLevel: 'community',
        scanIntervalMinutes: 15,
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
              sourceType: 'community',
              platform: 'x',
              authorityLevel: 'community',
              url: 'https://x.com/example/status/101',
              title: '@example: OpenAI launch rumor',
              content: 'OpenAI launch rumor',
              collectedAt: '2026-05-04T00:00:00.000Z',
              score: 1.4,
              rawJson: {},
            },
          ],
          nextCursor: {},
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'high',
          heatScore: 90,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: 'X 上出现早期发布信号。',
          evidence: ['X post'],
        }),
      };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(createEventsRepository(db).list({ limit: 10 })[0]?.notificationLevel).toBe('digest');
    } finally {
      db.close();
    }
  });

  it('keeps immediate notifications for high-reliability official x signals', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createSourcesRepository(db).create({
        name: 'X Official Signals',
        type: 'community',
        platform: 'x',
        url: 'x://trusted-accounts',
        authorityLevel: 'community',
        scanIntervalMinutes: 15,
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
              sourceType: 'community',
              platform: 'x',
              authorityLevel: 'community',
              url: 'https://x.com/OpenAI/status/201',
              title: '@OpenAI: ChatGPT Advanced Account Security',
              content: 'ChatGPT Advanced Account Security is available',
              collectedAt: '2026-05-04T00:00:00.000Z',
              score: 2.5,
              rawJson: {
                reliability: {
                  score: 100,
                  sourceTrustTier: 'official',
                  evidenceLevel: 'official_link',
                  minStoreScore: 45,
                  minAnalysisScore: 65,
                },
              },
            },
          ],
          nextCursor: {},
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'high',
          heatScore: 88,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: 'OpenAI 官方账号确认产品更新。',
          evidence: ['OpenAI official X post'],
        }),
      };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(1) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(createEventsRepository(db).list({ limit: 10 })[0]?.notificationLevel)
        .toBe('immediate');
    } finally {
      db.close();
    }
  });

  it('drops very low reliability x-only candidates before storage and analysis', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createSourcesRepository(db).create({
        name: 'X Discovery',
        type: 'community',
        platform: 'x',
        url: 'x://discovery-search',
        authorityLevel: 'community',
        scanIntervalMinutes: 15,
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
              sourceType: 'community',
              platform: 'x',
              authorityLevel: 'community',
              url: 'https://x.com/random/status/101',
              title: '@random: OpenAI rumor',
              content: 'OpenAI rumor with no evidence',
              collectedAt: '2026-05-04T00:00:00.000Z',
              score: 1,
              rawJson: {
                reliability: {
                  score: 30,
                  sourceTrustTier: 'unknown',
                  minStoreScore: 45,
                  minAnalysisScore: 65,
                },
              },
            },
          ],
          nextCursor: {},
        }),
      };
      const analyzer = { analyze: vi.fn() };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(0);
      expect(createRawItemsRepository(db).list()).toHaveLength(0);
      expect(analyzer.analyze).not.toHaveBeenCalled();
    } finally {
      db.close();
    }
  });

  it('stores medium reliability x candidates but keeps them out of event analysis', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createSourcesRepository(db).create({
        name: 'X Discovery',
        type: 'community',
        platform: 'x',
        url: 'x://discovery-search',
        authorityLevel: 'community',
        scanIntervalMinutes: 15,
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
              sourceType: 'community',
              platform: 'x',
              authorityLevel: 'community',
              url: 'https://x.com/verified/status/101',
              title: '@verified: OpenAI link',
              content: 'OpenAI link from a verified but untrusted account',
              collectedAt: '2026-05-04T00:00:00.000Z',
              score: 1,
              rawJson: {
                reliability: {
                  score: 55,
                  sourceTrustTier: 'verified',
                  minStoreScore: 45,
                  minAnalysisScore: 65,
                },
              },
            },
          ],
          nextCursor: {},
        }),
      };
      const analyzer = { analyze: vi.fn() };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(0);
      expect(createRawItemsRepository(db).list()).toHaveLength(1);
      expect(analyzer.analyze).not.toHaveBeenCalled();
    } finally {
      db.close();
    }
  });

  it('analyzes high-momentum medium-reliability x candidates as watch signals', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createSourcesRepository(db).create({
        name: 'X Discovery',
        type: 'community',
        platform: 'x',
        url: 'x://discovery-search',
        authorityLevel: 'community',
        scanIntervalMinutes: 15,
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
              sourceType: 'community',
              platform: 'x',
              authorityLevel: 'community',
              url: 'https://x.com/viral/status/101',
              title: '@viral: OpenAI link spreading fast',
              content: 'OpenAI link from a verified but untrusted account',
              collectedAt: '2026-05-04T00:00:00.000Z',
              score: 95,
              engagementJson: {
                likes: 20_000,
                replies: 3_000,
                retweets: 4_000,
                quotes: 800,
                views: 2_000_000,
                momentumScore: 95,
                priorityScore: 69,
              },
              rawJson: {
                reliability: {
                  score: 55,
                  sourceTrustTier: 'verified',
                  minStoreScore: 45,
                  minAnalysisScore: 65,
                },
                momentum: {
                  score: 95,
                  priorityScore: 69,
                  engagementPattern: 'fast_spreading',
                },
              },
            },
          ],
          nextCursor: {},
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'rumor_watch',
          confidence: 'medium',
          heatScore: 72,
          spoofRisk: 'medium',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: 'X 上有高传播但中等可信信号，需要观察。',
          evidence: ['High-momentum X post'],
        }),
      };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(1);
      expect(analyzer.analyze).toHaveBeenCalledOnce();
      const event = createEventsRepository(db).list({ limit: 10 })[0];
      expect(event).toMatchObject({
        eventType: 'rumor_watch',
        notificationLevel: 'digest',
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
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });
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
      vi.useRealTimers();
      db.close();
    }
  });

  it('does not probe unsupported x sources when no keywords are enabled', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      const source = sources.create({
        name: 'X placeholder',
        type: 'community',
        platform: 'x',
        url: 'x://recent-search',
        authorityLevel: 'community',
        scanIntervalMinutes: 10,
        enabled: true,
      });

      const collectorRegistry = {
        collect: vi.fn().mockRejectedValue(new Error('should not run')),
      };
      const analyzer = { analyze: vi.fn() };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(0);
      expect(collectorRegistry.collect).not.toHaveBeenCalled();
      expect(sources.list().find((item) => item.id === source.id)).toMatchObject({
        lastScannedAt: undefined,
        errorCount: 0,
        lastErrorMessage: '',
      });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('does not call registry when no enabled sources exist', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const collectorRegistry = {
        collect: vi.fn().mockRejectedValue(new Error('should not run')),
      };
      const analyzer = { analyze: vi.fn() };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(0);
      expect(collectorRegistry.collect).not.toHaveBeenCalled();
      expect(analyzer.analyze).not.toHaveBeenCalled();
      expect(notifier.notifyImmediateEvents).toHaveBeenCalledOnce();
    } finally {
      db.close();
    }
  });

  it('collects enabled standalone keywords with a two-hour news window and skips disabled keywords', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const keywords = createKeywordsRepository(db);
      const source = createDueTavilySource(db);
      const enabledKeyword = keywords.create({
        value: 'Claude Code',
        matchMode: 'semantic',
        enabled: true,
      });
      keywords.create({
        value: 'disabled keyword',
        matchMode: 'semantic',
        enabled: false,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            sourceType: 'search',
            url: 'https://example.com/claude-code',
            title: 'Claude Code ships a monitoring workflow',
            content: 'Release details',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.9,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'high',
          heatScore: 90,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: 'Claude Code 发布监控工作流。',
          evidence: ['搜索结果显示发布信息'],
        }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(1),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(collectorRegistry.collect).toHaveBeenCalledWith(expect.objectContaining({
        source: expect.objectContaining({ id: source.id }),
        keyword: expect.objectContaining({ value: 'Claude Code' }),
        recentHours: 2,
      }));
      expect(collector.collect).toHaveBeenCalledOnce();
      expect(collector.collect).toHaveBeenCalledWith({
        keyword: {
          id: enabledKeyword.id,
          value: 'Claude Code',
        },
        recentHours: 2,
      });
      expect(analyzer.analyze).toHaveBeenCalledWith(
        expect.objectContaining({
          topicName: 'Claude Code',
          keywords: ['Claude Code'],
        }),
      );
    } finally {
      db.close();
    }
  });

  it('collects candidates, analyzes groups, and stores events', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueTavilySource(db);
      const topic = createTopicsRepository(db).create({
        name: 'AI 编程',
        description: 'coding tools',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'Cursor',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            url: 'https://example.com/cursor',
            title: 'Cursor ships new agent mode',
            content: 'Release details',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.9,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'high',
          heatScore: 90,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: 'Cursor 发布新 Agent 能力。',
          evidence: ['搜索结果显示发布信息'],
        }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(1),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(1);
      expect(result.notificationCount).toBe(1);

      const event = createEventsRepository(db).list({ limit: 10 })[0];
      expect(event.evidence[0]?.rawItemId).toMatch(/^raw_/);
    } finally {
      db.close();
    }
  });

  it('does not create duplicate events for the same candidate group across scan runs', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const source = createDueTavilySource(db);
      const topic = createTopicsRepository(db).create({
        name: 'AI 编程',
        description: 'coding tools',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'Cursor',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            url: 'https://example.com/cursor',
            title: 'Cursor ships new agent mode',
            content: 'Release details',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.9,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'high',
          heatScore: 90,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: 'Cursor 发布新 Agent 能力。',
          evidence: ['搜索结果显示发布信息'],
        }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });

      const firstResult = await service.runOnce({ sourceId: source.id });
      const secondResult = await service.runOnce({ sourceId: source.id });

      expect(firstResult.status).toBe('success');
      expect(firstResult.candidateCount).toBe(1);
      expect(firstResult.eventCount).toBe(1);

      expect(secondResult.status).toBe('success');
      expect(secondResult.candidateCount).toBe(1);
      expect(secondResult.eventCount).toBe(0);
      expect(createEventsRepository(db).list({ limit: 10 })).toHaveLength(1);
      expect(analyzer.analyze).toHaveBeenCalledOnce();
      expect(notifier.notifyImmediateEvents).toHaveBeenCalledTimes(2);
    } finally {
      db.close();
    }
  });

  it('skips a duplicate group key even when the existing event is older than the latest 1000 events', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      vi.useFakeTimers();
      createDueTavilySource(db);

      const topic = createTopicsRepository(db).create({
        name: 'AI 编程',
        description: 'coding tools',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'Cursor',
        matchMode: 'semantic',
        enabled: true,
      });

      const groupKey = `${topic.id}:https://example.com/cursor:cursor ships new agent mode`;
      const events = createEventsRepository(db);

      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      events.createEvent(
        createEventInput({
          topicId: topic.id,
          title: 'Cursor ships new agent mode',
          analysisJson: { shouldNotify: true, groupKey },
        }),
      );

      vi.setSystemTime(new Date('2026-01-02T00:00:00.000Z'));
      for (let index = 0; index < 1001; index += 1) {
        events.createEvent(
          createEventInput({
            topicId: topic.id,
            title: `其它历史事件 ${index}`,
            analysisJson: {
              shouldNotify: true,
              groupKey: `${topic.id}:https://example.com/history-${index}:history`,
            },
          }),
        );
      }

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            url: 'https://example.com/cursor',
            title: 'Cursor ships new agent mode',
            content: 'Release details',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.9,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'high',
          heatScore: 90,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: 'Cursor 发布新 Agent 能力。',
          evidence: ['搜索结果显示发布信息'],
        }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(0);
      expect(analyzer.analyze).not.toHaveBeenCalled();
      expect(
        events
          .list({ limit: 2000 })
          .filter((event) => event.analysisJson.groupKey === groupKey),
      ).toHaveLength(1);
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('does not store partial events when a later group analysis fails', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueTavilySource(db);
      const topic = createTopicsRepository(db).create({
        name: 'AI 编程',
        description: 'coding tools',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'Cursor',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            url: 'https://example.com/cursor-agent',
            title: 'Cursor ships new agent mode',
            content: 'Release details',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.9,
            rawJson: {},
          },
          {
            topicId: topic.id,
            sourceType: 'search',
            url: 'https://example.com/cursor-pricing',
            title: 'Cursor changes team pricing',
            content: 'Pricing details',
            collectedAt: '2026-05-03T00:01:00.000Z',
            score: 0.8,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi
          .fn()
          .mockResolvedValueOnce({
            isRelevant: true,
            eventType: 'product_update',
            confidence: 'high',
            heatScore: 90,
            spoofRisk: 'low',
            shouldNotify: true,
            notificationLevel: 'immediate',
            summary: 'Cursor 发布新 Agent 能力。',
            evidence: ['搜索结果显示发布信息'],
          })
          .mockRejectedValueOnce(new Error('analysis failed')),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('failed');
      expect(createEventsRepository(db).list({ limit: 10 })).toEqual([]);
      expect(notifier.notifyImmediateEvents).not.toHaveBeenCalled();
    } finally {
      db.close();
    }
  });

  it('keeps scanned articles when OpenRouter analysis fails for a group', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueTavilySource(db);
      const topic = createTopicsRepository(db).create({
        name: 'AI 编程',
        description: 'coding tools',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'Cursor',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            url: 'https://example.com/cursor-agent',
            title: 'Cursor ships new agent mode',
            content: 'Release details',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.9,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi.fn().mockRejectedValue(new Error('OpenRouter 返回错误：503 Provider returned error')),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(0);
      expect(result.notificationCount).toBe(0);
      expect(result.errorMessage).toBe('');
      expect(createEventsRepository(db).list({ limit: 10 })).toEqual([]);
      expect(notifier.notifyImmediateEvents).toHaveBeenCalledOnce();
    } finally {
      db.close();
    }
  });

  it('limits each scan to the highest scoring candidate groups', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueTavilySource(db);
      const topic = createTopicsRepository(db).create({
        name: 'AI 编程',
        description: 'coding tools',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'Cursor',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue(
          Array.from({ length: 6 }, (_, index) => ({
            topicId: topic.id,
            sourceType: 'search',
            url: `https://example.com/cursor-${index}`,
            title: `Cursor 热点事件 ${index}`,
            content: `Release details ${index}`,
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: index / 10,
            rawJson: {},
          })),
        ),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'high',
          heatScore: 90,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: 'Cursor 发布新 Agent 能力。',
          evidence: ['搜索结果显示发布信息'],
        }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(3),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(6);
      expect(result.eventCount).toBe(3);
      expect(analyzer.analyze).toHaveBeenCalledTimes(3);
      expect(analyzer.analyze.mock.calls.map(([input]) => input.groupTitle)).toEqual([
        'Cursor 热点事件 5',
        'Cursor 热点事件 4',
        'Cursor 热点事件 3',
      ]);
      expect(createEventsRepository(db).list({ limit: 10 })).toHaveLength(3);
    } finally {
      db.close();
    }
  });

  it('skips irrelevant analyses even when notification level is immediate', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueTavilySource(db);
      const topic = createTopicsRepository(db).create({
        name: 'AI 编程',
        description: 'coding tools',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'Cursor',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            url: 'https://example.com/unrelated',
            title: 'Unrelated tool launches a feature',
            content: 'Not about Cursor',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.7,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: false,
          eventType: 'product_update',
          confidence: 'high',
          heatScore: 95,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: '不相关内容。',
          evidence: ['分析器异常给出了通知级别'],
        }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(0);
      expect(result.notificationCount).toBe(0);
      expect(notifier.notifyImmediateEvents).toHaveBeenCalledOnce();
      expect(createEventsRepository(db).list({ limit: 10 })).toEqual([]);
    } finally {
      db.close();
    }
  });
});
