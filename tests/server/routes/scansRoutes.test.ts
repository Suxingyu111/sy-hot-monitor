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

  it('force scans all sources by default for manual scans and supports explicit due scans', async () => {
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

      const dueOnlyResponse = await request(app)
        .post('/api/scans')
        .send({ forceAllSources: false });
      expect(dueOnlyResponse.status).toBe(202);
      expect(runScan).toHaveBeenNthCalledWith(3, {});

      const forcedResponse = await request(app)
        .post('/api/scans')
        .send({ forceAllSources: true });
      expect(forcedResponse.status).toBe(202);
      expect(runScan).toHaveBeenNthCalledWith(4, { forceAllSources: true });
    } finally {
      db.close();
    }
  });

  it('filters scan runs by status and sorts by candidate count', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      db.prepare(
        `INSERT INTO scan_runs (
          id,
          status,
          started_at,
          finished_at,
          candidate_count,
          event_count,
          notification_count,
          error_message
        ) VALUES
          ('scan_low', 'failed', '2026-05-03T00:00:00.000Z', '2026-05-03T00:01:00.000Z', 3, 0, 0, 'Collector timeout'),
          ('scan_high', 'failed', '2026-05-03T01:00:00.000Z', '2026-05-03T01:01:00.000Z', 12, 1, 0, 'OpenRouter timeout'),
          ('scan_success', 'success', '2026-05-03T02:00:00.000Z', '2026-05-03T02:01:00.000Z', 20, 2, 1, '')`,
      ).run();

      const app = express();
      app.use(express.json());
      app.use('/api/scans', createScansRoutes(db, vi.fn()));

      const response = await request(app)
        .get('/api/scans')
        .query({
          status: 'failed',
          sort: 'candidateCount',
          direction: 'desc',
        });

      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { id: string }) => item.id)).toEqual([
        'scan_high',
        'scan_low',
      ]);
    } finally {
      db.close();
    }
  });

  it('searches scan runs by error message', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      db.prepare(
        `INSERT INTO scan_runs (
          id,
          status,
          started_at,
          finished_at,
          candidate_count,
          event_count,
          notification_count,
          error_message
        ) VALUES
          ('scan_collector', 'failed', '2026-05-03T00:00:00.000Z', '2026-05-03T00:01:00.000Z', 3, 0, 0, 'Collector timeout'),
          ('scan_model', 'failed', '2026-05-03T01:00:00.000Z', '2026-05-03T01:01:00.000Z', 12, 1, 0, 'OpenRouter timeout')`,
      ).run();

      const app = express();
      app.use(express.json());
      app.use('/api/scans', createScansRoutes(db, vi.fn()));

      const response = await request(app)
        .get('/api/scans')
        .query({ q: 'OpenRouter' });

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({ id: 'scan_model' });
    } finally {
      db.close();
    }
  });
});
