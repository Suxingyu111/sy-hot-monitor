import { Router } from 'express';
import type {
  Confidence,
  EventStatus,
  FreshnessStatus,
  NotificationLevel,
  SourceAuthorityLevel,
  SourcePlatform,
  SourcePlatformGroup,
  SpoofRisk,
} from '../../shared/types.js';
import { sourcePlatformGroupIds } from '../../shared/sourceDisplay.js';
import type { AppDatabase } from '../storage/database.js';
import { createEventsRepository, type EventListSort } from '../storage/eventsRepository.js';
import { createKeywordsRepository } from '../storage/keywordsRepository.js';
import {
  parseCsvEnum,
  parseDirection,
  parseFiniteNumber,
  parseIntegerLimit,
  parseIntegerOffset,
  parseIsoDateQuery,
  parseQueryText,
  parseSort,
} from './queryParsing.js';

const confidences = ['high', 'medium', 'low'] as const satisfies readonly Confidence[];
const spoofRisks = ['high', 'medium', 'low'] as const satisfies readonly SpoofRisk[];
const notificationLevels = ['immediate', 'digest', 'none'] as const satisfies readonly NotificationLevel[];
const eventStatuses = ['active', 'pending_analysis', 'dismissed'] as const satisfies readonly EventStatus[];
const sourcePlatforms = [
  'rss',
  'hacker_news',
  'x',
  'search_rss',
  'searxng',
  'duckduckgo_lite',
  'sogou_weixin',
  'bilibili',
  'weibo_hot',
] as const satisfies readonly SourcePlatform[];
const sourceGroups = sourcePlatformGroupIds satisfies readonly SourcePlatformGroup[];
const sourceTypes = ['official', 'community', 'search'] as const;
const authorityLevels = ['official', 'trusted', 'community'] as const satisfies readonly SourceAuthorityLevel[];
const freshnessStatuses = ['fresh', 'late', 'stale', 'unknown'] as const satisfies readonly FreshnessStatus[];
const actionKinds = ['read', 'saved', 'ignored'] as const;
const keywordVisibilities = ['enabled', 'all'] as const;
const eventSorts = [
  'newest',
  'updated',
  'heat',
  'confidence',
  'risk',
  'notification',
  'evidence',
] as const satisfies readonly EventListSort[];

export function createEventsRoutes(db: AppDatabase) {
  const router = Router();
  const events = createEventsRepository(db);
  const keywords = createKeywordsRepository(db);

  function enabledKeywordValuesForDefaultVisibility(): string[] | undefined {
    const configuredKeywords = keywords.list();
    if (configuredKeywords.length === 0) {
      return undefined;
    }

    return configuredKeywords
      .filter((keyword) => keyword.enabled)
      .map((keyword) => keyword.value);
  }

  router.get('/', (req, res) => {
    const keywordVisibility = parseSort(
      req.query.keywordVisibility,
      keywordVisibilities,
      'enabled',
    );
    const defaultEnabledKeywordValues = enabledKeywordValuesForDefaultVisibility();
    const baseOptions = {
      limit: parseIntegerLimit(req.query.limit, { fallback: 50, max: 100 }),
      offset: parseIntegerOffset(req.query.offset),
      query: parseQueryText(req.query.q),
      confidence: parseCsvEnum(req.query.confidence, confidences),
      spoofRisk: parseCsvEnum(req.query.spoofRisk, spoofRisks),
      notificationLevel: parseCsvEnum(req.query.notificationLevel, notificationLevels),
      status: parseCsvEnum(req.query.status, eventStatuses),
      eventType: parseQueryText(req.query.eventType),
      minHeat: parseFiniteNumber(req.query.minHeat),
      maxHeat: parseFiniteNumber(req.query.maxHeat),
      platform: parseCsvEnum(req.query.platform, sourcePlatforms),
      sourceGroup: parseCsvEnum(req.query.sourceGroup, sourceGroups),
      keywordValue: parseQueryText(req.query.keywordValue),
      sourceType: parseCsvEnum(req.query.sourceType, sourceTypes),
      authorityLevel: parseCsvEnum(req.query.authorityLevel, authorityLevels),
      freshnessStatus: parseCsvEnum(req.query.freshnessStatus, freshnessStatuses),
      seenAfter: parseIsoDateQuery(req.query.seenAfter),
      seenBefore: parseIsoDateQuery(req.query.seenBefore),
      action: parseCsvEnum(req.query.action, actionKinds),
      sort: parseSort(req.query.sort, eventSorts, 'newest'),
      direction: parseDirection(req.query.direction),
    };
    const visibleOptions = {
      ...baseOptions,
      enabledKeywordValues: defaultEnabledKeywordValues,
    };
    const allOptions = {
      ...baseOptions,
      enabledKeywordValues: undefined,
    };
    const result = keywordVisibility === 'all'
      ? events.listResult(allOptions)
      : events.listResult(visibleOptions);
    const visibleTotal = keywordVisibility === 'enabled'
      ? result.total
      : events.count(visibleOptions);
    const allTotal = keywordVisibility === 'all'
      ? result.total
      : events.count(allOptions);

    res.json({
      ...result,
      allTotal,
      hiddenByKeywordTotal: Math.max(0, allTotal - visibleTotal),
      keywordVisibility,
    });
  });

  router.get('/:id', (req, res) => {
    const event = events.getById(req.params.id);

    if (!event) {
      res
        .status(404)
        .json({ error: { code: 'EVENT_NOT_FOUND', message: '热点事件不存在' } });
      return;
    }

    res.json(event);
  });

  return router;
}
