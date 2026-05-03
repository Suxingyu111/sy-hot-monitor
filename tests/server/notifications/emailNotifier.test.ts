import { describe, expect, it, vi } from 'vitest';
import {
  createEmailNotifier,
  renderEventEmail,
} from '../../../src/server/notifications/emailNotifier';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import {
  createEventsRepository,
  type CreateEventInput,
} from '../../../src/server/storage/eventsRepository';
import { createNotificationsRepository } from '../../../src/server/storage/notificationsRepository';

function createEventInput(
  overrides: Partial<CreateEventInput> = {},
): CreateEventInput {
  return {
    topicId: undefined,
    title: 'OpenAI 发布新模型',
    summary: '官方来源确认。',
    eventType: 'model_release',
    confidence: 'high',
    heatScore: 95,
    spoofRisk: 'low',
    notificationLevel: 'immediate',
    status: 'active',
    evidence: [
      {
        rawItemId: undefined,
        url: 'https://openai.com/news/model',
        title: 'OpenAI News',
        reason: '官方来源',
      },
    ],
    analysisJson: { shouldNotify: true },
    ...overrides,
  };
}

describe('email notifier', () => {
  it('sends immediate events and records notification status', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const event = createEventsRepository(db).createEvent(createEventInput());
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
      });

      const count = await notifier.notifyImmediateEvents();

      expect(count).toBe(1);
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'reader@example.com',
          subject: expect.stringContaining('OpenAI 发布新模型'),
        }),
      );
      expect(createNotificationsRepository(db).list(10)[0]).toMatchObject({
        eventId: event.id,
        channel: 'email',
        recipient: 'reader@example.com',
        status: 'sent',
      });
      expect(event.notificationLevel).toBe('immediate');
    } finally {
      db.close();
    }
  });

  it('does not send an event again after a sent notification exists', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const event = createEventsRepository(db).createEvent(createEventInput());
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });
      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);
      await expect(notifier.notifyImmediateEvents()).resolves.toBe(0);

      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(
        createNotificationsRepository(db)
          .list(10)
          .filter((notification) => notification.eventId === event.id),
      ).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('records failed sends without incrementing sent count and continues with later events', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const events = createEventsRepository(db);
      const failedEvent = events.createEvent(
        createEventInput({ title: '失败事件' }),
      );
      const sentEvent = events.createEvent(
        createEventInput({ title: '成功事件' }),
      );
      const sendMail = vi.fn(async (message: Record<string, unknown>) => {
        if (String(message.subject).includes('失败事件')) {
          throw new Error('SMTP unavailable');
        }

        return { messageId: 'msg_success' };
      });
      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
      });

      const count = await notifier.notifyImmediateEvents();
      const notifications = createNotificationsRepository(db).list(10);

      expect(count).toBe(1);
      expect(sendMail).toHaveBeenCalledTimes(2);
      expect(notifications).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            eventId: failedEvent.id,
            status: 'failed',
            errorMessage: 'SMTP unavailable',
          }),
          expect.objectContaining({
            eventId: sentEvent.id,
            status: 'sent',
          }),
        ]),
      );
    } finally {
      db.close();
    }
  });

  it('allows retrying an event after a failed notification record', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const event = createEventsRepository(db).createEvent(createEventInput());
      const sendMail = vi
        .fn()
        .mockRejectedValueOnce(new Error('temporary SMTP failure'))
        .mockResolvedValueOnce({ messageId: 'msg_retry' });
      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(0);
      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      expect(sendMail).toHaveBeenCalledTimes(2);
      expect(
        createNotificationsRepository(db)
          .list(10)
          .filter((notification) => notification.eventId === event.id)
          .map((notification) => notification.status)
          .sort(),
      ).toEqual(['failed', 'sent']);
    } finally {
      db.close();
    }
  });

  it('escapes event content in HTML and avoids unsafe evidence hrefs', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const event = createEventsRepository(db).createEvent(
        createEventInput({
          title: '<script>alert("title")</script> & 标题',
          summary: '摘要含 <script>alert("summary")</script> & 内容',
          evidence: [
            {
              rawItemId: undefined,
              url: 'javascript:alert("<script>")&x=1',
              title: '证据 <script>alert("title")</script> & "quote"',
              reason: '原因 <script>alert("reason")</script> & "quote"',
            },
          ],
        }),
      );

      const email = renderEventEmail(event, 'http://localhost:5173/');

      expect(email.html).toContain(
        '&lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt; &amp; 标题',
      );
      expect(email.html).toContain(
        '摘要含 &lt;script&gt;alert(&quot;summary&quot;)&lt;/script&gt; &amp; 内容',
      );
      expect(email.html).toContain(
        '证据 &lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt; &amp; &quot;quote&quot;',
      );
      expect(email.html).toContain(
        '原因 &lt;script&gt;alert(&quot;reason&quot;)&lt;/script&gt; &amp; &quot;quote&quot;',
      );
      expect(email.html).toContain(
        'javascript:alert(&quot;&lt;script&gt;&quot;)&amp;x=1',
      );
      expect(email.html).not.toContain('<script');
      expect(email.html).not.toContain('href="javascript:');
      expect(email.html).toContain(
        `href="http://localhost:5173/events/${event.id}"`,
      );
    } finally {
      db.close();
    }
  });
});
