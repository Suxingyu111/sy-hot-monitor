import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { getServerConfig, type ServerConfig } from './config/env.js';
import { createSmtpTransporter } from './notifications/emailNotifier.js';
import { createApiRouter, type ApiRouterOptions } from './routes/index.js';
import {
  createDatabase,
  migrateDatabase,
  type AppDatabase,
} from './storage/database.js';
import { seedDefaultSources } from './storage/defaultSources.js';

interface AppErrorLike {
  status?: number;
  code?: string;
  message?: string;
}

export interface AppDependencies {
  db?: AppDatabase;
  runScan?: ApiRouterOptions['runScan'];
  email?: ApiRouterOptions['email'];
}

function createConfiguredEmailOptions(
  config: ServerConfig,
): ApiRouterOptions['email'] | undefined {
  const { smtp } = config;

  if (
    !config.status.smtpConfigured ||
    !smtp.host ||
    !smtp.user ||
    !smtp.pass ||
    !smtp.mailFrom ||
    !smtp.mailTo
  ) {
    return undefined;
  }

  return {
    transporter: createSmtpTransporter({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      user: smtp.user,
      pass: smtp.pass,
    }),
    mailFrom: smtp.mailFrom,
    mailTo: smtp.mailTo,
  };
}

function createCorsOriginPolicy(config: ServerConfig) {
  const allowedOrigins = new Set([
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    `http://127.0.0.1:${config.port}`,
    `http://localhost:${config.port}`,
  ]);

  return (
    origin: string | undefined,
    callback: (err: Error | null, allow?: boolean) => void,
  ) => {
    if (!origin || allowedOrigins.has(origin)) {
      callback(null, true);
      return;
    }

    callback(null, false);
  };
}

export function createApp(deps: AppDependencies = {}) {
  const config = getServerConfig();
  const app = express();
  const db = deps.db ?? createDatabase(config.databasePath);
  const email = deps.email ?? createConfiguredEmailOptions(config);

  if (!deps.db) {
    migrateDatabase(db);
    seedDefaultSources(db);
  }

  app.use(cors({ origin: createCorsOriginPolicy(config) }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'sy-hot-monitor',
    });
  });

  app.use('/api', createApiRouter(db, { runScan: deps.runScan, email }));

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
