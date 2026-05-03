import { Router } from 'express';
import type { TransporterLike } from '../notifications/emailNotifier.js';

export interface EmailRouteConfig {
  mailFrom: string;
  mailTo: string;
}

export function createEmailRoutes(
  transporter: TransporterLike,
  config: EmailRouteConfig,
) {
  const router = Router();

  router.post('/', async (_req, res, next) => {
    try {
      await transporter.verify?.();
      await transporter.sendMail({
        from: config.mailFrom,
        to: config.mailTo,
        subject: 'AI Hot Monitor 测试邮件',
        text: '这是一封 AI Hot Monitor 测试邮件。',
        html: '<p>这是一封 AI Hot Monitor 测试邮件。</p>',
      });
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
