import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createArticlesRoutes } from './articlesRoutes.js';
import { createConfigRoutes } from './configRoutes.js';
import { createEmailRoutes } from './emailRoutes.js';
import { createEventsRoutes } from './eventsRoutes.js';
import { createItemActionsRoutes } from './itemActionsRoutes.js';
import { createKeywordsRoutes } from './keywordsRoutes.js';
import {
  createScansRoutes,
  type RunScanOptions,
} from './scansRoutes.js';
import { createSourcesRoutes } from './sourcesRoutes.js';
import { createTopicsRoutes } from './topicsRoutes.js';
import type { TransporterLike } from '../notifications/emailNotifier.js';

export interface ApiRouterOptions {
  runScan?: (options?: RunScanOptions) => Promise<unknown>;
  email?: {
    transporter: TransporterLike;
    mailFrom: string;
    mailTo: string;
  };
}

export function createApiRouter(db: AppDatabase, options: ApiRouterOptions = {}) {
  const router = Router();
  const runScan =
    options.runScan ?? (async () => ({ status: 'not_configured' }));

  router.use('/topics', createTopicsRoutes(db));
  router.use('/keywords', createKeywordsRoutes(db));
  router.use('/sources', createSourcesRoutes(db));
  router.use('/events', createEventsRoutes(db));
  router.use('/articles', createArticlesRoutes(db));
  router.use('/item-actions', createItemActionsRoutes(db));
  router.use('/scans', createScansRoutes(db, runScan));
  router.use('/config', createConfigRoutes());
  if (options.email) {
    router.use('/test-email', createEmailRoutes(options.email.transporter, {
      mailFrom: options.email.mailFrom,
      mailTo: options.email.mailTo,
    }));
  } else {
    router.post('/test-email', (_req, res) => {
      res.status(503).json({
        error: { code: 'EMAIL_NOT_CONFIGURED', message: '邮件未配置' },
      });
    });
  }

  return router;
}
