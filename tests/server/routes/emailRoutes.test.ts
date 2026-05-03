import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';

async function loadAppModule() {
  return import('../../../src/server/app');
}

function clearSmtpEnv(): void {
  [
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_SECURE',
    'SMTP_USER',
    'SMTP_PASS',
    'MAIL_FROM',
    'MAIL_TO',
  ].forEach((name) => {
    vi.stubEnv(name, '');
  });
}

function stubConfiguredSmtpEnv(): void {
  vi.stubEnv('SMTP_HOST', 'smtp.example.com');
  vi.stubEnv('SMTP_PORT', '587');
  vi.stubEnv('SMTP_SECURE', 'false');
  vi.stubEnv('SMTP_USER', 'sender@example.com');
  vi.stubEnv('SMTP_PASS', 'secret-password');
  vi.stubEnv('MAIL_FROM', 'AI Hot Monitor <sender@example.com>');
  vi.stubEnv('MAIL_TO', 'reader@example.com');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
  vi.doUnmock('nodemailer');
});

describe('email routes', () => {
  it('returns 503 for test email when SMTP is not configured', async () => {
    clearSmtpEnv();
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const { createApp } = await loadAppModule();
      const app = createApp({ db });

      const response = await request(app).post('/api/test-email');

      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        error: { code: 'EMAIL_NOT_CONFIGURED', message: '邮件未配置' },
      });
    } finally {
      db.close();
    }
  });

  it('sends a test email with injected dependencies', async () => {
    clearSmtpEnv();
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const verify = vi.fn().mockResolvedValue(true);
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_test' });
      const { createApp } = await loadAppModule();
      const app = createApp({
        db,
        email: {
          transporter: { verify, sendMail },
          mailFrom: 'AI Hot Monitor <sender@example.com>',
          mailTo: 'reader@example.com',
        },
      });

      const response = await request(app).post('/api/test-email');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ok: true });
      expect(verify).toHaveBeenCalledOnce();
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'AI Hot Monitor <sender@example.com>',
          to: 'reader@example.com',
          subject: 'AI Hot Monitor 测试邮件',
        }),
      );
      expect(verify.mock.invocationCallOrder[0]).toBeLessThan(
        sendMail.mock.invocationCallOrder[0],
      );
    } finally {
      db.close();
    }
  });

  it('wires configured SMTP settings into the real createApp test email route', async () => {
    stubConfiguredSmtpEnv();
    const verify = vi.fn().mockResolvedValue(true);
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_configured' });
    const createTransport = vi.fn().mockReturnValue({ verify, sendMail });
    vi.doMock('nodemailer', () => ({
      default: { createTransport },
    }));
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const { createApp } = await loadAppModule();
      const app = createApp({ db });

      const response = await request(app).post('/api/test-email');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ok: true });
      expect(JSON.stringify(response.body)).not.toContain('secret-password');
      expect(createTransport).toHaveBeenCalledWith({
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        auth: {
          user: 'sender@example.com',
          pass: 'secret-password',
        },
      });
      expect(verify.mock.invocationCallOrder[0]).toBeLessThan(
        sendMail.mock.invocationCallOrder[0],
      );
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'reader@example.com',
          subject: 'AI Hot Monitor 测试邮件',
        }),
      );
    } finally {
      db.close();
    }
  });
});
