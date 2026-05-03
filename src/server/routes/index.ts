import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createConfigRoutes } from './configRoutes.js';
import { createEventsRoutes } from './eventsRoutes.js';
import { createKeywordsRoutes } from './keywordsRoutes.js';
import { createSourcesRoutes } from './sourcesRoutes.js';
import { createTopicsRoutes } from './topicsRoutes.js';

export function createApiRouter(db: AppDatabase) {
  const router = Router();

  router.use('/topics', createTopicsRoutes(db));
  router.use('/keywords', createKeywordsRoutes(db));
  router.use('/sources', createSourcesRoutes(db));
  router.use('/events', createEventsRoutes(db));
  router.use('/config', createConfigRoutes());

  return router;
}
