import { createId, nowIso, type AppDatabase } from './database.js';

export interface NotificationRecord {
  id: string;
  eventId: string;
  channel: string;
  recipient: string;
  subject: string;
  status: 'sent' | 'failed';
  errorMessage: string;
  sentAt?: string;
  createdAt: string;
}

interface NotificationRow {
  id: string;
  event_id: string;
  channel: string;
  recipient: string;
  subject: string;
  status: NotificationRecord['status'];
  error_message: string;
  sent_at: string | null;
  created_at: string;
}

interface CreateNotificationInput {
  eventId: string;
  channel: string;
  recipient: string;
  subject: string;
}

function mapNotification(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    eventId: row.event_id,
    channel: row.channel,
    recipient: row.recipient,
    subject: row.subject,
    status: row.status,
    errorMessage: row.error_message,
    sentAt: row.sent_at ?? undefined,
    createdAt: row.created_at,
  };
}

export function createNotificationsRepository(db: AppDatabase) {
  function getById(id: string): NotificationRecord {
    const row = db
      .prepare('SELECT * FROM notifications WHERE id = @id')
      .get({ id }) as NotificationRow | undefined;

    if (!row) {
      throw new Error('Notification not found');
    }

    return mapNotification(row);
  }

  const insertNotification = db.prepare(
    `INSERT INTO notifications (
      id,
      event_id,
      channel,
      recipient,
      subject,
      status,
      error_message,
      sent_at,
      created_at
    ) VALUES (
      @id,
      @eventId,
      @channel,
      @recipient,
      @subject,
      @status,
      @errorMessage,
      @sentAt,
      @createdAt
    )`,
  );

  return {
    createSent(input: CreateNotificationInput): NotificationRecord {
      const id = createId('notification');
      const timestamp = nowIso();

      insertNotification.run({
        id,
        eventId: input.eventId,
        channel: input.channel,
        recipient: input.recipient,
        subject: input.subject,
        status: 'sent',
        errorMessage: '',
        sentAt: timestamp,
        createdAt: timestamp,
      });

      return getById(id);
    },

    createFailed(
      input: CreateNotificationInput & { errorMessage: string },
    ): NotificationRecord {
      const id = createId('notification');

      insertNotification.run({
        id,
        eventId: input.eventId,
        channel: input.channel,
        recipient: input.recipient,
        subject: input.subject,
        status: 'failed',
        errorMessage: input.errorMessage,
        sentAt: null,
        createdAt: nowIso(),
      });

      return getById(id);
    },

    hasSentForEvent(eventId: string): boolean {
      const row = db
        .prepare(
          `SELECT 1 FROM notifications
          WHERE event_id = @eventId AND status = @status
          LIMIT 1`,
        )
        .get({ eventId, status: 'sent' }) as { 1: number } | undefined;

      return Boolean(row);
    },

    list(limit: number): NotificationRecord[] {
      const rows = db
        .prepare(
          `SELECT * FROM notifications
          ORDER BY created_at DESC, id DESC
          LIMIT @limit`,
        )
        .all({ limit }) as NotificationRow[];

      return rows.map(mapNotification);
    },
  };
}
