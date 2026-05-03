import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { getServerConfig } from './config/env.js';
import { createApiRouter } from './routes/index.js';
import {
  createDatabase,
  migrateDatabase,
  type AppDatabase,
} from './storage/database.js';

export interface AppDependencies {
  db?: AppDatabase;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();
  const db = deps.db ?? createDatabase(getServerConfig().databasePath);

  if (!deps.db) {
    migrateDatabase(db);
  }

  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'sy-hot-monitor',
    });
  });

  app.use('/api', createApiRouter(db));

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: '请求的资源不存在',
      },
    });
  });

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    const status = typeof err.status === 'number' ? err.status : 500;
    res.status(status).json({
      error: {
        code: err.code ?? 'INTERNAL_ERROR',
        message: err.message ?? '服务内部错误',
      },
    });
  };

  app.use(errorHandler);

  return app;
}
