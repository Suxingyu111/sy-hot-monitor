# AI 热点监控

AI 热点监控是一个面向单用户的 AI 热点监控工具，用于围绕自定义搜索关键字持续收集、筛选和查看热点信息。项目支持关键字开关配置、RSS/GitHub/Hacker News/Tavily/X、搜索 RSS、SearXNG、DuckDuckGo Lite、搜狗微信、Bilibili、微博热搜多源采集、OpenRouter 结构化判定、SQLite 本地存储、邮件通知、React 热点信息流，以及 Agent Skill 查询、扫描、报告入口。

## 本地启动

```bash
npm install
cp .env.example .env
npm run dev
```

启动后默认访问地址：

- 前端：`http://127.0.0.1:5173`
- 后端：`http://127.0.0.1:3001`

## 必要配置

复制 `.env.example` 后，在 `.env` 中填写以下配置。不要把真实密钥提交到 Git。

```env
TAVILY_API_KEY=
GITHUB_TOKEN=
TWITTERAPI_IO_API_KEY=
OPENROUTER_API_KEY=
OPENROUTER_MODELS=
X_BEARER_TOKEN=
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
MAIL_FROM=
MAIL_TO=
```

其中 `TAVILY_API_KEY` 用于 Tavily 广域搜索与 24 小时补漏；缺少该配置时服务仍会启动，RSS、GitHub、Hacker News、搜索 RSS、DuckDuckGo Lite、搜狗微信、Bilibili、微博热搜和已配置 key 的 X/Twitter 来源仍可运行，Tavily 来源会在扫描时记录配置错误。`GITHUB_TOKEN` 用于提升 GitHub API 额度；不配置时 GitHub 来源会使用未认证公共请求。`TWITTERAPI_IO_API_KEY` 用于通过 twitterapi.io 查询 X/Twitter；如果你已把 twitterapi.io key 填在旧的 `X_BEARER_TOKEN`，系统也会兼容读取。缺少这两个配置时 X/Twitter 来源会记录配置错误但不影响其他来源。`OPENROUTER_API_KEY` 和 `OPENROUTER_MODELS` 用于 OpenRouter 结构化热点判定。SMTP 配置用于邮件通知；如果 `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`MAIL_FROM`、`MAIL_TO` 不完整，邮件通知将不可用，但不影响本地 Web 页面和 CLI 的基础使用。

## 多源采集

系统支持 RSS、GitHub、Hacker News、Tavily、X/Twitter、搜索 RSS、SearXNG、DuckDuckGo Lite、搜狗微信、Bilibili 和微博热搜。RSS/GitHub/HN 用于官方和社区的较高频扫描，Tavily 用于广域搜索和 24 小时补漏，X/Twitter 用于捕捉社区早期信号；新增的无 key 来源用于搜索引擎、论文和国内内容补漏。X/Twitter 当前通过 twitterapi.io 的 `GET /twitter/tweet/advanced_search` 查询，使用 `X-API-Key` 鉴权，默认走可信账号白名单而不是开放关键词搜索，并会为每条 X 候选计算可靠性分数。

首次启动且 `sources` 表为空时，系统会创建一组可编辑默认来源：OpenAI、Hugging Face、Google DeepMind RSS，Hacker News AI，GitHub AI Watchlist，两条 Tavily 搜索来源，默认关闭的 X/Twitter Early Signals，以及 Bing News、Google News、arXiv、SearXNG、DuckDuckGo Lite、搜狗微信、Bilibili、微博热搜。Anthropic 官方新闻来源也会保留为可编辑配置，但由于当前未发现稳定 RSS，默认关闭，避免一启动就产生来源健康错误。启用 X/Twitter 来源前需要先填写 `TWITTERAPI_IO_API_KEY`，或继续使用兼容的 `X_BEARER_TOKEN`。

无 key 来源默认策略：

- `search_rss`：默认开启 Bing News、Google News 和 arXiv。它通过 `urlTemplate` 和 `queryTemplates` 生成 RSS/Atom 查询，解析结果后进入同一条候选流水线。
- `searxng`：默认关闭。需要先自建或指定可访问的 SearXNG 实例，再把来源配置里的 `baseUrl` 改成实际地址。
- `duckduckgo_lite`、`sogou_weixin`、`bilibili`、`weibo_hot`：默认关闭，作为低权重补漏来源。它们不需要 API key，但平台可能限频或风控；系统会把验证码、voucher 或接口异常记录到来源健康状态，不影响其他来源扫描。
- `bilibili`：使用公开 WBI 搜索接口，运行时会自动获取 `buvid3` cookie 和 WBI key 并生成签名。若平台返回 `v_voucher`，表示当前请求被风控，需要稍后重试或手动降低频率。

每个来源都有自己的平台、扫描频率、配置、游标、最近扫描时间、最近成功时间、错误次数和错误消息。扫描任务会按 `sources` 表中的 enabled/due 状态调度；禁用或删除来源后，系统不会再隐式回退到旧的 Tavily-only 采集。前端设置页和状态栏会展示来源平台、扫描频率、最近成功时间与错误状态，文章卡片会显示来源平台标签。X/Twitter 候选会按可靠性阈值降噪：低于 `minStoreReliabilityScore` 的内容不入库，低于 `minAnalysisReliabilityScore` 的内容只进入文章缓存；如果内容可信度中等但互动动量极高，且达到 `minMomentumAnalysisScore` 与 `minPriorityAnalysisScore`，则会作为高传播观察信号送 OpenRouter 分析。

X/Twitter 推荐使用可信账号模式。该模式不是全网关键词搜索，而是先用 `from:` 把查询限定在配置的账号池内，再叠加关键字/别名、链接、非转发、非回复、语言和时间窗口过滤。账号池支持 `official`、`staff`、`media`、`research`、`trusted` 等权重层级：官方账号和官方域名链接拥有最高可靠性，员工、研究机构、媒体和高可信个人发布的内容会被纳入权衡；分数达到分析阈值才会送 OpenRouter，X 单来源内容默认不会直接升级为即时通知，除非是高可靠官方证据。

X/Twitter 互动量会单独计算传播动量，而不会直接抬高可信度。点赞、评论、转发、引用、收藏与浏览量会按权重压缩为 `momentumScore`，评论占比会形成 `controversyScore`，再与可靠性组合为 `priorityScore`。这意味着高互动未知账号不会因为“火”就变可信，但可以作为“高传播低/中可信”的观察信号进入分析。

```json
{
  "mode": "trusted_accounts",
  "windowHours": 2,
  "maxResults": 10,
  "requireLinks": true,
  "excludeReplies": true,
  "minStoreReliabilityScore": 45,
  "minAnalysisReliabilityScore": 65,
  "minMomentumAnalysisScore": 85,
  "minPriorityAnalysisScore": 55,
  "keywordAliases": {
    "OpenAI": ["ChatGPT", "GPT", "Codex"],
    "Anthropic": ["Claude"]
  },
  "accounts": [
    {
      "handle": "OpenAI",
      "tier": "official",
      "domains": ["openai.com"]
    },
    {
      "handle": "AnthropicAI",
      "tier": "official",
      "domains": ["anthropic.com"]
    },
    {
      "handle": "sama",
      "tier": "staff",
      "domains": ["openai.com"]
    },
    {
      "handle": "TechCrunch",
      "tier": "media",
      "domains": ["techcrunch.com"]
    },
    {
      "handle": "MIT_CSAIL",
      "tier": "research",
      "domains": ["csail.mit.edu", "mit.edu"]
    },
    {
      "handle": "karpathy",
      "tier": "trusted",
      "domains": ["karpathy.ai", "github.io"]
    }
  ]
}
```

开放关键词探索模式仍可配置，但建议默认关闭或只作为低权重补漏来源：

```json
{
  "mode": "discovery_search",
  "windowHours": 2,
  "maxResults": 10,
  "language": "en",
  "requireVerified": true,
  "requireLinks": true,
  "excludeReplies": true,
  "queryTemplates": ["{keyword}"]
}
```

## 常用命令

```bash
npm run dev
npm run test:run
npm run typecheck
npm run build
npx ai-hot-monitor latest
npx ai-hot-monitor scan
npx ai-hot-monitor articles
```

`npm run dev` 会同时启动后端服务和 React 前端。`npx ai-hot-monitor latest|scan|articles` 用于通过 Agent Skill/CLI 入口查询最新热点、触发扫描或查看已搜索到的文章。

## MVP 验证步骤

1. 运行 `npm install` 安装依赖。
2. 运行 `cp .env.example .env` 创建本地配置文件。
3. 在 `.env` 中填写 `OPENROUTER_API_KEY`、`OPENROUTER_MODELS`。建议同时填写 `TAVILY_API_KEY`；如需提升 GitHub API 额度则填写 `GITHUB_TOKEN`；如需验证邮件通知则补全 SMTP 和收发件人配置。
4. 运行 `npm run dev` 启动本地服务。
5. 打开 `http://127.0.0.1:5173`。
6. 添加搜索关键字 `Cursor`、`Claude Code`、`OpenAI Codex`。
7. 确认需要搜索的关键字开关已开启，不需要搜索的关键字开关已关闭。
8. 点击“立即扫描”。
9. 查看热点信息流，确认扫描结果进入 Web 页面；SMTP 配置完整时检查收件邮箱。
10. 运行 `npx ai-hot-monitor articles`，确认 CLI 可以输出已搜索到的文章。

## 验证命令

提交前建议执行：

```bash
npm run test:run
npm run typecheck
npm run build
git diff --check
git status --short
```
