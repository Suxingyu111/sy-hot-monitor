import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createScanRunsRepository } from '../storage/scanRunsRepository.js';

export function createScansRoutes(
  db: AppDatabase,
  runScan: () => Promise<unknown>,
) {
  const router = Router();
  const scanRuns = createScanRunsRepository(db);

  router.get('/', (_req, res) => {
    res.json({ items: scanRuns.list(50) });
  });

  router.post('/', async (_req, res) => {
    const result = await runScan();
    res.status(202).json(result);
  });

  return router;
}
