import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import {
  createScanRunsRepository,
  type ScanRunListSort,
  type ScanRunRecord,
} from '../storage/scanRunsRepository.js';
import {
  parseCsvEnum,
  parseDirection,
  parseFiniteNumber,
  parseIntegerLimit,
  parseIsoDateQuery,
  parseQueryText,
  parseSort,
} from './queryParsing.js';

export interface RunScanOptions {
  sourceId?: string;
  forceAllSources?: boolean;
}

const scanStatuses = ['running', 'success', 'failed'] as const satisfies readonly ScanRunRecord['status'][];
const scanSorts = [
  'started',
  'finished',
  'candidateCount',
  'eventCount',
  'notificationCount',
  'status',
] as const satisfies readonly ScanRunListSort[];

export function createScansRoutes(
  db: AppDatabase,
  runScan: (options?: RunScanOptions) => Promise<unknown>,
) {
  const router = Router();
  const scanRuns = createScanRunsRepository(db);

  router.get('/', (req, res) => {
    res.json({
      items: scanRuns.list({
        limit: parseIntegerLimit(req.query.limit, { fallback: 50, max: 200 }),
        query: parseQueryText(req.query.q),
        status: parseCsvEnum(req.query.status, scanStatuses),
        startedAfter: parseIsoDateQuery(req.query.startedAfter),
        startedBefore: parseIsoDateQuery(req.query.startedBefore),
        minCandidateCount: parseFiniteNumber(req.query.minCandidateCount),
        minEventCount: parseFiniteNumber(req.query.minEventCount),
        minNotificationCount: parseFiniteNumber(req.query.minNotificationCount),
        sort: parseSort(req.query.sort, scanSorts, 'started'),
        direction: parseDirection(req.query.direction),
      }),
    });
  });

  router.post('/', async (req, res) => {
    const sourceId =
      typeof req.body?.sourceId === 'string' ? req.body.sourceId.trim() : undefined;
    const forceAllSources = req.body?.forceAllSources === true;
    const result = await runScan(
      sourceId
        ? { sourceId }
        : forceAllSources
          ? { forceAllSources: true }
          : {},
    );
    res.status(202).json(result);
  });

  return router;
}
