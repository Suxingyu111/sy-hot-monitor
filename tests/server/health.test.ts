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

  it('allows local frontend CORS origins and omits CORS headers for other origins', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });

      const allowedResponse = await request(app)
        .get('/api/health')
        .set('Origin', 'http://localhost:5173');

      expect(allowedResponse.status).toBe(200);
      expect(allowedResponse.headers['access-control-allow-origin']).toBe(
        'http://localhost:5173',
      );

      const blockedResponse = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil.example');

      expect(blockedResponse.status).toBe(200);
      expect(blockedResponse.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      db.close();
    }
  });

  it('allows CORS preflight from local frontend origin', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const app = createApp({ db });

      const response = await request(app)
        .options('/api/health')
        .set('Origin', 'http://127.0.0.1:5173')
        .set('Access-Control-Request-Method', 'GET');

      expect(response.status).toBe(204);
      expect(response.headers['access-control-allow-origin']).toBe(
        'http://127.0.0.1:5173',
      );
    } finally {
      db.close();
    }
  });
});
