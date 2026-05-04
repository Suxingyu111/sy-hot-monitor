import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createScanRunsRepository } from '../storage/scanRunsRepository.js';

export interface RunScanOptions {
  sourceId?: string;
  forceAllSources?: boolean;
}

export function createScansRoutes(
  db: AppDatabase,
  runScan: (options?: RunScanOptions) => Promise<unknown>,
) {
  const router = Router();
  const scanRuns = createScanRunsRepository(db);

  router.get('/', (_req, res) => {
    res.json({ items: scanRuns.list(50) });
  });

  router.post('/', async (req, res) => {
    const sourceId =
      typeof req.body?.sourceId === 'string' ? req.body.sourceId.trim() : undefined;
    const result = await runScan(sourceId ? { sourceId } : { forceAllSources: true });
    res.status(202).json(result);
  });

  return router;
}
