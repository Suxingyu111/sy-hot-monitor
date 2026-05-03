# AI Hot Monitor MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一个单用户 AI 热点监控 MVP，支持主题/关键词配置、Tavily 采集、OpenRouter 结构化判定、SQLite 存储、邮件通知、React 信息流页面和 Agent Skill 查询/扫描/报告入口。

**Architecture:** 采用模块化单体：React/Vite 前端通过 REST API 调用 Node/Express 后端；后端内部拆成配置、存储、采集、去重、AI 判定、扫描、通知、调度和 Skill/CLI 适配模块。SQLite 保存本地状态，定时任务在同一 Node 服务内运行，Agent Skill 通过 API/CLI 复用核心能力，不直接读写数据库。

**Tech Stack:** TypeScript, React, Vite, Node.js, Express, SQLite, better-sqlite3, Tavily JS, OpenAI SDK with OpenRouter base URL, Nodemailer, Vitest, Supertest, Testing Library.

---

## Scope Check

本计划覆盖一个可测试的纵向 MVP，而不是拆成多个独立项目。Web、API、扫描、AI 判定、邮件和 Skill 彼此共享同一数据模型与扫描流水线；拆成多个计划会增加集成风险。任务按可独立提交的顺序排列，每个任务结束后都有测试和提交步骤。

## File Structure

```text
.
├── .env.example                         # 非敏感配置模板
├── README.md                            # 本地运行、配置、验证说明
├── agent-skills/
│   └── ai-hot-monitor/
│       └── SKILL.md                     # 给其他 AI 使用的 Skill 说明
├── docs/
│   └── superpowers/
│       ├── plans/
│       │   └── 2026-05-03-ai-hot-monitor-mvp.md
│       └── specs/
│           └── 2026-05-03-ai-hot-monitor-design.md
├── index.html                           # Vite HTML 入口
├── package.json                         # 脚本、依赖、bin 入口
├── src/
│   ├── cli/
│   │   └── ai-hot-monitor.ts            # Skill/终端可调用的 CLI
│   ├── client/
│   │   ├── App.tsx                      # 前端页面与 Tab 状态
│   │   ├── api.ts                       # 前端 API client
│   │   ├── components/                  # 信息流、设置、扫描、报告组件
│   │   ├── main.tsx
│   │   └── styles.css
│   ├── server/
│   │   ├── analysis/                    # 去重、OpenRouter 判定、通知决策
│   │   ├── app.ts                       # Express app 工厂
│   │   ├── collector/                   # Tavily 与内置源采集适配器
│   │   ├── config/                      # .env 与运行时配置读取
│   │   ├── index.ts                     # 服务启动、调度器启动
│   │   ├── notifications/               # 邮件发送与通知记录
│   │   ├── reports/                     # 汇总报告生成
│   │   ├── routes/                      # REST API routes
│   │   ├── scheduler/                   # 1-2 小时级调度
│   │   ├── scanner/                     # 单轮扫描流水线
│   │   └── storage/                     # SQLite schema、连接、repositories
│   └── shared/
│       └── types.ts                     # 前后端共享类型
├── tests/
│   ├── client/                          # React 组件冒烟测试
│   ├── fixtures/                        # 测试样本
│   └── server/                          # 后端单元与集成测试
├── tsconfig.json
├── tsconfig.server.json
├── vite.config.ts
└── vitest.config.ts
```

## Documentation Checked

- Vite：`/vitejs/vite`，确认脚本、环境变量和 proxy。
- Express：`/expressjs/express`，确认中间件顺序、404 和集中错误处理。
- Tavily JS：`/tavily-ai/tavily-js`，确认 `@tavily/core` 的 `search()` 参数。
- Nodemailer：`/nodemailer/nodemailer`，确认 SMTP transport、`sendMail()`、`verify()`。
- OpenRouter：`/websites/openrouter_ai`，确认 OpenAI 兼容接口、多模型路由、JSON Schema 输出。
- better-sqlite3：`/wiselibs/better-sqlite3`，确认 prepared statements、事务、内存数据库测试。
- Vitest：`/vitest-dev/vitest`，确认 `vi.stubEnv`、`vi.stubGlobal`、async mock。
- Lucide React：`/lucide-icons/lucide`，确认 `lucide-react` 命名导入、SVG props 和图标按钮可访问性要求。

## Frontend Design Contract

后续执行 Task 13 和 Task 14 时，必须使用 `ui-ux-pro-max` 和 `frontend-design` 的约束。设计系统已生成并校准到：

- `design-system/ai-hot-monitor/MASTER.md`

视觉方向是 **Signal Deck 情报雷达**：AI 热点像被捕获的情报信号，页面像编辑部值班台、开源情报雷达和开发者命令中心的混合体。前端 subagent 在写 UI 代码前必须读取该文件，并遵守这些要求：

- 不做普通白底/灰底后台，不做千篇一律 SaaS dashboard。
- 使用低眩光深色基底，搭配 signal pink、radar cyan、verified green、warning amber，不做单一深蓝/紫色调。
- 背景可以使用 CSS 雷达网格、扫描线、坐标刻度、证据链连接线；禁止渐变球、光斑和 bokeh blob。
- 使用 `Fira Code` + `Fira Sans` 字体组合，避免 Inter、Arial、Roboto 和纯系统字体。
- 图标必须来自 `lucide-react`，结构性图标不能用 emoji；icon-only button 的 label 放在 button 上。
- 卡片圆角不超过 8px，避免卡片套卡片。
- 动效控制在 150-300ms，使用 `prefers-reduced-motion` 降级。
- 375px、768px、1024px、1440px 下不能出现文字重叠、横向滚动或按钮文字溢出。
- 所有可点击控件至少 44px 高，有 `cursor: pointer`、focus ring 和清晰 disabled/loading 状态。

---

### Task 1: Project Scaffold And Health Check

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `tsconfig.server.json`
- Create: `vite.config.ts`
- Create: `vitest.config.ts`
- Create: `index.html`
- Create: `src/client/main.tsx`
- Create: `src/client/App.tsx`
- Create: `src/client/styles.css`
- Create: `src/server/app.ts`
- Create: `src/server/index.ts`
- Test: `tests/server/health.test.ts`

- [ ] **Step 1: Create the failing health test**

Create `tests/server/health.test.ts`:

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app';

describe('health endpoint', () => {
  it('returns service status', async () => {
    const app = createApp();

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ok: true,
      service: 'sy-hot-monitor',
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails before scaffold exists**

Run:

```bash
npm test -- --run tests/server/health.test.ts
```

Expected: command fails because `package.json` and test script do not exist.

- [ ] **Step 3: Create package and tooling files**

Create `package.json`:

```json
{
  "name": "sy-hot-monitor",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "bin": {
    "ai-hot-monitor": "./dist/cli/ai-hot-monitor.js"
  },
  "scripts": {
    "dev": "npm-run-all --parallel dev:server dev:client",
    "dev:client": "vite --host 127.0.0.1 --port 5173",
    "dev:server": "tsx watch src/server/index.ts",
    "build": "tsc -p tsconfig.server.json && vite build",
    "start": "node dist/server/index.js",
    "test": "vitest",
    "test:run": "vitest run",
    "typecheck": "tsc --noEmit && tsc -p tsconfig.server.json --noEmit"
  },
  "dependencies": {
    "@tavily/core": "^0.5.0",
    "better-sqlite3": "^12.6.2",
    "cors": "^2.8.5",
    "dotenv": "^17.2.3",
    "express": "^5.2.0",
    "nodemailer": "^7.0.10",
    "openai": "^6.9.1",
    "lucide-react": "^0.547.0"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^6.9.1",
    "@testing-library/react": "^16.3.0",
    "@types/better-sqlite3": "^7.6.13",
    "@types/cors": "^2.8.19",
    "@types/express": "^5.0.5",
    "@types/node": "^24.10.1",
    "@types/nodemailer": "^7.0.4",
    "@types/supertest": "^6.0.3",
    "@vitejs/plugin-react": "^5.1.1",
    "jsdom": "^27.2.0",
    "npm-run-all": "^4.1.5",
    "supertest": "^7.1.4",
    "tsx": "^4.20.6",
    "typescript": "^5.9.3",
    "vite": "^7.3.1",
    "vitest": "^4.0.7"
  }
}
```

Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "useDefineForClassFields": true,
    "lib": ["DOM", "DOM.Iterable", "ES2022"],
    "allowJs": false,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "strict": true,
    "forceConsistentCasingInFileNames": true,
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "types": ["vitest/globals"]
  },
  "include": ["src/client", "src/shared", "tests/client", "vite.config.ts", "vitest.config.ts"]
}
```

Create `tsconfig.server.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": "src",
    "types": ["node"]
  },
  "include": ["src/server", "src/shared", "src/cli"]
}
```

Create `vite.config.ts`:

```ts
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3001',
    },
  },
});
```

Create `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    restoreMocks: true,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
});
```

Create `index.html`:

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>AI Hot Monitor</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/client/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 4: Install dependencies**

Run:

```bash
npm install
```

Expected: `node_modules/` and `package-lock.json` are created; no install errors.

- [ ] **Step 5: Create minimal app and server**

Create `src/client/main.tsx`:

```tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
```

Create `src/client/App.tsx`:

```tsx
export function App() {
  return (
    <main className="app-shell">
      <header>
        <p className="eyebrow">AI Hot Monitor</p>
        <h1>AI 热点信息流</h1>
      </header>
      <section className="empty-state">
        <h2>等待第一次扫描</h2>
        <p>配置主题和关键词后，系统会展示可信热点、来源证据和邮件通知状态。</p>
      </section>
    </main>
  );
}
```

Create `src/client/styles.css`:

```css
@import url('https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600;700&family=Fira+Sans:wght@300;400;500;600;700&display=swap');

:root {
  --color-background: #080a0e;
  --color-surface: #11151b;
  --color-surface-raised: #151b22;
  --color-foreground: #f2f5f8;
  --color-muted: #9aa7b4;
  --color-border: #2e3540;
  --color-accent: #ff4fa3;
  --color-ring: #39d5ff;
  --color-verified: #54e39a;
  --color-watching: #ffd166;
  --radius-panel: 8px;
  color: var(--color-foreground);
  background:
    linear-gradient(rgba(57, 213, 255, 0.045) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 79, 163, 0.04) 1px, transparent 1px),
    var(--color-background);
  background-size: 44px 44px;
  font-family: "Fira Sans", ui-sans-serif, system-ui, sans-serif;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
}

.app-shell {
  width: min(1120px, calc(100% - 32px));
  margin: 0 auto;
  padding: 32px 0;
}

.eyebrow {
  margin: 0 0 8px;
  color: var(--color-ring);
  font-family: "Fira Code", ui-monospace, SFMono-Regular, monospace;
  font-size: 13px;
  font-weight: 700;
  text-transform: uppercase;
}

h1,
h2,
p {
  margin-top: 0;
}

.empty-state {
  margin-top: 24px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-panel);
  background: var(--color-surface);
  padding: 24px;
}
```

Create `src/server/app.ts`:

```ts
import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';

export function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'sy-hot-monitor',
    });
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
```

Create `src/server/index.ts`:

```ts
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 3001);
const app = createApp();

app.listen(port, '127.0.0.1', () => {
  console.log(`sy-hot-monitor api listening on http://127.0.0.1:${port}`);
});
```

- [ ] **Step 6: Run scaffold tests and type checks**

Run:

```bash
npm test -- --run tests/server/health.test.ts
npm run typecheck
npm run build
```

Expected: health test passes, type checks pass, Vite and server build pass.

- [ ] **Step 7: Commit scaffold**

```bash
git add package.json package-lock.json tsconfig.json tsconfig.server.json vite.config.ts vitest.config.ts index.html src tests
git commit -m "初始化项目脚手架和健康检查" -m "本次提交搭建 React/Vite 前端、Node/Express 后端、TypeScript、Vitest 和基础健康检查，为后续热点监控功能提供可运行的最小项目结构。"
```

---

### Task 2: Runtime Configuration

**Files:**
- Create: `.env.example`
- Create: `src/server/config/env.ts`
- Test: `tests/server/config/env.test.ts`
- Modify: `src/server/index.ts`

- [ ] **Step 1: Write failing config tests**

Create `tests/server/config/env.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getServerConfig } from '../../../src/server/config/env';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('getServerConfig', () => {
  it('parses configured providers without exposing secrets', () => {
    vi.stubEnv('PORT', '4000');
    vi.stubEnv('DATABASE_PATH', './data/test.db');
    vi.stubEnv('SCAN_INTERVAL_MINUTES', '90');
    vi.stubEnv('TAVILY_API_KEY', 'tvly-test');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-test');
    vi.stubEnv('OPENROUTER_MODELS', 'anthropic/claude-sonnet-4.5,openai/gpt-5-mini');
    vi.stubEnv('SMTP_HOST', 'smtp.example.com');
    vi.stubEnv('SMTP_PORT', '587');
    vi.stubEnv('SMTP_SECURE', 'false');
    vi.stubEnv('SMTP_USER', 'sender@example.com');
    vi.stubEnv('SMTP_PASS', 'smtp-pass');
    vi.stubEnv('MAIL_FROM', 'AI Hot Monitor <sender@example.com>');
    vi.stubEnv('MAIL_TO', 'reader@example.com');

    const config = getServerConfig();

    expect(config.port).toBe(4000);
    expect(config.databasePath).toBe('./data/test.db');
    expect(config.scanIntervalMinutes).toBe(90);
    expect(config.openRouter.models).toEqual([
      'anthropic/claude-sonnet-4.5',
      'openai/gpt-5-mini',
    ]);
    expect(config.status).toEqual({
      tavilyConfigured: true,
      openRouterConfigured: true,
      smtpConfigured: true,
    });
  });

  it('uses safe local defaults when optional env values are missing', () => {
    const config = getServerConfig();

    expect(config.port).toBe(3001);
    expect(config.databasePath).toBe('./data/sy-hot-monitor.db');
    expect(config.scanIntervalMinutes).toBe(120);
    expect(config.status).toEqual({
      tavilyConfigured: false,
      openRouterConfigured: false,
      smtpConfigured: false,
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/server/config/env.test.ts
```

Expected: FAIL because `src/server/config/env.ts` does not exist.

- [ ] **Step 3: Create env template and config loader**

Create `.env.example`:

```bash
PORT=3001
DATABASE_PATH=./data/sy-hot-monitor.db
SCAN_INTERVAL_MINUTES=120
TAVILY_API_KEY=
OPENROUTER_API_KEY=
OPENROUTER_MODELS=anthropic/claude-sonnet-4.5,openai/gpt-5-mini,google/gemini-3-flash-preview
OPENROUTER_SITE_URL=http://localhost:5173
OPENROUTER_SITE_NAME=AI Hot Monitor
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
MAIL_FROM=
MAIL_TO=
```

Create `src/server/config/env.ts`:

```ts
import dotenv from 'dotenv';

dotenv.config();

export interface ServerConfig {
  port: number;
  databasePath: string;
  scanIntervalMinutes: number;
  tavily: {
    apiKey?: string;
  };
  openRouter: {
    apiKey?: string;
    models: string[];
    siteUrl?: string;
    siteName?: string;
  };
  smtp: {
    host?: string;
    port: number;
    secure: boolean;
    user?: string;
    pass?: string;
    mailFrom?: string;
    mailTo?: string;
  };
  status: {
    tavilyConfigured: boolean;
    openRouterConfigured: boolean;
    smtpConfigured: boolean;
  };
}

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} 必须是大于 0 的数字`);
  }
  return parsed;
}

function booleanFromEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (!raw) return fallback;
  return raw === 'true';
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw ? raw : undefined;
}

function parseModels(raw: string | undefined): string[] {
  const models = raw
    ?.split(',')
    .map((model) => model.trim())
    .filter(Boolean);

  return models?.length ? models : ['openai/gpt-5-mini'];
}

export function getServerConfig(): ServerConfig {
  const tavilyApiKey = optionalEnv('TAVILY_API_KEY');
  const openRouterApiKey = optionalEnv('OPENROUTER_API_KEY');
  const smtpHost = optionalEnv('SMTP_HOST');
  const smtpUser = optionalEnv('SMTP_USER');
  const smtpPass = optionalEnv('SMTP_PASS');
  const mailFrom = optionalEnv('MAIL_FROM');
  const mailTo = optionalEnv('MAIL_TO');

  const smtpConfigured = Boolean(smtpHost && smtpUser && smtpPass && mailFrom && mailTo);

  return {
    port: numberFromEnv('PORT', 3001),
    databasePath: optionalEnv('DATABASE_PATH') ?? './data/sy-hot-monitor.db',
    scanIntervalMinutes: numberFromEnv('SCAN_INTERVAL_MINUTES', 120),
    tavily: {
      apiKey: tavilyApiKey,
    },
    openRouter: {
      apiKey: openRouterApiKey,
      models: parseModels(process.env.OPENROUTER_MODELS),
      siteUrl: optionalEnv('OPENROUTER_SITE_URL'),
      siteName: optionalEnv('OPENROUTER_SITE_NAME'),
    },
    smtp: {
      host: smtpHost,
      port: numberFromEnv('SMTP_PORT', 587),
      secure: booleanFromEnv('SMTP_SECURE', false),
      user: smtpUser,
      pass: smtpPass,
      mailFrom,
      mailTo,
    },
    status: {
      tavilyConfigured: Boolean(tavilyApiKey),
      openRouterConfigured: Boolean(openRouterApiKey),
      smtpConfigured,
    },
  };
}
```

- [ ] **Step 4: Use config in server entry**

Replace `src/server/index.ts`:

```ts
import { createApp } from './app.js';
import { getServerConfig } from './config/env.js';

const config = getServerConfig();
const app = createApp();

app.listen(config.port, '127.0.0.1', () => {
  console.log(`sy-hot-monitor api listening on http://127.0.0.1:${config.port}`);
});
```

- [ ] **Step 5: Run config tests**

Run:

```bash
npm test -- --run tests/server/config/env.test.ts
npm run typecheck
```

Expected: config tests and type checks pass.

- [ ] **Step 6: Commit config work**

```bash
git add .env.example src/server/config src/server/index.ts tests/server/config
git commit -m "新增运行时配置读取" -m "本次提交新增 .env.example 和服务端配置加载器，统一解析端口、数据库路径、扫描频率、Tavily、OpenRouter 和 SMTP 配置，并提供不暴露密钥的配置状态。"
```

---

### Task 3: SQLite Schema And Database Wrapper

**Files:**
- Create: `src/server/storage/schema.sql`
- Create: `scripts/copy-server-assets.mjs`
- Create: `src/server/storage/database.ts`
- Modify: `package.json`
- Test: `tests/server/storage/database.test.ts`

- [ ] **Step 1: Write failing database migration test**

Create `tests/server/storage/database.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';

describe('database migration', () => {
  it('creates all MVP tables', () => {
    const db = createDatabase(':memory:');

    migrateDatabase(db);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => String((row as { name: string }).name));

    expect(tables).toEqual([
      'event_evidence',
      'events',
      'keywords',
      'notifications',
      'raw_items',
      'reports',
      'scan_runs',
      'sources',
      'topics',
    ]);

    db.close();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/server/storage/database.test.ts
```

Expected: FAIL because storage module does not exist.

- [ ] **Step 3: Create schema**

Create `src/server/storage/schema.sql`:

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  scan_interval_minutes INTEGER NOT NULL DEFAULT 120,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS keywords (
  id TEXT PRIMARY KEY,
  topic_id TEXT NOT NULL,
  value TEXT NOT NULL,
  match_mode TEXT NOT NULL DEFAULT 'semantic',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  authority_level TEXT NOT NULL DEFAULT 'community',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS raw_items (
  id TEXT PRIMARY KEY,
  source_id TEXT,
  topic_id TEXT,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  published_at TEXT,
  collected_at TEXT NOT NULL,
  score REAL NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE SET NULL,
  FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  topic_id TEXT,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  event_type TEXT NOT NULL,
  confidence TEXT NOT NULL,
  heat_score INTEGER NOT NULL,
  spoof_risk TEXT NOT NULL,
  notification_level TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  analysis_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS event_evidence (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  raw_item_id TEXT,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
  FOREIGN KEY (raw_item_id) REFERENCES raw_items(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS scan_runs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  candidate_count INTEGER NOT NULL DEFAULT 0,
  event_count INTEGER NOT NULL DEFAULT 0,
  notification_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT NOT NULL DEFAULT '',
  sent_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  topic_id TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE SET NULL
);
```

- [ ] **Step 4: Create database wrapper**

Create `src/server/storage/database.ts`:

```ts
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export type AppDatabase = Database.Database;

const dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(dirname, 'schema.sql');

export function createDatabase(databasePath: string): AppDatabase {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }

  const db = new Database(databasePath);
  db.pragma('foreign_keys = ON');
  return db;
}

export function migrateDatabase(db: AppDatabase): void {
  const schema = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schema);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function createId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}
```

Create `scripts/copy-server-assets.mjs`:

```js
import fs from 'node:fs';
import path from 'node:path';

const source = path.resolve('src/server/storage/schema.sql');
const target = path.resolve('dist/server/storage/schema.sql');

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.copyFileSync(source, target);
```

Modify the `build` script in `package.json`:

```json
{
  "scripts": {
    "build": "tsc -p tsconfig.server.json && node scripts/copy-server-assets.mjs && vite build"
  }
}
```

- [ ] **Step 5: Run database tests**

Run:

```bash
npm test -- --run tests/server/storage/database.test.ts
npm run typecheck
```

Expected: migration test and type checks pass.

- [ ] **Step 6: Commit storage foundation**

```bash
git add package.json scripts/copy-server-assets.mjs src/server/storage tests/server/storage
git commit -m "新增 SQLite 数据库基础结构" -m "本次提交新增 better-sqlite3 数据库封装和 MVP 表结构，覆盖主题、关键词、来源、原始内容、事件、证据、扫描、通知和报告等核心数据。"
```

---

### Task 4: Shared Types And Configuration Repositories

**Files:**
- Create: `src/shared/types.ts`
- Create: `src/server/storage/topicsRepository.ts`
- Create: `src/server/storage/keywordsRepository.ts`
- Create: `src/server/storage/sourcesRepository.ts`
- Test: `tests/server/storage/configRepositories.test.ts`

- [ ] **Step 1: Write failing repository tests**

Create `tests/server/storage/configRepositories.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createKeywordsRepository } from '../../../src/server/storage/keywordsRepository';
import { createSourcesRepository } from '../../../src/server/storage/sourcesRepository';
import { createTopicsRepository } from '../../../src/server/storage/topicsRepository';

describe('configuration repositories', () => {
  it('creates topics, keywords, and sources', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    const topics = createTopicsRepository(db);
    const keywords = createKeywordsRepository(db);
    const sources = createSourcesRepository(db);

    const topic = topics.create({
      name: 'AI 编程',
      description: 'AI coding tools',
      scanIntervalMinutes: 120,
      enabled: true,
    });

    const keyword = keywords.create({
      topicId: topic.id,
      value: 'Cursor',
      matchMode: 'semantic',
      enabled: true,
    });

    const source = sources.create({
      name: 'Hacker News',
      type: 'community',
      url: 'https://news.ycombinator.com',
      authorityLevel: 'community',
      enabled: true,
    });

    expect(topics.list()).toHaveLength(1);
    expect(keywords.listByTopic(topic.id)).toEqual([keyword]);
    expect(sources.listEnabled()).toEqual([source]);

    db.close();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/server/storage/configRepositories.test.ts
```

Expected: FAIL because repository files do not exist.

- [ ] **Step 3: Create shared types**

Create `src/shared/types.ts`:

```ts
export type Confidence = 'high' | 'medium' | 'low';
export type SpoofRisk = 'high' | 'medium' | 'low';
export type NotificationLevel = 'immediate' | 'digest' | 'none';
export type EventStatus = 'active' | 'pending_analysis' | 'dismissed';
export type SourceAuthorityLevel = 'official' | 'trusted' | 'community';

export interface Topic {
  id: string;
  name: string;
  description: string;
  scanIntervalMinutes: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Keyword {
  id: string;
  topicId: string;
  value: string;
  matchMode: 'exact' | 'semantic';
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SourceConfig {
  id: string;
  name: string;
  type: 'official' | 'community' | 'search';
  url: string;
  authorityLevel: SourceAuthorityLevel;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}
```

- [ ] **Step 4: Create repositories**

Create `src/server/storage/topicsRepository.ts` with `create()`, `list()`, `listEnabled()`, and `update()` methods. Use `createId('topic')`, `nowIso()`, named prepared statement parameters, and convert SQLite `enabled` integer to boolean.

Create `src/server/storage/keywordsRepository.ts` with `create()`, `listByTopic()`, and `listEnabledByTopic()` methods.

Create `src/server/storage/sourcesRepository.ts` with `create()`, `list()`, `listEnabled()`, and `update()` methods.

Use this row mapper pattern in all three files:

```ts
function toBoolean(value: number): boolean {
  return value === 1;
}

function fromBoolean(value: boolean): number {
  return value ? 1 : 0;
}
```

Use this insert pattern for each repository:

```ts
const timestamp = nowIso();
const id = createId('topic');
db.prepare(`
  INSERT INTO topics (id, name, description, scan_interval_minutes, enabled, created_at, updated_at)
  VALUES (@id, @name, @description, @scanIntervalMinutes, @enabled, @createdAt, @updatedAt)
`).run({
  id,
  name: input.name,
  description: input.description,
  scanIntervalMinutes: input.scanIntervalMinutes,
  enabled: fromBoolean(input.enabled),
  createdAt: timestamp,
  updatedAt: timestamp,
});
```

- [ ] **Step 5: Run repository tests**

Run:

```bash
npm test -- --run tests/server/storage/configRepositories.test.ts
npm run typecheck
```

Expected: repository tests and type checks pass.

- [ ] **Step 6: Commit repositories**

```bash
git add src/shared/types.ts src/server/storage/*Repository.ts tests/server/storage/configRepositories.test.ts
git commit -m "新增主题关键词和数据源仓储" -m "本次提交定义前后端共享配置类型，并新增 topics、keywords、sources 三组 SQLite 仓储，为 Web 设置页和扫描任务读取配置提供基础能力。"
```

---

### Task 5: Configuration API Routes

**Files:**
- Create: `src/server/routes/configRoutes.ts`
- Create: `src/server/routes/topicsRoutes.ts`
- Create: `src/server/routes/keywordsRoutes.ts`
- Create: `src/server/routes/sourcesRoutes.ts`
- Create: `src/server/routes/index.ts`
- Modify: `src/server/app.ts`
- Test: `tests/server/routes/configRoutes.test.ts`

- [ ] **Step 1: Write failing API tests**

Create `tests/server/routes/configRoutes.test.ts`:

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';

describe('configuration routes', () => {
  it('creates and lists topics, keywords, and sources', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const app = createApp({ db });

    const topicResponse = await request(app)
      .post('/api/topics')
      .send({ name: 'AI 编程', description: 'AI coding', scanIntervalMinutes: 120 });

    expect(topicResponse.status).toBe(201);
    expect(topicResponse.body.name).toBe('AI 编程');

    const keywordResponse = await request(app)
      .post('/api/keywords')
      .send({ topicId: topicResponse.body.id, value: 'Cursor', matchMode: 'semantic' });

    expect(keywordResponse.status).toBe(201);

    const sourceResponse = await request(app)
      .post('/api/sources')
      .send({
        name: 'Tavily News',
        type: 'search',
        url: 'tavily://news',
        authorityLevel: 'trusted',
      });

    expect(sourceResponse.status).toBe(201);

    const listResponse = await request(app).get('/api/topics');
    expect(listResponse.body).toHaveLength(1);

    db.close();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/server/routes/configRoutes.test.ts
```

Expected: FAIL because `createApp` does not accept injected database and routes do not exist.

- [ ] **Step 3: Add route factory pattern**

Create `src/server/routes/index.ts`:

```ts
import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createConfigRoutes } from './configRoutes.js';
import { createKeywordsRoutes } from './keywordsRoutes.js';
import { createSourcesRoutes } from './sourcesRoutes.js';
import { createTopicsRoutes } from './topicsRoutes.js';

export function createApiRouter(db: AppDatabase) {
  const router = Router();

  router.use('/topics', createTopicsRoutes(db));
  router.use('/keywords', createKeywordsRoutes(db));
  router.use('/sources', createSourcesRoutes(db));
  router.use('/config', createConfigRoutes());

  return router;
}
```

Create `src/server/routes/configRoutes.ts`:

```ts
import { Router } from 'express';
import { getServerConfig } from '../config/env.js';

export function createConfigRoutes() {
  const router = Router();

  router.get('/status', (_req, res) => {
    res.json(getServerConfig().status);
  });

  return router;
}
```

Create `topicsRoutes.ts`, `keywordsRoutes.ts`, and `sourcesRoutes.ts` using this route structure:

```ts
import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createTopicsRepository } from '../storage/topicsRepository.js';

export function createTopicsRoutes(db: AppDatabase) {
  const router = Router();
  const topics = createTopicsRepository(db);

  router.get('/', (_req, res) => {
    res.json(topics.list());
  });

  router.post('/', (req, res) => {
    const topic = topics.create({
      name: String(req.body.name ?? '').trim(),
      description: String(req.body.description ?? '').trim(),
      scanIntervalMinutes: Number(req.body.scanIntervalMinutes ?? 120),
      enabled: req.body.enabled !== false,
    });

    res.status(201).json(topic);
  });

  return router;
}
```

Use the same style for keywords and sources, validating required string fields with `String(value ?? '').trim()`. If a required string is empty, respond with `400` and `{ error: { code: 'VALIDATION_ERROR', message: '字段不能为空' } }`.

- [ ] **Step 4: Wire database into app factory**

Replace `src/server/app.ts` with:

```ts
import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { getServerConfig } from './config/env.js';
import { createApiRouter } from './routes/index.js';
import { createDatabase, migrateDatabase, type AppDatabase } from './storage/database.js';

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
```

- [ ] **Step 5: Run API tests**

Run:

```bash
npm test -- --run tests/server/routes/configRoutes.test.ts tests/server/health.test.ts
npm run typecheck
```

Expected: route tests, health test, and type checks pass.

- [ ] **Step 6: Commit configuration APIs**

```bash
git add src/server/app.ts src/server/routes tests/server/routes
git commit -m "新增配置管理 API" -m "本次提交新增主题、关键词、数据源和配置状态 REST API，并让 Express app 支持注入内存数据库以便集成测试。"
```

---

### Task 6: Event Storage And Query API

**Files:**
- Modify: `src/shared/types.ts`
- Create: `src/server/storage/eventsRepository.ts`
- Create: `src/server/routes/eventsRoutes.ts`
- Modify: `src/server/routes/index.ts`
- Test: `tests/server/storage/eventsRepository.test.ts`
- Test: `tests/server/routes/eventsRoutes.test.ts`

- [ ] **Step 1: Write failing event repository test**

Create `tests/server/storage/eventsRepository.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createEventsRepository } from '../../../src/server/storage/eventsRepository';
import { createTopicsRepository } from '../../../src/server/storage/topicsRepository';

describe('events repository', () => {
  it('stores events with evidence and lists latest first', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    const topic = createTopicsRepository(db).create({
      name: 'AI 大模型',
      description: 'model updates',
      scanIntervalMinutes: 120,
      enabled: true,
    });

    const events = createEventsRepository(db);
    const event = events.createEvent({
      topicId: topic.id,
      title: 'OpenAI 发布新模型',
      summary: '官方来源确认的新模型更新。',
      eventType: 'model_release',
      confidence: 'high',
      heatScore: 91,
      spoofRisk: 'low',
      notificationLevel: 'immediate',
      status: 'active',
      evidence: [
        {
          rawItemId: undefined,
          url: 'https://openai.com/news/example',
          title: 'OpenAI News',
          reason: '官方来源',
        },
      ],
      analysisJson: { shouldNotify: true },
    });

    expect(events.list({ limit: 10 })[0]).toMatchObject({
      id: event.id,
      title: 'OpenAI 发布新模型',
      confidence: 'high',
    });
    expect(events.getById(event.id)?.evidence).toHaveLength(1);

    db.close();
  });
});
```

- [ ] **Step 2: Write failing event route test**

Create `tests/server/routes/eventsRoutes.test.ts`:

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createEventsRepository } from '../../../src/server/storage/eventsRepository';

describe('events routes', () => {
  it('lists events and returns event details', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const app = createApp({ db });
    const repo = createEventsRepository(db);

    const event = repo.createEvent({
      topicId: undefined,
      title: 'Claude Code 发布更新',
      summary: '社区和官方来源均出现更新信号。',
      eventType: 'product_update',
      confidence: 'high',
      heatScore: 88,
      spoofRisk: 'low',
      notificationLevel: 'immediate',
      status: 'active',
      evidence: [
        {
          rawItemId: undefined,
          url: 'https://example.com/claude-code',
          title: 'Release notes',
          reason: '可信来源',
        },
      ],
      analysisJson: { shouldNotify: true },
    });

    const listResponse = await request(app).get('/api/events');
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.items[0].id).toBe(event.id);

    const detailResponse = await request(app).get(`/api/events/${event.id}`);
    expect(detailResponse.body.evidence).toHaveLength(1);

    db.close();
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run:

```bash
npm test -- --run tests/server/storage/eventsRepository.test.ts tests/server/routes/eventsRoutes.test.ts
```

Expected: FAIL because event repository and routes do not exist.

- [ ] **Step 4: Extend shared types**

Append event types to `src/shared/types.ts`:

```ts
export interface EventEvidence {
  id: string;
  eventId: string;
  rawItemId?: string;
  url: string;
  title: string;
  reason: string;
  createdAt: string;
}

export interface HotEvent {
  id: string;
  topicId?: string;
  title: string;
  summary: string;
  eventType: string;
  confidence: Confidence;
  heatScore: number;
  spoofRisk: SpoofRisk;
  notificationLevel: NotificationLevel;
  status: EventStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  analysisJson: Record<string, unknown>;
  evidence: EventEvidence[];
}
```

- [ ] **Step 5: Create events repository and routes**

Create `src/server/storage/eventsRepository.ts` with:

```ts
import type { Confidence, EventStatus, HotEvent, NotificationLevel, SpoofRisk } from '../../shared/types.js';
import { createId, nowIso, type AppDatabase } from './database.js';

export interface CreateEventInput {
  topicId?: string;
  title: string;
  summary: string;
  eventType: string;
  confidence: Confidence;
  heatScore: number;
  spoofRisk: SpoofRisk;
  notificationLevel: NotificationLevel;
  status: EventStatus;
  evidence: Array<{ rawItemId?: string; url: string; title: string; reason: string }>;
  analysisJson: Record<string, unknown>;
}

export function createEventsRepository(db: AppDatabase) {
  function createEvent(input: CreateEventInput): HotEvent {
    const timestamp = nowIso();
    const eventId = createId('event');
    const insertEvent = db.prepare(`
      INSERT INTO events (
        id, topic_id, title, summary, event_type, confidence, heat_score, spoof_risk,
        notification_level, status, first_seen_at, last_seen_at, analysis_json
      )
      VALUES (
        @id, @topicId, @title, @summary, @eventType, @confidence, @heatScore, @spoofRisk,
        @notificationLevel, @status, @firstSeenAt, @lastSeenAt, @analysisJson
      )
    `);
    const insertEvidence = db.prepare(`
      INSERT INTO event_evidence (id, event_id, raw_item_id, url, title, reason, created_at)
      VALUES (@id, @eventId, @rawItemId, @url, @title, @reason, @createdAt)
    `);

    const write = db.transaction(() => {
      insertEvent.run({
        id: eventId,
        topicId: input.topicId ?? null,
        title: input.title,
        summary: input.summary,
        eventType: input.eventType,
        confidence: input.confidence,
        heatScore: input.heatScore,
        spoofRisk: input.spoofRisk,
        notificationLevel: input.notificationLevel,
        status: input.status,
        firstSeenAt: timestamp,
        lastSeenAt: timestamp,
        analysisJson: JSON.stringify(input.analysisJson),
      });

      for (const evidence of input.evidence) {
        insertEvidence.run({
          id: createId('evidence'),
          eventId,
          rawItemId: evidence.rawItemId ?? null,
          url: evidence.url,
          title: evidence.title,
          reason: evidence.reason,
          createdAt: timestamp,
        });
      }
    });

    write();
    return getById(eventId) as HotEvent;
  }

  function list(options: { limit: number }): HotEvent[] {
    const rows = db
      .prepare('SELECT id FROM events ORDER BY first_seen_at DESC LIMIT ?')
      .all(options.limit) as Array<{ id: string }>;
    return rows.map((row) => getById(row.id)).filter((event): event is HotEvent => Boolean(event));
  }

  function getById(id: string): HotEvent | undefined {
    const row = db.prepare('SELECT * FROM events WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) return undefined;
    const evidence = db
      .prepare('SELECT * FROM event_evidence WHERE event_id = ? ORDER BY created_at ASC')
      .all(id) as Record<string, unknown>[];

    return {
      id: String(row.id),
      topicId: row.topic_id ? String(row.topic_id) : undefined,
      title: String(row.title),
      summary: String(row.summary),
      eventType: String(row.event_type),
      confidence: row.confidence as Confidence,
      heatScore: Number(row.heat_score),
      spoofRisk: row.spoof_risk as SpoofRisk,
      notificationLevel: row.notification_level as NotificationLevel,
      status: row.status as EventStatus,
      firstSeenAt: String(row.first_seen_at),
      lastSeenAt: String(row.last_seen_at),
      analysisJson: JSON.parse(String(row.analysis_json)),
      evidence: evidence.map((item) => ({
        id: String(item.id),
        eventId: String(item.event_id),
        rawItemId: item.raw_item_id ? String(item.raw_item_id) : undefined,
        url: String(item.url),
        title: String(item.title),
        reason: String(item.reason),
        createdAt: String(item.created_at),
      })),
    };
  }

  return { createEvent, list, getById };
}
```

Create `src/server/routes/eventsRoutes.ts` and register it in `routes/index.ts`:

```ts
import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createEventsRepository } from '../storage/eventsRepository.js';

export function createEventsRoutes(db: AppDatabase) {
  const router = Router();
  const events = createEventsRepository(db);

  router.get('/', (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 50), 100);
    res.json({ items: events.list({ limit }) });
  });

  router.get('/:id', (req, res) => {
    const event = events.getById(req.params.id);
    if (!event) {
      res.status(404).json({ error: { code: 'EVENT_NOT_FOUND', message: '热点事件不存在' } });
      return;
    }
    res.json(event);
  });

  return router;
}
```

- [ ] **Step 6: Run event tests**

Run:

```bash
npm test -- --run tests/server/storage/eventsRepository.test.ts tests/server/routes/eventsRoutes.test.ts
npm run typecheck
```

Expected: event storage and route tests pass.

- [ ] **Step 7: Commit event storage**

```bash
git add src/shared/types.ts src/server/storage/eventsRepository.ts src/server/routes tests/server/storage/eventsRepository.test.ts tests/server/routes/eventsRoutes.test.ts
git commit -m "新增热点事件存储和查询 API" -m "本次提交新增热点事件与证据来源的数据类型、SQLite 仓储和 REST 查询接口，为信息流页面、扫描流水线和 Agent Skill 报告提供统一事件读取能力。"
```

---

### Task 7: Collectors And Raw Item Storage

**Files:**
- Modify: `src/shared/types.ts`
- Create: `src/server/storage/rawItemsRepository.ts`
- Create: `src/server/collector/types.ts`
- Create: `src/server/collector/tavilyCollector.ts`
- Test: `tests/server/collector/tavilyCollector.test.ts`

- [ ] **Step 1: Write failing Tavily collector test**

Create `tests/server/collector/tavilyCollector.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createTavilyCollector } from '../../../src/server/collector/tavilyCollector';

describe('tavily collector', () => {
  it('maps Tavily results into raw candidates', async () => {
    const search = vi.fn().mockResolvedValue({
      results: [
        {
          title: 'OpenAI announces a model update',
          url: 'https://openai.com/news/model-update',
          content: 'Official model update details',
          score: 0.92,
          publishedDate: '2026-05-03',
        },
      ],
    });

    const collector = createTavilyCollector({
      search,
    });

    const candidates = await collector.collect({
      topic: { id: 'topic_1', name: 'AI 大模型', keywords: ['OpenAI'] },
      days: 3,
    });

    expect(search).toHaveBeenCalledWith('AI 大模型 OpenAI latest AI news', {
      topic: 'news',
      days: 3,
      timeRange: 'week',
      maxResults: 10,
      includeAnswer: true,
      includeRawContent: 'markdown',
    });
    expect(candidates[0]).toMatchObject({
      topicId: 'topic_1',
      title: 'OpenAI announces a model update',
      url: 'https://openai.com/news/model-update',
      sourceType: 'search',
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/server/collector/tavilyCollector.test.ts
```

Expected: FAIL because collector module does not exist.

- [ ] **Step 3: Add raw candidate types**

Append to `src/shared/types.ts`:

```ts
export interface RawCandidate {
  id?: string;
  topicId?: string;
  sourceId?: string;
  sourceType: 'official' | 'community' | 'search';
  url: string;
  title: string;
  content: string;
  publishedAt?: string;
  collectedAt: string;
  score: number;
  rawJson: Record<string, unknown>;
}
```

- [ ] **Step 4: Create collector interfaces and Tavily adapter**

Create `src/server/collector/types.ts`:

```ts
import type { RawCandidate } from '../../shared/types.js';

export interface TopicScanInput {
  id: string;
  name: string;
  keywords: string[];
}

export interface CollectorInput {
  topic: TopicScanInput;
  days: number;
}

export interface Collector {
  collect(input: CollectorInput): Promise<RawCandidate[]>;
}
```

Create `src/server/collector/tavilyCollector.ts`:

```ts
import { tavily } from '@tavily/core';
import type { RawCandidate } from '../../shared/types.js';
import { nowIso } from '../storage/database.js';
import type { Collector, CollectorInput } from './types.js';

interface TavilyResult {
  title?: string;
  url?: string;
  content?: string;
  score?: number;
  publishedDate?: string;
}

interface TavilyClientLike {
  search(query: string, options: Record<string, unknown>): Promise<{ results: TavilyResult[] }>;
}

export function createTavilyClient(apiKey: string): TavilyClientLike {
  return tavily({ apiKey });
}

export function createTavilyCollector(client: TavilyClientLike): Collector {
  return {
    async collect(input: CollectorInput): Promise<RawCandidate[]> {
      const query = `${input.topic.name} ${input.topic.keywords.join(' ')} latest AI news`.trim();
      const response = await client.search(query, {
        topic: 'news',
        days: input.days,
        timeRange: 'week',
        maxResults: 10,
        includeAnswer: true,
        includeRawContent: 'markdown',
      });

      const collectedAt = nowIso();
      return response.results
        .filter((result) => result.url && result.title)
        .map((result) => ({
          topicId: input.topic.id,
          sourceType: 'search',
          url: String(result.url),
          title: String(result.title),
          content: String(result.content ?? ''),
          publishedAt: result.publishedDate,
          collectedAt,
          score: Number(result.score ?? 0),
          rawJson: result as Record<string, unknown>,
        }));
    },
  };
}
```

- [ ] **Step 5: Create raw item repository**

Create `src/server/storage/rawItemsRepository.ts` with `saveMany(candidates: RawCandidate[]): RawCandidate[]`. Insert into `raw_items` using `createId('raw')`, `JSON.stringify(candidate.rawJson)`, and return saved candidates with `id`.

- [ ] **Step 6: Run collector tests**

Run:

```bash
npm test -- --run tests/server/collector/tavilyCollector.test.ts
npm run typecheck
```

Expected: Tavily collector test and type checks pass.

- [ ] **Step 7: Commit collector foundation**

```bash
git add src/shared/types.ts src/server/collector src/server/storage/rawItemsRepository.ts tests/server/collector
git commit -m "新增 Tavily 采集适配器" -m "本次提交新增原始候选内容类型、Tavily 搜索采集器和 raw_items 仓储，为关键词和主题热点扫描提供第一类数据来源。"
```

---

### Task 8: Deduplication And Event Grouping

**Files:**
- Create: `src/server/analysis/dedupe.ts`
- Test: `tests/server/analysis/dedupe.test.ts`

- [ ] **Step 1: Write failing dedupe tests**

Create `tests/server/analysis/dedupe.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { canonicalizeUrl, groupCandidates } from '../../../src/server/analysis/dedupe';
import type { RawCandidate } from '../../../src/shared/types';

const baseCandidate: RawCandidate = {
  topicId: 'topic_1',
  sourceType: 'search',
  url: 'https://example.com/news',
  title: 'OpenAI announces a new model update',
  content: 'Official update content',
  collectedAt: '2026-05-03T00:00:00.000Z',
  score: 0.9,
  rawJson: {},
};

describe('dedupe', () => {
  it('canonicalizes common tracking parameters', () => {
    expect(canonicalizeUrl('https://example.com/a?utm_source=x&id=1#section')).toBe(
      'https://example.com/a?id=1',
    );
  });

  it('groups candidates by canonical url and normalized title', () => {
    const groups = groupCandidates([
      baseCandidate,
      {
        ...baseCandidate,
        url: 'https://example.com/news?utm_campaign=launch',
        title: 'OpenAI announces new model update',
      },
      {
        ...baseCandidate,
        url: 'https://another.example.com/cursor',
        title: 'Cursor releases agent mode',
      },
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0].items).toHaveLength(2);
    expect(groups[0].title).toBe('OpenAI announces a new model update');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/server/analysis/dedupe.test.ts
```

Expected: FAIL because dedupe module does not exist.

- [ ] **Step 3: Implement dedupe helpers**

Create `src/server/analysis/dedupe.ts`:

```ts
import type { RawCandidate } from '../../shared/types.js';

export interface CandidateGroup {
  key: string;
  title: string;
  items: RawCandidate[];
}

const trackingParams = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'ref',
  'fbclid',
  'gclid',
]);

export function canonicalizeUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.hash = '';

  for (const param of Array.from(url.searchParams.keys())) {
    if (trackingParams.has(param.toLowerCase())) {
      url.searchParams.delete(param);
    }
  }

  url.searchParams.sort();
  const normalized = url.toString();
  return normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
}

function titleFingerprint(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ')
    .split(' ')
    .filter((part) => part.length > 2)
    .slice(0, 8)
    .join(' ');
}

export function groupCandidates(candidates: RawCandidate[]): CandidateGroup[] {
  const groups = new Map<string, CandidateGroup>();

  for (const candidate of candidates) {
    let urlKey: string;
    try {
      urlKey = canonicalizeUrl(candidate.url);
    } catch {
      urlKey = candidate.url.trim().toLowerCase();
    }

    const key = `${candidate.topicId ?? 'global'}:${urlKey}:${titleFingerprint(candidate.title)}`;
    const existing = groups.get(key);

    if (existing) {
      existing.items.push(candidate);
      continue;
    }

    groups.set(key, {
      key,
      title: candidate.title,
      items: [candidate],
    });
  }

  return Array.from(groups.values());
}
```

- [ ] **Step 4: Run dedupe tests**

Run:

```bash
npm test -- --run tests/server/analysis/dedupe.test.ts
npm run typecheck
```

Expected: dedupe tests and type checks pass.

- [ ] **Step 5: Commit dedupe**

```bash
git add src/server/analysis/dedupe.ts tests/server/analysis/dedupe.test.ts
git commit -m "新增热点候选去重逻辑" -m "本次提交新增 URL 规范化和候选内容分组逻辑，用于减少同一热点在搜索、社区和权威源中重复出现造成的刷屏。"
```

---

### Task 9: OpenRouter Analyzer

**Files:**
- Create: `src/server/analysis/openRouterAnalyzer.ts`
- Create: `src/server/analysis/notificationPolicy.ts`
- Test: `tests/server/analysis/openRouterAnalyzer.test.ts`
- Test: `tests/server/analysis/notificationPolicy.test.ts`

- [ ] **Step 1: Write failing analyzer tests**

Create `tests/server/analysis/openRouterAnalyzer.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createOpenRouterAnalyzer } from '../../../src/server/analysis/openRouterAnalyzer';

describe('OpenRouter analyzer', () => {
  it('parses structured JSON analysis', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              isRelevant: true,
              eventType: 'model_release',
              confidence: 'high',
              heatScore: 92,
              spoofRisk: 'low',
              shouldNotify: true,
              summary: '官方来源确认的模型更新。',
              evidence: ['官方博客确认'],
            }),
          },
        },
      ],
    });

    const analyzer = createOpenRouterAnalyzer({
      chat: { completions: { create } },
    });

    const result = await analyzer.analyze({
      topicName: 'AI 大模型',
      keywords: ['OpenAI'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'search',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: {},
        },
      ],
    });

    expect(result.confidence).toBe('high');
    expect(result.notificationLevel).toBe('immediate');
    expect(create).toHaveBeenCalled();
  });
});
```

Create `tests/server/analysis/notificationPolicy.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { decideNotificationLevel } from '../../../src/server/analysis/notificationPolicy';

describe('notification policy', () => {
  it('sends high confidence high relevance events immediately', () => {
    expect(
      decideNotificationLevel({
        isRelevant: true,
        confidence: 'high',
        heatScore: 90,
        spoofRisk: 'low',
        shouldNotify: true,
      }),
    ).toBe('immediate');
  });

  it('keeps unverified community buzz in digest', () => {
    expect(
      decideNotificationLevel({
        isRelevant: true,
        confidence: 'medium',
        heatScore: 80,
        spoofRisk: 'medium',
        shouldNotify: true,
      }),
    ).toBe('digest');
  });

  it('suppresses irrelevant or spoof-risky events', () => {
    expect(
      decideNotificationLevel({
        isRelevant: false,
        confidence: 'high',
        heatScore: 99,
        spoofRisk: 'low',
        shouldNotify: true,
      }),
    ).toBe('none');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```bash
npm test -- --run tests/server/analysis/openRouterAnalyzer.test.ts tests/server/analysis/notificationPolicy.test.ts
```

Expected: FAIL because analyzer modules do not exist.

- [ ] **Step 3: Implement notification policy**

Create `src/server/analysis/notificationPolicy.ts`:

```ts
import type { Confidence, NotificationLevel, SpoofRisk } from '../../shared/types.js';

export interface NotificationPolicyInput {
  isRelevant: boolean;
  confidence: Confidence;
  heatScore: number;
  spoofRisk: SpoofRisk;
  shouldNotify: boolean;
}

export function decideNotificationLevel(input: NotificationPolicyInput): NotificationLevel {
  if (!input.isRelevant || !input.shouldNotify || input.spoofRisk === 'high') {
    return 'none';
  }

  if (input.confidence === 'high' && input.heatScore >= 70 && input.spoofRisk === 'low') {
    return 'immediate';
  }

  if (input.confidence !== 'low' && input.heatScore >= 50) {
    return 'digest';
  }

  return 'none';
}
```

- [ ] **Step 4: Implement OpenRouter analyzer**

Create `src/server/analysis/openRouterAnalyzer.ts`:

```ts
import OpenAI from 'openai';
import type { Confidence, RawCandidate, SpoofRisk } from '../../shared/types.js';
import { decideNotificationLevel } from './notificationPolicy.js';

export interface AnalysisInput {
  topicName: string;
  keywords: string[];
  groupTitle: string;
  items: RawCandidate[];
}

export interface AnalysisResult {
  isRelevant: boolean;
  eventType: string;
  confidence: Confidence;
  heatScore: number;
  spoofRisk: SpoofRisk;
  shouldNotify: boolean;
  notificationLevel: 'immediate' | 'digest' | 'none';
  summary: string;
  evidence: string[];
}

interface OpenAICompatibleClient {
  chat: {
    completions: {
      create(input: Record<string, unknown>): Promise<{ choices: Array<{ message: { content: string | null } }> }>;
    };
  };
}

export function createOpenRouterClient(config: {
  apiKey: string;
  siteUrl?: string;
  siteName?: string;
}): OpenAICompatibleClient {
  return new OpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey: config.apiKey,
    defaultHeaders: {
      ...(config.siteUrl ? { 'HTTP-Referer': config.siteUrl } : {}),
      ...(config.siteName ? { 'X-OpenRouter-Title': config.siteName } : {}),
    },
  }) as OpenAICompatibleClient;
}

const responseSchema = {
  type: 'object',
  properties: {
    isRelevant: { type: 'boolean' },
    eventType: { type: 'string' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    heatScore: { type: 'number' },
    spoofRisk: { type: 'string', enum: ['high', 'medium', 'low'] },
    shouldNotify: { type: 'boolean' },
    summary: { type: 'string' },
    evidence: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'isRelevant',
    'eventType',
    'confidence',
    'heatScore',
    'spoofRisk',
    'shouldNotify',
    'summary',
    'evidence',
  ],
  additionalProperties: false,
};

export function createOpenRouterAnalyzer(
  client: OpenAICompatibleClient,
  options: { models?: string[] } = {},
) {
  const models = options.models?.length ? options.models : ['openai/gpt-5-mini'];

  return {
    async analyze(input: AnalysisInput): Promise<AnalysisResult> {
      const completion = await client.chat.completions.create({
        models,
        messages: [
          {
            role: 'system',
            content:
              '你是 AI 热点监控分析器。只根据给定来源判断事件是否相关、可信、热门和需要通知。输出必须是合法 JSON。',
          },
          {
            role: 'user',
            content: JSON.stringify({
              topicName: input.topicName,
              keywords: input.keywords,
              groupTitle: input.groupTitle,
              items: input.items.map((item) => ({
                title: item.title,
                url: item.url,
                content: item.content,
                score: item.score,
                sourceType: item.sourceType,
                publishedAt: item.publishedAt,
              })),
            }),
          },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'hot_event_analysis',
            strict: true,
            schema: responseSchema,
          },
        },
        plugins: [{ id: 'response-healing' }],
      });

      const content = completion.choices[0]?.message.content;
      if (!content) {
        throw new Error('OpenRouter 返回空内容');
      }

      const parsed = JSON.parse(content) as Omit<AnalysisResult, 'notificationLevel'>;
      return {
        ...parsed,
        heatScore: Math.max(0, Math.min(100, Math.round(parsed.heatScore))),
        notificationLevel: decideNotificationLevel(parsed),
      };
    },
  };
}
```

- [ ] **Step 5: Run analyzer tests**

Run:

```bash
npm test -- --run tests/server/analysis/openRouterAnalyzer.test.ts tests/server/analysis/notificationPolicy.test.ts
npm run typecheck
```

Expected: analyzer and policy tests pass.

- [ ] **Step 6: Commit analyzer**

```bash
git add src/server/analysis tests/server/analysis
git commit -m "新增 OpenRouter 热点判定器" -m "本次提交新增 OpenRouter 兼容客户端、JSON Schema 结构化热点判定和分级通知策略，用于识别相关性、可信度、热度、假冒风险和邮件通知等级。"
```

---

### Task 10: Scan Pipeline And Manual Scan API

**Files:**
- Create: `src/server/storage/scanRunsRepository.ts`
- Create: `src/server/scanner/scanService.ts`
- Create: `src/server/routes/scansRoutes.ts`
- Modify: `src/server/routes/index.ts`
- Test: `tests/server/scanner/scanService.test.ts`
- Test: `tests/server/routes/scansRoutes.test.ts`

- [ ] **Step 1: Write failing scan service test**

Create `tests/server/scanner/scanService.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createScanService } from '../../../src/server/scanner/scanService';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createKeywordsRepository } from '../../../src/server/storage/keywordsRepository';
import { createTopicsRepository } from '../../../src/server/storage/topicsRepository';

describe('scan service', () => {
  it('collects candidates, analyzes groups, and stores events', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    const topic = createTopicsRepository(db).create({
      name: 'AI 编程',
      description: 'coding tools',
      scanIntervalMinutes: 120,
      enabled: true,
    });
    createKeywordsRepository(db).create({
      topicId: topic.id,
      value: 'Cursor',
      matchMode: 'semantic',
      enabled: true,
    });

    const collector = {
      collect: vi.fn().mockResolvedValue([
        {
          topicId: topic.id,
          sourceType: 'search',
          url: 'https://example.com/cursor',
          title: 'Cursor ships new agent mode',
          content: 'Release details',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.9,
          rawJson: {},
        },
      ]),
    };
    const analyzer = {
      analyze: vi.fn().mockResolvedValue({
        isRelevant: true,
        eventType: 'product_update',
        confidence: 'high',
        heatScore: 90,
        spoofRisk: 'low',
        shouldNotify: true,
        notificationLevel: 'immediate',
        summary: 'Cursor 发布新 Agent 能力。',
        evidence: ['搜索结果显示发布信息'],
      }),
    };
    const notifier = {
      notifyImmediateEvents: vi.fn().mockResolvedValue(1),
    };

    const service = createScanService({ db, collector, analyzer, notifier });
    const result = await service.runOnce();

    expect(result.status).toBe('success');
    expect(result.candidateCount).toBe(1);
    expect(result.eventCount).toBe(1);
    expect(result.notificationCount).toBe(1);

    db.close();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/server/scanner/scanService.test.ts
```

Expected: FAIL because scan service does not exist.

- [ ] **Step 3: Create scan run repository**

Create `src/server/storage/scanRunsRepository.ts` with methods:

```ts
export interface ScanRunRecord {
  id: string;
  status: 'running' | 'success' | 'failed';
  startedAt: string;
  finishedAt?: string;
  candidateCount: number;
  eventCount: number;
  notificationCount: number;
  errorMessage: string;
}
```

Implement:

- `start(): ScanRunRecord`
- `finish(id, counts): ScanRunRecord`
- `fail(id, errorMessage): ScanRunRecord`
- `list(limit): ScanRunRecord[]`

Use `scan_runs` table and `createId('scan')`.

- [ ] **Step 4: Create scan service**

Create `src/server/scanner/scanService.ts`:

```ts
import type { Collector } from '../collector/types.js';
import type { AnalysisResult } from '../analysis/openRouterAnalyzer.js';
import { groupCandidates } from '../analysis/dedupe.js';
import type { RawCandidate } from '../../shared/types.js';
import type { AppDatabase } from '../storage/database.js';
import { createEventsRepository } from '../storage/eventsRepository.js';
import { createKeywordsRepository } from '../storage/keywordsRepository.js';
import { createRawItemsRepository } from '../storage/rawItemsRepository.js';
import { createScanRunsRepository } from '../storage/scanRunsRepository.js';
import { createTopicsRepository } from '../storage/topicsRepository.js';

interface AnalyzerLike {
  analyze(input: {
    topicName: string;
    keywords: string[];
    groupTitle: string;
    items: RawCandidate[];
  }): Promise<AnalysisResult>;
}

interface NotifierLike {
  notifyImmediateEvents(): Promise<number>;
}

export function createScanService(deps: {
  db: AppDatabase;
  collector: Collector;
  analyzer: AnalyzerLike;
  notifier: NotifierLike;
}) {
  const topics = createTopicsRepository(deps.db);
  const keywords = createKeywordsRepository(deps.db);
  const rawItems = createRawItemsRepository(deps.db);
  const events = createEventsRepository(deps.db);
  const scanRuns = createScanRunsRepository(deps.db);

  return {
    async runOnce() {
      const run = scanRuns.start();

      try {
        const enabledTopics = topics.listEnabled();
        const allCandidates = [];
        let eventCount = 0;

        for (const topic of enabledTopics) {
          const topicKeywords = keywords.listEnabledByTopic(topic.id).map((keyword) => keyword.value);
          const candidates = await deps.collector.collect({
            topic: {
              id: topic.id,
              name: topic.name,
              keywords: topicKeywords,
            },
            days: 3,
          });
          allCandidates.push(...rawItems.saveMany(candidates));

          for (const group of groupCandidates(candidates)) {
            const analysis = await deps.analyzer.analyze({
              topicName: topic.name,
              keywords: topicKeywords,
              groupTitle: group.title,
              items: group.items,
            });

            if (analysis.notificationLevel === 'none' && !analysis.isRelevant) {
              continue;
            }

            events.createEvent({
              topicId: topic.id,
              title: group.title,
              summary: analysis.summary,
              eventType: analysis.eventType,
              confidence: analysis.confidence,
              heatScore: analysis.heatScore,
              spoofRisk: analysis.spoofRisk,
              notificationLevel: analysis.notificationLevel,
              status: 'active',
              evidence: group.items.map((item, index) => ({
                rawItemId: item.id,
                url: item.url,
                title: item.title,
                reason: analysis.evidence[index] ?? '采集来源',
              })),
              analysisJson: analysis,
            });
            eventCount += 1;
          }
        }

        const notificationCount = await deps.notifier.notifyImmediateEvents();
        return scanRuns.finish(run.id, {
          candidateCount: allCandidates.length,
          eventCount,
          notificationCount,
        });
      } catch (error) {
        return scanRuns.fail(run.id, error instanceof Error ? error.message : String(error));
      }
    },
  };
}
```

- [ ] **Step 5: Add scan routes**

Create `src/server/routes/scansRoutes.ts`:

```ts
import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createScanRunsRepository } from '../storage/scanRunsRepository.js';

export function createScansRoutes(db: AppDatabase, runScan: () => Promise<unknown>) {
  const router = Router();
  const scanRuns = createScanRunsRepository(db);

  router.get('/', (_req, res) => {
    res.json({ items: scanRuns.list(50) });
  });

  router.post('/', async (_req, res) => {
    const result = await runScan();
    res.status(202).json(result);
  });

  return router;
}
```

Modify `createApiRouter` to accept `runScan` dependency and register `/scans`.

- [ ] **Step 6: Run scan tests**

Run:

```bash
npm test -- --run tests/server/scanner/scanService.test.ts tests/server/routes/scansRoutes.test.ts
npm run typecheck
```

Expected: scan service and scan route tests pass.

- [ ] **Step 7: Commit scan pipeline**

```bash
git add src/server/scanner src/server/storage/scanRunsRepository.ts src/server/routes/scansRoutes.ts src/server/routes/index.ts tests/server/scanner tests/server/routes/scansRoutes.test.ts
git commit -m "新增扫描流水线和手动扫描 API" -m "本次提交串联主题关键词读取、Tavily 候选采集、候选去重、OpenRouter 判定、事件入库和通知触发，并提供手动扫描与扫描记录 API。"
```

---

### Task 11: Email Notifications

**Files:**
- Create: `src/server/storage/notificationsRepository.ts`
- Create: `src/server/notifications/emailNotifier.ts`
- Create: `src/server/routes/emailRoutes.ts`
- Modify: `src/server/routes/index.ts`
- Test: `tests/server/notifications/emailNotifier.test.ts`

- [ ] **Step 1: Write failing email notifier test**

Create `tests/server/notifications/emailNotifier.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createEmailNotifier } from '../../../src/server/notifications/emailNotifier';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createEventsRepository } from '../../../src/server/storage/eventsRepository';

describe('email notifier', () => {
  it('sends immediate events and records notification status', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const event = createEventsRepository(db).createEvent({
      topicId: undefined,
      title: 'OpenAI 发布新模型',
      summary: '官方来源确认。',
      eventType: 'model_release',
      confidence: 'high',
      heatScore: 95,
      spoofRisk: 'low',
      notificationLevel: 'immediate',
      status: 'active',
      evidence: [
        {
          rawItemId: undefined,
          url: 'https://openai.com/news/model',
          title: 'OpenAI News',
          reason: '官方来源',
        },
      ],
      analysisJson: { shouldNotify: true },
    });
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });

    const notifier = createEmailNotifier({
      db,
      transporter: { sendMail },
      mailFrom: 'AI Hot Monitor <sender@example.com>',
      mailTo: 'reader@example.com',
      appBaseUrl: 'http://localhost:5173',
    });

    const count = await notifier.notifyImmediateEvents();

    expect(count).toBe(1);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'reader@example.com',
        subject: expect.stringContaining('OpenAI 发布新模型'),
      }),
    );
    expect(event.notificationLevel).toBe('immediate');

    db.close();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/server/notifications/emailNotifier.test.ts
```

Expected: FAIL because notifier module does not exist.

- [ ] **Step 3: Create notification repository**

Create `src/server/storage/notificationsRepository.ts` with:

- `createSent(input)`
- `createFailed(input)`
- `hasSentForEvent(eventId)`
- `list(limit)`

Use `notifications` table and `createId('notification')`.

- [ ] **Step 4: Create email notifier**

Create `src/server/notifications/emailNotifier.ts`:

```ts
import nodemailer from 'nodemailer';
import type { HotEvent } from '../../shared/types.js';
import type { AppDatabase } from '../storage/database.js';
import { createEventsRepository } from '../storage/eventsRepository.js';
import { createNotificationsRepository } from '../storage/notificationsRepository.js';

interface TransporterLike {
  sendMail(input: Record<string, unknown>): Promise<unknown>;
  verify?: () => Promise<unknown>;
}

export function createSmtpTransporter(config: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}): TransporterLike {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
  });
}

export function renderEventEmail(event: HotEvent, appBaseUrl: string): { subject: string; text: string; html: string } {
  const detailUrl = `${appBaseUrl}/events/${event.id}`;
  const sources = event.evidence.map((item) => `- ${item.title}: ${item.url}`).join('\n');
  const subject = `[AI 热点] ${event.title}`;
  const text = [
    event.summary,
    '',
    `可信度：${event.confidence}`,
    `热度：${event.heatScore}`,
    `假冒风险：${event.spoofRisk}`,
    '',
    '来源：',
    sources,
    '',
    `查看详情：${detailUrl}`,
  ].join('\n');
  const html = `<h1>${event.title}</h1><p>${event.summary}</p><p>可信度：${event.confidence}｜热度：${event.heatScore}｜假冒风险：${event.spoofRisk}</p><ul>${event.evidence
    .map((item) => `<li><a href="${item.url}">${item.title}</a></li>`)
    .join('')}</ul><p><a href="${detailUrl}">查看详情</a></p>`;

  return { subject, text, html };
}

export function createEmailNotifier(deps: {
  db: AppDatabase;
  transporter: TransporterLike;
  mailFrom: string;
  mailTo: string;
  appBaseUrl: string;
}) {
  const events = createEventsRepository(deps.db);
  const notifications = createNotificationsRepository(deps.db);

  return {
    async notifyImmediateEvents(): Promise<number> {
      const candidates = events
        .list({ limit: 100 })
        .filter((event) => event.notificationLevel === 'immediate')
        .filter((event) => !notifications.hasSentForEvent(event.id));

      let sent = 0;
      for (const event of candidates) {
        const message = renderEventEmail(event, deps.appBaseUrl);
        try {
          await deps.transporter.sendMail({
            from: deps.mailFrom,
            to: deps.mailTo,
            subject: message.subject,
            text: message.text,
            html: message.html,
          });
          notifications.createSent({
            eventId: event.id,
            channel: 'email',
            recipient: deps.mailTo,
            subject: message.subject,
          });
          sent += 1;
        } catch (error) {
          notifications.createFailed({
            eventId: event.id,
            channel: 'email',
            recipient: deps.mailTo,
            subject: message.subject,
            errorMessage: error instanceof Error ? error.message : String(error),
          });
        }
      }

      return sent;
    },
  };
}
```

- [ ] **Step 5: Add test-email route**

Create `src/server/routes/emailRoutes.ts` with `POST /test-email`. It should call `transporter.verify()` when available, then send a test message with subject `AI Hot Monitor 测试邮件`. Return `{ ok: true }` on success and route errors through Express error middleware.

- [ ] **Step 6: Run email tests**

Run:

```bash
npm test -- --run tests/server/notifications/emailNotifier.test.ts
npm run typecheck
```

Expected: email notifier tests and type checks pass.

- [ ] **Step 7: Commit email notifications**

```bash
git add src/server/notifications src/server/storage/notificationsRepository.ts src/server/routes/emailRoutes.ts src/server/routes/index.ts tests/server/notifications
git commit -m "新增邮件通知能力" -m "本次提交新增 Nodemailer 邮件通知、通知记录仓储和测试邮件 API，高可信事件会生成中文邮件并避免重复发送。"
```

---

### Task 12: Scheduler Integration

**Files:**
- Create: `src/server/scheduler/scheduler.ts`
- Modify: `src/server/index.ts`
- Test: `tests/server/scheduler/scheduler.test.ts`

- [ ] **Step 1: Write failing scheduler test**

Create `tests/server/scheduler/scheduler.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startScheduler } from '../../../src/server/scheduler/scheduler';

afterEach(() => {
  vi.useRealTimers();
});

describe('scheduler', () => {
  it('runs scan on interval and can stop', async () => {
    vi.useFakeTimers();
    const runScan = vi.fn().mockResolvedValue({ status: 'success' });

    const scheduler = startScheduler({
      intervalMinutes: 120,
      runScan,
    });

    await vi.advanceTimersByTimeAsync(120 * 60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(1);

    scheduler.stop();
    await vi.advanceTimersByTimeAsync(120 * 60 * 1000);
    expect(runScan).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/server/scheduler/scheduler.test.ts
```

Expected: FAIL because scheduler module does not exist.

- [ ] **Step 3: Implement scheduler**

Create `src/server/scheduler/scheduler.ts`:

```ts
export interface SchedulerHandle {
  stop(): void;
}

export function startScheduler(input: {
  intervalMinutes: number;
  runScan: () => Promise<unknown>;
}): SchedulerHandle {
  const intervalMs = input.intervalMinutes * 60 * 1000;
  let running = false;

  const timer = setInterval(() => {
    if (running) return;
    running = true;
    input
      .runScan()
      .catch((error) => {
        console.error('scheduled scan failed', error);
      })
      .finally(() => {
        running = false;
      });
  }, intervalMs);

  return {
    stop() {
      clearInterval(timer);
    },
  };
}
```

- [ ] **Step 4: Wire scheduler into server entry**

Modify `src/server/index.ts` so it creates database, collector, analyzer, notifier, scan service, and scheduler after `app.listen`. Keep the listener bound to `127.0.0.1`.

Use this construction order:

```ts
const config = getServerConfig();
const db = createDatabase(config.databasePath);
migrateDatabase(db);
const collector = createTavilyCollector(createTavilyClient(config.tavily.apiKey ?? ''));
const openRouterClient = createOpenRouterClient({
  apiKey: config.openRouter.apiKey ?? '',
  siteUrl: config.openRouter.siteUrl,
  siteName: config.openRouter.siteName,
});
const analyzer = createOpenRouterAnalyzer(openRouterClient, { models: config.openRouter.models });
const transporter = createSmtpTransporter({
  host: config.smtp.host ?? '',
  port: config.smtp.port,
  secure: config.smtp.secure,
  user: config.smtp.user ?? '',
  pass: config.smtp.pass ?? '',
});
const notifier = createEmailNotifier({
  db,
  transporter,
  mailFrom: config.smtp.mailFrom ?? '',
  mailTo: config.smtp.mailTo ?? '',
  appBaseUrl: 'http://localhost:5173',
});
const scanService = createScanService({ db, collector, analyzer, notifier });
const app = createApp({ db, runScan: () => scanService.runOnce() });
```

Guard missing providers in startup:

```ts
if (!config.status.tavilyConfigured) {
  console.warn('TAVILY_API_KEY 未配置，扫描会失败直到配置完成');
}
if (!config.status.openRouterConfigured) {
  console.warn('OPENROUTER_API_KEY 未配置，AI 判定会失败直到配置完成');
}
if (!config.status.smtpConfigured) {
  console.warn('SMTP 未完整配置，邮件通知会失败直到配置完成');
}
```

- [ ] **Step 5: Run scheduler tests**

Run:

```bash
npm test -- --run tests/server/scheduler/scheduler.test.ts
npm run typecheck
```

Expected: scheduler tests and type checks pass.

- [ ] **Step 6: Commit scheduler**

```bash
git add src/server/scheduler src/server/index.ts tests/server/scheduler
git commit -m "接入定时扫描调度器" -m "本次提交新增基于 setInterval 的本机定时扫描调度，并在服务启动时串联配置、数据库、采集、AI 判定、邮件通知和扫描服务。"
```

---

### Task 13: Hot Feed Frontend

**Files:**
- Create: `src/client/api.ts`
- Create: `src/client/components/EventFeed.tsx`
- Create: `src/client/components/StatusPanel.tsx`
- Modify: `src/client/App.tsx`
- Modify: `src/client/styles.css`
- Test: `tests/client/EventFeed.test.tsx`

**Design Requirement:** Before writing code, read `design-system/ai-hot-monitor/MASTER.md`. Implement the Signal Deck visual direction from the Frontend Design Contract. The UI must feel like an AI intelligence radar, not a generic admin panel.

- [ ] **Step 1: Write failing frontend smoke test**

Create `tests/client/EventFeed.test.tsx`:

```tsx
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EventFeed } from '../../src/client/components/EventFeed';
import type { HotEvent } from '../../src/shared/types';

const event: HotEvent = {
  id: 'event_1',
  title: 'OpenAI 发布新模型',
  summary: '官方来源确认的模型更新。',
  eventType: 'model_release',
  confidence: 'high',
  heatScore: 95,
  spoofRisk: 'low',
  notificationLevel: 'immediate',
  status: 'active',
  firstSeenAt: '2026-05-03T00:00:00.000Z',
  lastSeenAt: '2026-05-03T00:00:00.000Z',
  analysisJson: {},
  evidence: [
    {
      id: 'evidence_1',
      eventId: 'event_1',
      url: 'https://openai.com/news/model',
      title: 'OpenAI News',
      reason: '官方来源',
      createdAt: '2026-05-03T00:00:00.000Z',
    },
  ],
};

describe('EventFeed', () => {
  it('renders event summary and trust signals', () => {
    render(<EventFeed events={[event]} loading={false} />);

    expect(screen.getByText('OpenAI 发布新模型')).toBeInTheDocument();
    expect(screen.getByText('可信度：high')).toBeInTheDocument();
    expect(screen.getByText('邮件通知')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/client/EventFeed.test.tsx
```

Expected: FAIL because `EventFeed` does not exist.

- [ ] **Step 3: Create API client**

Create `src/client/api.ts`:

```ts
import type { HotEvent } from '../shared/types';

export async function fetchEvents(): Promise<HotEvent[]> {
  const response = await fetch('/api/events');
  if (!response.ok) {
    throw new Error('热点列表加载失败');
  }
  const data = (await response.json()) as { items: HotEvent[] };
  return data.items;
}

export async function triggerScan(): Promise<void> {
  const response = await fetch('/api/scans', { method: 'POST' });
  if (!response.ok) {
    throw new Error('扫描触发失败');
  }
}
```

- [ ] **Step 4: Create feed components**

Create `src/client/components/EventFeed.tsx`:

```tsx
import { Flame, RadioTower, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { HotEvent } from '../../shared/types';

export function EventFeed({ events, loading }: { events: HotEvent[]; loading: boolean }) {
  if (loading) {
    return <section className="panel">正在加载热点...</section>;
  }

  if (events.length === 0) {
    return (
      <section className="panel">
        <h2>等待第一次扫描</h2>
        <p>配置主题和关键词后，系统会展示可信热点、来源证据和邮件通知状态。</p>
      </section>
    );
  }

  return (
    <section className="feed" aria-label="热点信息流">
      {events.map((event) => (
        <article className="event-card" key={event.id}>
          <div className="event-card__header">
            <h2>{event.title}</h2>
            <span className={`badge badge--${event.notificationLevel}`}>
              <RadioTower size={14} aria-hidden="true" />
              {event.notificationLevel === 'immediate' ? '邮件通知' : '信息流'}
            </span>
          </div>
          <p>{event.summary}</p>
          <dl className="signals">
            <div>
              <dt>可信度</dt>
              <dd>
                <ShieldCheck size={15} aria-hidden="true" />
                可信度：{event.confidence}
              </dd>
            </div>
            <div>
              <dt>热度</dt>
              <dd>
                <Flame size={15} aria-hidden="true" />
                {event.heatScore}
              </dd>
            </div>
            <div>
              <dt>假冒风险</dt>
              <dd>
                <TriangleAlert size={15} aria-hidden="true" />
                {event.spoofRisk}
              </dd>
            </div>
          </dl>
          <div className="sources">
            {event.evidence.slice(0, 3).map((item) => (
              <a href={item.url} key={item.id} rel="noreferrer" target="_blank">
                {item.title}
              </a>
            ))}
          </div>
        </article>
      ))}
    </section>
  );
}
```

Create `src/client/components/StatusPanel.tsx`:

```tsx
export function StatusPanel({ eventCount, onScan }: { eventCount: number; onScan: () => void }) {
  return (
    <aside className="status-panel">
      <section className="panel">
        <h2>扫描状态</h2>
        <p>当前热点：{eventCount} 条</p>
        <button type="button" onClick={onScan}>
          立即扫描
        </button>
      </section>
      <section className="panel">
        <h2>通知策略</h2>
        <p>高可信事件立即邮件通知；中低可信事件进入信息流和汇总。</p>
      </section>
    </aside>
  );
}
```

- [ ] **Step 5: Update App with feed loading**

Replace `src/client/App.tsx` with:

```tsx
import { useEffect, useState } from 'react';
import { fetchEvents, triggerScan } from './api';
import { EventFeed } from './components/EventFeed';
import { StatusPanel } from './components/StatusPanel';
import type { HotEvent } from '../shared/types';

export function App() {
  const [events, setEvents] = useState<HotEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadEvents() {
    setLoading(true);
    setError(null);
    try {
      setEvents(await fetchEvents());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : '热点列表加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadEvents();
  }, []);

  async function handleScan() {
    await triggerScan();
    await loadEvents();
  }

  return (
    <main className="app-shell">
      <header className="hero">
        <p className="eyebrow">AI Hot Monitor</p>
        <h1>AI 热点信息流</h1>
      </header>
      {error ? <p className="error">{error}</p> : null}
      <div className="workspace">
        <EventFeed events={events} loading={loading} />
        <StatusPanel eventCount={events.length} onScan={handleScan} />
      </div>
    </main>
  );
}
```

- [ ] **Step 6: Update responsive styles**

Append to `src/client/styles.css`:

```css
.hero {
  padding: 8px 0 16px;
}

.workspace {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(260px, 0.8fr);
  gap: 16px;
  align-items: start;
}

.feed {
  display: grid;
  gap: 12px;
}

.panel,
.event-card {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-panel);
  background: color-mix(in srgb, var(--color-surface) 92%, transparent);
  padding: 18px;
}

.event-card__header {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  justify-content: space-between;
}

.event-card h2 {
  margin-bottom: 8px;
  font-size: 20px;
  line-height: 1.3;
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  padding: 4px 10px;
  background: #0b0d10;
  color: var(--color-muted);
  font-size: 12px;
  font-weight: 700;
}

.badge--immediate {
  border-color: color-mix(in srgb, var(--color-accent) 65%, transparent);
  color: var(--color-accent);
}

.signals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 14px 0;
}

.signals div {
  border-radius: 6px;
  background: #0b0d10;
  padding: 10px;
}

.signals dt {
  color: var(--color-muted);
  font-size: 12px;
}

.signals dd {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 4px 0 0;
  font-weight: 700;
}

.sources {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.sources a {
  color: var(--color-ring);
  font-size: 14px;
}

.status-panel {
  display: grid;
  gap: 12px;
}

button {
  min-height: 44px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: #0b0d10;
  color: var(--color-foreground);
  cursor: pointer;
  font-weight: 700;
  padding: 10px 12px;
  transition: border-color 180ms ease, color 180ms ease, background 180ms ease;
}

button:hover {
  border-color: var(--color-ring);
}

button:focus-visible {
  outline: 3px solid color-mix(in srgb, var(--color-ring) 35%, transparent);
  outline-offset: 2px;
}

.error {
  border-radius: 6px;
  background: rgba(255, 90, 95, 0.15);
  color: #ffb3b5;
  padding: 12px;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    scroll-behavior: auto !important;
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
  }
}

@media (max-width: 760px) {
  .workspace {
    grid-template-columns: 1fr;
  }

  .event-card__header {
    display: block;
  }

  .signals {
    grid-template-columns: 1fr;
  }
}
```

- [ ] **Step 7: Run frontend tests**

Run:

```bash
npm test -- --run tests/client/EventFeed.test.tsx
npm run build
```

Expected: component test and production build pass.

- [ ] **Step 8: Commit frontend feed**

```bash
git add src/client tests/client/EventFeed.test.tsx
git commit -m "新增热点信息流前端页面" -m "本次提交新增前端 API client、热点信息流组件、扫描状态面板和响应式样式，让用户打开首页即可查看热点、可信度、热度、来源和邮件通知状态。"
```

---

### Task 14: Settings, Scan Records, And Reports UI

**Files:**
- Create: `src/client/components/SettingsPanel.tsx`
- Create: `src/client/components/ScanRunsPanel.tsx`
- Create: `src/client/components/ReportsPanel.tsx`
- Modify: `src/client/api.ts`
- Modify: `src/client/App.tsx`
- Test: `tests/client/SettingsPanel.test.tsx`

**Design Requirement:** Continue the Signal Deck visual system. Settings should feel like a compact control console, scan records like an operations log, and reports like an intelligence brief. Do not introduce a separate generic form style.

- [ ] **Step 1: Write failing settings component test**

Create `tests/client/SettingsPanel.test.tsx`:

```tsx
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from '../../src/client/components/SettingsPanel';

describe('SettingsPanel', () => {
  it('submits topic and keyword values', () => {
    const onCreateTopic = vi.fn();
    const onCreateKeyword = vi.fn();

    render(
      <SettingsPanel
        topics={[{ id: 'topic_1', name: 'AI 编程' }]}
        onCreateTopic={onCreateTopic}
        onCreateKeyword={onCreateKeyword}
      />,
    );

    fireEvent.change(screen.getByLabelText('主题名称'), { target: { value: 'AI 大模型' } });
    fireEvent.click(screen.getByText('新增主题'));
    expect(onCreateTopic).toHaveBeenCalledWith('AI 大模型');

    fireEvent.change(screen.getByLabelText('种子关键词'), { target: { value: 'Claude Code' } });
    fireEvent.click(screen.getByText('新增关键词'));
    expect(onCreateKeyword).toHaveBeenCalledWith('topic_1', 'Claude Code');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/client/SettingsPanel.test.tsx
```

Expected: FAIL because settings component does not exist.

- [ ] **Step 3: Extend API client**

Add to `src/client/api.ts`:

```ts
import type { Keyword, Topic } from '../shared/types';

export async function fetchTopics(): Promise<Topic[]> {
  const response = await fetch('/api/topics');
  if (!response.ok) throw new Error('主题加载失败');
  return (await response.json()) as Topic[];
}

export async function createTopic(name: string): Promise<Topic> {
  const response = await fetch('/api/topics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, description: '', scanIntervalMinutes: 120 }),
  });
  if (!response.ok) throw new Error('主题创建失败');
  return (await response.json()) as Topic;
}

export async function createKeyword(topicId: string, value: string): Promise<Keyword> {
  const response = await fetch('/api/keywords', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topicId, value, matchMode: 'semantic' }),
  });
  if (!response.ok) throw new Error('关键词创建失败');
  return (await response.json()) as Keyword;
}
```

- [ ] **Step 4: Create SettingsPanel**

Create `src/client/components/SettingsPanel.tsx`:

```tsx
import { useState } from 'react';

export function SettingsPanel({
  topics,
  onCreateTopic,
  onCreateKeyword,
}: {
  topics: Array<{ id: string; name: string }>;
  onCreateTopic: (name: string) => void;
  onCreateKeyword: (topicId: string, value: string) => void;
}) {
  const [topicName, setTopicName] = useState('');
  const [keyword, setKeyword] = useState('');
  const selectedTopicId = topics[0]?.id ?? '';

  return (
    <section className="panel">
      <h2>设置</h2>
      <label>
        主题名称
        <input value={topicName} onChange={(event) => setTopicName(event.target.value)} />
      </label>
      <button type="button" onClick={() => onCreateTopic(topicName.trim())}>
        新增主题
      </button>
      <label>
        种子关键词
        <input value={keyword} onChange={(event) => setKeyword(event.target.value)} />
      </label>
      <button type="button" disabled={!selectedTopicId} onClick={() => onCreateKeyword(selectedTopicId, keyword.trim())}>
        新增关键词
      </button>
    </section>
  );
}
```

- [ ] **Step 5: Create ScanRunsPanel and ReportsPanel**

Create `src/client/components/ScanRunsPanel.tsx`:

```tsx
export function ScanRunsPanel({ runs }: { runs: Array<{ id: string; status: string; candidateCount: number; eventCount: number }> }) {
  return (
    <section className="panel">
      <h2>扫描记录</h2>
      {runs.length === 0 ? <p>暂无扫描记录</p> : null}
      {runs.map((run) => (
        <p key={run.id}>
          {run.status}｜候选 {run.candidateCount}｜事件 {run.eventCount}
        </p>
      ))}
    </section>
  );
}
```

Create `src/client/components/ReportsPanel.tsx`:

```tsx
export function ReportsPanel({ reports }: { reports: Array<{ id: string; title: string; body: string }> }) {
  return (
    <section className="panel">
      <h2>汇总报告</h2>
      {reports.length === 0 ? <p>暂无报告</p> : null}
      {reports.map((report) => (
        <article key={report.id}>
          <h3>{report.title}</h3>
          <p>{report.body}</p>
        </article>
      ))}
    </section>
  );
}
```

- [ ] **Step 6: Wire tabs into App**

Replace `src/client/App.tsx`:

```tsx
import { useEffect, useState } from 'react';
import {
  createKeyword,
  createTopic,
  fetchEvents,
  fetchTopics,
  triggerScan,
} from './api';
import { EventFeed } from './components/EventFeed';
import { ReportsPanel } from './components/ReportsPanel';
import { ScanRunsPanel } from './components/ScanRunsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { StatusPanel } from './components/StatusPanel';
import type { HotEvent, Topic } from '../shared/types';

type Tab = 'feed' | 'settings' | 'scans' | 'reports';

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('feed');
  const [events, setEvents] = useState<HotEvent[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadEvents() {
    setLoading(true);
    setError(null);
    try {
      setEvents(await fetchEvents());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : '热点列表加载失败');
    } finally {
      setLoading(false);
    }
  }

  async function loadTopics() {
    setTopics(await fetchTopics());
  }

  useEffect(() => {
    void loadEvents();
    void loadTopics();
  }, []);

  async function handleScan() {
    await triggerScan();
    await loadEvents();
  }

  async function handleCreateTopic(name: string) {
    if (!name) return;
    await createTopic(name);
    await loadTopics();
  }

  async function handleCreateKeyword(topicId: string, value: string) {
    if (!topicId || !value) return;
    await createKeyword(topicId, value);
  }

  return (
    <main className="app-shell">
      <header className="hero">
        <p className="eyebrow">AI Hot Monitor</p>
        <h1>AI 热点信息流</h1>
        <nav className="tabs" aria-label="主导航">
          {(['feed', 'settings', 'scans', 'reports'] as const).map((tab) => (
            <button
              aria-pressed={activeTab === tab}
              key={tab}
              onClick={() => setActiveTab(tab)}
              type="button"
            >
              {tab === 'feed' ? '热点' : tab === 'settings' ? '设置' : tab === 'scans' ? '扫描' : '报告'}
            </button>
          ))}
        </nav>
      </header>
      {error ? <p className="error">{error}</p> : null}
      <div className="workspace">
        {activeTab === 'feed' ? <EventFeed events={events} loading={loading} /> : null}
        {activeTab === 'settings' ? (
          <SettingsPanel
            topics={topics}
            onCreateTopic={handleCreateTopic}
            onCreateKeyword={handleCreateKeyword}
          />
        ) : null}
        {activeTab === 'scans' ? <ScanRunsPanel runs={[]} /> : null}
        {activeTab === 'reports' ? <ReportsPanel reports={[]} /> : null}
        <StatusPanel eventCount={events.length} onScan={handleScan} />
      </div>
    </main>
  );
}
```

- [ ] **Step 7: Run UI tests**

Run:

```bash
npm test -- --run tests/client/SettingsPanel.test.tsx tests/client/EventFeed.test.tsx
npm run build
```

Expected: component tests and production build pass.

- [ ] **Step 8: Commit UI panels**

```bash
git add src/client tests/client/SettingsPanel.test.tsx
git commit -m "新增设置扫描和报告页面" -m "本次提交在前端加入主题关键词设置、扫描记录和汇总报告面板，让 MVP 具备配置、查看状态和阅读报告的基本 Web 体验。"
```

---

### Task 15: Reports And Agent Skill Adapter

**Files:**
- Create: `src/server/reports/reportService.ts`
- Create: `src/server/routes/reportsRoutes.ts`
- Create: `src/cli/ai-hot-monitor.ts`
- Create: `agent-skills/ai-hot-monitor/SKILL.md`
- Modify: `src/server/routes/index.ts`
- Test: `tests/server/reports/reportService.test.ts`

- [ ] **Step 1: Write failing report service test**

Create `tests/server/reports/reportService.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createReportService } from '../../../src/server/reports/reportService';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createEventsRepository } from '../../../src/server/storage/eventsRepository';

describe('report service', () => {
  it('generates a concise Chinese report from latest events', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    createEventsRepository(db).createEvent({
      topicId: undefined,
      title: 'OpenAI 发布新模型',
      summary: '官方来源确认的模型更新。',
      eventType: 'model_release',
      confidence: 'high',
      heatScore: 95,
      spoofRisk: 'low',
      notificationLevel: 'immediate',
      status: 'active',
      evidence: [
        {
          rawItemId: undefined,
          url: 'https://openai.com/news/model',
          title: 'OpenAI News',
          reason: '官方来源',
        },
      ],
      analysisJson: {},
    });

    const report = createReportService(db).generateLatestReport();

    expect(report.title).toContain('AI 热点汇总');
    expect(report.body).toContain('OpenAI 发布新模型');

    db.close();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npm test -- --run tests/server/reports/reportService.test.ts
```

Expected: FAIL because report service does not exist.

- [ ] **Step 3: Create report service and route**

Create `src/server/reports/reportService.ts`:

```ts
import type { AppDatabase } from '../storage/database.js';
import { createEventsRepository } from '../storage/eventsRepository.js';

export function createReportService(db: AppDatabase) {
  const events = createEventsRepository(db);

  return {
    generateLatestReport() {
      const latest = events.list({ limit: 10 });
      const title = `AI 热点汇总｜${new Date().toISOString().slice(0, 10)}`;
      const body =
        latest.length === 0
          ? '当前没有可汇总的热点事件。'
          : latest
              .map((event, index) => {
                return `${index + 1}. ${event.title}\n可信度：${event.confidence}｜热度：${event.heatScore}｜通知：${event.notificationLevel}\n${event.summary}`;
              })
              .join('\n\n');

      return {
        id: `report_latest`,
        title,
        body,
      };
    },
  };
}
```

Create `src/server/routes/reportsRoutes.ts`:

```ts
import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createReportService } from '../reports/reportService.js';

export function createReportsRoutes(db: AppDatabase) {
  const router = Router();
  const reports = createReportService(db);

  router.get('/latest', (_req, res) => {
    res.json(reports.generateLatestReport());
  });

  return router;
}
```

Register `/reports` in `routes/index.ts`.

- [ ] **Step 4: Create CLI**

Create `src/cli/ai-hot-monitor.ts`:

```ts
#!/usr/bin/env node

const apiBaseUrl = process.env.AI_HOT_MONITOR_API_URL ?? 'http://127.0.0.1:3001';
const command = process.argv[2] ?? 'latest';

async function request(path: string, init?: RequestInit) {
  const response = await fetch(`${apiBaseUrl}${path}`, init);
  if (!response.ok) {
    throw new Error(`${response.status} ${await response.text()}`);
  }
  return response.json();
}

async function main() {
  if (command === 'scan') {
    console.log(JSON.stringify(await request('/api/scans', { method: 'POST' }), null, 2));
    return;
  }

  if (command === 'report') {
    console.log(JSON.stringify(await request('/api/reports/latest'), null, 2));
    return;
  }

  if (command === 'topics') {
    console.log(JSON.stringify(await request('/api/topics'), null, 2));
    return;
  }

  console.log(JSON.stringify(await request('/api/events'), null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
```

- [ ] **Step 5: Create Agent Skill document**

Create `agent-skills/ai-hot-monitor/SKILL.md`:

````md
---
name: ai-hot-monitor
description: 查询、扫描和汇总本机 AI 热点监控服务中的热点事件。
---

# AI Hot Monitor Skill

使用本技能前，确认本机服务已启动：

```bash
npm run dev:server
```

可用命令：

```bash
npx ai-hot-monitor latest
npx ai-hot-monitor scan
npx ai-hot-monitor report
npx ai-hot-monitor topics
```

默认 API 地址是 `http://127.0.0.1:3001`。如需连接其他地址，设置：

```bash
AI_HOT_MONITOR_API_URL=http://127.0.0.1:3001
```

输出要求：

- 查询热点时，总结标题、可信度、热度、通知等级和关键来源。
- 触发扫描后，报告扫描状态、候选数量、事件数量和通知数量。
- 生成报告时，保留服务返回的中文报告正文。
- 不读取 `.env`，不输出 API Key、SMTP 密码或内部错误堆栈。
````

- [ ] **Step 6: Run report and type tests**

Run:

```bash
npm test -- --run tests/server/reports/reportService.test.ts
npm run typecheck
npm run build
```

Expected: report test, type checks, and build pass.

- [ ] **Step 7: Commit reports and Skill**

```bash
git add src/server/reports src/server/routes/reportsRoutes.ts src/server/routes/index.ts src/cli agent-skills tests/server/reports
git commit -m "新增汇总报告和 Agent Skill 入口" -m "本次提交新增最新热点汇总报告 API、命令行适配器和 Agent Skill 文档，让其他 AI 可以查询热点、触发扫描、查看主题并生成中文报告。"
```

---

### Task 16: Documentation, Verification, And MVP Finish

**Files:**
- Create: `README.md`
- Create: `tests/fixtures/manual-verification.md`

- [ ] **Step 1: Create README**

Create `README.md`:

````md
# sy-hot-monitor

单用户 AI 热点监控工具。第一版支持主题/关键词配置、Tavily 搜索采集、OpenRouter 结构化判定、SQLite 本地存储、邮件通知、React 热点信息流和 Agent Skill 查询/扫描/报告入口。

## 本地启动

```bash
npm install
cp .env.example .env
npm run dev
```

前端默认地址：`http://127.0.0.1:5173`  
后端默认地址：`http://127.0.0.1:3001`

## 必要配置

`.env` 中需要配置：

- `TAVILY_API_KEY`
- `OPENROUTER_API_KEY`
- `OPENROUTER_MODELS`
- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USER`
- `SMTP_PASS`
- `MAIL_FROM`
- `MAIL_TO`

## 常用命令

```bash
npm run dev
npm run test:run
npm run typecheck
npm run build
npx ai-hot-monitor latest
npx ai-hot-monitor scan
npx ai-hot-monitor report
```

## 验证 MVP

1. 打开 Web 页面，新建主题“AI 编程”。
2. 添加种子关键词 `Cursor`、`Claude Code`、`OpenAI Codex`。
3. 点击“立即扫描”。
4. 在热点信息流查看事件、可信度、热度、假冒风险和来源链接。
5. 若 SMTP 配置完整，高可信事件会发送邮件。
6. 运行 `npx ai-hot-monitor report` 查看 Agent Skill 可复用的报告输出。
````

- [ ] **Step 2: Create manual verification record template**

Create `tests/fixtures/manual-verification.md`:

```md
# 手动端到端验证记录

日期：2026-05-03

## 环境

- Node.js：
- npm：
- 操作系统：

## 配置状态

- Tavily：已配置 / 未配置
- OpenRouter：已配置 / 未配置
- SMTP：已配置 / 未配置

## 验证步骤

1. `npm install`
2. `cp .env.example .env`
3. 填写 `.env`
4. `npm run dev`
5. 打开 `http://127.0.0.1:5173`
6. 创建主题和关键词
7. 触发扫描
8. 查看热点信息流
9. 检查邮件
10. 运行 `npx ai-hot-monitor report`

## 结果

- Web 信息流：
- 扫描记录：
- 邮件发送：
- CLI 报告：

## 问题

- 无
```

- [ ] **Step 3: Run full verification**

Run:

```bash
npm run test:run
npm run typecheck
npm run build
git status --short
```

Expected:

- All tests pass.
- TypeScript checks pass.
- Build passes.
- `git status --short` only shows intended README and verification fixture changes before the final commit.

- [ ] **Step 4: Commit final MVP documentation**

```bash
git add README.md tests/fixtures/manual-verification.md
git commit -m "补充 MVP 使用文档和验证记录模板" -m "本次提交新增 README、本地启动说明、配置说明、常用命令、MVP 验证步骤和手动端到端验证记录模板，方便用户和后续执行代理完成端到端验收。"
```

---

## Final Verification Checklist

- [ ] `npm run test:run` passes.
- [ ] `npm run typecheck` passes.
- [ ] `npm run build` passes.
- [ ] `.env` is not tracked by Git.
- [ ] `GET /api/health` returns `{ ok: true, service: 'sy-hot-monitor' }`.
- [ ] Web 首页能显示空状态或热点信息流。
- [ ] 可以创建主题和关键词。
- [ ] 可以触发一次扫描。
- [ ] 可以查询扫描记录。
- [ ] OpenRouter 判定结果能入库为事件。
- [ ] 高可信事件能触发邮件发送记录。
- [ ] `npx ai-hot-monitor report` can return the latest report JSON.
- [ ] README instructions match actual scripts.
