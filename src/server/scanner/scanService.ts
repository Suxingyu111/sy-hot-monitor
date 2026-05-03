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
import { createTopicsRepository } from '../storage/topicsRepository.js';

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

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function groupScore(items: RawCandidate[]): number {
  return Math.max(...items.map((item) => item.score ?? 0));
}

export function createScanService({
  db,
  collector,
  analyzer,
  notifier,
}: ScanServiceDependencies) {
  const topics = createTopicsRepository(db);
  const keywords = createKeywordsRepository(db);
  const rawItems = createRawItemsRepository(db);
  const events = createEventsRepository(db);
  const scanRuns = createScanRunsRepository(db);

  return {
    async runOnce(): Promise<ScanRunRecord> {
      const scanRun = scanRuns.start();

      try {
        const enabledTopics = topics.listEnabled();
        const topicNames = new Map<string, string>();
        const keywordsByTopic = new Map<string, string[]>();
        const savedCandidates: RawCandidate[] = [];

        for (const topic of enabledTopics) {
          const enabledKeywords = keywords.listEnabledByTopic(topic.id);
          const keywordValues = enabledKeywords.map((keyword) => keyword.value);

          topicNames.set(topic.id, topic.name);
          keywordsByTopic.set(topic.id, keywordValues);

          const candidates = await collector.collect({
            topic: {
              id: topic.id,
              name: topic.name,
              keywords: keywordValues,
            },
            days: 3,
          });
          const candidatesForTopic = candidates.map((candidate) => ({
            ...candidate,
            topicId: candidate.topicId ?? topic.id,
          }));

          savedCandidates.push(...rawItems.saveMany(candidatesForTopic));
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
          const analysis = await analyzer.analyze({
            topicName: topicId ? topicNames.get(topicId) ?? '' : '',
            keywords: topicId ? keywordsByTopic.get(topicId) ?? [] : [],
            groupTitle: group.title,
            items: group.items,
          });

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
