import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { getServerConfig } from './config/env.js';
import { createApiRouter } from './routes/index.js';
import {
  createDatabase,
  migrateDatabase,
  type AppDatabase,
} from './storage/database.js';

interface AppErrorLike {
  status?: number;
  code?: string;
  message?: string;
}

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
    const error =
      err && typeof err === 'object' ? (err as AppErrorLike) : {};
    const sqliteCode = error.code;

    if (sqliteCode === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: '关联数据不存在' },
      });
      return;
    }

    if (sqliteCode === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({
        error: { code: 'CONFLICT', message: '数据已存在' },
      });
      return;
    }

    const status = typeof error.status === 'number' ? error.status : 500;
    const code =
      status >= 500 ? 'INTERNAL_ERROR' : error.code ?? 'INTERNAL_ERROR';
    const message = status >= 500 ? '服务内部错误' : error.message;

    res.status(status).json({
      error: {
        code,
        message: message ?? '服务内部错误',
      },
    });
  };

  app.use(errorHandler);

  return app;
}
