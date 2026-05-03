import type { Collector } from '../collector/types.js';
import { groupCandidates } from '../analysis/dedupe.js';
import type {
  AnalysisInput,
  AnalysisResult,
} from '../analysis/openRouterAnalyzer.js';
import type { RawCandidate } from '../../shared/types.js';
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

export interface AnalyzerLike {
  analyze(input: AnalysisInput): Promise<AnalysisResult>;
}

export interface NotifierLike {
  notifyImmediateEvents(): Promise<number>;
}

export interface ScanServiceDependencies {
  db: AppDatabase;
  collector: Collector;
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

export function createScanService({
  db,
  collector,
  analyzer,
  notifier,
}: ScanServiceDependencies) {
  const keywords = createKeywordsRepository(db);
  const rawItems = createRawItemsRepository(db);
  const events = createEventsRepository(db);
  const scanRuns = createScanRunsRepository(db);

  return {
    async runOnce(): Promise<ScanRunRecord> {
      const scanRun = scanRuns.start();

      try {
        const enabledKeywords = keywords.listEnabled();
        const savedCandidates: RawCandidate[] = [];

        for (const keyword of enabledKeywords) {
          const candidates = await collector.collect({
            keyword: {
              id: keyword.id,
              value: keyword.value,
            },
            recentHours: recentNewsWindowHours,
          });
          const candidatesForKeyword = candidates.map((candidate) => ({
            ...candidate,
            rawJson: {
              ...candidate.rawJson,
              keywordId: keyword.id,
              keywordValue: keyword.value,
            },
          }));

          savedCandidates.push(...rawItems.saveMany(candidatesForKeyword));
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
