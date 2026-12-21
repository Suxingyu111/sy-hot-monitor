# AI 热点监控

AI 热点监控是一个面向单用户的 AI 行业情报雷达。它围绕用户配置的关键词，从官方 RSS、Hacker News、X/Twitter、新闻搜索、arXiv、DuckDuckGo Lite、搜狗微信、Bilibili 和微博热搜等多类来源持续收集候选信息，再经过正文补采、新鲜度过滤、去重分组、信号评分、模型结构化分析和通知策略，最终在本地 Web 工作台、CLI 和 Agent Skill 中展示可追踪的热点事件与原始文章。

项目默认把数据存入本地 SQLite，不包含多用户系统和云端同步。适合个人研究、产品/模型发布监控、AI 编程工具动态追踪、社区早期信号观察，以及给自动化 agent 提供一个可查询的本地热点服务。

## 核心能力

- 多源采集：支持 `rss`、`hacker_news`、`x`、`search_rss`、`searxng`、`duckduckgo_lite`、`sogou_weixin`、`bilibili`、`weibo_hot`。
- 默认来源种子：首次启动会创建官方博客、Hacker News、5 条 X/Twitter 策略源、Bing News、Google News、官方域名新闻搜索、arXiv，以及默认关闭的国内/补漏来源。
- 关键词监听：可以新增关键词、批量启停关键词；默认列表只展示启用关键词相关结果，也可筛选查看已关闭关键词的历史结果。
- 来源管理：可以查看来源平台、策略、启用状态、扫描间隔、最近成功时间、错误次数和最近错误，并支持批量启停来源。
- 扫描流水线：每轮扫描会按来源间隔挑选到期来源，手动快速扫描会强制扫描所有启用来源；采集、补采、分析和通知都有进度记录。
- 正文补采：对安全的 HTTP/HTTPS 原文做同步补采，提取标题、正文、作者、站点、语言、图片、发布时间、canonical URL 和 resolved URL。
- 新鲜度控制：默认实时窗口为 24 小时，最大接受 48 小时内信息；过期或时间未知的候选不会进入事件分析。
- 去重分组：按 canonical URL、外部 ID、标题指纹和事件声明特征聚合同一热点。
- 预分析信号评分：计算新鲜度、相关性、可信度、传播势能、覆盖度、新颖度、风险分和证据强度。
- 模型分析链：按 `ANALYZER_PROVIDER_CHAIN` 依次使用 DeepSeek、OpenRouter，本地降级规则兜底。
- 通知策略：高可信、低仿冒风险、高热度事件可即时邮件通知；中等信号进入摘要/信息流；高风险或不相关信号静默。
- 邮件简报：即时通知会嵌入事件概览、证据链、信号强度、来源覆盖、原文正文和中文翻译，正文过长时可作为附件发送。
- Web 工作台：提供热点信号、设置、扫描记录、搜索文章四个视图，支持筛选、排序、展开详情、已读、收藏和忽略。
- CLI 和 Agent Skill：`ai-hot-monitor` CLI 可查询热点、触发扫描和查看文章；仓库内还提供本地服务型和无需后端的 agent skill。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | React 19、Vite 7、TypeScript、Lucide React |
| 后端 | Express 5、TypeScript、tsx |
| 存储 | SQLite、better-sqlite3、WAL |
| 采集/解析 | 原生 `fetch`、fast-xml-parser、cheerio |
| 模型调用 | OpenAI SDK 兼容接口、DeepSeek、OpenRouter |
| 邮件 | Nodemailer |
| 测试 | Vitest、Testing Library、Supertest、jsdom |

## 目录结构

```text
.
├── src
│   ├── client                 # React 工作台
│   │   ├── components          # 热点、文章、设置、扫描记录等 UI 组件
│   │   ├── api.ts              # 前端 API 客户端和响应校验
│   │   ├── scanProgress.ts     # 扫描进度展示逻辑
│   │   └── signalFormat.ts     # 互动、补采、复制摘要等展示格式化
│   ├── cli
│   │   └── ai-hot-monitor.ts   # 本地服务 CLI
│   ├── server
│   │   ├── analysis            # 去重、热度评分、模型分析、通知策略
│   │   ├── collector           # 多平台采集器和来源注册表
│   │   ├── config              # 环境变量解析
│   │   ├── enrichment          # 原文正文和元数据补采
│   │   ├── notifications       # 邮件、正文抓取、翻译和模板
│   │   ├── routes              # REST API
│   │   ├── scanner             # 单轮扫描主流程
│   │   ├── scheduler           # 定时扫描和串行化扫描锁
│   │   ├── security            # RSS/原文 URL 安全检查
│   │   └── storage             # SQLite schema、迁移、repository
│   └── shared                  # 前后端共享类型和来源展示规则
├── tests                       # 服务端、前端、采集器、存储和路由测试
├── agent-skills                # agent 使用的热点监控技能
├── docs/superpowers            # 已沉淀的规格和实施计划
├── design-system               # Signal Deck 设计系统说明
├── scripts                     # 构建辅助脚本
├── .env.example                # 环境变量模板
└── package.json
```

## 快速开始

### 环境要求

- Node.js 20 或 22 及以上。
- npm。
- 可访问目标信息源的网络环境。
- 如果要启用模型分析，准备 DeepSeek 或 OpenRouter API Key。
- 如果要启用 X/Twitter 来源，准备 TwitterAPI.io API Key。
- 如果要发送邮件，准备 SMTP 配置。

### 本地启动

```bash
npm install
cp .env.example .env
npm run dev
```

启动后访问：

- 前端工作台：`http://127.0.0.1:5173`
- 后端 API：`http://127.0.0.1:3001`
- 健康检查：`http://127.0.0.1:3001/api/health`

`npm run dev` 会并行启动：

- `npm run dev:server`：使用 `tsx watch src/server/index.ts` 启动后端。
- `npm run dev:client`：使用 Vite 在 `127.0.0.1:5173` 启动前端，并把 `/api` 代理到后端。

### 最小可用配置

项目可以在没有模型和邮件配置时启动。缺少模型供应商时，扫描会使用本地降级规则生成待复核热点；缺少 SMTP 时，邮件通知不可用但 Web 和 CLI 仍可用；缺少 X API Key 时，只有 X/Twitter 来源会记录配置错误，不影响其他来源。

建议本地验证时至少配置一个模型供应商：

```env
DEEPSEEK_API_KEY=你的 DeepSeek Key
```

或：

```env
OPENROUTER_API_KEY=你的 OpenRouter Key
```

然后打开前端，新增关键词，例如 `Claude Code`、`OpenAI Codex`、`Cursor`，点击“快速扫描”或“立即扫描”。

## 环境变量

`.env.example` 包含完整模板：

```env
PORT=3001
DATABASE_PATH=./data/sy-hot-monitor.db
SCAN_INTERVAL_MINUTES=120
TWITTERAPI_IO_API_KEY=
X_BEARER_TOKEN=
ANALYZER_PROVIDER_CHAIN=deepseek,openrouter,local
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODELS=deepseek-v4-flash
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

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3001` | 后端监听端口，必须是 1 到 65535 的整数。 |
| `DATABASE_PATH` | `./data/sy-hot-monitor.db` | SQLite 数据库路径，目录会自动创建。测试中可使用 `:memory:`。 |
| `SCAN_INTERVAL_MINUTES` | `120` | 后端定时扫描间隔，必须大于 0。每个来源还有自己的扫描间隔。 |
| `TWITTERAPI_IO_API_KEY` | 空 | X/Twitter 采集使用的 TwitterAPI.io Key。 |
| `X_BEARER_TOKEN` | 空 | 兼容旧配置；当 `TWITTERAPI_IO_API_KEY` 为空时作为 X API Key 使用。 |
| `ANALYZER_PROVIDER_CHAIN` | `deepseek,openrouter,local` | 分析供应商顺序，可包含 `deepseek`、`openrouter`、`local`。当前 `local` 是降级兜底标记，不需要 key。 |
| `DEEPSEEK_API_KEY` | 空 | DeepSeek 兼容 OpenAI Chat Completions 的 API Key。 |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | DeepSeek API base URL。 |
| `DEEPSEEK_MODELS` | `deepseek-v4-flash` | 逗号分隔模型列表，最多按顺序尝试前 3 个。 |
| `OPENROUTER_API_KEY` | 空 | OpenRouter API Key。 |
| `OPENROUTER_MODELS` | `openai/gpt-5-mini` | 逗号分隔模型列表，最多按顺序尝试前 3 个；邮件翻译还会追加免费 fallback 模型。 |
| `OPENROUTER_SITE_URL` | 空 | OpenRouter `HTTP-Referer` 头。 |
| `OPENROUTER_SITE_NAME` | 空 | OpenRouter `X-OpenRouter-Title` 头。 |
| `SMTP_HOST` | 空 | SMTP 主机。 |
| `SMTP_PORT` | `587` | SMTP 端口，必须是 1 到 65535 的整数。 |
| `SMTP_SECURE` | `false` | 是否使用 SMTPS，只允许 `true` 或 `false`。 |
| `SMTP_USER` | 空 | SMTP 用户名。 |
| `SMTP_PASS` | 空 | SMTP 密码或应用专用密码。 |
| `MAIL_FROM` | 空 | 发件人。 |
| `MAIL_TO` | 空 | 收件人。 |

注意：不要把真实 `.env`、API Key、SMTP 密码或 cookies 提交到 Git。

## 常用命令

```bash
npm run dev
npm run dev:server
npm run dev:client
npm run test:run
npm run typecheck
npm run build
npm start
npx ai-hot-monitor latest
npx ai-hot-monitor scan
npx ai-hot-monitor articles
npx ai-hot-monitor topics
```

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 并行启动后端和前端开发服务。 |
| `npm run dev:server` | 只启动后端 API，代码变更自动重启。 |
| `npm run dev:client` | 只启动 Vite 前端，代理 `/api` 到 `127.0.0.1:3001`。 |
| `npm run test:run` | 运行全部 Vitest 测试。 |
| `npm run typecheck` | 分别检查前端、后端和测试 TypeScript 类型。 |
| `npm run build` | 编译后端、复制 SQLite schema、构建前端到 `dist/client`。 |
| `npm start` | 运行 `dist/server/index.js`，只启动后端 API。 |
| `npx ai-hot-monitor latest` | 查询最新热点事件，等价于不传 CLI 命令。 |
| `npx ai-hot-monitor scan` | 触发一次扫描。 |
| `npx ai-hot-monitor articles` | 查询已采集文章。 |
| `npx ai-hot-monitor topics` | 查询主题列表。 |

生产部署时请注意，当前 Express 服务没有静态托管 `dist/client`。`npm start` 只启动 API；前端静态文件需要用 Nginx、Caddy、静态站点服务或其它方式托管，并把 `/api` 转发到后端。

CLI 默认访问 `http://127.0.0.1:3001`。如需改地址：

```bash
AI_HOT_MONITOR_API_URL=http://127.0.0.1:4000 npx ai-hot-monitor latest
```

## Web 工作台

前端是一个 “Signal Deck” 风格的本地工作台，包含四个主要视图。

### 热点信号

热点信号页展示模型分析后的事件级结果：

- 事件标题、摘要、热度、可信度、仿冒风险和通知等级。
- 来源文章数、平台数、官方/可信来源数。
- 关键词和来源平台徽标。
- 来源文章行，默认显示平台、来源名、文章标题、摘要、发布时间、采集时间、传播分、互动摘要、站点/作者、关键词、补采状态。
- 单篇来源文章可展开详情，详情会按需调用 `GET /api/articles/:id` 获取全文、AI 判定理由、完整补采元数据和互动指标。
- 支持搜索、可信度筛选、平台筛选、关键词筛选、包含已关闭关键词历史、排序、已读、收藏和忽略。

### 搜索文章

文章页展示扫描阶段保存的 `raw_items`：

- 支持按标题/正文搜索，也可切换为仅标题搜索。
- 支持按平台组、关键词、新鲜度、动作状态、是否包含已关闭关键词历史筛选。
- 支持按采集时间、发布时间、传播分、相关性、权威等级、新鲜度和平台排序。
- 文章可以展开全文详情，打开原文，复制摘要，标记已读、收藏或忽略。

### 设置

设置页负责关键词和来源控制：

- 新增关键词，默认使用 `semantic` 匹配模式。
- 单个或批量启停关键词。
- 按来源健康状态和排序方式查看来源。
- 按平台组查看来源策略、方法、启用数量、错误数量和最近成功时间。
- 单个、分组或批量启停来源。

### 扫描记录

扫描记录页展示 `scan_runs`：

- 每轮扫描的状态、阶段、候选数、事件数、通知数。
- 来源、关键词和采集任务进度。
- 当前扫描来源和关键词。
- 错误信息摘要。
- 按状态和指标排序筛选。

右侧状态栏会显示活跃热点数量、最近同步时间、当前扫描进度、来源健康和基本通知策略。

## 采集来源

所有来源存储在 `sources` 表中，每条来源包含：

- `type`：`official`、`community`、`search`。
- `platform`：collector 分发键。
- `authorityLevel`：`official`、`trusted`、`community`。
- `scanIntervalMinutes`：单来源扫描间隔，迁移会把过低间隔提升到 60 分钟。
- `configJson`：平台特定配置。
- `cursorJson`：来源水位线，例如 RSS/HN 已见 ID、X 请求预算、最近查询时间。
- `lastScannedAt`、`lastSuccessAt`、`errorCount`、`lastErrorMessage`：来源健康状态。

### 默认启用来源

| 名称 | 平台 | 角色 |
| --- | --- | --- |
| OpenAI Blog RSS | `rss` | 官方 RSS |
| Google DeepMind Blog RSS | `rss` | 官方 RSS |
| Hugging Face Blog RSS | `rss` | 官方 RSS |
| Microsoft AI Blog RSS | `rss` | 官方 RSS |
| GitHub AI & ML Blog RSS | `rss` | 官方 RSS |
| Hacker News AI | `hacker_news` | 技术社区讨论 |
| X/Twitter Early Signals | `x` | 可信账号早期信号 |
| X/Twitter Official Accounts | `x` | 官方账号监听，source-only |
| X/Twitter Global Attention | `x` | 全局热度关键词搜索 |
| X/Twitter Verified Discovery | `x` | 认证用户发现 |
| X/Twitter Domain Evidence | `x` | 官方域名链接证据 |
| Bing News RSS Search | `search_rss` | Bing 新闻搜索 |
| Google News RSS Search | `search_rss` | Google 新闻搜索 |
| Official AI Vendor News Search | `search_rss` | 官方域名新闻补漏 |
| arXiv AI Search | `search_rss` | AI 论文搜索 |

### 默认关闭来源

| 名称 | 平台 | 角色 |
| --- | --- | --- |
| DuckDuckGo Lite Backfill | `duckduckgo_lite` | 无 key 搜索补漏 |
| Sogou Weixin Articles | `sogou_weixin` | 微信公众号文章搜索 |
| Bilibili AI Videos | `bilibili` | Bilibili 视频搜索 |
| Weibo Hot Search | `weibo_hot` | 微博热搜和搜索补漏 |

SearXNG 支持手动添加自建实例，但不再默认创建。旧版本中的 Tavily 和 GitHub 平台数据会在迁移中清理，当前代码没有 Tavily/GitHub collector。

### 来源策略说明

- `rss`：支持 RSS 和 Atom，使用安全 URL 检查，保留 `seen` 游标，按关键词本地过滤。
- `hacker_news`：读取 Firebase API 的 `newstories`、`topstories` 等列表，也可包含 `updates.json`；按标题、正文、外链和讨论链接匹配关键词。
- `search_rss`：通过 `urlTemplate` 和 `queryTemplates` 生成 RSS/Atom 查询，适配 Bing News、Google News、官方域名搜索和 arXiv。
- `x`：通过 TwitterAPI.io `GET /twitter/tweet/advanced_search` 查询，支持 `recent_search`、`watchlist_accounts`、`trusted_accounts`、`discovery_search`，并带 API 请求预算。
- `duckduckgo_lite`：解析 DuckDuckGo Lite HTML 结果，过滤赞助结果。
- `sogou_weixin`：解析搜狗微信文章搜索页，检测验证码和访问频率限制。
- `bilibili`：使用公开 WBI 搜索接口，会尝试获取 `buvid3`、WBI key 并签名；遇到 `v_voucher` 会重置 session 或回退搜索接口。
- `weibo_hot`：支持热搜榜、搜索、热搜种子加搜索三种模式，过滤明显噪声词。
- `searxng`：调用 SearXNG JSON 搜索接口，支持自定义 base URL、engine、category、language 和 time range。

## X/Twitter 采集

X/Twitter 采集依赖已停服的 TwitterAPI.io。请先[停用相关来源](#xtwitter-来源一直失败)。以下配置仅供核对旧部署使用。

```env
TWITTERAPI_IO_API_KEY=你的 twitterapi.io key
```

如果旧配置只填了 `X_BEARER_TOKEN`，系统也会兼容读取。

X 候选会计算两类独立信号：

- 可靠性 `reliability`：由账号层级、官方/可信域名链接、是否原帖、是否转发/回复、发布语言、粉丝量、账号年龄、自动化/敏感标记等组成。
- 传播动量 `momentum`：由点赞、回复、转发、引用、收藏、浏览量、发布时间和粉丝量压缩计算，评论占比会形成争议度。

高互动不会直接提高事实可信度。低可信高传播内容只有在达到 `minStoreReliabilityScore`、`minMomentumAnalysisScore` 和 `minPriorityAnalysisScore` 等阈值后，才会作为观察信号进入分析。X 单来源即时通知会被降级，除非有高可靠官方证据。

示例来源配置：

```json
{
  "mode": "trusted_accounts",
  "windowHours": 24,
  "maxResults": 50,
  "pages": 1,
  "maxApiRequestsPerScan": 12,
  "requireLinks": false,
  "excludeReplies": true,
  "minStoreReliabilityScore": 35,
  "minAnalysisReliabilityScore": 65,
  "minMomentumAnalysisScore": 75,
  "minPriorityAnalysisScore": 50,
  "xQualityGate": {
    "enabled": true,
    "minLikes": 5,
    "minReposts": 2,
    "minViews": 300,
    "minAuthorFollowers": 100,
    "requireOriginalPost": true,
    "officialBypass": true
  },
  "accounts": [
    { "handle": "OpenAI", "tier": "official", "domains": ["openai.com"] },
    { "handle": "OpenAIDevs", "tier": "official", "domains": ["developers.openai.com", "openai.com"] },
    { "handle": "sama", "tier": "staff", "domains": ["openai.com"] },
    { "handle": "TechCrunch", "tier": "media", "domains": ["techcrunch.com"] }
  ]
}
```

## 扫描流程

一次扫描由 `src/server/scanner/scanService.ts` 驱动：

```text
scan_runs.start
  -> 读取关键词和到期来源
  -> 按来源生成采集计划
  -> 并发采集来源和关键词
  -> 同步补采原文正文和元数据
  -> 保存 raw_items 和 raw_item_enrichments
  -> 更新来源成功/失败、游标和健康状态
  -> 过滤实时候选并去重分组
  -> upsert candidate_groups
  -> 选择待分析候选组
  -> DeepSeek/OpenRouter 结构化分析
  -> 模型不可用时本地降级分析
  -> 写入 events 和 event_evidence
  -> 标记候选组 analyzed 或 ignored
  -> 发送即时邮件通知
  -> scan_runs.finish 或 fail
```

重要行为：

- 同一时刻只允许一轮手动/定时扫描运行，重复触发会返回 `scan_in_progress`。
- 每轮最多并发采集 4 个来源，最多并发补采 4 个候选。
- RSS 和 Hacker News 可以 source-only 扫描；搜索类来源通常需要关键词。
- 如果没有关键词，搜索类来源不会产生采集任务。
- 手动 `POST /api/scans` 默认 `forceAllSources: true`，会忽略来源间隔扫描所有启用来源。
- `POST /api/scans` 传 `sourceId` 时只强制扫描该来源。
- 单个来源失败只记录到该来源，不中断整轮扫描。
- 分析供应商请求超时、模型不存在、余额不足等错误会触发本地降级热点。

## 热点判定

系统会先做确定性预评分，再交给模型做事件级判断。

### 预评分

`src/server/analysis/heatScore.ts` 会为候选和候选组计算：

- 新鲜度：发布时间越近越高，1 小时内最高。
- 相关性：关键词命中标题、正文或 AI 领域词。
- 可信度：官方/可信来源、X reliability、搜索源和社区源权重不同。
- 传播势能：点赞、评论、转发、浏览、HN 分数、Bilibili 播放等加权后按时间归一。
- 覆盖度：跨平台、多来源和官方证据会提高分数。
- 新颖度：教程、盘点、汇总类内容降权。
- 风险分：传闻、泄露、破解、镜像、免费、内测资格等词提高风险。
- 证据等级：A/B/C/D，官方链接和可信来源更高。

### 模型分析

模型输入包含候选组标题、关键词、来源类型、平台、权威等级、发布时间、互动指标、X 可靠性和传播动量、确定性信号分。模型必须返回 JSON：

```json
{
  "isRelevant": true,
  "eventType": "model_release",
  "confidence": "high",
  "heatScore": 82,
  "spoofRisk": "low",
  "shouldNotify": true,
  "summary": "中文摘要",
  "evidence": ["证据理由"]
}
```

后端会把 `heatScore` 归一到 0 到 100，并根据 `notificationPolicy` 得到：

- `immediate`：相关、高可信、热度不低于 70、低仿冒风险。
- `digest`：中高可信、热度不低于 50。
- `none`：不相关、模型不建议通知、高仿冒风险或分数不足。

如果证据等级是 C/D，或只有非官方 X 单来源，`immediate` 会降级为 `digest`。

## 数据库

默认数据库路径为 `./data/sy-hot-monitor.db`。启动时会：

1. 创建数据库目录。
2. 执行 `src/server/storage/schema.sql`。
3. 运行兼容旧版本的迁移函数。
4. 初始化或升级默认来源。
5. 把服务重启前未完成的扫描标记为失败。

核心表：

| 表 | 说明 |
| --- | --- |
| `topics` | 主题。当前前端主要使用全局关键词，主题接口已保留。 |
| `keywords` | 关键词和启用状态。 |
| `sources` | 来源配置、游标和健康状态。 |
| `raw_items` | 原始候选文章/帖子。 |
| `raw_item_enrichments` | 原文补采结果和元数据。 |
| `candidate_groups` | 去重后的待分析候选组。 |
| `events` | 热点事件。 |
| `event_evidence` | 事件证据链，关联原始候选。 |
| `scan_runs` | 扫描批次和进度。 |
| `notifications` | 邮件通知发送记录。 |
| `content_translations` | 邮件正文中文翻译缓存。 |
| `item_user_actions` | 单用户已读、收藏、忽略状态。 |

SQLite 使用 WAL 模式，并开启外键约束。

## REST API

所有 API 挂在 `/api` 下。

### 健康和配置

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 返回服务健康状态。 |
| `GET` | `/api/config/status` | 返回 X、DeepSeek、OpenRouter、SMTP 是否已配置。 |
| `POST` | `/api/test-email` | 发送测试邮件；SMTP 未配置时返回 503。 |

### 关键词和主题

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/topics` | 查询主题。 |
| `POST` | `/api/topics` | 创建主题。 |
| `GET` | `/api/keywords` | 查询全部关键词，可用 `topicId` 过滤。 |
| `POST` | `/api/keywords` | 创建关键词。 |
| `PATCH` | `/api/keywords/:id` | 更新关键词启用状态。 |

创建关键词示例：

```bash
curl -X POST http://127.0.0.1:3001/api/keywords \
  -H 'Content-Type: application/json' \
  -d '{"value":"Claude Code","matchMode":"semantic","enabled":true}'
```

### 来源

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/sources` | 查询来源。 |
| `POST` | `/api/sources` | 创建来源。 |
| `PATCH` | `/api/sources/:id` | 更新来源名称、类型、平台、URL、权威等级、扫描间隔、配置或启用状态。 |

`GET /api/sources` 支持：

- `q`
- `platform`
- `type`
- `authorityLevel`
- `enabled=true|false`
- `health=error|healthy|never_success`
- `sort=created|name|platform|scanInterval|lastSuccess|errorCount|enabled`
- `direction=asc|desc`

RSS 来源会校验 URL 安全性，只允许公开可解析的 HTTP/HTTPS 域名，不允许 localhost、私网 IP 或不安全协议。

### 扫描

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/scans` | 查询扫描记录。 |
| `POST` | `/api/scans` | 触发扫描。 |

触发全量手动扫描：

```bash
curl -X POST http://127.0.0.1:3001/api/scans \
  -H 'Content-Type: application/json' \
  -d '{"forceAllSources":true}'
```

只扫描单个来源：

```bash
curl -X POST http://127.0.0.1:3001/api/scans \
  -H 'Content-Type: application/json' \
  -d '{"sourceId":"src_xxx"}'
```

扫描记录查询支持 `status`、时间范围、最小候选数、最小事件数、最小通知数、排序和方向。

### 热点事件

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/events` | 查询热点事件列表。 |
| `GET` | `/api/events/:id` | 查询单个热点事件。 |
| `GET` | `/events/:id` | 返回简易 HTML 事件详情页，不在 `/api` 下。 |

`GET /api/events` 支持：

- `q`
- `confidence=high,medium,low`
- `spoofRisk=high,medium,low`
- `notificationLevel=immediate,digest,none`
- `status=active,pending_analysis,dismissed`
- `eventType`
- `minHeat`、`maxHeat`
- `platform`
- `sourceGroup`
- `keywordValue`
- `sourceType`
- `authorityLevel`
- `freshnessStatus`
- `seenAfter`、`seenBefore`
- `action=read|saved|ignored`
- `keywordVisibility=enabled|all`
- `sort=newest|updated|heat|confidence|risk|notification|evidence`
- `direction=asc|desc`
- `limit`、`offset`

响应包含 `items`、`total`、`allTotal`、`hiddenByKeywordTotal`、`keywordVisibility`、`limit`、`offset`、`facets`。

### 文章

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/articles` | 查询原始候选文章/帖子。 |
| `GET` | `/api/articles/:id` | 查询单篇文章详情，包含完整 `fullText`。 |

`GET /api/articles` 支持：

- `q`
- `scope=all|title`
- `platform`
- `sourceGroup`
- `keywordValue`
- `sourceType`
- `authorityLevel`
- `freshnessStatus`
- `sourceId`
- `minScore`、`maxScore`
- `collectedAfter`、`collectedBefore`
- `publishedAfter`、`publishedBefore`
- `hasPublishedAt=true|false`
- `hasFullText=true|false`
- `action=read|saved|ignored`
- `keywordVisibility=enabled|all`
- `sort=collected|published|score|authority|freshness|platform|relevance`
- `direction=asc|desc`
- `limit`、`offset`

列表接口只返回正文预览，不返回完整全文；详情接口才返回 `enrichment.fullText`。

### 单用户动作

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `PATCH` | `/api/item-actions/:targetType/:targetId/:action` | 设置或取消已读、收藏、忽略。 |

`targetType` 支持 `raw_item` 和 `event`，`action` 支持 `read`、`saved`、`ignored`。

```bash
curl -X PATCH http://127.0.0.1:3001/api/item-actions/event/evt_xxx/saved \
  -H 'Content-Type: application/json' \
  -d '{"enabled":true}'
```

## 邮件通知

邮件通知只处理 `notificationLevel === "immediate"` 且尚未成功发送过的事件。发送成功会写入 `notifications`，后续不会重复发送同一事件的即时邮件。

邮件内容包含：

- 主题：`AI Hot Monitor：标题｜热度 N｜可信高/中/低`
- 30 秒速读。
- 热度、可信度、仿冒风险、证据等级和细分信号分。
- 来源覆盖和证据链表格。
- 最多 3 篇来源文章或帖子的正文、中文译文、元数据和打开链接。
- 长正文附件。

翻译策略：

- 优先使用 OpenRouter 供应商；如果没有 OpenRouter，则使用 DeepSeek 供应商。
- 如果没有模型供应商，使用 passthrough，不翻译。
- 翻译结果按 `rawItemId + contentFingerprint + targetLanguage` 缓存到 `content_translations`。
- DeepSeek 直连默认不追加 OpenRouter 免费 fallback 模型；OpenRouter 会追加若干免费 fallback 模型。

## 安全边界

项目默认面向本地单用户使用，没有登录鉴权。请不要直接暴露到公网。

已实现的安全保护：

- RSS URL 安全检查：只允许 HTTP/HTTPS，阻止 localhost、私网、保留地址、链路本地、多播等目标，并限制重定向。
- 原文补采安全检查：阻止非 HTTP/HTTPS、localhost、私网地址和可疑重定向，限制超时、下载体积、重定向次数和内容类型。
- Express JSON body 限制为 1MB。
- CORS 默认只允许本地前端和本地 API origin。
- HTML 邮件和事件详情页会转义用户可控文本。
- X/Twitter 错误信息会隐藏 API Key。
- 前端只允许打开 HTTP/HTTPS 来源链接。

未实现的能力：

- 用户登录、权限控制、审计日志。
- CSRF 防护。
- 多租户隔离。
- 静态前端生产托管。
- 平台级反爬绕过、登录态爬取或付费墙访问。

如果要部署到远程服务器，建议至少加反向代理鉴权、HTTPS、IP 允许列表和访问日志。

## 开源与安全

本仓库按 GitHub 源码开源优先设计，当前 `package.json` 保留 `"private": true`，用于避免误发布 npm 包。如果未来需要发布 npm 包，必须先复核 `npm pack --dry-run --json` 输出，并确认包内容只包含运行所需文件。

开源前和提交前请遵守以下规则：

- 不提交 `.env`、API Key、SMTP 密码、cookie、私有 token、真实数据库、浏览器状态或本地工具状态。
- 不提交 `data/`、`.gstack/`、`.superpowers/`、`node_modules/`、`dist/`、`.DS_Store`。
- 不在文档、测试快照或日志里写入本机绝对路径、真实收件人、真实账号或真实密钥。
- 示例配置只放在 `.env.example`，密钥字段保持为空。
- 发现安全问题时按 `SECURITY.md` 通过私密渠道报告，不要在公开 Issue 中披露可利用细节。

仓库包含以下开源治理与自动化安全配置：

- `LICENSE`：MIT 许可证。
- `SECURITY.md`：漏洞报告、响应时限和负责任披露说明。
- `CONTRIBUTING.md`：贡献流程、敏感信息规则和提交前检查。
- `CHANGELOG.md`：版本变化记录。
- `.github/dependabot.yml`：npm 和 GitHub Actions 依赖更新。
- `.github/workflows/ci.yml`：类型检查、测试、构建、生产依赖审计和开源内容检查。
- `.github/workflows/codeql.yml`：JavaScript/TypeScript CodeQL 扫描。
- `.github/workflows/gitleaks.yml`：Git 历史和提交内容密钥扫描。
- `.github/workflows/scorecard.yml`：OpenSSF Scorecard 开源安全评分。

当前远端仓库已启用 secret scanning、push protection、Dependabot alerts、Dependabot security updates、private vulnerability reporting 和 `main` 分支保护；CodeQL、Gitleaks 和 Scorecard 会通过 GitHub Actions 提供持续扫描。若 fork 或迁移仓库，请在新仓库中重新确认这些设置。

## Agent Skill

仓库包含两个 skill：

### `agent-skills/ai-hot-monitor`

这是本地服务型 skill，要求后端已经启动。它会通过 CLI 查询：

```bash
npx ai-hot-monitor latest
npx ai-hot-monitor scan
npx ai-hot-monitor articles
```

适用于 agent 需要读取当前本地数据库中的热点、触发扫描或查看缓存文章的场景。

### `agent-skills/ai-hot-monitor-native`

这是无需本地后端、SQLite、SMTP、OpenRouter 或 API Key 的 agent-native 热点扫描技能。它使用内置脚本执行采集、标准化、去重、排序和简报渲染，语义分析由当前 agent 完成。

典型命令：

```bash
node agent-skills/ai-hot-monitor-native/scripts/scan.mjs \
  --topic "AI 编程工具" \
  --keywords "Claude Code,Cursor,OpenAI Codex" \
  --window-hours 24 \
  --sources rss,search_rss,hacker_news,duckduckgo_lite \
  --limit 80 > /tmp/ai-hot-candidates.json
```

它默认不读取 `.env`，也不会要求 API Key。

## 测试与验证

当前仓库包含服务端、前端、采集器、存储、路由、通知、分析和安全相关测试。提交前建议运行：

```bash
npm run test:run
npm run typecheck
npm run build
npm run audit:prod
npm run open-source:check
git diff --check
git status --short
```

测试覆盖重点：

- 环境变量解析和配置状态。
- API 健康检查、来源、事件、文章、扫描、邮件、动作路由。
- SQLite repository、迁移、默认来源。
- RSS、Search RSS、Hacker News、X、DuckDuckGo Lite、搜狗微信、Bilibili、微博热搜、SearXNG 采集器。
- URL 安全检查和原文补采。
- 去重、热度评分、通知策略、模型分析错误处理。
- 邮件模板、正文抓取、翻译缓存。
- 前端 API 响应校验、热点页、设置页、扫描记录页和信号格式化。

## 手动验证路径

1. 运行 `npm install`。
2. 复制 `.env.example` 为 `.env`。
3. 至少配置一个模型供应商，或确认可以接受本地降级热点。
4. 如需 X/Twitter，配置 `TWITTERAPI_IO_API_KEY`。
5. 如需邮件，补全 SMTP 和收发件人。
6. 运行 `npm run dev`。
7. 打开 `http://127.0.0.1:5173`。
8. 在设置页新增并启用关键词，例如 `Claude Code`、`OpenAI Codex`、`Cursor`。
9. 查看来源页，确认需要的来源已启用，不需要的补漏来源保持关闭。
10. 点击“快速扫描”。
11. 在全局扫描进度、扫描记录页观察来源、关键词和采集任务进度。
12. 在热点信号页检查事件卡片、来源文章、详情展开和打开原文。
13. 在搜索文章页按关键词、平台和新鲜度筛选缓存文章。
14. 使用已读、收藏、忽略动作，确认列表状态符合预期。
15. 运行 `npx ai-hot-monitor latest` 和 `npx ai-hot-monitor articles`，确认 CLI 可读取本地服务。
16. SMTP 配置完整时，在后端调用 `POST /api/test-email` 或等待即时通知邮件。

## 常见问题

### 启动时提示模型供应商未配置

这是允许的。扫描会使用本地降级规则生成待复核热点。要启用模型结构化分析，配置 `DEEPSEEK_API_KEY` 或 `OPENROUTER_API_KEY`。

### X/Twitter 来源一直失败

[TwitterAPI.io 已于 2026-12-19 永久停服](https://twitterapi.io/)。当高级搜索返回 HTTP 410 和 `service_discontinued` 时，本次扫描会停止该来源的后续查询，保留先前成功的查询结果。换旧服务的 key 无法恢复采集，可在工作台停用受影响的 X 来源，其他平台仍能扫描。

对于其他错误，可确认 `TWITTERAPI_IO_API_KEY` 是否配置正确。没有 key 时只有 X 来源会失败，其他来源仍会扫描。X 来源还受每来源 `maxApiRequestsPerScan`、查询模板、质量门槛和 TwitterAPI.io 状态影响。

### 搜狗微信或 Bilibili 报验证码、频率限制或 voucher

这些无 key 来源是 best-effort 补漏来源，平台风控会导致失败。可以暂时关闭来源、降低扫描频率，或稍后重试。单个来源失败不会中断整轮扫描。

### 扫描没有产生热点

优先检查：

- 关键词是否启用。
- 来源是否启用。
- 来源是否最近成功。
- 扫描记录中的候选数和错误信息。
- 文章页是否已有原始候选。
- 候选是否因发布时间过旧、时间未知、X 可靠性不足或关键词过滤被排除。
- 模型供应商是否可用。

### 手动扫描为什么会扫描很多来源

前端“快速扫描”和 CLI `scan` 默认会发送 `forceAllSources: true`，用于立即验证所有启用来源。如果只想按到期来源扫描，可以直接调用 `POST /api/scans` 并传 `{"forceAllSources": false}`。

### `npm start` 后前端打不开

`npm start` 只启动编译后的后端 API。前端构建产物在 `dist/client`，需要单独静态托管。开发环境请使用 `npm run dev`。

### 数据库想重置

停止服务后删除 `DATABASE_PATH` 指向的 SQLite 文件及 WAL/SHM 文件，再重新启动。默认来源会重新创建。删除数据库会丢失关键词、来源修改、文章、热点、通知记录和动作状态。

## 开发约定

- 文档和提交说明默认使用简体中文。
- 修改代码后优先补充对应测试。
- 对采集器和补采逻辑要保持单来源失败隔离。
- 不要把 API Key、SMTP 密码、cookie、私有 token 写入代码、文档、测试快照或日志。
- 后端接口、接口字段、权限规则或错误响应变更后，需要同步更新接口文档或 README 中对应接口说明。
- 每完成一个独立功能，需要同步更新 `docs/status/` 中的状态文档。
- 新增来源平台时，需要同步更新共享类型、来源展示、路由校验、前端 API 校验、collector registry、默认来源或创建文档，以及对应测试。
- 新增数据库字段时，需要更新 `schema.sql`、迁移函数、repository 映射、共享类型、API 校验和测试。
