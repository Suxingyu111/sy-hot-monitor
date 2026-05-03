import { Router } from 'express';
import { createReportService } from '../reports/reportService.js';
import type { AppDatabase } from '../storage/database.js';

export function createReportsRoutes(db: AppDatabase) {
  const router = Router();
  const reports = createReportService(db);

  router.get('/latest', (_req, res) => {
    res.json(reports.generateLatestReport());
  });

  return router;
}
