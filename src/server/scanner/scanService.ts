import { groupCandidates } from '../analysis/dedupe.js';
import type {
  AnalysisInput,
  AnalysisResult,
} from '../analysis/openRouterAnalyzer.js';
import type {
  Keyword,
  NotificationLevel,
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
  forceAllSources?: boolean;
}

export interface ScanServiceDependencies {
  db: AppDatabase;
  collectorRegistry: CollectorRegistryLike;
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
const alwaysSourceOnlyPlatforms = new Set<SourcePlatform>([
  'weibo_hot',
]);

function isSourceOnlyPlatform(platform: SourcePlatform): boolean {
  return sourceOnlyPlatforms.has(platform);
}

function collectKeywordsForSource(
  source: SourceConfig,
  enabledKeywords: Keyword[],
): Array<Keyword | undefined> {
  if (
    source.configJson.sourceOnly === true ||
    alwaysSourceOnlyPlatforms.has(source.platform)
  ) {
    return [undefined];
  }

  if (enabledKeywords.length > 0) {
    return enabledKeywords;
  }

  if (isSourceOnlyPlatform(source.platform)) {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function xReliability(candidate: RawCandidate): {
  score: number;
  minStoreScore: number;
  minAnalysisScore: number;
} | undefined {
  if (candidate.platform !== 'x' || !isRecord(candidate.rawJson.reliability)) {
    return undefined;
  }

  const score = numberValue(candidate.rawJson.reliability.score);
  if (score === undefined) {
    return undefined;
  }

  return {
    score,
    minStoreScore: numberValue(candidate.rawJson.reliability.minStoreScore) ?? 45,
    minAnalysisScore: numberValue(candidate.rawJson.reliability.minAnalysisScore) ?? 65,
  };
}

function xMomentum(candidate: RawCandidate): {
  score: number;
  priorityScore: number;
  minMomentumAnalysisScore: number;
  minPriorityAnalysisScore: number;
} | undefined {
  if (candidate.platform !== 'x' || !isRecord(candidate.rawJson.momentum)) {
    return undefined;
  }

  const score = numberValue(candidate.rawJson.momentum.score);
  const priorityScore =
    numberValue(candidate.rawJson.momentum.priorityScore) ??
    numberValue(candidate.engagementJson?.priorityScore);

  if (score === undefined || priorityScore === undefined) {
    return undefined;
  }

  return {
    score,
    priorityScore,
    minMomentumAnalysisScore:
      numberValue(candidate.rawJson.momentum.minMomentumAnalysisScore) ?? 85,
    minPriorityAnalysisScore:
      numberValue(candidate.rawJson.momentum.minPriorityAnalysisScore) ?? 55,
  };
}

function shouldStoreCandidate(candidate: RawCandidate): boolean {
  const reliability = xReliability(candidate);
  return reliability ? reliability.score >= reliability.minStoreScore : true;
}

function shouldAnalyzeCandidate(candidate: RawCandidate): boolean {
  const reliability = xReliability(candidate);
  if (!reliability) {
    return true;
  }

  if (reliability.score >= reliability.minAnalysisScore) {
    return true;
  }

  const momentum = xMomentum(candidate);
  return Boolean(
    momentum &&
    reliability.score >= reliability.minStoreScore &&
    momentum.score >= momentum.minMomentumAnalysisScore &&
    momentum.priorityScore >= momentum.minPriorityAnalysisScore,
  );
}

function notificationLevelForGroup(
  notificationLevel: NotificationLevel,
  items: RawCandidate[],
): NotificationLevel {
  const xOnlySignal = items.length > 0 && items.every((item) => item.platform === 'x');
  const hasOfficialXSignal =
    items.some((item) => item.authorityLevel === 'official') ||
    hasHighReliabilityOfficialXSignal(items);

  if (xOnlySignal && notificationLevel === 'immediate' && !hasOfficialXSignal) {
    return 'digest';
  }

  return notificationLevel;
}

function hasHighReliabilityOfficialXSignal(items: RawCandidate[]): boolean {
  return items.some((item) => {
    if (item.platform !== 'x' || !isRecord(item.rawJson.reliability)) {
      return false;
    }

    const reliability = item.rawJson.reliability;
    const score = numberValue(reliability.score);
    const minAnalysisScore = numberValue(reliability.minAnalysisScore) ?? 65;

    return (
      reliability.sourceTrustTier === 'official' &&
      reliability.evidenceLevel === 'official_link' &&
      score !== undefined &&
      score >= Math.max(85, minAnalysisScore)
    );
  });
}

export function createScanService({
  db,
  collectorRegistry,
  analyzer,
  notifier,
}: ScanServiceDependencies) {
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
        const dueSources = sources.listDue(scannedAt, {
          forceSourceId: options.sourceId,
          forceAllSources: options.forceAllSources,
        });
        const savedCandidates: RawCandidate[] = [];
        const analysisCandidates: RawCandidate[] = [];

        for (const source of dueSources) {
          const keywordsToCollect = collectKeywordsForSource(source, enabledKeywords);
          if (keywordsToCollect.length === 0) {
            continue;
          }

          const sourceCandidates: RawCandidate[] = [];
          let sourceForCollection = source;
          let nextCursor: Record<string, unknown> = source.cursorJson;

          try {
            for (const keyword of keywordsToCollect) {
              const result = await collectorRegistry.collect({
                source: sourceForCollection,
                keyword,
                now,
                recentHours: recentNewsWindowHours,
              });
              nextCursor = result.nextCursor ?? nextCursor;
              sourceForCollection = {
                ...sourceForCollection,
                cursorJson: nextCursor,
              };
              sourceCandidates.push(
                ...result.items.map((candidate) =>
                  candidateWithSourceAndKeyword(candidate, source, keyword),
                ),
              );
            }

            if (sourceCandidates.length > 0) {
              const storableCandidates = sourceCandidates.filter(shouldStoreCandidate);
              const savedSourceCandidates = rawItems.saveMany(storableCandidates);
              savedCandidates.push(...savedSourceCandidates);
              analysisCandidates.push(
                ...savedSourceCandidates.filter(shouldAnalyzeCandidate),
              );
            }

            sources.markSuccess(source.id, {
              scannedAt,
              cursorJson: nextCursor,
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
        const candidateGroups = groupCandidates(analysisCandidates).sort(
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
            notificationLevel: notificationLevelForGroup(
              analysis.notificationLevel,
              group.items,
            ),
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
