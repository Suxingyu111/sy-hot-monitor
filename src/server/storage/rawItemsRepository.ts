import type {
  EngagementSummary,
  FreshnessStatus,
  RawCandidate,
  SearchArticle,
  SearchArticleDetail,
  SourceAuthorityLevel,
  SourcePlatform,
  SourcePlatformGroup,
  UserActionKind,
  UserActionState,
} from '../../shared/types.js';
import {
  sourceDisplayGroupFor,
  sourcePlatformGroupLabel,
} from '../../shared/sourceDisplay.js';
import { canonicalizeUrl } from '../analysis/dedupe.js';
import { evaluateCandidateFreshness } from '../collector/freshness.js';
import { createId, type AppDatabase } from './database.js';
import { createRawItemEnrichmentsRepository } from './rawItemEnrichmentsRepository.js';
import { createUserActionsRepository } from './userActionsRepository.js';
import { createHash } from 'node:crypto';

interface RawItemRow {
  id: string;
  source_id: string | null;
  source_name: string | null;
  topic_id: string | null;
  source_type: RawCandidate['sourceType'];
  platform: NonNullable<RawCandidate['platform']>;
  authority_level: NonNullable<RawCandidate['authorityLevel']>;
  external_id: string | null;
  engagement_json: string | null;
  dedupe_key: string;
  content_fingerprint: string;
  published_at_precision: NonNullable<RawCandidate['publishedAtPrecision']>;
  freshness_status: NonNullable<RawCandidate['freshnessStatus']>;
  url: string;
  title: string;
  content_excerpt: string | null;
  raw_summary: string | null;
  published_at: string | null;
  collected_at: string;
  score: number;
  keyword_value: string | null;
  raw_json?: string | null;
}

interface RawCandidateRow {
  id: string;
  source_id: string | null;
  topic_id: string | null;
  source_type: RawCandidate['sourceType'];
  platform: NonNullable<RawCandidate['platform']>;
  authority_level: NonNullable<RawCandidate['authorityLevel']>;
  external_id: string | null;
  engagement_json: string | null;
  dedupe_key: string;
  content_fingerprint: string;
  published_at_precision: NonNullable<RawCandidate['publishedAtPrecision']>;
  freshness_status: NonNullable<RawCandidate['freshnessStatus']>;
  url: string;
  title: string;
  content: string;
  published_at: string | null;
  collected_at: string;
  score: number;
  raw_json: string;
}

export type ArticleListSort =
  | 'collected'
  | 'published'
  | 'score'
  | 'authority'
  | 'freshness'
  | 'platform'
  | 'relevance';

export type ArticleListScope = 'all' | 'title';

export interface FacetCount {
  value: string;
  label: string;
  count: number;
}

export interface ArticleListResult {
  items: SearchArticle[];
  total: number;
  limit: number;
  offset: number;
  facets: Record<string, FacetCount[]>;
}

export interface ArticleListOptions {
  query?: string;
  scope?: ArticleListScope;
  platform?: SourcePlatform[];
  sourceGroup?: SourcePlatformGroup[];
  keywordValue?: string;
  enabledKeywordValues?: string[];
  sourceType?: Array<'official' | 'community' | 'search'>;
  authorityLevel?: SourceAuthorityLevel[];
  freshnessStatus?: FreshnessStatus[];
  sourceId?: string;
  minScore?: number;
  maxScore?: number;
  collectedAfter?: string;
  collectedBefore?: string;
  publishedAfter?: string;
  publishedBefore?: string;
  hasPublishedAt?: boolean;
  hasFullText?: boolean;
  action?: UserActionKind[];
  sort?: ArticleListSort;
  direction?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

function escapeLikeTerm(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function addInFilter(
  where: string[],
  params: Record<string, unknown>,
  expression: string,
  values: readonly string[] | undefined,
  prefix: string,
): void {
  if (!values?.length) {
    return;
  }

  const placeholders = values.map((value, index) => {
    const key = `${prefix}${index}`;
    params[key] = value;
    return `@${key}`;
  });
  where.push(`${expression} IN (${placeholders.join(', ')})`);
}

function sourceGroupFilterExpression(group: SourcePlatformGroup): string {
  if (group === 'x-twitter') return "raw_items.platform = 'x'";
  if (group === 'google') {
    return `(
      json_extract(raw_items.raw_json, '$.provider') = 'google_news'
      OR lower(raw_items.url) LIKE '%google%'
      OR lower(COALESCE(sources.name, '')) LIKE '%google%'
      OR lower(COALESCE(sources.url, '')) LIKE '%google%'
    )`;
  }
  if (group === 'bing') {
    return `(
      json_extract(raw_items.raw_json, '$.provider') = 'bing_news'
      OR lower(raw_items.url) LIKE '%bing.com%'
      OR lower(COALESCE(sources.name, '')) LIKE '%bing%'
      OR lower(COALESCE(sources.url, '')) LIKE '%bing.com%'
    )`;
  }
  if (group === 'openai') {
    return `(
      lower(raw_items.url) LIKE '%openai.com%'
      OR lower(COALESCE(sources.name, '')) LIKE '%openai%'
      OR lower(COALESCE(sources.url, '')) LIKE '%openai.com%'
    )`;
  }
  if (group === 'hugging-face') {
    return `(
      lower(raw_items.url) LIKE '%huggingface.co%'
      OR lower(COALESCE(sources.name, '')) LIKE '%hugging face%'
      OR lower(COALESCE(sources.url, '')) LIKE '%huggingface.co%'
    )`;
  }
  if (group === 'hacker-news') return "raw_items.platform = 'hacker_news'";
  if (group === 'arxiv') {
    return `(
      json_extract(raw_items.raw_json, '$.provider') = 'arxiv'
      OR lower(raw_items.url) LIKE '%arxiv.org%'
      OR lower(COALESCE(sources.name, '')) LIKE '%arxiv%'
    )`;
  }
  if (group === 'duckduckgo') return "raw_items.platform = 'duckduckgo_lite'";
  if (group === 'sogou-weixin') return "raw_items.platform = 'sogou_weixin'";
  if (group === 'bilibili') return "raw_items.platform = 'bilibili'";
  if (group === 'weibo') return "raw_items.platform = 'weibo_hot'";
  if (group === 'searxng') return "raw_items.platform = 'searxng'";
  if (group === 'rss') return "raw_items.platform = 'rss'";
  return "raw_items.platform = 'search_rss'";
}

function addSourceGroupFilter(where: string[], groups: SourcePlatformGroup[] | undefined): void {
  if (!groups?.length) return;
  where.push(`(${groups.map(sourceGroupFilterExpression).join(' OR ')})`);
}

function normalizedKeywordValues(values: string[] | undefined): string[] | undefined {
  if (values === undefined) {
    return undefined;
  }

  return Array.from(
    new Set(
      values
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

function addEnabledKeywordFilter(
  where: string[],
  params: Record<string, unknown>,
  enabledKeywordValues: string[] | undefined,
): void {
  const values = normalizedKeywordValues(enabledKeywordValues);
  if (values === undefined) {
    return;
  }

  const keywordExpression =
    "trim(COALESCE(json_extract(raw_items.raw_json, '$.keywordValue'), ''))";
  if (values.length === 0) {
    where.push(`${keywordExpression} = ''`);
    return;
  }

  const placeholders = values.map((value, index) => {
    const key = `enabledKeyword${index}`;
    params[key] = value;
    return `@${key}`;
  });
  where.push(
    `(${keywordExpression} = '' OR lower(${keywordExpression}) IN (${placeholders.join(', ')}))`,
  );
}

function articleSortExpression(sort: ArticleListSort | undefined, hasQuery = false): string {
  if (sort === 'relevance' && hasQuery) {
    return `CASE
      WHEN lower(raw_items.title) = lower(@queryText) THEN 1000
      WHEN raw_items.title LIKE @query ESCAPE '\\' THEN 700
      WHEN raw_items.content LIKE @query ESCAPE '\\' THEN 300
      WHEN raw_items.url LIKE @query ESCAPE '\\' THEN 100
      WHEN raw_items.raw_json LIKE @query ESCAPE '\\' THEN 50
      ELSE 0
    END + raw_items.score`;
  }
  if (sort === 'published') return "COALESCE(raw_items.published_at, '')";
  if (sort === 'score') return 'raw_items.score';
  if (sort === 'platform') return 'raw_items.platform';
  if (sort === 'authority') {
    return `CASE raw_items.authority_level
      WHEN 'official' THEN 3
      WHEN 'trusted' THEN 2
      ELSE 1
    END`;
  }
  if (sort === 'freshness') {
    return `CASE raw_items.freshness_status
      WHEN 'fresh' THEN 4
      WHEN 'late' THEN 3
      WHEN 'unknown' THEN 2
      ELSE 1
    END`;
  }

  return 'raw_items.collected_at';
}

function parseJsonObject(value: string | null): Record<string, unknown> {
  if (!value) return {};

  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function actionStateOrDefault(value: UserActionState | undefined): UserActionState {
  return value ?? { read: false, saved: false, ignored: false };
}

function sourceTypeFacetLabel(value: SearchArticle['sourceType']): string {
  if (value === 'official') return '官方';
  if (value === 'search') return '搜索';
  return '社区';
}

function authorityFacetLabel(value: SourceAuthorityLevel): string {
  if (value === 'official') return '官方';
  if (value === 'trusted') return '可信';
  return '社区';
}

function freshnessFacetLabel(value: FreshnessStatus): string {
  if (value === 'fresh') return '新鲜';
  if (value === 'late') return '延迟';
  if (value === 'stale') return '过期';
  return '未知';
}

function actionFacetLabel(value: UserActionKind): string {
  if (value === 'read') return '已读';
  if (value === 'saved') return '已收藏';
  return '已忽略';
}

function contentStatusFacetLabel(value: string): string {
  if (value === 'full-text') return '有全文';
  if (value === 'preview') return '有摘要';
  return '待补采';
}

function incrementFacet(
  facets: Map<string, FacetCount>,
  value: string | undefined,
  label: string | undefined,
): void {
  if (!value) return;

  const current = facets.get(value);
  facets.set(value, {
    value,
    label: label ?? value,
    count: (current?.count ?? 0) + 1,
  });
}

function facetEntries(facets: Map<string, FacetCount>): FacetCount[] {
  return Array.from(facets.values()).sort((left, right) => {
    if (right.count !== left.count) return right.count - left.count;
    return left.label.localeCompare(right.label, 'zh-CN');
  });
}

function articleContentStatus(article: SearchArticle): string {
  if (article.enrichment?.fullTextPreview?.trim()) return 'full-text';
  if (article.enrichment?.excerpt?.trim() || article.summary.trim()) return 'preview';
  return 'missing';
}

function buildArticleFacets(articles: SearchArticle[]): Record<string, FacetCount[]> {
  const sourceGroups = new Map<string, FacetCount>();
  const sourceTypes = new Map<string, FacetCount>();
  const authorityLevels = new Map<string, FacetCount>();
  const freshnessStatuses = new Map<string, FacetCount>();
  const keywordValues = new Map<string, FacetCount>();
  const actions = new Map<string, FacetCount>();
  const contentStatuses = new Map<string, FacetCount>();

  for (const article of articles) {
    const group = sourceDisplayGroupFor({
      name: article.sourceName,
      platform: article.platform,
      url: article.url,
    });
    incrementFacet(sourceGroups, group, sourcePlatformGroupLabel(group));
    incrementFacet(sourceTypes, article.sourceType, sourceTypeFacetLabel(article.sourceType));
    incrementFacet(
      authorityLevels,
      article.authorityLevel,
      article.authorityLevel ? authorityFacetLabel(article.authorityLevel) : undefined,
    );
    incrementFacet(
      freshnessStatuses,
      article.freshnessStatus,
      article.freshnessStatus ? freshnessFacetLabel(article.freshnessStatus) : undefined,
    );
    incrementFacet(keywordValues, article.keywordValue, article.keywordValue);
    incrementFacet(
      contentStatuses,
      articleContentStatus(article),
      contentStatusFacetLabel(articleContentStatus(article)),
    );

    for (const action of ['read', 'saved', 'ignored'] as const) {
      if (article.actionState?.[action]) {
        incrementFacet(actions, action, actionFacetLabel(action));
      }
    }
  }

  return {
    sourceGroup: facetEntries(sourceGroups),
    sourceType: facetEntries(sourceTypes),
    authorityLevel: facetEntries(authorityLevels),
    freshnessStatus: facetEntries(freshnessStatuses),
    keywordValue: facetEntries(keywordValues),
    action: facetEntries(actions),
    contentStatus: facetEntries(contentStatuses),
  };
}

function engagementSummary(value: Record<string, unknown>): EngagementSummary | undefined {
  const metrics: Record<string, number | string | boolean> = {};

  for (const [key, metric] of Object.entries(value)) {
    if (
      typeof metric === 'number' ||
      typeof metric === 'string' ||
      typeof metric === 'boolean'
    ) {
      metrics[key] = metric;
    }
  }

  return Object.keys(metrics).length > 0 ? { metrics } : undefined;
}

const maxSummaryLength = 280;

function cleanSummary(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toSummary(...values: Array<string | null>): string {
  const summary = values
    .map((value) => cleanSummary(value ?? ''))
    .find((value) => value.length > 0);

  if (!summary) {
    return '暂无摘要';
  }

  if (summary.length <= maxSummaryLength) {
    return summary;
  }

  return `${summary.slice(0, maxSummaryLength)}...`;
}

function toSearchArticle(row: RawItemRow): SearchArticle {
  return {
    id: row.id,
    sourceId: row.source_id ?? undefined,
    sourceName: row.source_name ?? undefined,
    topicId: row.topic_id ?? undefined,
    sourceType: row.source_type,
    platform: row.platform,
    authorityLevel: row.authority_level,
    externalId: row.external_id ?? undefined,
    engagementJson: parseJsonObject(row.engagement_json),
    dedupeKey: row.dedupe_key,
    contentFingerprint: row.content_fingerprint,
    publishedAtPrecision: row.published_at_precision,
    freshnessStatus: row.freshness_status,
    url: row.url,
    title: row.title,
    summary: toSummary(row.raw_summary, row.content_excerpt),
    publishedAt: row.published_at ?? undefined,
    collectedAt: row.collected_at,
    score: row.score,
    keywordValue: row.keyword_value ?? undefined,
  };
}

function toRawCandidate(row: RawCandidateRow): RawCandidate {
  return {
    id: row.id,
    sourceId: row.source_id ?? undefined,
    topicId: row.topic_id ?? undefined,
    sourceType: row.source_type,
    platform: row.platform,
    authorityLevel: row.authority_level,
    externalId: row.external_id ?? undefined,
    engagementJson: parseJsonObject(row.engagement_json),
    dedupeKey: row.dedupe_key,
    contentFingerprint: row.content_fingerprint,
    publishedAtPrecision: row.published_at_precision,
    freshnessStatus: row.freshness_status,
    url: row.url,
    title: row.title,
    content: row.content,
    publishedAt: row.published_at ?? undefined,
    collectedAt: row.collected_at,
    score: row.score,
    rawJson: parseJsonObject(row.raw_json),
  };
}

function rawItemDedupeKey(candidate: RawCandidate): string {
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

function contentFingerprint(candidate: RawCandidate): string {
  if (candidate.contentFingerprint?.trim()) {
    return candidate.contentFingerprint.trim();
  }

  return createHash('sha256')
    .update(
      `${candidate.title.trim().toLowerCase()}\n${candidate.content.trim().toLowerCase()}`,
    )
    .digest('hex');
}

export function createRawItemsRepository(db: AppDatabase) {
  const enrichments = createRawItemEnrichmentsRepository(db);
  const userActions = createUserActionsRepository(db);
  const sourceExists = db.prepare('SELECT 1 FROM sources WHERE id = @id LIMIT 1');
  const insertRawItem = db.prepare(
    `INSERT OR IGNORE INTO raw_items (
      id,
      source_id,
      topic_id,
      source_type,
      platform,
      authority_level,
      external_id,
      engagement_json,
      dedupe_key,
      content_fingerprint,
      published_at_precision,
      freshness_status,
      url,
      title,
      content,
      published_at,
      collected_at,
      score,
      raw_json
    ) VALUES (
      @id,
      @sourceId,
      @topicId,
      @sourceType,
      @platform,
      @authorityLevel,
      @externalId,
      @engagementJson,
      @dedupeKey,
      @contentFingerprint,
      @publishedAtPrecision,
      @freshnessStatus,
      @url,
      @title,
      @content,
      @publishedAt,
      @collectedAt,
      @score,
      @rawJson
    )`,
  );

  const saveManyInTransaction = db.transaction(
    (candidates: RawCandidate[]): RawCandidate[] =>
      candidates.flatMap((candidate) => {
        const freshness = evaluateCandidateFreshness(
          candidate.publishedAt,
          new Date(candidate.collectedAt),
        );
        const savedCandidate: RawCandidate = {
          ...candidate,
          id: createId('raw'),
          platform: candidate.platform ?? 'search_rss',
          authorityLevel: candidate.authorityLevel ?? 'community',
          engagementJson: candidate.engagementJson ?? {},
          dedupeKey: rawItemDedupeKey(candidate),
          contentFingerprint: contentFingerprint(candidate),
          publishedAt: freshness.publishedAt ?? candidate.publishedAt,
          publishedAtPrecision: candidate.publishedAtPrecision ?? freshness.precision,
          freshnessStatus: candidate.freshnessStatus ?? freshness.status,
        };
        const sourceId =
          savedCandidate.sourceId && sourceExists.get({ id: savedCandidate.sourceId })
            ? savedCandidate.sourceId
            : null;

        const result = insertRawItem.run({
          id: savedCandidate.id,
          sourceId,
          topicId: savedCandidate.topicId ?? null,
          sourceType: savedCandidate.sourceType,
          platform: savedCandidate.platform,
          authorityLevel: savedCandidate.authorityLevel,
          externalId: savedCandidate.externalId ?? null,
          engagementJson: JSON.stringify(savedCandidate.engagementJson),
          dedupeKey: savedCandidate.dedupeKey,
          contentFingerprint: savedCandidate.contentFingerprint,
          publishedAtPrecision: savedCandidate.publishedAtPrecision,
          freshnessStatus: savedCandidate.freshnessStatus,
          url: savedCandidate.url,
          title: savedCandidate.title,
          content: savedCandidate.content,
          publishedAt: savedCandidate.publishedAt ?? null,
          collectedAt: savedCandidate.collectedAt,
          score: savedCandidate.score,
          rawJson: JSON.stringify(savedCandidate.rawJson),
        });

        return result.changes > 0 ? [savedCandidate] : [];
      }),
  );

  const rawItemListSelect = `SELECT
      raw_items.id,
      raw_items.source_id,
      sources.name AS source_name,
      raw_items.topic_id,
      raw_items.source_type,
      raw_items.platform,
      raw_items.authority_level,
      raw_items.external_id,
      raw_items.engagement_json,
      raw_items.dedupe_key,
      raw_items.content_fingerprint,
      raw_items.published_at_precision,
      raw_items.freshness_status,
      raw_items.url,
      raw_items.title,
      substr(raw_items.content, 1, 600) AS content_excerpt,
      json_extract(raw_items.raw_json, '$.content') AS raw_summary,
      raw_items.published_at,
      raw_items.collected_at,
      raw_items.score,
      json_extract(raw_items.raw_json, '$.keywordValue') AS keyword_value,
      raw_items.raw_json
    FROM raw_items
    LEFT JOIN sources ON sources.id = raw_items.source_id
    WHERE (
      raw_items.platform <> 'x'
      OR (
        json_extract(raw_items.raw_json, '$.keywordValue') IS NOT NULL
        AND instr(lower(raw_items.content), lower(json_extract(raw_items.raw_json, '$.keywordValue'))) > 0
      )
      OR json_extract(raw_items.raw_json, '$.contentFilter.mode') = 'source_only'
    )`;
  const getRawItemById = db.prepare(
    `SELECT
      id,
      source_id,
      topic_id,
      source_type,
      platform,
      authority_level,
      external_id,
      engagement_json,
      dedupe_key,
      content_fingerprint,
      published_at_precision,
      freshness_status,
      url,
      title,
      content,
      published_at,
      collected_at,
      score,
      raw_json
    FROM raw_items
    WHERE id = @id
    LIMIT 1`,
  );
  const getRawItemByDedupeKey = db.prepare(
    `SELECT
      id,
      source_id,
      topic_id,
      source_type,
      platform,
      authority_level,
      external_id,
      engagement_json,
      dedupe_key,
      content_fingerprint,
      published_at_precision,
      freshness_status,
      url,
      title,
      content,
      published_at,
      collected_at,
      score,
      raw_json
    FROM raw_items
    WHERE dedupe_key = @dedupeKey
    LIMIT 1`,
  );
  const getRawItemDetailById = db.prepare(
    `SELECT
      raw_items.id,
      raw_items.source_id,
      sources.name AS source_name,
      raw_items.topic_id,
      raw_items.source_type,
      raw_items.platform,
      raw_items.authority_level,
      raw_items.external_id,
      raw_items.engagement_json,
      raw_items.dedupe_key,
      raw_items.content_fingerprint,
      raw_items.published_at_precision,
      raw_items.freshness_status,
      raw_items.url,
      raw_items.title,
      raw_items.content AS content_excerpt,
      json_extract(raw_items.raw_json, '$.content') AS raw_summary,
      raw_items.published_at,
      raw_items.collected_at,
      raw_items.score,
      json_extract(raw_items.raw_json, '$.keywordValue') AS keyword_value
    FROM raw_items
    LEFT JOIN sources ON sources.id = raw_items.source_id
    WHERE raw_items.id = @id
    LIMIT 1`,
  );

  function hydratedArticlesFromRows(rows: RawItemRow[]): SearchArticle[] {
    const articles = rows.map(toSearchArticle);
    const ids = articles.map((article) => article.id);
    const enrichmentById = enrichments.findSummaryByRawItemIds(ids);
    const actionById = userActions.statesForTargets('raw_item', ids);

    return articles.map((article) => ({
      ...article,
      engagementSummary: engagementSummary(article.engagementJson ?? {}),
      enrichment: enrichmentById.get(article.id),
      actionState: actionStateOrDefault(actionById.get(article.id)),
    }));
  }

  function buildArticleListWhere(options: ArticleListOptions) {
    const where: string[] = [];
    const params: Record<string, unknown> = {
      limit: Math.max(1, Math.floor(options.limit ?? 100)),
      offset: Math.max(0, Math.floor(options.offset ?? 0)),
    };
    const query = options.query?.trim();
    const actionFilters = Array.from(new Set(options.action ?? []));

    if (!actionFilters.includes('ignored')) {
      where.push(`NOT EXISTS (
        SELECT 1 FROM item_user_actions
        WHERE item_user_actions.target_type = 'raw_item'
          AND item_user_actions.target_id = raw_items.id
          AND item_user_actions.action = 'ignored'
      )`);
    }

    if (actionFilters.length > 0) {
      const actionWhere: string[] = [];
      addInFilter(actionWhere, params, 'item_user_actions.action', actionFilters, 'action');
      where.push(`EXISTS (
        SELECT 1 FROM item_user_actions
        WHERE item_user_actions.target_type = 'raw_item'
          AND item_user_actions.target_id = raw_items.id
          AND ${actionWhere.join(' AND ')}
      )`);
    }

    if (query) {
      params.query = `%${escapeLikeTerm(query)}%`;
      params.queryText = query;
      if (options.scope === 'title') {
        where.push("raw_items.title LIKE @query ESCAPE '\\'");
      } else {
        where.push(
          `(raw_items.title LIKE @query ESCAPE '\\'
            OR raw_items.content LIKE @query ESCAPE '\\'
            OR raw_items.url LIKE @query ESCAPE '\\'
            OR raw_items.raw_json LIKE @query ESCAPE '\\')`,
        );
      }
    }

    addInFilter(where, params, 'raw_items.platform', options.platform, 'platform');
    addSourceGroupFilter(where, options.sourceGroup);
    addEnabledKeywordFilter(where, params, options.enabledKeywordValues);

    if (options.keywordValue?.trim()) {
      params.keywordValue = options.keywordValue.trim();
      where.push("json_extract(raw_items.raw_json, '$.keywordValue') = @keywordValue");
    }

    addInFilter(where, params, 'raw_items.source_type', options.sourceType, 'sourceType');
    addInFilter(
      where,
      params,
      'raw_items.authority_level',
      options.authorityLevel,
      'authorityLevel',
    );
    addInFilter(
      where,
      params,
      'raw_items.freshness_status',
      options.freshnessStatus,
      'freshnessStatus',
    );

    if (options.sourceId?.trim()) {
      params.sourceId = options.sourceId.trim();
      where.push('raw_items.source_id = @sourceId');
    }

    if (options.minScore !== undefined) {
      params.minScore = options.minScore;
      where.push('raw_items.score >= @minScore');
    }

    if (options.maxScore !== undefined) {
      params.maxScore = options.maxScore;
      where.push('raw_items.score <= @maxScore');
    }

    if (options.collectedAfter) {
      params.collectedAfter = options.collectedAfter;
      where.push('raw_items.collected_at >= @collectedAfter');
    }

    if (options.collectedBefore) {
      params.collectedBefore = options.collectedBefore;
      where.push('raw_items.collected_at <= @collectedBefore');
    }

    if (options.publishedAfter) {
      params.publishedAfter = options.publishedAfter;
      where.push('raw_items.published_at >= @publishedAfter');
    }

    if (options.publishedBefore) {
      params.publishedBefore = options.publishedBefore;
      where.push('raw_items.published_at <= @publishedBefore');
    }

    if (options.hasPublishedAt === true) {
      where.push('raw_items.published_at IS NOT NULL');
    } else if (options.hasPublishedAt === false) {
      where.push('raw_items.published_at IS NULL');
    }

    if (options.hasFullText === true) {
      where.push(`EXISTS (
        SELECT 1 FROM raw_item_enrichments
        WHERE raw_item_enrichments.raw_item_id = raw_items.id
          AND trim(COALESCE(raw_item_enrichments.full_text, '')) <> ''
      )`);
    } else if (options.hasFullText === false) {
      where.push(`NOT EXISTS (
        SELECT 1 FROM raw_item_enrichments
        WHERE raw_item_enrichments.raw_item_id = raw_items.id
          AND trim(COALESCE(raw_item_enrichments.full_text, '')) <> ''
      )`);
    }

    return {
      whereSql: where.length > 0 ? ` AND ${where.join(' AND ')}` : '',
      params,
      query,
    };
  }

  function listResult(options: ArticleListOptions = {}): ArticleListResult {
    const { whereSql, params, query } = buildArticleListWhere(options);
    const direction = options.direction === 'asc' ? 'ASC' : 'DESC';
    const rows = db.prepare(
      `${rawItemListSelect}
      ${whereSql}
      ORDER BY ${articleSortExpression(options.sort, Boolean(query))} ${direction},
        raw_items.collected_at DESC,
        raw_items.id DESC
      LIMIT @limit OFFSET @offset`,
    ).all(params);

    const filterParams = { ...params };
    delete filterParams.limit;
    delete filterParams.offset;
    const countRow = db.prepare(
      `SELECT COUNT(*) AS count
      FROM (${rawItemListSelect} ${whereSql}) filtered_raw_items`,
    ).get(filterParams) as { count: number } | undefined;
    const facetRows = db.prepare(
      `${rawItemListSelect}
      ${whereSql}`,
    ).all(filterParams) as RawItemRow[];
    const facetArticles = hydratedArticlesFromRows(facetRows);

    return {
      items: hydratedArticlesFromRows(rows as RawItemRow[]),
      total: countRow?.count ?? 0,
      limit: params.limit as number,
      offset: params.offset as number,
      facets: buildArticleFacets(facetArticles),
    };
  }

  function count(options: ArticleListOptions = {}): number {
    const { whereSql, params } = buildArticleListWhere(options);
    const filterParams = { ...params };
    delete filterParams.limit;
    delete filterParams.offset;
    const countRow = db.prepare(
      `SELECT COUNT(*) AS count
      FROM (${rawItemListSelect} ${whereSql}) filtered_raw_items`,
    ).get(filterParams) as { count: number } | undefined;

    return countRow?.count ?? 0;
  }

  return {
    saveMany(candidates: RawCandidate[]): RawCandidate[] {
      if (candidates.length === 0) {
        return [];
      }

      return saveManyInTransaction(candidates);
    },

    listResult,
    count,

    list(options: ArticleListOptions = {}): SearchArticle[] {
      return listResult(options).items;
    },

    getDetailById(id: string): SearchArticleDetail | undefined {
      const row = getRawItemDetailById.get({ id }) as RawItemRow | undefined;

      if (!row) {
        return undefined;
      }

      const article = toSearchArticle(row);
      const actionById = userActions.statesForTargets('raw_item', [id]);

      return {
        ...article,
        engagementSummary: engagementSummary(article.engagementJson ?? {}),
        enrichment: enrichments.findDetailByRawItemId(id),
        actionState: actionStateOrDefault(actionById.get(id)),
      };
    },

    findCandidatesByIds(ids: string[]): RawCandidate[] {
      const candidates: RawCandidate[] = [];

      for (const id of ids) {
        const row = getRawItemById.get({ id }) as RawCandidateRow | undefined;
        if (row) {
          candidates.push(toRawCandidate(row));
        }
      }

      return candidates;
    },

    findCandidatesByDedupeKeys(dedupeKeys: string[]): RawCandidate[] {
      const candidates: RawCandidate[] = [];
      const seen = new Set<string>();

      for (const dedupeKey of dedupeKeys) {
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        const row = getRawItemByDedupeKey.get({ dedupeKey }) as
          | RawCandidateRow
          | undefined;
        if (row) {
          candidates.push(toRawCandidate(row));
        }
      }

      return candidates;
    },
  };
}
