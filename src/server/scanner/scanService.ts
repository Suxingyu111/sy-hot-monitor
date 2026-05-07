import { canonicalizeUrl, groupCandidates } from '../analysis/dedupe.js';
import { scoreGroupHeat, scoreGroupSignals } from '../analysis/heatScore.js';
import type {
  AnalysisInput,
  AnalysisResult,
} from '../analysis/openRouterAnalyzer.js';
import type { ContentEnricher } from '../enrichment/contentEnricher.js';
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
import {
  evaluateCandidateFreshness,
  realtimeWindowHours,
} from '../collector/freshness.js';
import type { AppDatabase } from '../storage/database.js';
import {
  createEventsRepository,
  type CreateEventInput,
} from '../storage/eventsRepository.js';
import {
  createCandidateGroupsRepository,
  type CandidateGroupRecord,
} from '../storage/candidateGroupsRepository.js';
import { createKeywordsRepository } from '../storage/keywordsRepository.js';
import { createRawItemsRepository } from '../storage/rawItemsRepository.js';
import {
  createScanRunsRepository,
  type ScanRunRecord,
} from '../storage/scanRunsRepository.js';
import { createRawItemEnrichmentsRepository } from '../storage/rawItemEnrichmentsRepository.js';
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
  contentEnricher?: ContentEnricher;
}

const baseAnalyzedGroupsPerScan = 8;
const maxAnalyzedGroupsPerScan = 12;
const p0ExtraAnalyzedGroupsPerScan = 4;
const historicalBacklogGroupsPerScan = 2;
const xReservedGroupsPerScan = Math.ceil(baseAnalyzedGroupsPerScan * 0.4);
const candidateGroupLookaheadLimit = 100;
const recentNewsWindowHours = realtimeWindowHours;
const maxConcurrentSourceCollections = 4;
const maxConcurrentCandidateEnrichments = 4;

interface SourceCollectionPlan {
  source: SourceConfig;
  keywordsToCollect: Array<Keyword | undefined>;
}

interface SourceCollectionResult {
  savedCandidates: RawCandidate[];
  analysisCandidates: RawCandidate[];
}

type CandidateEnrichment =
  Awaited<ReturnType<ContentEnricher['enrich']>>['enrichment'];

interface EnrichedCandidate {
  candidate: RawCandidate;
  enrichment: CandidateEnrichment;
}

interface StorableEnrichedCandidate extends EnrichedCandidate {
  dedupeKey: string;
}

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

async function runConcurrently<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length) },
    async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        await worker(items[index] as T);
      }
    },
  );

  await Promise.all(workers);
}

function createAsyncLimiter(limit: number) {
  const maxActive = Math.max(1, Math.floor(limit));
  let active = 0;
  const queue: Array<() => void> = [];

  function scheduleNext(): void {
    if (active >= maxActive) return;
    const next = queue.shift();
    if (next) next();
  }

  return async function limitTask<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const run = () => {
        active += 1;
        task()
          .then(resolve, reject)
          .finally(() => {
            active -= 1;
            scheduleNext();
          });
      };

      if (active < maxActive) {
        run();
      } else {
        queue.push(run);
      }
    });
  };
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function isRecoverableAnalysisError(error: unknown): boolean {
  const message = toErrorMessage(error);

  return (
    message.startsWith('OpenRouter ') ||
    message.startsWith('DeepSeek ') ||
    message === '模型分析供应商未配置'
  );
}

function isAnalysisFallbackError(error: unknown): boolean {
  const rawMessage = toErrorMessage(error);
  if (rawMessage === '模型分析供应商未配置') {
    return true;
  }

  const isSupportedProviderError =
    rawMessage.startsWith('OpenRouter ') ||
    rawMessage.startsWith('DeepSeek ');
  if (!isSupportedProviderError) {
    return false;
  }

  const message = toErrorMessage(error).toLowerCase();

  return (
    message.includes('请求超时') ||
    message.includes('timeout') ||
    message.includes('aborted') ||
    message.includes('supported api model names') ||
    message.includes('model not found') ||
    message.includes('invalid model') ||
    message.includes('402') ||
    message.includes('payment required') ||
    message.includes('insufficient credits') ||
    message.includes('insufficient balance') ||
    message.includes('requires more credits') ||
    message.includes('purchase more')
  );
}

function shouldReuseAnalysisFallbackForScan(error: unknown): boolean {
  const message = toErrorMessage(error).toLowerCase();

  return (
    message === '模型分析供应商未配置' ||
    (
      (message.startsWith('openrouter ') || message.startsWith('deepseek ')) &&
      (
        message.includes('请求超时') ||
        message.includes('timeout') ||
        message.includes('aborted') ||
        message.includes('supported api model names') ||
        message.includes('model not found') ||
        message.includes('invalid model')
      )
    ) ||
    (
      message.startsWith('deepseek ') &&
      (
        message.includes('402') ||
        message.includes('payment required') ||
        message.includes('insufficient credits') ||
        message.includes('insufficient balance') ||
        message.includes('requires more credits') ||
        message.includes('purchase more')
      )
    )
  );
}

function normalizedHeatScore(score: number): number {
  return Math.round(Math.min(100, Math.max(0, score)));
}

function fallbackConfidenceForGroup(group: CandidateGroupRecord): AnalysisResult['confidence'] {
  if (
    group.preAnalysisHeatScore >= 75 ||
    group.authorityLevels.includes('official') ||
    group.authorityLevels.includes('trusted') ||
    group.sourcePlatforms.length > 1
  ) {
    return 'medium';
  }

  return 'low';
}

function fallbackSpoofRiskForGroup(
  group: CandidateGroupRecord,
  items: RawCandidate[],
): AnalysisResult['spoofRisk'] {
  const titleAndContent = items
    .map((item) => `${item.title} ${item.content}`)
    .join(' ')
    .toLowerCase();
  const suspiciousTerms = [
    'gpt-5.5',
    'gpt5.5',
    'gpt-6',
    'gpt6',
    '免费',
    '破解',
    '镜像',
    '内测资格',
  ];

  if (suspiciousTerms.some((term) => titleAndContent.includes(term))) {
    return 'high';
  }

  if (
    group.authorityLevels.every((authority) => authority === 'community') &&
    !group.sourcePlatforms.some((platform) => platform === 'search_rss')
  ) {
    return 'medium';
  }

  return 'low';
}

function createLocalFallbackAnalysis(
  group: CandidateGroupRecord,
  items: RawCandidate[],
  now: Date,
): AnalysisResult {
  const keywords = group.keywordValues.length > 0
    ? group.keywordValues
    : keywordValuesForGroup(items);
  const platformText = group.sourcePlatforms.length > 0
    ? group.sourcePlatforms.join('、')
    : '未知平台';
  const keywordText = keywords.length > 0 ? `，命中关键字：${keywords.join('、')}` : '';
  const fallbackHeatScore = normalizedHeatScore(
    Math.max(group.preAnalysisHeatScore, scoreGroupHeat(items, now)),
  );

  return {
    isRelevant: true,
    eventType: 'local_fallback',
    confidence: fallbackConfidenceForGroup(group),
    heatScore: Math.min(88, Math.max(45, fallbackHeatScore)),
    spoofRisk: fallbackSpoofRiskForGroup(group, items),
    shouldNotify: false,
    notificationLevel: 'none',
    summary: `模型分析供应商不可用，系统使用本地降级规则生成待复核热点：${group.title}。来源平台：${platformText}${keywordText}。`,
    evidence: items.map((item) => {
      const itemPlatform = item.platform ?? 'unknown';
      const itemKeyword = typeof item.rawJson.keywordValue === 'string'
        ? `，关键字：${item.rawJson.keywordValue}`
        : '';
      return `本地降级：${itemPlatform} 来源命中候选热点${itemKeyword}，预分析热度 ${fallbackHeatScore}。`;
    }),
  };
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

function candidateWithFreshness(candidate: RawCandidate, now: Date): RawCandidate | undefined {
  const freshness = evaluateCandidateFreshness(candidate.publishedAt, now);

  if (freshness.status === 'stale' || freshness.status === 'unknown') {
    return undefined;
  }

  return {
    ...candidate,
    publishedAt: freshness.publishedAt ?? candidate.publishedAt,
    publishedAtPrecision: candidate.publishedAtPrecision ?? freshness.precision,
    freshnessStatus: candidate.freshnessStatus ?? freshness.status,
  };
}

function isRealtimeCandidate(candidate: RawCandidate): boolean {
  return candidate.freshnessStatus === 'fresh';
}

function freshnessStatusCounts(items: RawCandidate[]): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const item of items) {
    const status = item.freshnessStatus ?? 'unknown';
    counts[status] = (counts[status] ?? 0) + 1;
  }

  return counts;
}

function isPriorityZeroGroup(group: CandidateGroupRecord): boolean {
  return (
    group.priorityScore >= 80 ||
    group.sourcePlatforms.length > 1 ||
    group.authorityLevels.includes('official') ||
    group.sourceTypes.includes('official')
  );
}

function groupCapType(group: CandidateGroupRecord): 'search' | 'community' | undefined {
  if (group.sourceTypes.includes('search')) {
    return 'search';
  }

  if (group.sourceTypes.includes('community')) {
    return 'community';
  }

  return undefined;
}

function isXGroup(group: CandidateGroupRecord): boolean {
  return group.sourcePlatforms.includes('x');
}

function normalizedKeywordValue(value: string): string {
  return value.trim().toLowerCase();
}

function groupMatchesEnabledKeywords(
  group: CandidateGroupRecord,
  enabledKeywordValues: Set<string> | undefined,
): boolean {
  if (!enabledKeywordValues) {
    return true;
  }

  const groupKeywordValues = group.keywordValues
    .map(normalizedKeywordValue)
    .filter(Boolean);
  if (groupKeywordValues.length === 0) {
    return true;
  }

  return groupKeywordValues.some((value) => enabledKeywordValues.has(value));
}

function prioritizeCurrentScanGroups(
  groups: CandidateGroupRecord[],
  currentScanGroupKeys: Set<string>,
): CandidateGroupRecord[] {
  if (currentScanGroupKeys.size === 0) {
    return groups;
  }

  const currentGroups: CandidateGroupRecord[] = [];
  const backlogGroups: CandidateGroupRecord[] = [];

  for (const group of groups) {
    if (currentScanGroupKeys.has(group.groupKey)) {
      currentGroups.push(group);
    } else if (backlogGroups.length < historicalBacklogGroupsPerScan) {
      backlogGroups.push(group);
    }
  }

  return [...currentGroups, ...backlogGroups];
}

function selectCandidateGroupsForAnalysis(
  groups: CandidateGroupRecord[],
  currentScanGroupKeys = new Set<string>(),
): CandidateGroupRecord[] {
  const prioritizedGroups = prioritizeCurrentScanGroups(groups, currentScanGroupKeys);
  const p0Groups = prioritizedGroups.filter(isPriorityZeroGroup);
  const volumeBudget = prioritizedGroups.length >= maxAnalyzedGroupsPerScan
    ? maxAnalyzedGroupsPerScan
    : baseAnalyzedGroupsPerScan;
  const budget = Math.min(
    maxAnalyzedGroupsPerScan,
    Math.max(
      volumeBudget,
      baseAnalyzedGroupsPerScan + Math.min(p0Groups.length, p0ExtraAnalyzedGroupsPerScan),
    ),
  );
  const selected: CandidateGroupRecord[] = [];
  const selectedKeys = new Set<string>();
  const cappedGroups: CandidateGroupRecord[] = [];
  const capByType = Math.ceil(baseAnalyzedGroupsPerScan * 0.4);
  const selectedByType = new Map<'search' | 'community', number>();
  let selectedXCount = 0;

  function add(group: CandidateGroupRecord): void {
    selected.push(group);
    selectedKeys.add(group.groupKey);
    if (isXGroup(group)) {
      selectedXCount += 1;
    }
    const capType = groupCapType(group);
    if (capType) {
      selectedByType.set(capType, (selectedByType.get(capType) ?? 0) + 1);
    }
  }

  for (const group of p0Groups) {
    if (selected.length >= budget) {
      break;
    }

    add(group);
  }

  for (const group of prioritizedGroups) {
    if (selected.length >= budget) {
      break;
    }

    if (selectedXCount >= xReservedGroupsPerScan) {
      break;
    }

    if (!selectedKeys.has(group.groupKey) && isXGroup(group)) {
      add(group);
    }
  }

  for (const group of prioritizedGroups) {
    if (selected.length >= budget) {
      break;
    }

    if (selectedKeys.has(group.groupKey)) {
      continue;
    }

    const capType = groupCapType(group);
    if (capType && (selectedByType.get(capType) ?? 0) >= capByType) {
      cappedGroups.push(group);
      continue;
    }

    add(group);
  }

  for (const group of cappedGroups) {
    if (selected.length >= budget) {
      break;
    }

    if (!selectedKeys.has(group.groupKey)) {
      add(group);
    }
  }

  return selected;
}

const sourceOnlyPlatforms = new Set<SourcePlatform>([
  'rss',
  'hacker_news',
]);
const alwaysSourceOnlyPlatforms = new Set<SourcePlatform>();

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

function candidateDedupeKey(candidate: RawCandidate): string {
  if (candidate.dedupeKey?.trim()) {
    return candidate.dedupeKey.trim();
  }

  try {
    return canonicalizeUrl(candidate.url);
  } catch {
    if (candidate.externalId?.trim()) {
      return `${candidate.platform ?? 'unknown'}:${candidate.externalId.trim()}`;
    }

    return candidate.url.trim().toLowerCase();
  }
}

function failedEnrichment(error: unknown): CandidateEnrichment {
  return {
    status: 'fetch_failed',
    errorMessage: toErrorMessage(error),
    fetchedAt: new Date().toISOString(),
    metadataJson: {},
  };
}

async function enrichCandidates(
  candidates: RawCandidate[],
  contentEnricher: ContentEnricher,
  enrichmentLimiter: ReturnType<typeof createAsyncLimiter>,
): Promise<EnrichedCandidate[]> {
  const results: Array<EnrichedCandidate | undefined> = Array.from({
    length: candidates.length,
  });

  await Promise.all(
    candidates.map((candidate, index) =>
      enrichmentLimiter(async () => {
        try {
          const result = await contentEnricher.enrich(candidate);
          results[index] = {
            candidate: result.candidate,
            enrichment: result.enrichment,
          };
        } catch (error) {
          results[index] = {
            candidate,
            enrichment: failedEnrichment(error),
          };
        }
      }),
    ),
  );

  return results.map((result, index) => {
    if (result) {
      return result;
    }

    return {
      candidate: candidates[index] as RawCandidate,
      enrichment: failedEnrichment('补采任务未返回结果'),
    };
  });
}

function enqueueEnrichmentsByDedupeKey(
  candidates: StorableEnrichedCandidate[],
): Map<string, CandidateEnrichment[]> {
  const enrichmentsByDedupeKey = new Map<string, CandidateEnrichment[]>();

  for (const candidate of candidates) {
    const queue = enrichmentsByDedupeKey.get(candidate.dedupeKey);
    if (queue) {
      queue.push(candidate.enrichment);
    } else {
      enrichmentsByDedupeKey.set(candidate.dedupeKey, [candidate.enrichment]);
    }
  }

  return enrichmentsByDedupeKey;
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
  evidenceGrade?: string,
): NotificationLevel {
  const xOnlySignal = items.length > 0 && items.every((item) => item.platform === 'x');
  const hasOfficialXSignal =
    items.some((item) => item.authorityLevel === 'official') ||
    hasHighReliabilityOfficialXSignal(items);

  if (
    notificationLevel === 'immediate' &&
    (evidenceGrade === 'C' || evidenceGrade === 'D')
  ) {
    return 'digest';
  }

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
  contentEnricher,
}: ScanServiceDependencies) {
  const keywords = createKeywordsRepository(db);
  const rawItems = createRawItemsRepository(db);
  const rawItemEnrichments = createRawItemEnrichmentsRepository(db);
  const candidateGroups = createCandidateGroupsRepository(db);
  const events = createEventsRepository(db);
  const scanRuns = createScanRunsRepository(db);
  const sources = createSourcesRepository(db);
  const enricher = contentEnricher ?? noopContentEnricher;

  return {
    async runOnce(options: ScanRunOptions = {}): Promise<ScanRunRecord> {
      const scanRun = scanRuns.start();

      try {
        const now = new Date();
        const scannedAt = now.toISOString();
        const configuredKeywords = keywords.list();
        const enabledKeywords = configuredKeywords.filter((keyword) => keyword.enabled);
        const enabledKeywordValues = configuredKeywords.length > 0
          ? new Set(enabledKeywords.map((keyword) => normalizedKeywordValue(keyword.value)))
          : undefined;
        const dueSources = sources.listDue(scannedAt, {
          forceSourceId: options.sourceId,
          forceAllSources: options.forceAllSources,
        });
        const sourcePlans: SourceCollectionPlan[] = dueSources
          .map((source) => ({
            source,
            keywordsToCollect: collectKeywordsForSource(source, enabledKeywords),
          }))
          .filter((plan) => plan.keywordsToCollect.length > 0);
        const totalSources = sourcePlans.length;
        const totalKeywords = sourcePlans.reduce(
          (sum, plan) =>
            sum + plan.keywordsToCollect.filter((keyword) => keyword !== undefined).length,
          0,
        );
        const totalCollectTasks = sourcePlans.reduce(
          (sum, plan) => sum + plan.keywordsToCollect.length,
          0,
        );
        const collectionResults: SourceCollectionResult[] = [];
        const enrichmentLimiter = createAsyncLimiter(maxConcurrentCandidateEnrichments);
        const activeCollections = new Map<string, {
          sourceName: string;
          keyword?: string;
        }>();
        let completedSources = 0;
        let completedKeywords = 0;
        let completedCollectTasks = 0;

        function currentCollection(): {
          sourceName: string;
          keyword?: string;
        } | undefined {
          return [...activeCollections.values()].at(-1);
        }

        function updateCollectionProgress(): void {
          const current = currentCollection();
          scanRuns.updateProgress(scanRun.id, {
            phase: 'collecting',
            totalSources,
            completedSources,
            totalKeywords,
            completedKeywords,
            totalCollectTasks,
            completedCollectTasks,
            currentSourceName: current?.sourceName ?? '',
            currentKeyword: current?.keyword ?? '',
          });
        }

        updateCollectionProgress();

        await runConcurrently(
          sourcePlans,
          maxConcurrentSourceCollections,
          async ({ source, keywordsToCollect }) => {
            const sourceCandidates: RawCandidate[] = [];
            let sourceForCollection = source;
            let nextCursor: Record<string, unknown> = source.cursorJson;
            let completedSourceTasks = 0;

            try {
              for (const keyword of keywordsToCollect) {
                activeCollections.set(source.id, {
                  sourceName: source.name,
                  keyword: keyword?.value,
                });
                updateCollectionProgress();

                try {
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
                } finally {
                  activeCollections.delete(source.id);
                  completedSourceTasks += 1;
                  completedCollectTasks += 1;
                  if (keyword) {
                    completedKeywords += 1;
                  }
                  updateCollectionProgress();
                }
              }

              const enrichedSourceCandidates = sourceCandidates.length > 0
                ? await enrichCandidates(sourceCandidates, enricher, enrichmentLimiter)
                : [];
              const storableSourceCandidates = enrichedSourceCandidates
                .map((item): StorableEnrichedCandidate | undefined => {
                  const candidate = candidateWithFreshness(item.candidate, now);

                  return candidate
                    ? {
                        ...item,
                        candidate,
                        dedupeKey: candidateDedupeKey(candidate),
                      }
                    : undefined;
                })
                .filter((item): item is StorableEnrichedCandidate => Boolean(item))
                .filter((item) => shouldStoreCandidate(item.candidate));
              const enrichmentQueueByDedupeKey = enqueueEnrichmentsByDedupeKey(
                storableSourceCandidates,
              );
              const savedSourceCandidates = storableSourceCandidates.length > 0
                ? rawItems.saveMany(
                    storableSourceCandidates.map((item) => item.candidate),
                  )
                : [];
              const enrichableRawItems = rawItems.findCandidatesByDedupeKeys([
                ...enrichmentQueueByDedupeKey.keys(),
              ]);
              for (const rawItem of enrichableRawItems) {
                const enrichment = rawItem.dedupeKey
                  ? enrichmentQueueByDedupeKey.get(rawItem.dedupeKey)?.shift()
                  : undefined;
                if (rawItem.id && enrichment) {
                  rawItemEnrichments.upsert({
                    rawItemId: rawItem.id,
                    ...enrichment,
                  });
                }
              }
              collectionResults.push({
                savedCandidates: savedSourceCandidates,
                analysisCandidates: savedSourceCandidates
                  .filter(isRealtimeCandidate)
                  .filter(shouldAnalyzeCandidate),
              });

              sources.markSuccess(source.id, {
                scannedAt,
                cursorJson: nextCursor,
              });
            } catch (error) {
              const remainingTasks = Math.max(
                0,
                keywordsToCollect.length - completedSourceTasks,
              );
              const remainingKeywords = keywordsToCollect
                .slice(completedSourceTasks)
                .filter((keyword) => keyword !== undefined)
                .length;
              completedCollectTasks += remainingTasks;
              completedKeywords += remainingKeywords;
              completedSourceTasks += remainingTasks;

              sources.markFailure(source.id, {
                scannedAt,
                errorMessage: toErrorMessage(error),
              });
            } finally {
              activeCollections.delete(source.id);
              completedSources += 1;
              updateCollectionProgress();
            }
          },
        );

        const savedCandidates = collectionResults.flatMap(
          (result) => result.savedCandidates,
        );
        const analysisCandidates = collectionResults.flatMap(
          (result) => result.analysisCandidates,
        );

        const currentScanCandidateGroups =
          analysisCandidates.length > 0 ? groupCandidates(analysisCandidates) : [];
        if (currentScanCandidateGroups.length > 0) {
          candidateGroups.upsertPendingGroups(currentScanCandidateGroups, now);
        }
        const currentScanGroupKeys = new Set(
          currentScanCandidateGroups.map((group) => group.key),
        );

        const eventInputs: Array<{ groupKey: string; input: CreateEventInput }> = [];
        const analyzedGroupKeys: string[] = [];
        const ignoredGroups: Array<{ groupKey: string; reason: string }> = [];
        const pendingGroups = candidateGroups.listPending({
          now,
          limit: candidateGroupLookaheadLimit,
        }).filter((group) => groupMatchesEnabledKeywords(group, enabledKeywordValues));
        const groupsToAnalyze = selectCandidateGroupsForAnalysis(
          pendingGroups,
          currentScanGroupKeys,
        );
        scanRuns.updateProgress(scanRun.id, {
          phase: 'analyzing',
          currentSourceName: '',
          currentKeyword: '',
        });
        let analysisFallbackReason = '';

        for (const group of groupsToAnalyze) {
          if (events.hasGroupKey(group.groupKey)) {
            analyzedGroupKeys.push(group.groupKey);
            continue;
          }

          const groupItems = rawItems.findCandidatesByIds(group.rawItemIds);
          if (groupItems.length === 0) {
            ignoredGroups.push({
              groupKey: group.groupKey,
              reason: '候选组关联的原始信息不存在',
            });
            continue;
          }

          const topicId = groupItems[0]?.topicId;
          const keywordValues = group.keywordValues.length > 0
            ? group.keywordValues
            : keywordValuesForGroup(groupItems);
          let analysis: AnalysisResult;
          let analysisMode = 'model';
          let fallbackReason = '';

          if (analysisFallbackReason) {
            analysis = createLocalFallbackAnalysis(group, groupItems, now);
            analysisMode = 'local_fallback';
            fallbackReason = analysisFallbackReason;
          } else {
            try {
              analysis = await analyzer.analyze({
                topicName: keywordValues[0] ?? '',
                keywords: keywordValues,
                groupTitle: group.title,
                items: groupItems,
              });
              analysisMode = analysis.analysisProvider ?? 'model';
            } catch (error) {
              if (isAnalysisFallbackError(error)) {
                if (shouldReuseAnalysisFallbackForScan(error)) {
                  analysisFallbackReason = toErrorMessage(error);
                }
                analysis = createLocalFallbackAnalysis(group, groupItems, now);
                analysisMode = 'local_fallback';
                fallbackReason = toErrorMessage(error);
              } else if (isRecoverableAnalysisError(error)) {
                candidateGroups.markAnalysisError(group.groupKey, toErrorMessage(error), now);
                continue;
              } else {
                throw error;
              }
            }
          }

          if (!analysis.isRelevant) {
            ignoredGroups.push({
              groupKey: group.groupKey,
              reason: analysis.summary || '分析器判断不相关',
            });
            continue;
          }

          const signalScores = scoreGroupSignals(groupItems, now);
          eventInputs.push({
            groupKey: group.groupKey,
            input: {
              topicId,
              title: group.title,
              summary: analysis.summary,
              eventType: analysis.eventType,
              confidence: analysis.confidence,
              heatScore: analysis.heatScore,
              spoofRisk: analysis.spoofRisk,
              notificationLevel: notificationLevelForGroup(
                analysis.notificationLevel,
                groupItems,
                signalScores.evidenceGrade,
              ),
              status: 'active',
              evidence: groupItems.map((item, index) => ({
                rawItemId: item.id,
                url: item.url,
                title: item.title,
                reason: analysis.evidence[index] ?? '采集来源',
              })),
              analysisJson: {
                ...analysis,
                groupKey: group.groupKey,
                analysisMode,
                ...(fallbackReason ? { fallbackReason } : {}),
                signalScores,
                evidenceGrade: signalScores.evidenceGrade,
                preAnalysisHeatScore: group.preAnalysisHeatScore || scoreGroupHeat(groupItems, now),
                freshnessStatusCounts:
                  Object.keys(group.freshnessStatusCounts).length > 0
                    ? group.freshnessStatusCounts
                    : freshnessStatusCounts(groupItems),
                sourcePlatforms: group.sourcePlatforms.length > 0
                  ? group.sourcePlatforms
                  : Array.from(
                      new Set(groupItems.map((item) => item.platform ?? 'unknown')),
                    ),
              },
            },
          });
          analyzedGroupKeys.push(group.groupKey);
        }

        for (const eventInput of eventInputs) {
          events.createEvent(eventInput.input);
        }

        for (const groupKey of analyzedGroupKeys) {
          candidateGroups.markAnalyzed(groupKey, now);
        }

        for (const group of ignoredGroups) {
          candidateGroups.markIgnored(group.groupKey, group.reason, now);
        }

        scanRuns.updateProgress(scanRun.id, { phase: 'notifying' });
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
