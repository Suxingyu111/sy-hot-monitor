import { groupCandidates } from '../analysis/dedupe.js';
import type {
  AnalysisInput,
  AnalysisResult,
} from '../analysis/openRouterAnalyzer.js';
import type {
  Keyword,
  RawCandidate,
  SourceConfig,
  SourcePlatform,
} from '../../shared/types.js';
import type {
  SourceCollectInput,
  SourceCollectResult,
} from '../collector/sourceCollector.js';
import type { AppDatabase } from '../storage/database.js';
import {
  createEventsRepository,
  type CreateEventInput,
} from '../storage/eventsRepository.js';
import { createKeywordsRepository } from '../storage/keywordsRepository.js';
import { createRawItemsRepository } from '../storage/rawItemsRepository.js';
import {
  createScanRunsRepository,
  type ScanRunRecord,
} from '../storage/scanRunsRepository.js';
import { createSourcesRepository } from '../storage/sourcesRepository.js';

export interface AnalyzerLike {
  analyze(input: AnalysisInput): Promise<AnalysisResult>;
}

export interface NotifierLike {
  notifyImmediateEvents(): Promise<number>;
}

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

interface LegacyCollectorLike {
  collect(input: {
    keyword: { id: string; value: string };
    recentHours: number;
  }): Promise<RawCandidate[]>;
}

interface LegacyScanServiceDependencies {
  db: AppDatabase;
  collector: LegacyCollectorLike;
  analyzer: AnalyzerLike;
  notifier: NotifierLike;
}

const maxAnalyzedGroupsPerScan = 3;
const recentNewsWindowHours = 2;

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function isRecoverableAnalysisError(error: unknown): boolean {
  const message = toErrorMessage(error);

  return message.startsWith('OpenRouter ');
}

function groupScore(items: RawCandidate[]): number {
  return Math.max(...items.map((item) => item.score ?? 0));
}

function keywordValuesForGroup(items: RawCandidate[]): string[] {
  const values = new Set<string>();

  for (const item of items) {
    const value = item.rawJson.keywordValue;
    if (typeof value === 'string' && value.trim()) {
      values.add(value);
    }
  }

  return [...values];
}

const sourceOnlyPlatforms = new Set<SourcePlatform>([
  'rss',
  'github',
  'hacker_news',
]);

function isSourceOnlyPlatform(platform: SourcePlatform): boolean {
  return sourceOnlyPlatforms.has(platform);
}

function shouldProbeUnsupportedPlatformWithoutKeyword(
  platform: SourcePlatform,
): boolean {
  return platform === 'x';
}

function createFallbackSource(now: string): SourceConfig {
  return {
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
}

function createLegacyCollectorRegistry(
  collector: LegacyCollectorLike,
): CollectorRegistryLike {
  return {
    async collect(input: SourceCollectInput): Promise<SourceCollectResult> {
      if (!input.keyword) {
        return { items: [] };
      }

      const items = await collector.collect({
        keyword: {
          id: input.keyword.id,
          value: input.keyword.value,
        },
        recentHours: input.recentHours,
      });

      return { items };
    },
  };
}

function resolveCollectorRegistry(
  dependencies: ScanServiceDependencies | LegacyScanServiceDependencies,
): CollectorRegistryLike {
  if ('collectorRegistry' in dependencies) {
    return dependencies.collectorRegistry;
  }

  return createLegacyCollectorRegistry(dependencies.collector);
}

function collectKeywordsForSource(
  source: SourceConfig,
  enabledKeywords: Keyword[],
): Array<Keyword | undefined> {
  if (enabledKeywords.length > 0) {
    return enabledKeywords;
  }

  if (
    isSourceOnlyPlatform(source.platform) ||
    shouldProbeUnsupportedPlatformWithoutKeyword(source.platform)
  ) {
    return [undefined];
  }

  return [];
}

function candidateWithSourceAndKeyword(
  candidate: RawCandidate,
  source: SourceConfig,
  keyword: Keyword | undefined,
): RawCandidate {
  return {
    ...candidate,
    sourceId: candidate.sourceId ?? source.id,
    sourceType: candidate.sourceType ?? source.type,
    platform: candidate.platform ?? source.platform,
    authorityLevel: candidate.authorityLevel ?? source.authorityLevel,
    rawJson: {
      ...candidate.rawJson,
      ...(keyword
        ? {
            keywordId: keyword.id,
            keywordValue: keyword.value,
          }
        : {}),
    },
  };
}

export function createScanService(
  dependencies: ScanServiceDependencies | LegacyScanServiceDependencies,
) {
  const { db, analyzer, notifier } = dependencies;
  const collectorRegistry = resolveCollectorRegistry(dependencies);
  const keywords = createKeywordsRepository(db);
  const rawItems = createRawItemsRepository(db);
  const events = createEventsRepository(db);
  const scanRuns = createScanRunsRepository(db);
  const sources = createSourcesRepository(db);

  return {
    async runOnce(options: ScanRunOptions = {}): Promise<ScanRunRecord> {
      const scanRun = scanRuns.start();

      try {
        const now = new Date();
        const scannedAt = now.toISOString();
        const enabledKeywords = keywords.listEnabled();
        const enabledSources = sources.listEnabled();
        const dueSources =
          enabledSources.length === 0 && !options.sourceId
            ? [createFallbackSource(scannedAt)]
            : sources.listDue(scannedAt, { forceSourceId: options.sourceId });
        const savedCandidates: RawCandidate[] = [];

        for (const source of dueSources) {
          const keywordsToCollect = collectKeywordsForSource(source, enabledKeywords);
          if (keywordsToCollect.length === 0) {
            continue;
          }

          const sourceCandidates: RawCandidate[] = [];
          let nextCursor: Record<string, unknown> | undefined;

          try {
            for (const keyword of keywordsToCollect) {
              const result = await collectorRegistry.collect({
                source,
                keyword,
                now,
                recentHours: recentNewsWindowHours,
              });
              nextCursor = result.nextCursor ?? nextCursor;
              sourceCandidates.push(
                ...result.items.map((candidate) =>
                  candidateWithSourceAndKeyword(candidate, source, keyword),
                ),
              );
            }

            if (sourceCandidates.length > 0) {
              savedCandidates.push(...rawItems.saveMany(sourceCandidates));
            }

            sources.markSuccess(source.id, {
              scannedAt,
              cursorJson: nextCursor ?? source.cursorJson,
            });
          } catch (error) {
            sources.markFailure(source.id, {
              scannedAt,
              errorMessage: toErrorMessage(error),
            });
          }
        }

        const eventInputs: CreateEventInput[] = [];
        const pendingGroupKeys = new Set<string>();
        let analyzedGroupCount = 0;
        const candidateGroups = groupCandidates(savedCandidates).sort(
          (left, right) => groupScore(right.items) - groupScore(left.items),
        );

        for (const group of candidateGroups) {
          if (pendingGroupKeys.has(group.key) || events.hasGroupKey(group.key)) {
            continue;
          }

          if (analyzedGroupCount >= maxAnalyzedGroupsPerScan) {
            break;
          }
          analyzedGroupCount += 1;

          const topicId = group.items[0]?.topicId;
          const keywordValues = keywordValuesForGroup(group.items);
          let analysis: AnalysisResult;
          try {
            analysis = await analyzer.analyze({
              topicName: keywordValues[0] ?? '',
              keywords: keywordValues,
              groupTitle: group.title,
              items: group.items,
            });
          } catch (error) {
            if (isRecoverableAnalysisError(error)) {
              continue;
            }

            throw error;
          }

          if (!analysis.isRelevant) {
            continue;
          }

          eventInputs.push({
            topicId,
            title: group.title,
            summary: analysis.summary,
            eventType: analysis.eventType,
            confidence: analysis.confidence,
            heatScore: analysis.heatScore,
            spoofRisk: analysis.spoofRisk,
            notificationLevel: analysis.notificationLevel,
            status: 'active',
            evidence: group.items.map((item, index) => ({
              rawItemId: item.id,
              url: item.url,
              title: item.title,
              reason: analysis.evidence[index] ?? '采集来源',
            })),
            analysisJson: {
              ...analysis,
              groupKey: group.key,
            },
          });
          pendingGroupKeys.add(group.key);
        }

        for (const eventInput of eventInputs) {
          events.createEvent(eventInput);
        }

        const notificationCount = await notifier.notifyImmediateEvents();

        return scanRuns.finish(scanRun.id, {
          candidateCount: savedCandidates.length,
          eventCount: eventInputs.length,
          notificationCount,
        });
      } catch (error) {
        return scanRuns.fail(scanRun.id, toErrorMessage(error));
      }
    },
  };
}
