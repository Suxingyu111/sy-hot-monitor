import { describe, expect, it, vi } from 'vitest';
import { createEmailNotifier } from '../../../src/server/notifications/emailNotifier';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createEventsRepository } from '../../../src/server/storage/eventsRepository';
import { createNotificationsRepository } from '../../../src/server/storage/notificationsRepository';

describe('email notifier', () => {
  it('sends immediate events and records notification status', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const event = createEventsRepository(db).createEvent({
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
      });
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
});
