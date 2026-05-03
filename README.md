# AI 热点监控

AI 热点监控是一个面向单用户的 AI 热点监控工具，用于围绕自定义搜索关键字持续收集、筛选和查看热点信息。项目支持关键字开关配置、Tavily 搜索采集、OpenRouter 结构化判定、SQLite 本地存储、邮件通知、React 热点信息流，以及 Agent Skill 查询、扫描、报告入口。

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
OPENROUTER_API_KEY=
OPENROUTER_MODELS=
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
MAIL_FROM=
MAIL_TO=
```

其中 `TAVILY_API_KEY` 用于 Tavily 搜索采集，`OPENROUTER_API_KEY` 和 `OPENROUTER_MODELS` 用于 OpenRouter 结构化热点判定。默认调度间隔为 120 分钟，每次扫描会围绕已开启的搜索关键字查询最近 2 小时内的热点新闻。SMTP 配置用于邮件通知；如果 `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`MAIL_FROM`、`MAIL_TO` 不完整，邮件通知将不可用，但不影响本地 Web 页面和 CLI 的基础使用。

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
3. 在 `.env` 中填写 `TAVILY_API_KEY`、`OPENROUTER_API_KEY`、`OPENROUTER_MODELS`，如需验证邮件通知则补全 SMTP 和收发件人配置。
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
