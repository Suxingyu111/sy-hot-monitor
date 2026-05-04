import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createScansRoutes } from '../../../src/server/routes/scansRoutes';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';

describe('scan routes', () => {
  it('triggers manual scan and lists scan runs', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const runScan = vi
        .fn()
        .mockResolvedValue({ id: 'scan_1', status: 'success' });
      const app = express();
      app.use(express.json());
      app.use('/api/scans', createScansRoutes(db, runScan));

      const postResponse = await request(app)
        .post('/api/scans')
        .send({ sourceId: 'source_1' });
      expect(postResponse.status).toBe(202);
      expect(runScan).toHaveBeenCalledWith({ sourceId: 'source_1' });

      const listResponse = await request(app).get('/api/scans');
      expect(listResponse.status).toBe(200);
      expect(listResponse.body.items).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('force scans all sources for empty body or blank sourceId', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const runScan = vi
        .fn()
        .mockResolvedValue({ id: 'scan_1', status: 'success' });
      const app = express();
      app.use(express.json());
      app.use('/api/scans', createScansRoutes(db, runScan));

      const emptyBodyResponse = await request(app).post('/api/scans').send({});
      expect(emptyBodyResponse.status).toBe(202);
      expect(runScan).toHaveBeenNthCalledWith(1, { forceAllSources: true });

      const blankSourceResponse = await request(app)
        .post('/api/scans')
        .send({ sourceId: '   ' });
      expect(blankSourceResponse.status).toBe(202);
      expect(runScan).toHaveBeenNthCalledWith(2, { forceAllSources: true });
    } finally {
      db.close();
    }
  });
});
