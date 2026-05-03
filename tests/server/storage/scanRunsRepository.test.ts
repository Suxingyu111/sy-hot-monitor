import { describe, expect, it } from 'vitest';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createScanRunsRepository } from '../../../src/server/storage/scanRunsRepository';

describe('scan runs repository', () => {
  it('marks stale running scans as failed', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const scanRuns = createScanRunsRepository(db);
      const staleRun = scanRuns.start();
      const completedRun = scanRuns.start();
      scanRuns.finish(completedRun.id, {
        candidateCount: 2,
        eventCount: 1,
        notificationCount: 1,
      });

      const failedCount = scanRuns.failRunning('服务重启前扫描未完成');
      const records = scanRuns.list(10);

      expect(failedCount).toBe(1);
      expect(records.find((record) => record.id === staleRun.id)).toMatchObject({
        status: 'failed',
        errorMessage: '服务重启前扫描未完成',
      });
      expect(records.find((record) => record.id === completedRun.id)).toMatchObject({
        status: 'success',
        errorMessage: '',
      });
    } finally {
      db.close();
    }
  });
});
