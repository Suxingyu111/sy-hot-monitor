import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import type { HotEvent } from '../shared/types.js';
import { getServerConfig, type ServerConfig } from './config/env.js';
import { createSmtpTransporter } from './notifications/emailNotifier.js';
import { createApiRouter, type ApiRouterOptions } from './routes/index.js';
import {
  createDatabase,
  migrateDatabase,
  type AppDatabase,
} from './storage/database.js';
import { seedDefaultSources } from './storage/defaultSources.js';
import { createEventsRepository } from './storage/eventsRepository.js';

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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toSafeHttpHref(url: string): string | undefined {
  try {
    const parsedUrl = new URL(url);
    return parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:'
      ? parsedUrl.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

function renderEventDetailHtml(event: HotEvent): string {
  const evidenceHtml = event.evidence
    .map((evidence) => {
      const safeHref = toSafeHttpHref(evidence.url);
      return `<li>
        <strong>${escapeHtml(evidence.title)}</strong>
        <p>${escapeHtml(evidence.reason)}</p>
        ${
          safeHref
            ? `<a href="${escapeHtml(safeHref)}" rel="noopener noreferrer" target="_blank">打开来源</a>`
            : ''
        }
      </li>`;
    })
    .join('');

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escapeHtml(event.title)} - AI Hot Monitor</title>
    <style>
      body{margin:0;background:#f5f7fb;color:#111827;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,"Noto Sans SC","Microsoft YaHei",sans-serif}
      main{max-width:820px;margin:0 auto;padding:28px 16px}
      article{background:#fff;border:1px solid #dfe6ee;border-radius:12px;padding:24px}
      h1{font-size:28px;line-height:1.35;margin:0 0 14px}
      h2{font-size:18px;margin:28px 0 12px}
      p{font-size:16px;line-height:1.75;color:#334155}
      .metrics{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0}
      .pill{border-radius:999px;background:#eef2ff;color:#3730a3;font-weight:700;padding:7px 10px}
      li{margin:0 0 14px;color:#334155}
      a{color:#2563eb;text-decoration:none;font-weight:700}
    </style>
  </head>
  <body>
    <main>
      <article>
        <h1>${escapeHtml(event.title)}</h1>
        <p>${escapeHtml(event.summary)}</p>
        <div class="metrics">
          <span class="pill">热度 ${event.heatScore}/100</span>
          <span class="pill">可信度 ${escapeHtml(event.confidence)}</span>
          <span class="pill">仿冒风险 ${escapeHtml(event.spoofRisk)}</span>
          <span class="pill">通知 ${escapeHtml(event.notificationLevel)}</span>
        </div>
        <h2>证据链</h2>
        <ul>${evidenceHtml || '<li>暂无证据</li>'}</ul>
      </article>
    </main>
  </body>
</html>`;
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

  app.get('/events/:id', (req, res) => {
    const event = createEventsRepository(db).getById(req.params.id);

    if (!event) {
      res.status(404).type('html').send(`<!doctype html>
<html lang="zh-CN"><body><h1>热点事件不存在</h1></body></html>`);
      return;
    }

    res.type('html').send(renderEventDetailHtml(event));
  });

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
