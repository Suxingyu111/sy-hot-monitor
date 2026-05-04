# AI 热点监控

AI 热点监控是一个面向单用户的 AI 热点监控工具，用于围绕自定义搜索关键字持续收集、筛选和查看热点信息。项目支持关键字开关配置、RSS/GitHub/Hacker News/Tavily 多源采集、OpenRouter 结构化判定、SQLite 本地存储、邮件通知、React 热点信息流，以及 Agent Skill 查询、扫描、报告入口。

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

其中 `TAVILY_API_KEY` 用于 Tavily 广域搜索与 24 小时补漏；缺少该配置时服务仍会启动，RSS、GitHub 和 Hacker News 来源仍可运行，Tavily 来源会在扫描时记录配置错误。`GITHUB_TOKEN` 用于提升 GitHub API 额度；不配置时 GitHub 来源会使用未认证公共请求。`OPENROUTER_API_KEY` 和 `OPENROUTER_MODELS` 用于 OpenRouter 结构化热点判定。`X_BEARER_TOKEN` 预留给第二期 X/Twitter 接入，第一期不会调用 X API。SMTP 配置用于邮件通知；如果 `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`MAIL_FROM`、`MAIL_TO` 不完整，邮件通知将不可用，但不影响本地 Web 页面和 CLI 的基础使用。

## 多源采集

系统第一期支持 RSS、GitHub、Hacker News 和 Tavily 四类来源。RSS/GitHub/HN 用于官方和社区的较高频扫描，Tavily 用于广域搜索和 24 小时补漏。X/Twitter 已保留 platform/config 扩展点，但当前版本不会调用 X API。

首次启动且 `sources` 表为空时，系统会创建一组可编辑默认来源：OpenAI、Hugging Face、Google DeepMind RSS，Hacker News AI，GitHub AI Watchlist，以及两条 Tavily 搜索来源。Anthropic 官方新闻来源也会保留为可编辑配置，但由于当前未发现稳定 RSS，默认关闭，避免一启动就产生来源健康错误。

每个来源都有自己的平台、扫描频率、配置、游标、最近扫描时间、最近成功时间、错误次数和错误消息。扫描任务会按 `sources` 表中的 enabled/due 状态调度；禁用或删除来源后，系统不会再隐式回退到旧的 Tavily-only 采集。前端设置页和状态栏会展示来源平台、扫描频率、最近成功时间与错误状态，文章卡片会显示来源平台标签。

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
