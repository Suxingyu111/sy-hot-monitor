import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app';
import {
  createDatabase,
  migrateDatabase,
} from '../../src/server/storage/database';

describe('health endpoint', () => {
  it('returns service status', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });

      const response = await request(app).get('/api/health');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        ok: true,
        service: 'sy-hot-monitor',
      });
    } finally {
      db.close();
    }
  });
});
