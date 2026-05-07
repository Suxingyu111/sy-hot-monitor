import type {
  Confidence,
  EngagementSummary,
  EventEvidence,
  EventStatus,
  HotEvent,
  NotificationLevel,
  SourceAuthorityLevel,
  SourcePlatform,
  SourcePlatformGroup,
  SpoofRisk,
  FreshnessStatus,
  PublishedAtPrecision,
  UserActionKind,
  UserActionState,
} from '../../shared/types.js';
import {
  sourceDisplayGroupFor,
  sourcePlatformGroupLabel,
} from '../../shared/sourceDisplay.js';
import { createId, nowIso, type AppDatabase } from './database.js';
import { createRawItemEnrichmentsRepository } from './rawItemEnrichmentsRepository.js';
import { createUserActionsRepository } from './userActionsRepository.js';

export interface CreateEventEvidenceInput {
  rawItemId?: string;
  url: string;
  title: string;
  reason: string;
}

export interface CreateEventInput {
  topicId?: string;
  title: string;
  summary: string;
  eventType: string;
  confidence: Confidence;
  heatScore: number;
  spoofRisk: SpoofRisk;
  notificationLevel: NotificationLevel;
  status: EventStatus;
  evidence: CreateEventEvidenceInput[];
  analysisJson: Record<string, unknown>;
}

interface EventRow {
  id: string;
  topic_id: string | null;
  title: string;
  summary: string;
  event_type: string;
  confidence: Confidence;
  heat_score: number;
  spoof_risk: SpoofRisk;
  notification_level: NotificationLevel;
  status: EventStatus;
  first_seen_at: string;
  last_seen_at: string;
  analysis_json: string;
}

interface EventEvidenceRow {
  id: string;
  event_id: string;
  raw_item_id: string | null;
  source_name: string | null;
  source_platform: SourcePlatform | null;
  source_type: 'official' | 'community' | 'search' | null;
  authority_level: SourceAuthorityLevel | null;
  engagement_json: string | null;
  published_at: string | null;
  collected_at: string | null;
  published_at_precision: PublishedAtPrecision | null;
  freshness_status: FreshnessStatus | null;
  score: number | null;
  keyword_value: string | null;
  url: string;
  title: string;
  reason: string;
  created_at: string;
}

export type EventListSort =
  | 'newest'
  | 'updated'
  | 'heat'
  | 'confidence'
  | 'risk'
  | 'notification'
  | 'evidence';

export interface EventListOptions {
  limit: number;
  offset?: number;
  query?: string;
  confidence?: Confidence[];
  spoofRisk?: SpoofRisk[];
  notificationLevel?: NotificationLevel[];
  status?: EventStatus[];
  eventType?: string;
  minHeat?: number;
  maxHeat?: number;
  platform?: SourcePlatform[];
  sourceGroup?: SourcePlatformGroup[];
  keywordValue?: string;
  enabledKeywordValues?: string[];
  sourceType?: Array<'official' | 'community' | 'search'>;
  authorityLevel?: SourceAuthorityLevel[];
  freshnessStatus?: FreshnessStatus[];
  seenAfter?: string;
  seenBefore?: string;
  action?: UserActionKind[];
  sort?: EventListSort;
  direction?: 'asc' | 'desc';
}

export interface FacetCount {
  value: string;
  label: string;
  count: number;
}

export interface EventListResult {
  items: HotEvent[];
  total: number;
  limit: number;
  offset: number;
  facets: Record<string, FacetCount[]>;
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

function mapEvidence(row: EventEvidenceRow): EventEvidence {
  const engagementJson =
    row.engagement_json === null ? undefined : parseJsonObject(row.engagement_json);

  return {
    id: row.id,
    eventId: row.event_id,
    rawItemId: row.raw_item_id ?? undefined,
    sourceName: row.source_name ?? undefined,
    sourcePlatform: row.source_platform ?? undefined,
    sourceType: row.source_type ?? undefined,
    authorityLevel: row.authority_level ?? undefined,
    engagementJson,
    engagementSummary: engagementJson ? engagementSummary(engagementJson) : undefined,
    publishedAt: row.published_at ?? undefined,
    collectedAt: row.collected_at ?? undefined,
    publishedAtPrecision: row.published_at_precision ?? undefined,
    freshnessStatus: row.freshness_status ?? undefined,
    score: row.score ?? undefined,
    keywordValue: row.keyword_value ?? undefined,
    url: row.url,
    title: row.title,
    reason: row.reason,
    createdAt: row.created_at,
  };
}

function mapEvent(
  row: EventRow,
  evidence: EventEvidence[],
  actionState: UserActionState | undefined,
): HotEvent {
  return {
    id: row.id,
    topicId: row.topic_id ?? undefined,
    title: row.title,
    summary: row.summary,
    eventType: row.event_type,
    confidence: row.confidence,
    heatScore: row.heat_score,
    spoofRisk: row.spoof_risk,
    notificationLevel: row.notification_level,
    status: row.status,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    analysisJson: JSON.parse(row.analysis_json) as Record<string, unknown>,
    actionState,
    evidence,
  };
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

function addIdFilter(
  params: Record<string, unknown>,
  ids: readonly string[],
  prefix: string,
): string {
  return ids
    .map((id, index) => {
      const key = `${prefix}${index}`;
      params[key] = id;
      return `@${key}`;
    })
    .join(', ');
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

function addSourceGroupFilter(filters: string[], groups: SourcePlatformGroup[] | undefined): void {
  if (!groups?.length) return;
  filters.push(`(${groups.map(sourceGroupFilterExpression).join(' OR ')})`);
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

function enabledKeywordEvidenceFilter(
  params: Record<string, unknown>,
  enabledKeywordValues: string[] | undefined,
): string | undefined {
  const values = normalizedKeywordValues(enabledKeywordValues);
  if (values === undefined) {
    return undefined;
  }

  const keywordExpression =
    "trim(COALESCE(json_extract(raw_items.raw_json, '$.keywordValue'), ''))";
  const keywordCondition = values.length === 0
    ? `${keywordExpression} = ''`
    : `(${keywordExpression} = '' OR lower(${keywordExpression}) IN (${
        values.map((value, index) => {
          const key = `enabledKeyword${index}`;
          params[key] = value;
          return `@${key}`;
        }).join(', ')
      }))`;

  return `EXISTS (
    SELECT 1 FROM event_evidence
    LEFT JOIN raw_items ON raw_items.id = event_evidence.raw_item_id
    WHERE event_evidence.event_id = events.id
      AND ${keywordCondition}
  )`;
}

function confidenceFacetLabel(value: Confidence): string {
  if (value === 'high') return '高可信';
  if (value === 'medium') return '中可信';
  return '低可信';
}

function spoofRiskFacetLabel(value: SpoofRisk): string {
  if (value === 'high') return '高风险';
  if (value === 'medium') return '需核验';
  return '低风险';
}

function notificationFacetLabel(value: NotificationLevel): string {
  if (value === 'immediate') return '立即通知';
  if (value === 'digest') return '摘要通知';
  return '静默';
}

function statusFacetLabel(value: EventStatus): string {
  if (value === 'active') return '活跃';
  if (value === 'pending_analysis') return '待分析';
  return '已忽略';
}

function actionFacetLabel(value: UserActionKind): string {
  if (value === 'read') return '已读';
  if (value === 'saved') return '已收藏';
  return '已忽略';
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

function eventKeywordValues(event: HotEvent): string[] {
  const analysisKeywords = Array.isArray(event.analysisJson.keywords)
    ? event.analysisJson.keywords.filter((value): value is string => typeof value === 'string')
    : [];

  return Array.from(new Set([
    ...analysisKeywords,
    ...event.evidence
      .map((evidence) => evidence.keywordValue)
      .filter((value): value is string => Boolean(value)),
  ]));
}

function eventPlatformGroups(event: HotEvent): SourcePlatformGroup[] {
  return Array.from(new Set(event.evidence.map((evidence) => sourceDisplayGroupFor({
    name: evidence.sourceName ?? evidence.title,
    platform: evidence.sourcePlatform,
    url: evidence.url,
  }))));
}

function buildEventFacets(events: HotEvent[]): Record<string, FacetCount[]> {
  const confidences = new Map<string, FacetCount>();
  const spoofRisks = new Map<string, FacetCount>();
  const notificationLevels = new Map<string, FacetCount>();
  const statuses = new Map<string, FacetCount>();
  const eventTypes = new Map<string, FacetCount>();
  const sourceGroups = new Map<string, FacetCount>();
  const keywordValues = new Map<string, FacetCount>();
  const actions = new Map<string, FacetCount>();

  for (const event of events) {
    incrementFacet(confidences, event.confidence, confidenceFacetLabel(event.confidence));
    incrementFacet(spoofRisks, event.spoofRisk, spoofRiskFacetLabel(event.spoofRisk));
    incrementFacet(
      notificationLevels,
      event.notificationLevel,
      notificationFacetLabel(event.notificationLevel),
    );
    incrementFacet(statuses, event.status, statusFacetLabel(event.status));
    incrementFacet(eventTypes, event.eventType, event.eventType);

    for (const group of eventPlatformGroups(event)) {
      incrementFacet(sourceGroups, group, sourcePlatformGroupLabel(group));
    }

    for (const value of eventKeywordValues(event)) {
      incrementFacet(keywordValues, value, value);
    }

    for (const action of ['read', 'saved', 'ignored'] as const) {
      if (event.actionState?.[action]) {
        incrementFacet(actions, action, actionFacetLabel(action));
      }
    }
  }

  return {
    confidence: facetEntries(confidences),
    spoofRisk: facetEntries(spoofRisks),
    notificationLevel: facetEntries(notificationLevels),
    status: facetEntries(statuses),
    eventType: facetEntries(eventTypes),
    sourceGroup: facetEntries(sourceGroups),
    keywordValue: facetEntries(keywordValues),
    action: facetEntries(actions),
  };
}

function eventSortExpression(sort: EventListSort | undefined): string {
  if (sort === 'updated') return 'events.last_seen_at';
  if (sort === 'heat') return 'events.heat_score';
  if (sort === 'confidence') {
    return `CASE events.confidence
      WHEN 'high' THEN 3
      WHEN 'medium' THEN 2
      ELSE 1
    END`;
  }
  if (sort === 'risk') {
    return `CASE events.spoof_risk
      WHEN 'low' THEN 3
      WHEN 'medium' THEN 2
      ELSE 1
    END`;
  }
  if (sort === 'notification') {
    return `CASE events.notification_level
      WHEN 'immediate' THEN 3
      WHEN 'digest' THEN 2
      ELSE 1
    END`;
  }
  if (sort === 'evidence') {
    return `(SELECT COUNT(*) FROM event_evidence
      WHERE event_evidence.event_id = events.id)`;
  }

  return 'events.first_seen_at';
}

export function createEventsRepository(db: AppDatabase) {
  const enrichments = createRawItemEnrichmentsRepository(db);
  const userActions = createUserActionsRepository(db);

  function loadEvidenceRowsForEventIds(eventIds: string[]): EventEvidenceRow[] {
    if (eventIds.length === 0) {
      return [];
    }

    const params: Record<string, unknown> = {};
    const eventIdFilter = addIdFilter(params, eventIds, 'eventId');

    return db
      .prepare(
        `SELECT
          event_evidence.*,
          sources.name AS source_name,
          raw_items.platform AS source_platform,
          raw_items.source_type,
          raw_items.authority_level,
          raw_items.engagement_json,
          raw_items.published_at,
          raw_items.collected_at,
          raw_items.published_at_precision,
          raw_items.freshness_status,
          raw_items.score,
          json_extract(raw_items.raw_json, '$.keywordValue') AS keyword_value
        FROM event_evidence
        LEFT JOIN raw_items ON raw_items.id = event_evidence.raw_item_id
        LEFT JOIN sources ON sources.id = raw_items.source_id
        WHERE event_evidence.event_id IN (${eventIdFilter})
        ORDER BY event_evidence.event_id ASC,
          event_evidence.created_at ASC,
          event_evidence.id ASC`,
      )
      .all(params) as EventEvidenceRow[];
  }

  function attachEvidenceDetails(evidenceRows: EventEvidenceRow[]): EventEvidence[] {
    const evidence = evidenceRows.map(mapEvidence);
    const rawItemIds = evidence
      .map((item) => item.rawItemId)
      .filter((id): id is string => Boolean(id));
    const enrichmentById = enrichments.findSummaryByRawItemIds(rawItemIds);
    const actionById = userActions.statesForTargets('raw_item', rawItemIds);

    return evidence.map((item) => ({
      ...item,
      enrichment: item.rawItemId ? enrichmentById.get(item.rawItemId) : undefined,
      actionState: item.rawItemId ? actionById.get(item.rawItemId) : undefined,
    }));
  }

  function mapEventsWithEvidence(rows: EventRow[]): HotEvent[] {
    const eventIds = rows.map((row) => row.id);
    const evidenceByEventId = new Map<string, EventEvidence[]>(
      eventIds.map((eventId) => [eventId, []]),
    );
    const evidence = attachEvidenceDetails(loadEvidenceRowsForEventIds(eventIds));
    const actionByEventId = userActions.statesForTargets('event', eventIds);

    for (const item of evidence) {
      const group = evidenceByEventId.get(item.eventId);
      if (group) {
        group.push(item);
      }
    }

    return rows.map((row) => mapEvent(
      row,
      evidenceByEventId.get(row.id) ?? [],
      actionByEventId.get(row.id),
    ));
  }

  function mapEventsWithFacetEvidence(rows: EventRow[]): HotEvent[] {
    const eventIds = rows.map((row) => row.id);
    const evidenceByEventId = new Map<string, EventEvidence[]>(
      eventIds.map((eventId) => [eventId, []]),
    );
    const evidence = loadEvidenceRowsForEventIds(eventIds).map(mapEvidence);

    for (const item of evidence) {
      const group = evidenceByEventId.get(item.eventId);
      if (group) {
        group.push(item);
      }
    }

    return rows.map((row) => mapEvent(
      row,
      evidenceByEventId.get(row.id) ?? [],
      undefined,
    ));
  }

  function getById(id: string): HotEvent | undefined {
    const row = db
      .prepare('SELECT * FROM events WHERE id = @id')
      .get({ id }) as EventRow | undefined;

    if (!row) {
      return undefined;
    }

    return mapEventsWithEvidence([row])[0];
  }

  const insertEvent = db.prepare(
    `INSERT INTO events (
      id,
      topic_id,
      title,
      summary,
      event_type,
      confidence,
      heat_score,
      spoof_risk,
      notification_level,
      status,
      first_seen_at,
      last_seen_at,
      analysis_json
    ) VALUES (
      @id,
      @topicId,
      @title,
      @summary,
      @eventType,
      @confidence,
      @heatScore,
      @spoofRisk,
      @notificationLevel,
      @status,
      @firstSeenAt,
      @lastSeenAt,
      @analysisJson
    )`,
  );

  const insertEvidence = db.prepare(
    `INSERT INTO event_evidence (
      id,
      event_id,
      raw_item_id,
      url,
      title,
      reason,
      created_at
    ) VALUES (
      @id,
      @eventId,
      @rawItemId,
      @url,
      @title,
      @reason,
      @createdAt
    )`,
  );

  const findByGroupKey = db.prepare(
    `SELECT id FROM events
    WHERE json_extract(analysis_json, '$.groupKey') = @groupKey
    LIMIT 1`,
  );

  const createEventInTransaction = db.transaction(
    (input: CreateEventInput): string => {
      const id = createId('event');
      const timestamp = nowIso();

      insertEvent.run({
        id,
        topicId: input.topicId ?? null,
        title: input.title,
        summary: input.summary,
        eventType: input.eventType,
        confidence: input.confidence,
        heatScore: input.heatScore,
        spoofRisk: input.spoofRisk,
        notificationLevel: input.notificationLevel,
        status: input.status,
        firstSeenAt: timestamp,
        lastSeenAt: timestamp,
        analysisJson: JSON.stringify(input.analysisJson),
      });

      for (const evidence of input.evidence) {
        insertEvidence.run({
          id: createId('evidence'),
          eventId: id,
          rawItemId: evidence.rawItemId ?? null,
          url: evidence.url,
          title: evidence.title,
          reason: evidence.reason,
          createdAt: timestamp,
        });
      }

      return id;
    },
  );

  function buildEventListWhere(options: EventListOptions) {
    const where: string[] = [];
    const params: Record<string, unknown> = {
      limit: Math.max(1, Math.floor(options.limit)),
      offset: Math.max(0, Math.floor(options.offset ?? 0)),
    };
    const actionFilters = Array.from(new Set(options.action ?? []));

    if (!actionFilters.includes('ignored')) {
      where.push(`NOT EXISTS (
        SELECT 1 FROM item_user_actions
        WHERE item_user_actions.target_type = 'event'
          AND item_user_actions.target_id = events.id
          AND item_user_actions.action = 'ignored'
      )`);
    }

    if (actionFilters.length > 0) {
      const actionWhere: string[] = [];
      addInFilter(actionWhere, params, 'item_user_actions.action', actionFilters, 'action');
      where.push(`EXISTS (
        SELECT 1 FROM item_user_actions
        WHERE item_user_actions.target_type = 'event'
          AND item_user_actions.target_id = events.id
          AND ${actionWhere.join(' AND ')}
      )`);
    }

    if (options.query) {
      params.query = `%${escapeLikeTerm(options.query)}%`;
      where.push(
        `(events.title LIKE @query ESCAPE '\\'
          OR events.summary LIKE @query ESCAPE '\\'
          OR events.event_type LIKE @query ESCAPE '\\'
          OR events.analysis_json LIKE @query ESCAPE '\\'
          OR EXISTS (
            SELECT 1 FROM event_evidence
            WHERE event_evidence.event_id = events.id
              AND (
                event_evidence.title LIKE @query ESCAPE '\\'
                OR event_evidence.reason LIKE @query ESCAPE '\\'
                OR event_evidence.url LIKE @query ESCAPE '\\'
              )
          ))`,
      );
    }

    addInFilter(where, params, 'events.confidence', options.confidence, 'confidence');
    addInFilter(where, params, 'events.spoof_risk', options.spoofRisk, 'spoofRisk');
    addInFilter(
      where,
      params,
      'events.notification_level',
      options.notificationLevel,
      'notificationLevel',
    );
    addInFilter(where, params, 'events.status', options.status, 'status');

    if (options.eventType?.trim()) {
      params.eventType = options.eventType.trim();
      where.push('events.event_type = @eventType');
    }

    if (options.minHeat !== undefined) {
      params.minHeat = options.minHeat;
      where.push('events.heat_score >= @minHeat');
    }

    if (options.maxHeat !== undefined) {
      params.maxHeat = options.maxHeat;
      where.push('events.heat_score <= @maxHeat');
    }

    if (options.seenAfter) {
      params.seenAfter = options.seenAfter;
      where.push('events.first_seen_at >= @seenAfter');
    }

    if (options.seenBefore) {
      params.seenBefore = options.seenBefore;
      where.push('events.first_seen_at <= @seenBefore');
    }

    const evidenceFilters: string[] = [];
    const enabledKeywordFilter = enabledKeywordEvidenceFilter(
      params,
      options.enabledKeywordValues,
    );
    if (enabledKeywordFilter) {
      where.push(enabledKeywordFilter);
    }

    addInFilter(evidenceFilters, params, 'raw_items.platform', options.platform, 'platform');
    addSourceGroupFilter(evidenceFilters, options.sourceGroup);

    if (options.keywordValue?.trim()) {
      params.keywordValue = options.keywordValue.trim();
      evidenceFilters.push("json_extract(raw_items.raw_json, '$.keywordValue') = @keywordValue");
    }

    addInFilter(
      evidenceFilters,
      params,
      'raw_items.source_type',
      options.sourceType,
      'sourceType',
    );
    addInFilter(
      evidenceFilters,
      params,
      'raw_items.authority_level',
      options.authorityLevel,
      'authorityLevel',
    );
    addInFilter(
      evidenceFilters,
      params,
      'raw_items.freshness_status',
      options.freshnessStatus,
      'freshnessStatus',
    );

    if (evidenceFilters.length > 0) {
      where.push(
        `EXISTS (
          SELECT 1 FROM event_evidence
          JOIN raw_items ON raw_items.id = event_evidence.raw_item_id
          LEFT JOIN sources ON sources.id = raw_items.source_id
          WHERE event_evidence.event_id = events.id
            AND ${evidenceFilters.join(' AND ')}
        )`,
      );
    }

    return {
      whereSql: where.length > 0 ? `WHERE ${where.join(' AND ')}` : '',
      params,
    };
  }

  function listResult(options: EventListOptions): EventListResult {
    const { whereSql, params } = buildEventListWhere(options);
    const direction = options.direction === 'asc' ? 'ASC' : 'DESC';
    const rows = db
      .prepare(
        `SELECT events.* FROM events
        ${whereSql}
        ORDER BY ${eventSortExpression(options.sort)} ${direction},
          events.first_seen_at DESC,
          events.id DESC
        LIMIT @limit OFFSET @offset`,
      )
      .all(params) as EventRow[];
    const filterParams = { ...params };
    delete filterParams.limit;
    delete filterParams.offset;
    const countRow = db
      .prepare(
        `SELECT COUNT(*) AS count FROM events
        ${whereSql}`,
      )
      .get(filterParams) as { count: number } | undefined;
    const facetRows = db
      .prepare(
        `SELECT events.* FROM events
        ${whereSql}`,
      )
      .all(filterParams) as EventRow[];
    const facetEvents = mapEventsWithFacetEvidence(facetRows);

    return {
      items: mapEventsWithEvidence(rows),
      total: countRow?.count ?? 0,
      limit: params.limit as number,
      offset: params.offset as number,
      facets: buildEventFacets(facetEvents),
    };
  }

  function count(options: EventListOptions): number {
    const { whereSql, params } = buildEventListWhere(options);
    const filterParams = { ...params };
    delete filterParams.limit;
    delete filterParams.offset;
    const countRow = db
      .prepare(
        `SELECT COUNT(*) AS count FROM events
        ${whereSql}`,
      )
      .get(filterParams) as { count: number } | undefined;

    return countRow?.count ?? 0;
  }

  return {
    createEvent(input: CreateEventInput): HotEvent {
      const id = createEventInTransaction(input);
      const event = getById(id);

      if (!event) {
        throw new Error('Created event could not be loaded');
      }

      return event;
    },

    listResult,
    count,

    list(options: EventListOptions): HotEvent[] {
      return listResult(options).items;
    },

    hasGroupKey(groupKey: string): boolean {
      const row = findByGroupKey.get({ groupKey }) as
        | Pick<EventRow, 'id'>
        | undefined;

      return Boolean(row);
    },

    getById,
  };
}
