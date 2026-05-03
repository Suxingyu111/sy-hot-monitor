import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createConfigRoutes } from './configRoutes.js';
import { createEventsRoutes } from './eventsRoutes.js';
import { createKeywordsRoutes } from './keywordsRoutes.js';
import { createScansRoutes } from './scansRoutes.js';
import { createSourcesRoutes } from './sourcesRoutes.js';
import { createTopicsRoutes } from './topicsRoutes.js';

export interface ApiRouterOptions {
  runScan?: () => Promise<unknown>;
}

export function createApiRouter(db: AppDatabase, options: ApiRouterOptions = {}) {
  const router = Router();
  const runScan =
    options.runScan ?? (async () => ({ status: 'not_configured' }));

  router.use('/topics', createTopicsRoutes(db));
  router.use('/keywords', createKeywordsRoutes(db));
  router.use('/sources', createSourcesRoutes(db));
  router.use('/events', createEventsRoutes(db));
  router.use('/scans', createScansRoutes(db, runScan));
  router.use('/config', createConfigRoutes());

  return router;
}
