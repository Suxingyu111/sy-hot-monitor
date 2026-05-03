import type {
  Confidence,
  EventEvidence,
  EventStatus,
  HotEvent,
  NotificationLevel,
  SpoofRisk,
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

    list({ limit }: { limit: number }): HotEvent[] {
      const rows = db
        .prepare(
          `SELECT id FROM events
          ORDER BY first_seen_at DESC, id DESC
          LIMIT @limit`,
        )
        .all({ limit }) as Pick<EventRow, 'id'>[];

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
