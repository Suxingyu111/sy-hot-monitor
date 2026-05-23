import { describe, expect, it, vi } from 'vitest';
import { groupCandidates } from '../../../src/server/analysis/dedupe';
import type { SourceCollectInput } from '../../../src/server/collector/sourceCollector';
import type { Collector } from '../../../src/server/collector/types';
import { createScanService } from '../../../src/server/scanner/scanService';
import {
  createDatabase,
  migrateDatabase,
  type AppDatabase,
} from '../../../src/server/storage/database';
import { createCandidateGroupsRepository } from '../../../src/server/storage/candidateGroupsRepository';
import {
  createEventsRepository,
  type CreateEventInput,
} from '../../../src/server/storage/eventsRepository';
import { createKeywordsRepository } from '../../../src/server/storage/keywordsRepository';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';
import { createRawItemEnrichmentsRepository } from '../../../src/server/storage/rawItemEnrichmentsRepository';
import { createSourcesRepository } from '../../../src/server/storage/sourcesRepository';
import { createTopicsRepository } from '../../../src/server/storage/topicsRepository';
import type { RawCandidate } from '../../../src/shared/types';

function createDueSearchSource(db: AppDatabase) {
  return createSourcesRepository(db).create({
    name: 'Search RSS',
    type: 'search',
    platform: 'search_rss',
    url: 'https://www.bing.com/news/search',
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

function freshPublishedAt(): string {
  return new Date().toISOString();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((innerResolve, innerReject) => {
    resolve = innerResolve;
    reject = innerReject;
  });

  return { promise, resolve, reject };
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
              publishedAt: freshPublishedAt(),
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
        recentHours: 24,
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
        name: 'Search RSS',
        type: 'search',
        platform: 'search_rss',
        url: 'https://www.bing.com/news/search',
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
        name: 'Search RSS',
        type: 'search',
        platform: 'search_rss',
        url: 'https://www.bing.com/news/search',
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

  it('collects multiple due sources concurrently and records running progress', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      const firstSource = sources.create({
        name: 'Search RSS',
        type: 'search',
        platform: 'search_rss',
        url: 'https://www.bing.com/news/search',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 60,
        enabled: true,
      });
      const secondSource = sources.create({
        name: 'SearXNG',
        type: 'search',
        platform: 'searxng',
        url: 'https://search.example.com/search',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 60,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const firstCollection = deferred<{
        items: [];
        nextCursor: Record<string, unknown>;
      }>();
      const secondCollection = deferred<{
        items: [];
        nextCursor: Record<string, unknown>;
      }>();
      const collectorRegistry = {
        collect: vi.fn(({ source }: SourceCollectInput) => {
          if (source.id === firstSource.id) {
            return firstCollection.promise;
          }

          if (source.id === secondSource.id) {
            return secondCollection.promise;
          }

          throw new Error(`Unexpected source ${source.id}`);
        }),
      };
      const analyzer = { analyze: vi.fn() };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const runPromise = service.runOnce();
      let assertionError: unknown;

      try {
        await Promise.resolve();
        await Promise.resolve();

        expect(collectorRegistry.collect).toHaveBeenCalledTimes(2);
        expect(
          db.prepare(
            `SELECT
              status,
              phase,
              total_sources,
              completed_sources,
              total_keywords,
              completed_keywords,
              total_collect_tasks,
              completed_collect_tasks
            FROM scan_runs`,
          ).get(),
        ).toMatchObject({
          status: 'running',
          phase: 'collecting',
          total_sources: 2,
          completed_sources: 0,
          total_keywords: 2,
          completed_keywords: 0,
          total_collect_tasks: 2,
          completed_collect_tasks: 0,
        });

        firstCollection.resolve({ items: [], nextCursor: { first: true } });
        await Promise.resolve();
        await Promise.resolve();

        expect(
          db.prepare(
            `SELECT
              completed_sources,
              completed_keywords,
              completed_collect_tasks
            FROM scan_runs`,
          ).get(),
        ).toMatchObject({
          completed_sources: 1,
          completed_keywords: 1,
          completed_collect_tasks: 1,
        });
      } catch (error) {
        assertionError = error;
      } finally {
        firstCollection.resolve({ items: [], nextCursor: { first: true } });
        secondCollection.resolve({ items: [], nextCursor: { second: true } });
      }

      const result = await runPromise;
      if (assertionError) {
        throw assertionError;
      }

      expect(result.status).toBe('success');
      expect(result.phase).toBe('finished');
      expect(result.completedSources).toBe(2);
      expect(result.completedKeywords).toBe(2);
      expect(result.completedCollectTasks).toBe(2);
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('scans Weibo search once per enabled keyword', async () => {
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
        configJson: { mode: 'search' },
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
      expect(collectorRegistry.collect).toHaveBeenCalledTimes(2);
      expect(collectorRegistry.collect).toHaveBeenCalledWith(expect.objectContaining({
        source: expect.objectContaining({ id: source.id }),
        keyword: expect.objectContaining({ value: 'OpenAI' }),
      }));
      expect(collectorRegistry.collect).toHaveBeenCalledWith(expect.objectContaining({
        source: expect.objectContaining({ id: source.id }),
        keyword: expect.objectContaining({ value: 'Claude' }),
      }));
      expect(sources.list().find((item) => item.id === source.id)?.cursorJson).toEqual({
        hot: true,
      });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('stores late candidates as delayed evidence but keeps them out of realtime analysis', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-04T12:00:00.000Z'));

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
          items: [
            {
              sourceType: 'search',
              platform: 'search_rss',
              authorityLevel: 'trusted',
              url: 'https://example.com/late-openai',
              title: 'OpenAI released a model yesterday',
              content: 'Delayed search index result',
              publishedAt: '2026-05-03T05:00:00.000Z',
              collectedAt: '2026-05-04T12:00:00.000Z',
              score: 0.8,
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
          confidence: 'medium',
          heatScore: 55,
          spoofRisk: 'low',
          shouldNotify: false,
          notificationLevel: 'digest',
          summary: 'Late evidence',
          evidence: ['late'],
        }),
      };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(0);
      expect(analyzer.analyze).not.toHaveBeenCalled();
      expect(
        db.prepare('SELECT freshness_status FROM raw_items').get(),
      ).toEqual({ freshness_status: 'late' });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('enriches collected candidates before saving and stores enrichment summaries', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-06T10:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const collectedCandidate = {
        sourceType: 'search' as const,
        platform: 'search_rss' as const,
        authorityLevel: 'trusted' as const,
        url: 'https://example.com/openai-enriched',
        title: 'Collector title',
        content: 'Collector summary',
        publishedAt: '2026-05-06T09:50:00.000Z',
        collectedAt: '2026-05-06T10:00:00.000Z',
        score: 0.8,
        rawJson: {},
      };
      const enrichedCandidate = {
        ...collectedCandidate,
        title: 'Enriched title',
        content: 'Full enriched article text',
        publishedAt: '2026-05-06T09:45:00.000Z',
      };
      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({
          items: [collectedCandidate],
          nextCursor: {},
        }),
      };
      const contentEnricher = {
        enrich: vi.fn().mockResolvedValue({
          candidate: enrichedCandidate,
          enrichment: {
            canonicalUrl: 'https://example.com/openai-enriched',
            resolvedUrl: 'https://example.com/openai-enriched?utm=removed',
            extractedTitle: 'Enriched title',
            excerpt: 'Full enriched article text',
            fullText: 'Full enriched article text',
            author: 'Example Author',
            siteName: 'Example News',
            publishedAt: '2026-05-06T09:45:00.000Z',
            publishedAtSource: 'meta',
            status: 'success' as const,
            fetchedAt: '2026-05-06T10:00:00.000Z',
            contentFingerprint: 'fingerprint-enriched',
          },
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'medium',
          heatScore: 60,
          spoofRisk: 'low',
          shouldNotify: false,
          notificationLevel: 'digest',
          summary: 'OpenAI enriched digest.',
          evidence: ['enriched article'],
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
      expect(contentEnricher.enrich).toHaveBeenCalledWith(expect.objectContaining({
        title: 'Collector title',
        content: 'Collector summary',
        publishedAt: '2026-05-06T09:50:00.000Z',
      }));
      const [savedCandidate] = createRawItemsRepository(db).list();
      expect(savedCandidate).toMatchObject({
        title: 'Enriched title',
        summary: 'Full enriched article text',
        publishedAt: '2026-05-06T09:45:00.000Z',
      });
      const summaries = createRawItemEnrichmentsRepository(db).findSummaryByRawItemIds([
        savedCandidate?.id ?? '',
      ]);
      expect(summaries.get(savedCandidate?.id ?? '')).toMatchObject({
        author: 'Example Author',
        status: 'success',
      });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('keeps candidates when one enrichment fails and stores failed enrichment summary', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-06T10:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      const source = createDueSearchSource(db);
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const failedCandidate = {
        sourceType: 'search' as const,
        platform: 'search_rss' as const,
        authorityLevel: 'trusted' as const,
        url: 'https://example.com/openai-original',
        title: 'Original collector title',
        content: 'Original collector summary',
        publishedAt: '2026-05-06T09:50:00.000Z',
        collectedAt: '2026-05-06T10:00:00.000Z',
        score: 0.8,
        rawJson: {},
      };
      const successfulCandidate = {
        sourceType: 'search' as const,
        platform: 'search_rss' as const,
        authorityLevel: 'trusted' as const,
        url: 'https://example.com/openai-success',
        title: 'Success collector title',
        content: 'Success collector summary',
        publishedAt: '2026-05-06T09:48:00.000Z',
        collectedAt: '2026-05-06T10:00:00.000Z',
        score: 0.75,
        rawJson: {},
      };
      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({
          items: [failedCandidate, successfulCandidate],
          nextCursor: {},
        }),
      };
      const contentEnricher = {
        enrich: vi.fn(async (candidate: typeof failedCandidate) => {
          if (candidate.url === failedCandidate.url) {
            throw new Error('fetch exploded');
          }

          return {
            candidate: {
              ...candidate,
              title: 'Successfully enriched title',
              content: 'Successfully enriched full text',
              publishedAt: '2026-05-06T09:40:00.000Z',
            },
            enrichment: {
              canonicalUrl: candidate.url,
              extractedTitle: 'Successfully enriched title',
              fullText: 'Successfully enriched full text',
              author: 'Success Author',
              publishedAt: '2026-05-06T09:40:00.000Z',
              publishedAtSource: 'meta',
              status: 'success' as const,
              fetchedAt: '2026-05-06T10:00:00.000Z',
              metadataJson: {},
            },
          };
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'medium',
          heatScore: 60,
          spoofRisk: 'low',
          shouldNotify: false,
          notificationLevel: 'digest',
          summary: 'OpenAI digest.',
          evidence: ['article'],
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
      expect(result.candidateCount).toBe(2);
      expect(sources.list().find((item) => item.id === source.id)).toMatchObject({
        lastSuccessAt: '2026-05-06T10:00:00.000Z',
        errorCount: 0,
        lastErrorMessage: '',
      });

      const savedCandidates = createRawItemsRepository(db).list();
      expect(savedCandidates).toHaveLength(2);
      const savedFailedCandidate = savedCandidates.find(
        (candidate) => candidate.url === failedCandidate.url,
      );
      const savedSuccessfulCandidate = savedCandidates.find(
        (candidate) => candidate.url === successfulCandidate.url,
      );
      expect(savedFailedCandidate).toMatchObject({
        title: 'Original collector title',
        summary: 'Original collector summary',
        publishedAt: '2026-05-06T09:50:00.000Z',
      });
      expect(savedSuccessfulCandidate).toMatchObject({
        title: 'Successfully enriched title',
        summary: 'Successfully enriched full text',
        publishedAt: '2026-05-06T09:40:00.000Z',
      });

      const summaries = createRawItemEnrichmentsRepository(db).findSummaryByRawItemIds(
        savedCandidates.map((candidate) => candidate.id),
      );
      expect(summaries.get(savedFailedCandidate?.id ?? '')).toMatchObject({
        status: 'fetch_failed',
        errorMessage: 'fetch exploded',
      });
      expect(summaries.get(savedSuccessfulCandidate?.id ?? '')).toMatchObject({
        status: 'success',
        author: 'Success Author',
      });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('keeps enrichment matched to the inserted candidate when duplicate URLs are ignored', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-06T10:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const duplicateUrl = 'https://example.com/openai-duplicate';
      const firstCandidate = {
        sourceType: 'search' as const,
        platform: 'search_rss' as const,
        authorityLevel: 'trusted' as const,
        url: duplicateUrl,
        title: 'First collector title',
        content: 'First collector summary',
        publishedAt: '2026-05-06T09:50:00.000Z',
        collectedAt: '2026-05-06T10:00:00.000Z',
        score: 0.8,
        rawJson: {},
      };
      const secondCandidate = {
        ...firstCandidate,
        title: 'Second collector title',
        content: 'Second collector summary',
        score: 0.7,
      };
      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({
          items: [firstCandidate, secondCandidate],
          nextCursor: {},
        }),
      };
      const contentEnricher = {
        enrich: vi.fn(async (candidate: typeof firstCandidate) => {
          const isFirst = candidate.title === firstCandidate.title;
          return {
            candidate: {
              ...candidate,
              title: isFirst ? 'First enriched title' : 'Second enriched title',
              content: isFirst ? 'First enriched full text' : 'Second enriched full text',
            },
            enrichment: {
              canonicalUrl: candidate.url,
              extractedTitle: isFirst ? 'First enriched title' : 'Second enriched title',
              fullText: isFirst ? 'First enriched full text' : 'Second enriched full text',
              author: isFirst ? 'First Author' : 'Second Author',
              status: 'success' as const,
              fetchedAt: '2026-05-06T10:00:00.000Z',
              metadataJson: {},
            },
          };
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'medium',
          heatScore: 60,
          spoofRisk: 'low',
          shouldNotify: false,
          notificationLevel: 'digest',
          summary: 'Duplicate URL digest.',
          evidence: ['article'],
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
      expect(result.candidateCount).toBe(1);
      const [savedCandidate] = createRawItemsRepository(db).list();
      expect(savedCandidate).toMatchObject({
        title: 'First enriched title',
        summary: 'First enriched full text',
      });
      const summaries = createRawItemEnrichmentsRepository(db).findSummaryByRawItemIds([
        savedCandidate?.id ?? '',
      ]);
      expect(summaries.get(savedCandidate?.id ?? '')).toMatchObject({
        author: 'First Author',
        extractedTitle: 'First enriched title',
      });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('matches enrichment to the fresh duplicate when the first duplicate becomes stale after enrichment', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-06T10:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const duplicateUrl = 'https://example.com/openai-filtered-duplicate';
      const firstCandidate = {
        sourceType: 'search' as const,
        platform: 'search_rss' as const,
        authorityLevel: 'trusted' as const,
        url: duplicateUrl,
        title: 'First collector title',
        content: 'First collector summary',
        publishedAt: '2026-05-06T09:50:00.000Z',
        collectedAt: '2026-05-06T10:00:00.000Z',
        score: 0.8,
        rawJson: {},
      };
      const secondCandidate = {
        ...firstCandidate,
        title: 'Second collector title',
        content: 'Second collector summary',
        score: 0.7,
      };
      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({
          items: [firstCandidate, secondCandidate],
          nextCursor: {},
        }),
      };
      const contentEnricher = {
        enrich: vi.fn(async (candidate: typeof firstCandidate) => {
          const isFirst = candidate.title === firstCandidate.title;
          return {
            candidate: {
              ...candidate,
              title: isFirst ? 'Stale enriched title' : 'Fresh enriched title',
              content: isFirst ? 'Stale enriched full text' : 'Fresh enriched full text',
              publishedAt: isFirst
                ? '2026-05-01T10:00:00.000Z'
                : '2026-05-06T09:45:00.000Z',
            },
            enrichment: {
              canonicalUrl: candidate.url,
              extractedTitle: isFirst ? 'Stale enriched title' : 'Fresh enriched title',
              fullText: isFirst ? 'Stale enriched full text' : 'Fresh enriched full text',
              author: isFirst ? 'Stale Author' : 'Fresh Author',
              publishedAt: isFirst
                ? '2026-05-01T10:00:00.000Z'
                : '2026-05-06T09:45:00.000Z',
              publishedAtSource: 'meta',
              status: 'success' as const,
              fetchedAt: '2026-05-06T10:00:00.000Z',
              metadataJson: {},
            },
          };
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'medium',
          heatScore: 60,
          spoofRisk: 'low',
          shouldNotify: false,
          notificationLevel: 'digest',
          summary: 'Fresh duplicate digest.',
          evidence: ['article'],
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
      expect(result.candidateCount).toBe(1);
      const [savedCandidate] = createRawItemsRepository(db).list();
      expect(savedCandidate).toMatchObject({
        title: 'Fresh enriched title',
        summary: 'Fresh enriched full text',
        publishedAt: '2026-05-06T09:45:00.000Z',
      });
      const summaries = createRawItemEnrichmentsRepository(db).findSummaryByRawItemIds([
        savedCandidate?.id ?? '',
      ]);
      expect(summaries.get(savedCandidate?.id ?? '')).toMatchObject({
        author: 'Fresh Author',
        extractedTitle: 'Fresh enriched title',
      });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('limits concurrent candidate enrichment for one source', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-06T10:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);
    let runPromise: ReturnType<ReturnType<typeof createScanService>['runOnce']> | undefined;
    const enrichments: Array<ReturnType<typeof deferred<void>>> = [];

    try {
      createDueSearchSource(db);
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const candidates = Array.from({ length: 5 }, (_, index) => ({
        sourceType: 'search' as const,
        platform: 'search_rss' as const,
        authorityLevel: 'trusted' as const,
        url: `https://example.com/openai-concurrency-${index}`,
        title: `Collector title ${index}`,
        content: `Collector summary ${index}`,
        publishedAt: '2026-05-06T09:50:00.000Z',
        collectedAt: '2026-05-06T10:00:00.000Z',
        score: 0.8,
        rawJson: {},
      }));
      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({
          items: candidates,
          nextCursor: {},
        }),
      };
      enrichments.push(...candidates.map(() => deferred<void>()));
      let active = 0;
      let maxActive = 0;
      const contentEnricher = {
        enrich: vi.fn(async (candidate: (typeof candidates)[number]) => {
          const index = candidates.findIndex((item) => item.url === candidate.url);
          active += 1;
          maxActive = Math.max(maxActive, active);

          try {
            await enrichments[index]?.promise;
          } finally {
            active -= 1;
          }

          return {
            candidate: {
              ...candidate,
              title: `Enriched ${candidate.title}`,
              content: `Enriched ${candidate.content}`,
            },
            enrichment: {
              canonicalUrl: candidate.url,
              extractedTitle: `Enriched ${candidate.title}`,
              fullText: `Enriched ${candidate.content}`,
              author: `Author ${index}`,
              status: 'success' as const,
              fetchedAt: '2026-05-06T10:00:00.000Z',
              metadataJson: {},
            },
          };
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'medium',
          heatScore: 60,
          spoofRisk: 'low',
          shouldNotify: false,
          notificationLevel: 'digest',
          summary: 'Concurrency digest.',
          evidence: ['article'],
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
      runPromise = service.runOnce();

      await Promise.resolve();
      await Promise.resolve();

      expect(contentEnricher.enrich).toHaveBeenCalledTimes(4);
      expect(maxActive).toBeLessThanOrEqual(4);

      enrichments[0]?.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(contentEnricher.enrich).toHaveBeenCalledTimes(5);
      expect(maxActive).toBeLessThanOrEqual(4);

      for (const enrichment of enrichments) {
        enrichment.resolve();
      }

      const result = await runPromise;

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(5);
      expect(createRawItemsRepository(db).list()).toHaveLength(5);
      expect(maxActive).toBeLessThanOrEqual(4);
    } finally {
      for (const enrichment of enrichments) {
        enrichment.resolve();
      }
      await runPromise?.catch(() => undefined);
      vi.useRealTimers();
      db.close();
    }
  });

  it('limits candidate enrichment concurrency across all source workers', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    let runPromise: ReturnType<ReturnType<typeof createScanService>['runOnce']> | undefined;
    const startedEnrichments: Array<ReturnType<typeof deferred<void>>> = [];

    try {
      const firstSource = createDueSearchSource(db);
      const secondSource = createDueSearchSource(db);
      const freshTimestamp = freshPublishedAt();
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const candidatesBySource = new Map([
        [
          firstSource.id,
          Array.from({ length: 4 }, (_, index) => ({
            sourceType: 'search' as const,
            platform: 'search_rss' as const,
            authorityLevel: 'trusted' as const,
            url: `https://example.com/global-source-a-${index}`,
            title: `Source A collector title ${index}`,
            content: `Source A collector summary ${index}`,
            publishedAt: freshTimestamp,
            collectedAt: freshTimestamp,
            score: 0.8,
            rawJson: {},
          })),
        ],
        [
          secondSource.id,
          Array.from({ length: 4 }, (_, index) => ({
            sourceType: 'search' as const,
            platform: 'search_rss' as const,
            authorityLevel: 'trusted' as const,
            url: `https://example.com/global-source-b-${index}`,
            title: `Source B collector title ${index}`,
            content: `Source B collector summary ${index}`,
            publishedAt: freshTimestamp,
            collectedAt: freshTimestamp,
            score: 0.8,
            rawJson: {},
          })),
        ],
      ]);
      const collectorRegistry = {
        collect: vi.fn(async ({ source }: SourceCollectInput) => ({
          items: candidatesBySource.get(source.id) ?? [],
          nextCursor: {},
        })),
      };
      let active = 0;
      let maxActive = 0;
      const contentEnricher = {
        enrich: vi.fn(async (candidate: RawCandidate) => {
          const gate = deferred<void>();
          startedEnrichments.push(gate);
          active += 1;
          maxActive = Math.max(maxActive, active);

          try {
            await gate.promise;
          } finally {
            active -= 1;
          }

          return {
            candidate: {
              ...candidate,
              title: `Enriched ${candidate.title}`,
              content: `Enriched ${candidate.content}`,
            },
            enrichment: {
              canonicalUrl: candidate.url,
              extractedTitle: `Enriched ${candidate.title}`,
              fullText: `Enriched ${candidate.content}`,
              status: 'success' as const,
              fetchedAt: '2026-05-06T10:00:00.000Z',
              metadataJson: {},
            },
          };
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'medium',
          heatScore: 60,
          spoofRisk: 'low',
          shouldNotify: false,
          notificationLevel: 'digest',
          summary: 'Global concurrency digest.',
          evidence: ['article'],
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
      runPromise = service.runOnce();

      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(contentEnricher.enrich).toHaveBeenCalledTimes(4);
      expect(maxActive).toBeLessThanOrEqual(4);

      for (const enrichment of startedEnrichments.slice(0, 4)) {
        enrichment.resolve();
      }
      for (let flushCount = 0; flushCount < 20; flushCount += 1) {
        if (contentEnricher.enrich.mock.calls.length >= 8) break;
        await Promise.resolve();
      }

      expect(contentEnricher.enrich).toHaveBeenCalledTimes(8);
      expect(maxActive).toBeLessThanOrEqual(4);

      for (const enrichment of startedEnrichments) {
        enrichment.resolve();
      }

      const result = await runPromise;

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(8);
      expect(createRawItemsRepository(db).list()).toHaveLength(8);
      expect(maxActive).toBeLessThanOrEqual(4);
    } finally {
      for (const enrichment of startedEnrichments) {
        enrichment.resolve();
      }
      await runPromise?.catch(() => undefined);
      db.close();
    }
  });

  it('stores enrichment summaries for raw items that already existed before a duplicate scan', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-06T10:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const duplicateCandidate = {
        sourceType: 'search' as const,
        platform: 'search_rss' as const,
        authorityLevel: 'trusted' as const,
        url: 'https://example.com/already-saved',
        title: 'Already saved collector title',
        content: 'Already saved collector summary',
        publishedAt: '2026-05-06T09:50:00.000Z',
        collectedAt: '2026-05-06T09:55:00.000Z',
        score: 0.8,
        rawJson: {},
      };
      const [existingRawItem] = createRawItemsRepository(db).saveMany([duplicateCandidate]);
      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({
          items: [
            {
              ...duplicateCandidate,
              title: 'Duplicate collector title',
              collectedAt: '2026-05-06T10:00:00.000Z',
            },
          ],
          nextCursor: {},
        }),
      };
      const contentEnricher = {
        enrich: vi.fn(async (candidate: typeof duplicateCandidate) => ({
          candidate: {
            ...candidate,
            title: 'Duplicate enriched title',
            content: 'Duplicate enriched full text',
          },
          enrichment: {
            canonicalUrl: candidate.url,
            extractedTitle: 'Duplicate enriched title',
            fullText: 'Duplicate enriched full text',
            author: 'Duplicate Author',
            status: 'success' as const,
            fetchedAt: '2026-05-06T10:00:00.000Z',
            metadataJson: {},
          },
        })),
      };
      const analyzer = { analyze: vi.fn() };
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
      expect(result.candidateCount).toBe(0);
      expect(analyzer.analyze).not.toHaveBeenCalled();
      const summaries = createRawItemEnrichmentsRepository(db).findSummaryByRawItemIds([
        existingRawItem?.id ?? '',
      ]);
      expect(summaries.get(existingRawItem?.id ?? '')).toMatchObject({
        status: 'success',
        author: 'Duplicate Author',
        extractedTitle: 'Duplicate enriched title',
      });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('drops stale and unknown-time candidates before storage', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-04T12:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      createKeywordsRepository(db).create({
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({
          items: [
            {
              sourceType: 'search',
              platform: 'search_rss',
              authorityLevel: 'trusted',
              url: 'https://example.com/stale-openai',
              title: 'Old OpenAI announcement',
              content: 'Too old for realtime scan',
              publishedAt: '2026-05-01T12:00:00.000Z',
              collectedAt: '2026-05-04T12:00:00.000Z',
              score: 0.8,
              rawJson: {},
            },
            {
              sourceType: 'search',
              platform: 'duckduckgo_lite',
              authorityLevel: 'community',
              url: 'https://example.com/unknown-openai',
              title: 'OpenAI page without date',
              content: 'No publish date',
              collectedAt: '2026-05-04T12:00:00.000Z',
              score: 0.4,
              rawJson: {},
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
              publishedAt: freshPublishedAt(),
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
              publishedAt: freshPublishedAt(),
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

  it('caps immediate notifications to digest when evidence grade is below trusted evidence', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createSourcesRepository(db).create({
        name: 'Community Signal',
        type: 'community',
        platform: 'weibo_hot',
        url: 'https://weibo.com/ajax/statuses/hot_band',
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
              platform: 'weibo_hot',
              authorityLevel: 'community',
              url: 'https://weibo.com/detail/low-evidence',
              title: 'OpenAI 爆料 免费 内测资格',
              content: 'OpenAI 爆料 免费 内测资格',
              publishedAt: freshPublishedAt(),
              collectedAt: '2026-05-04T00:00:00.000Z',
              score: 80,
              engagementJson: { rawHot: 200000 },
              rawJson: { keywordValue: 'OpenAI' },
            },
          ],
          nextCursor: {},
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'community_watch',
          confidence: 'high',
          heatScore: 95,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: '社区平台出现高热但证据等级较低的传闻。',
          evidence: ['community post'],
        }),
      };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();
      const event = createEventsRepository(db).list({ limit: 10 })[0];

      expect(result.status).toBe('success');
      expect(event?.analysisJson.evidenceGrade).toBe('D');
      expect(event?.notificationLevel).toBe('digest');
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
              publishedAt: freshPublishedAt(),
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
              publishedAt: freshPublishedAt(),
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
              publishedAt: freshPublishedAt(),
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
        name: 'Search RSS',
        type: 'search',
        platform: 'search_rss',
        url: 'https://www.bing.com/news/search',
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

  it('scans source-only x official accounts even when no keywords are enabled', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      const source = sources.create({
        name: 'X Official Accounts',
        type: 'community',
        platform: 'x',
        url: 'x://official-accounts',
        authorityLevel: 'community',
        scanIntervalMinutes: 60,
        configJson: {
          sourceOnly: true,
          mode: 'watchlist_accounts',
        },
        enabled: true,
      });

      const collectorRegistry = {
        collect: vi.fn().mockResolvedValue({ items: [], nextCursor: { scanned: true } }),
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
        recentHours: 24,
      }));
      expect(sources.list().find((item) => item.id === source.id)?.cursorJson).toEqual({
        scanned: true,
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
      const source = createDueSearchSource(db);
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
            publishedAt: freshPublishedAt(),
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
        recentHours: 24,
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
      const source = createDueSearchSource(db);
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
            publishedAt: freshPublishedAt(),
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
      expect(event.analysisJson).toMatchObject({
        evidenceGrade: expect.any(String),
        signalScores: expect.objectContaining({
          preAnalysisScore: expect.any(Number),
          evidenceGrade: expect.any(String),
          candidateCount: 1,
        }),
      });
    } finally {
      db.close();
    }
  });

  it('does not create duplicate events for the same candidate group across scan runs', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const source = createDueSearchSource(db);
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
            publishedAt: freshPublishedAt(),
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
      expect(secondResult.candidateCount).toBe(0);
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
      createDueSearchSource(db);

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

      const groupKey = `${topic.id}:url:https://example.com/cursor`;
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
            publishedAt: freshPublishedAt(),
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
      createDueSearchSource(db);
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
            publishedAt: freshPublishedAt(),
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
            publishedAt: freshPublishedAt(),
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
      createDueSearchSource(db);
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
        collect: vi
          .fn()
          .mockResolvedValueOnce([
            {
              topicId: topic.id,
              sourceType: 'search',
              url: 'https://example.com/cursor-agent',
              title: 'Cursor ships new agent mode',
              content: 'Release details',
              publishedAt: freshPublishedAt(),
              collectedAt: '2026-05-03T00:00:00.000Z',
              score: 0.9,
              rawJson: {},
            },
          ])
          .mockResolvedValue([]),
      };
      const analyzer = {
        analyze: vi
          .fn()
          .mockRejectedValueOnce(new Error('OpenRouter 返回错误：503 Provider returned error'))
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
          }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();
      const pendingAfterFailure = createCandidateGroupsRepository(db).listPending({
        now: new Date(),
        limit: 10,
      });
      const retryResult = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(0);
      expect(result.notificationCount).toBe(0);
      expect(result.errorMessage).toBe('');
      expect(pendingAfterFailure).toHaveLength(1);
      expect(retryResult.status).toBe('success');
      expect(retryResult.candidateCount).toBe(0);
      expect(retryResult.eventCount).toBe(1);
      expect(createEventsRepository(db).list({ limit: 10 })).toHaveLength(1);
      expect(analyzer.analyze).toHaveBeenCalledTimes(2);
      expect(notifier.notifyImmediateEvents).toHaveBeenCalledTimes(2);
    } finally {
      db.close();
    }
  });

  it('creates a local fallback event when OpenRouter has insufficient credits', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      const topic = createTopicsRepository(db).create({
        name: 'OpenAI',
        description: 'OpenAI updates',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            platform: 'search_rss',
            authorityLevel: 'trusted',
            url: 'https://example.com/openai-model-safety',
            title: 'OpenAI launches new model safety update',
            content: 'OpenAI shared details about a new safety update.',
            publishedAt: freshPublishedAt(),
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.92,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi
          .fn()
          .mockRejectedValue(
            new Error(
              'OpenRouter 返回错误：402 Insufficient credits. This account never purchased credits.',
            ),
          ),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();
      const events = createEventsRepository(db).list({ limit: 10 });
      const pendingGroups = createCandidateGroupsRepository(db).listPending({
        now: new Date(),
        limit: 10,
      });

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(1);
      expect(result.notificationCount).toBe(0);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        title: 'OpenAI launches new model safety update',
        confidence: 'medium',
        notificationLevel: 'none',
        status: 'active',
      });
      expect(events[0]?.summary).toContain('模型分析供应商不可用');
      expect(events[0]?.analysisJson).toMatchObject({
        analysisMode: 'local_fallback',
        fallbackReason: expect.stringContaining('Insufficient credits'),
        shouldNotify: false,
      });
      expect(events[0]?.analysisJson.sourcePlatforms).toEqual(['search_rss']);
      expect(events[0]?.evidence[0]?.reason).toContain('本地降级');
      expect(pendingGroups).toHaveLength(0);
      expect(analyzer.analyze).toHaveBeenCalledOnce();
      expect(notifier.notifyImmediateEvents).toHaveBeenCalledOnce();
    } finally {
      db.close();
    }
  });

  it('creates a local fallback event when direct DeepSeek has insufficient balance', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      const topic = createTopicsRepository(db).create({
        name: 'DeepSeek',
        description: 'DeepSeek updates',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'DeepSeek',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            platform: 'search_rss',
            authorityLevel: 'trusted',
            url: 'https://example.com/deepseek-model-update',
            title: 'DeepSeek releases a new model update',
            content: 'DeepSeek shared details about a new model update.',
            publishedAt: freshPublishedAt(),
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.92,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi
          .fn()
          .mockRejectedValue(new Error('DeepSeek 返回错误：402 Insufficient Balance')),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();
      const events = createEventsRepository(db).list({ limit: 10 });

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(1);
      expect(events).toHaveLength(1);
      expect(events[0]?.analysisJson).toMatchObject({
        analysisMode: 'local_fallback',
        fallbackReason: expect.stringContaining('Insufficient Balance'),
      });
      expect(events[0]?.notificationLevel).toBe('none');
    } finally {
      db.close();
    }
  });

  it('reuses local fallback for the rest of the scan after a provider timeout', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      const topic = createTopicsRepository(db).create({
        name: 'OpenAI',
        description: 'OpenAI updates',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue(
          Array.from({ length: 3 }, (_, index) => ({
            topicId: topic.id,
            sourceType: 'search',
            platform: 'search_rss',
            authorityLevel: 'trusted',
            url: `https://example.com/openai-timeout-${index}`,
            title: `OpenAI timeout item${index}`,
            content: `OpenAI update ${index}.`,
            publishedAt: freshPublishedAt(),
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.9,
            rawJson: { keywordValue: 'OpenAI' },
          })),
        ),
      };
      const analyzer = {
        analyze: vi.fn().mockRejectedValue(new Error('OpenRouter 请求超时')),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const service = createScanService({
        db,
        collectorRegistry: createLegacyCollectorRegistry(collector),
        analyzer,
        notifier,
      });
      const result = await service.runOnce();
      const events = createEventsRepository(db).list({ limit: 10 });

      expect(result.status).toBe('success');
      expect(result.eventCount).toBe(3);
      expect(analyzer.analyze).toHaveBeenCalledOnce();
      expect(events.map((event) => event.analysisJson.analysisMode)).toEqual([
        'local_fallback',
        'local_fallback',
        'local_fallback',
      ]);
      expect(events[0]?.analysisJson.fallbackReason).toBe('OpenRouter 请求超时');
    } finally {
      db.close();
    }
  });

  it('keeps trying the analyzer after an OpenRouter billing fallback for one group', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      const topic = createTopicsRepository(db).create({
        name: 'AI',
        description: 'AI updates',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'AI',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            platform: 'search_rss',
            authorityLevel: 'trusted',
            url: 'https://example.com/first',
            title: 'First AI update',
            content: 'First update.',
            publishedAt: freshPublishedAt(),
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.92,
            rawJson: {},
          },
          {
            topicId: topic.id,
            sourceType: 'search',
            platform: 'search_rss',
            authorityLevel: 'trusted',
            url: 'https://example.com/second',
            title: 'Second AI update',
            content: 'Second update.',
            publishedAt: freshPublishedAt(),
            collectedAt: '2026-05-03T00:01:00.000Z',
            score: 0.91,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi
          .fn()
          .mockRejectedValueOnce(
            new Error('OpenRouter 返回错误：402 Insufficient credits.'),
          )
          .mockResolvedValueOnce({
            isRelevant: true,
            eventType: 'product_update',
            confidence: 'high',
            heatScore: 88,
            spoofRisk: 'low',
            shouldNotify: true,
            notificationLevel: 'digest',
            summary: 'Second AI update is relevant.',
            evidence: ['DeepSeek analysis recovered on next group'],
          }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();
      const events = createEventsRepository(db).list({ limit: 10 });

      expect(result.status).toBe('success');
      expect(result.eventCount).toBe(2);
      expect(analyzer.analyze).toHaveBeenCalledTimes(2);
      expect(events.map((event) => event.analysisJson.analysisMode)).toContain('local_fallback');
      expect(events.map((event) => event.summary)).toContain('Second AI update is relevant.');
    } finally {
      db.close();
    }
  });

  it('analyzes a larger batch and keeps remaining candidate groups queued for the next scan', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const source = createDueSearchSource(db);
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
        collect: vi
          .fn()
          .mockResolvedValueOnce(
            Array.from({ length: 20 }, (_, index) => ({
              topicId: topic.id,
              sourceType: 'search',
              url: `https://example.com/cursor-${index}`,
              title: `Cursor 热点事件 item${index}`,
              content: `Release details ${index}`,
              publishedAt: freshPublishedAt(),
              collectedAt: '2026-05-03T00:00:00.000Z',
              score: index + 2,
              rawJson: {},
            })),
          )
          .mockResolvedValue([]),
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
      const firstResult = await service.runOnce();
      const pendingAfterFirstScan = createCandidateGroupsRepository(db).listPending({
        now: new Date(),
        limit: 30,
      });
      const secondResult = await service.runOnce({ sourceId: source.id });

      expect(firstResult.status).toBe('success');
      expect(firstResult.candidateCount).toBe(20);
      expect(firstResult.eventCount).toBe(12);
      expect(pendingAfterFirstScan).toHaveLength(8);
      expect(secondResult.status).toBe('success');
      expect(secondResult.candidateCount).toBe(0);
      expect(secondResult.eventCount).toBe(8);
      expect(analyzer.analyze).toHaveBeenCalledTimes(20);
      expect(new Set(analyzer.analyze.mock.calls.map(([input]) => input.groupTitle)).size).toBe(20);
      expect(analyzer.analyze.mock.calls.map(([input]) => input.groupTitle)).toContain(
        'Cursor 热点事件 item19',
      );
      expect(createEventsRepository(db).list({ limit: 25 })).toHaveLength(20);
    } finally {
      db.close();
    }
  });

  it('prioritizes current scan groups and drains only a small historical backlog', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      const topic = createTopicsRepository(db).create({
        name: 'AI 服务',
        description: 'AI services',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const oldItems = createRawItemsRepository(db).saveMany(
        Array.from({ length: 10 }, (_, index) => ({
          topicId: topic.id,
          sourceType: 'search' as const,
          platform: 'search_rss' as const,
          authorityLevel: 'trusted' as const,
          url: `https://example.com/old-${index}`,
          title: `历史 pending item${index}`,
          content: `Old backlog item ${index}`,
          publishedAt: freshPublishedAt(),
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.8,
          rawJson: { keywordValue: 'OpenAI' },
        })),
      );
      createCandidateGroupsRepository(db).upsertPendingGroups(
        groupCandidates(oldItems),
        new Date(),
      );

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            platform: 'search_rss',
            authorityLevel: 'trusted',
            url: 'https://example.com/new-1',
            title: '本次新候选 item1',
            content: 'Fresh item 1',
            publishedAt: freshPublishedAt(),
            collectedAt: '2026-05-04T01:00:00.000Z',
            score: 0.9,
            rawJson: { keywordValue: 'OpenAI' },
          },
          {
            topicId: topic.id,
            sourceType: 'search',
            platform: 'search_rss',
            authorityLevel: 'trusted',
            url: 'https://example.com/new-2',
            title: '本次新候选 item2',
            content: 'Fresh item 2',
            publishedAt: freshPublishedAt(),
            collectedAt: '2026-05-04T01:00:00.000Z',
            score: 0.91,
            rawJson: { keywordValue: 'OpenAI' },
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
          notificationLevel: 'digest',
          summary: '候选通过分析。',
          evidence: ['来源确认'],
        }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const service = createScanService({
        db,
        collectorRegistry: createLegacyCollectorRegistry(collector),
        analyzer,
        notifier,
      });
      const result = await service.runOnce();
      const analyzedTitles = analyzer.analyze.mock.calls.map(([input]) => input.groupTitle);

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(2);
      expect(result.eventCount).toBe(4);
      expect(analyzer.analyze).toHaveBeenCalledTimes(4);
      expect(analyzedTitles).toEqual(
        expect.arrayContaining(['本次新候选 item1', '本次新候选 item2']),
      );
      expect(analyzedTitles.filter((title) => title.startsWith('历史 pending'))).toHaveLength(2);
      expect(
        createCandidateGroupsRepository(db).listPending({
          now: new Date(),
          limit: 20,
        }),
      ).toHaveLength(8);
    } finally {
      db.close();
    }
  });

  it('does not analyze historical pending groups whose keywords are now disabled', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      const topic = createTopicsRepository(db).create({
        name: 'AI 模型',
        description: 'AI model updates',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'DeepSeek',
        matchMode: 'semantic',
        enabled: false,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'GLM',
        matchMode: 'semantic',
        enabled: true,
      });

      const [disabledItem] = createRawItemsRepository(db).saveMany([
        {
          topicId: topic.id,
          sourceType: 'search',
          platform: 'search_rss',
          authorityLevel: 'trusted',
          url: 'https://example.com/deepseek-disabled',
          title: 'DeepSeek disabled keyword backlog',
          content: 'This old backlog item should not be analyzed.',
          publishedAt: freshPublishedAt(),
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: { keywordValue: 'DeepSeek' },
        },
      ]);
      createCandidateGroupsRepository(db).upsertPendingGroups(
        groupCandidates([disabledItem as RawCandidate]),
        new Date(),
      );

      const collector = {
        collect: vi.fn().mockResolvedValue([]),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'high',
          heatScore: 90,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'digest',
          summary: '候选通过分析。',
          evidence: ['来源确认'],
        }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(0),
      };

      const service = createScanService({
        db,
        collectorRegistry: createLegacyCollectorRegistry(collector),
        analyzer,
        notifier,
      });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.eventCount).toBe(0);
      expect(analyzer.analyze).not.toHaveBeenCalled();
      expect(
        createCandidateGroupsRepository(db).listPending({
          now: new Date(),
          limit: 10,
        }),
      ).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('allows priority-zero official groups to use the extra analysis budget', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
      const topic = createTopicsRepository(db).create({
        name: 'AI 官方发布',
        description: 'official releases',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'OpenAI',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue(
          Array.from({ length: 40 }, (_, index) => ({
            topicId: topic.id,
            sourceType: 'official',
            platform: 'rss',
            authorityLevel: 'official',
            url: `https://example.com/openai-official-${index}`,
            title: `OpenAI 官方发布 item${index}`,
            content: `Release details ${index}`,
            publishedAt: freshPublishedAt(),
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 1,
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
          summary: 'OpenAI 官方发布。',
          evidence: ['官方来源'],
        }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(25),
      };

      const collectorRegistry = createLegacyCollectorRegistry(collector);
      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();
      const pendingAfterScan = createCandidateGroupsRepository(db).listPending({
        now: new Date(),
        limit: 50,
      });

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(40);
      expect(result.eventCount).toBe(12);
      expect(analyzer.analyze).toHaveBeenCalledTimes(12);
      expect(pendingAfterScan).toHaveLength(28);
    } finally {
      db.close();
    }
  });

  it('reserves analysis capacity for x groups so broad community chatter cannot crowd them out', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      sources.create({
        name: 'HN AI',
        type: 'community',
        platform: 'hacker_news',
        url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
        authorityLevel: 'community',
        scanIntervalMinutes: 60,
        enabled: true,
      });
      sources.create({
        name: 'X Official Accounts',
        type: 'community',
        platform: 'x',
        url: 'x://official-accounts',
        authorityLevel: 'community',
        scanIntervalMinutes: 60,
        configJson: {
          sourceOnly: true,
          minAnalysisReliabilityScore: 60,
        },
        enabled: true,
      });

      const collectorRegistry = {
        collect: vi.fn(async ({ source }: SourceCollectInput) => {
          if (source.platform === 'hacker_news') {
            return {
              items: Array.from({ length: 20 }, (_, index) => ({
                sourceType: 'community' as const,
                platform: 'hacker_news' as const,
                authorityLevel: 'community' as const,
                url: `https://news.ycombinator.com/item?id=${index}`,
                title: `HN AI discussion item${index}`,
                content: `Fast community discussion ${index}`,
                publishedAt: freshPublishedAt(),
                collectedAt: '2026-05-04T00:00:00.000Z',
                score: 100,
                rawJson: {},
              })),
              nextCursor: {},
            };
          }

          return {
            items: Array.from({ length: 8 }, (_, index) => ({
              sourceType: 'community' as const,
              platform: 'x' as const,
              authorityLevel: 'community' as const,
              url: `https://x.com/OpenAI/status/${index}`,
              title: `X AI official signal item${index}`,
              content: `Official X signal ${index}`,
              publishedAt: freshPublishedAt(),
              collectedAt: '2026-05-04T00:00:00.000Z',
              score: 2,
              rawJson: {
                reliability: {
                  score: 70,
                  sourceTrustTier: 'official',
                  evidenceLevel: 'text_only',
                  minStoreScore: 20,
                  minAnalysisScore: 60,
                },
              },
            })),
            nextCursor: {},
          };
        }),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'medium',
          heatScore: 65,
          spoofRisk: 'low',
          shouldNotify: false,
          notificationLevel: 'digest',
          summary: '候选组通过分析。',
          evidence: ['candidate'],
        }),
      };
      const notifier = { notifyImmediateEvents: vi.fn().mockResolvedValue(0) };

      const service = createScanService({ db, collectorRegistry, analyzer, notifier });
      const result = await service.runOnce();
      const analyzedTitles = analyzer.analyze.mock.calls.map(([input]) => input.groupTitle);

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(28);
      expect(result.eventCount).toBe(12);
      expect(analyzedTitles.filter((title) => title.startsWith('X AI official signal')))
        .toHaveLength(4);
      expect(createCandidateGroupsRepository(db).listPending({
        now: new Date(),
        limit: 30,
      })).toHaveLength(16);
    } finally {
      db.close();
    }
  });

  it('skips irrelevant analyses even when notification level is immediate', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createDueSearchSource(db);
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
            publishedAt: freshPublishedAt(),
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
