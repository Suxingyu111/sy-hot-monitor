import type {
  Confidence,
  EventEvidence,
  EventStatus,
  HotEvent,
  NotificationLevel,
  SourceAuthorityLevel,
  SourcePlatform,
  SpoofRisk,
  FreshnessStatus,
} from '../../shared/types.js';
import { createId, nowIso, type AppDatabase } from './database.js';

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
  query?: string;
  confidence?: Confidence[];
  spoofRisk?: SpoofRisk[];
  notificationLevel?: NotificationLevel[];
  status?: EventStatus[];
  eventType?: string;
  minHeat?: number;
  maxHeat?: number;
  platform?: SourcePlatform[];
  sourceType?: Array<'official' | 'community' | 'search'>;
  authorityLevel?: SourceAuthorityLevel[];
  freshnessStatus?: FreshnessStatus[];
  seenAfter?: string;
  seenBefore?: string;
  sort?: EventListSort;
  direction?: 'asc' | 'desc';
}

function mapEvidence(row: EventEvidenceRow): EventEvidence {
  return {
    id: row.id,
    eventId: row.event_id,
    rawItemId: row.raw_item_id ?? undefined,
    url: row.url,
    title: row.title,
    reason: row.reason,
    createdAt: row.created_at,
  };
}

function mapEvent(row: EventRow, evidence: EventEvidence[]): HotEvent {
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
  function getById(id: string): HotEvent | undefined {
    const row = db
      .prepare('SELECT * FROM events WHERE id = @id')
      .get({ id }) as EventRow | undefined;

    if (!row) {
      return undefined;
    }

    const evidenceRows = db
      .prepare(
        `SELECT * FROM event_evidence
        WHERE event_id = @eventId
        ORDER BY created_at ASC, id ASC`,
      )
      .all({ eventId: id }) as EventEvidenceRow[];

    return mapEvent(row, evidenceRows.map(mapEvidence));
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

  return {
    createEvent(input: CreateEventInput): HotEvent {
      const id = createEventInTransaction(input);
      const event = getById(id);

      if (!event) {
        throw new Error('Created event could not be loaded');
      }

      return event;
    },

    list(options: EventListOptions): HotEvent[] {
      const where: string[] = [];
      const params: Record<string, unknown> = { limit: options.limit };

      if (options.query) {
        params.query = `%${escapeLikeTerm(options.query)}%`;
        where.push(
          `(events.title LIKE @query ESCAPE '\\'
            OR events.summary LIKE @query ESCAPE '\\'
            OR events.event_type LIKE @query ESCAPE '\\'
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
      addInFilter(evidenceFilters, params, 'raw_items.platform', options.platform, 'platform');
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
            WHERE event_evidence.event_id = events.id
              AND ${evidenceFilters.join(' AND ')}
          )`,
        );
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const direction = options.direction === 'asc' ? 'ASC' : 'DESC';
      const rows = db
        .prepare(
          `SELECT events.id FROM events
          ${whereSql}
          ORDER BY ${eventSortExpression(options.sort)} ${direction},
            events.first_seen_at DESC,
            events.id DESC
          LIMIT @limit`,
        )
        .all(params) as Pick<EventRow, 'id'>[];

      return rows
        .map((row) => getById(row.id))
        .filter((event): event is HotEvent => Boolean(event));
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
