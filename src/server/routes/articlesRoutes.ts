import { Router } from 'express';
import type {
  FreshnessStatus,
  SourceAuthorityLevel,
  SourcePlatform,
  SourcePlatformGroup,
} from '../../shared/types.js';
import { sourcePlatformGroupIds } from '../../shared/sourceDisplay.js';
import type { AppDatabase } from '../storage/database.js';
import {
  createRawItemsRepository,
  type ArticleListSort,
} from '../storage/rawItemsRepository.js';
import { createKeywordsRepository } from '../storage/keywordsRepository.js';
import {
  parseBooleanQuery,
  parseCsvEnum,
  parseDirection,
  parseFiniteNumber,
  parseIntegerLimit,
  parseIntegerOffset,
  parseIsoDateQuery,
  parseQueryText,
  parseSort,
} from './queryParsing.js';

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
const articleScopes = ['all', 'title'] as const;
const keywordVisibilities = ['enabled', 'all'] as const;
const articleSorts = [
  'collected',
  'published',
  'score',
  'authority',
  'freshness',
  'platform',
  'relevance',
] as const satisfies readonly ArticleListSort[];

export function createArticlesRoutes(db: AppDatabase) {
  const router = Router();
  const rawItems = createRawItemsRepository(db);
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

  router.get('/:id', (req, res) => {
    const article = rawItems.getDetailById(req.params.id);

    if (!article) {
      res
        .status(404)
        .json({ error: { code: 'ARTICLE_NOT_FOUND', message: '文章不存在' } });
      return;
    }

    res.json(article);
  });

  router.get('/', (req, res) => {
    const keywordVisibility = parseSort(
      req.query.keywordVisibility,
      keywordVisibilities,
      'enabled',
    );
    const defaultEnabledKeywordValues = enabledKeywordValuesForDefaultVisibility();
    const baseOptions = {
      query: parseQueryText(req.query.q),
      scope: parseSort(req.query.scope, articleScopes, 'all'),
      platform: parseCsvEnum(req.query.platform, sourcePlatforms),
      sourceGroup: parseCsvEnum(req.query.sourceGroup, sourceGroups),
      keywordValue: parseQueryText(req.query.keywordValue),
      sourceType: parseCsvEnum(req.query.sourceType, sourceTypes),
      authorityLevel: parseCsvEnum(req.query.authorityLevel, authorityLevels),
      freshnessStatus: parseCsvEnum(req.query.freshnessStatus, freshnessStatuses),
      sourceId: parseQueryText(req.query.sourceId),
      minScore: parseFiniteNumber(req.query.minScore),
      maxScore: parseFiniteNumber(req.query.maxScore),
      collectedAfter: parseIsoDateQuery(req.query.collectedAfter),
      collectedBefore: parseIsoDateQuery(req.query.collectedBefore),
      publishedAfter: parseIsoDateQuery(req.query.publishedAfter),
      publishedBefore: parseIsoDateQuery(req.query.publishedBefore),
      hasPublishedAt: parseBooleanQuery(req.query.hasPublishedAt),
      hasFullText: parseBooleanQuery(req.query.hasFullText),
      action: parseCsvEnum(req.query.action, actionKinds),
      sort: parseSort(req.query.sort, articleSorts, 'collected'),
      direction: parseDirection(req.query.direction),
      limit: parseIntegerLimit(req.query.limit, { fallback: 100, max: 200 }),
      offset: parseIntegerOffset(req.query.offset),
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
      ? rawItems.listResult(allOptions)
      : rawItems.listResult(visibleOptions);
    const visibleTotal = keywordVisibility === 'enabled'
      ? result.total
      : rawItems.count(visibleOptions);
    const allTotal = keywordVisibility === 'all'
      ? result.total
      : rawItems.count(allOptions);

    res.json({
      ...result,
      allTotal,
      hiddenByKeywordTotal: Math.max(0, allTotal - visibleTotal),
      keywordVisibility,
    });
  });

  return router;
}
