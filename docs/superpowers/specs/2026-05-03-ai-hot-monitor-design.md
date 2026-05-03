# AI 热点监控工具 MVP 设计规格

日期：2026-05-03  
状态：已通过审阅，进入实施计划阶段  
项目路径：`/Users/suxingyu/ai-code/sy-hot-monitor`

## 1. 背景与目标

用户希望设计一个轻量工具，用自动化方式第一时间发现 AI 领域热点，尤其是 AI 大模型、AI 编程工具、Agent、开源项目和社区爆料等变化，避免依赖人工手动搜索。工具需要能监控用户手动输入的关键词，也能围绕指定范围定时发现新热点，并及时发送邮件通知。

第一版的核心目标是跑通一个可用闭环：

1. 用户配置主题和种子关键词，例如“AI 编程” + `Cursor`、`Claude Code`、`OpenAI Codex`。
2. 系统每 1-2 小时自动采集权威源、社区源和 Tavily 搜索结果。
3. 系统通过 OpenRouter 对候选内容做相关性、可信度、热度、假冒风险和通知等级判定。
4. 高可信新事件通过邮件提醒，中低可信内容进入 Web 热点信息流或周期汇总。
5. 用户可以在响应式 Web 页面查看热点、来源证据、扫描记录和配置。
6. 项目封装 Agent Skill，让其他 AI 可以配置主题/关键词、触发扫描、查询热点并生成报告。

## 2. 产品范围

### 2.1 第一版必须支持

- 单用户个人工具，不做注册、登录和多租户。
- 本机或个人服务器常驻运行。
- 响应式 Web 页面，首页以热点信息流为主。
- 主题 + 种子关键词配置。
- 权威源 + 社区源 + Tavily 搜索 API 采集。
- OpenRouter 多模型路由/兜底的 AI 判定。
- SQLite 本地存储。
- 邮件通知，使用 SMTP/Nodemailer。
- 手动扫描和定时扫描。
- Agent Skill 的“配置 + 扫描 + 报告”能力。

### 2.2 第一版不做

- 多用户权限、团队协作、OAuth 登录。
- 秒级告警或实时流式爬取。
- 分布式任务队列、爬虫集群、复杂反爬体系。
- 移动端 App、浏览器插件、App 推送。
- 评论、收藏、社交分享等内容社区功能。
- 大规模 BI 看板和复杂数据分析平台。

## 3. 用户与场景

目标用户是需要追踪 AI 热点的人，例如 AI 编程博主、科技媒体从业者、投资人、独立开发者和内容创作者。

核心场景：

- 盯关键词：用户输入具体关键词，系统发现真正相关的新事件后通知。
- 看领域热点：用户输入主题范围，系统周期性发现近期热门内容。
- 快速判断真假：系统用多来源证据和 AI 判定降低假冒、标题党和重复内容干扰。
- AI 代理复用：其他 AI 通过 Skill 查询热点、触发扫描并生成报告。

## 4. 总体架构

采用“模块化单体 + Skill 复用核心服务”方案。部署形态仍是一个轻量 Node 服务，但内部拆分清晰模块，避免 MVP 失控。

```mermaid
flowchart LR
  Config["主题 / 种子关键词配置"] --> Scheduler["Scheduler 定时/手动扫描"]
  Scheduler --> Collector["Collector 采集模块"]
  Collector --> Raw["Raw Items 原始候选"]
  Raw --> Analyzer["Analyzer: OpenRouter 结构化判定"]
  Analyzer --> Storage["SQLite 存储"]
  Storage --> Web["React/Vite 热点信息流"]
  Storage --> Skill["Agent Skill Adapter"]
  Analyzer --> Notifier["Email Notifier"]
  Notifier --> Mail["用户邮箱"]
```

模块职责：

- `collector`：采集 Tavily、权威源、社区源，输出统一候选内容。
- `analyzer`：调用 OpenRouter，生成结构化判定结果。
- `storage`：封装 SQLite 读写，保存主题、关键词、来源、事件和扫描记录。
- `scheduler`：处理 1-2 小时级定时扫描和手动触发扫描。
- `notifier`：负责邮件通知、冷却去重和失败记录。
- `web api`：给前端和 Agent Skill 提供 REST API。
- `agent skill adapter`：让其他 AI 通过 API 或 CLI 使用配置、扫描、报告能力。

## 5. 技术选型

| 层 | 选择 | 说明 |
| --- | --- | --- |
| 前端 | React + Vite + TypeScript | 响应式 Web 页面，开发快，构建简单 |
| 后端 | Node.js + Express + TypeScript | 轻量 REST API，适合单体本机服务 |
| 存储 | SQLite | 单用户本地部署足够，迁移成本低 |
| 搜索 | Tavily | 默认搜索服务，适合 AI Agent/热点检索场景 |
| AI | OpenRouter | 统一接入多个模型，支持路由和兜底 |
| 邮件 | Nodemailer + SMTP | 通用、轻量、适合个人部署 |
| 调度 | Node 服务内定时任务 | MVP 不引入外部队列 |
| Skill | Agent Skill + API/CLI 包装 | 与 Web 共享后端能力 |

## 6. 数据采集设计

### 6.1 数据源类型

第一版采用“权威源 + 社区源 + Tavily 搜索 API”。

权威源示例：

- AI 公司官方博客、新闻页面、RSS。
- GitHub releases、仓库动态。
- 官方文档更新页或 changelog。

社区源示例：

- Hacker News、Reddit、GitHub Trending/Search。
- 搜索结果中的科技媒体和开发者讨论。

Tavily 用作默认搜索发现能力：

- 关键词监控查询：围绕种子关键词做较精准搜索。
- 主题热点查询：围绕主题和扩展关键词做新闻/通用搜索。
- 结果保留标题、URL、摘要、发布时间、分数、来源域名。

### 6.2 采集策略

- 默认每 1-2 小时扫描一次。
- 支持用户手动触发扫描。
- 每轮扫描先读取启用主题和关键词，再生成查询任务。
- 每个数据源失败时只记录错误，不中断整轮扫描。
- 原始结果先入 `raw_items`，再进入去重和 AI 判定流程。

## 7. 去重与 AI 判定

### 7.1 去重规则

候选内容先做基础去重：

- URL 规范化：去掉常见 tracking 参数，统一大小写和尾部斜杠。
- 标题相似度：相近标题在短时间窗口内合并。
- 摘要相似度：摘要或正文片段高度相似时合并。
- 来源证据合并：同一事件保留多个来源，不只保留单条链接。

### 7.2 OpenRouter 判定

AI 判定通过 OpenRouter 完成，第一版使用多模型路由/兜底。系统内部只依赖 `LLMProvider` 抽象，默认实现是 OpenRouter Provider。

OpenRouter 调用要求结构化输出，使用 JSON Schema 约束字段：

- `isRelevant`：是否与主题/关键词真实相关。
- `eventType`：模型发布、产品更新、融资/收购、开源项目、社区爆料、教程文章、噪声等。
- `confidence`：可信度，取值 `high`、`medium`、`low`。
- `heatScore`：热度评分，综合来源数量、来源权威性和近期讨论强度。
- `spoofRisk`：假冒、仿冒、标题党或低质量营销风险。
- `shouldNotify`：是否需要即时邮件通知。
- `summary`：简短中文摘要。
- `evidence`：关键来源和判定理由。

失败兜底：

- JSON Schema 输出失败时重试。
- 重试仍失败时标记为 `pending_analysis`。
- `pending_analysis` 不发邮件，但在扫描记录中可追溯。

## 8. 通知规则

通知策略采用分级提醒：

- 高可信 + 高相关 + 非重复新事件：扫描结束后立即发送邮件。
- 中可信或社区热议但未证实：进入 Web 信息流，不发即时邮件，可进入汇总报告。
- 低可信、疑似假冒、重复或纯营销噪声：默认不通知，仅在扫描记录保留。
- 同一事件设置冷却时间：短时间内不重复发邮件，后续来源补强只更新事件。
- 邮件发送失败：事件仍入库，`notifications` 记录失败原因，可在 Web 上重试。

邮件内容应包含：

- 事件标题。
- 简短中文摘要。
- 可信度、热度和假冒风险。
- 命中的主题和关键词。
- 关键来源链接。
- 查看详情的本地 Web 链接。

邮件内容不得包含 API Key、内部错误堆栈、完整 prompt 或敏感配置。

## 9. Web 页面体验

首页以热点信息流为主，设置和任务管理不喧宾夺主。

视觉方向采用 **Signal Deck 情报雷达**：页面应像 AI 情报值班台和开发者命令中心，而不是普通后台模板。前端实现必须使用 `ui-ux-pro-max` 和 `frontend-design` 的要求，并遵守 `design-system/ai-hot-monitor/MASTER.md`。界面使用低眩光深色基底、雷达网格、证据链视觉、状态信号色和 Lucide SVG 图标；禁止使用 emoji 作为结构性图标，也避免渐变球、光斑和普通 SaaS 卡片堆叠。

页面：

- `热点信息流`：展示最新事件、摘要、来源、可信度、热度、假冒风险和通知状态。
- `事件详情`：展示多来源证据、AI 判定理由、原始候选列表。
- `主题/关键词设置`：管理主题、种子关键词、启停状态和扫描频率。
- `数据源设置`：管理源类型、域名/API 配置、权威等级和启停状态。
- `扫描记录`：展示每轮扫描状态、候选数、耗时、失败原因。
- `邮件设置`：展示 SMTP 是否配置、收件人、测试邮件按钮。
- `汇总报告`：按主题查看最近报告，供用户阅读和 Agent Skill 复用。

响应式要求：

- 桌面端优先展示信息流和状态侧栏。
- 移动端信息流单列展示，设置页使用分组表单。
- 热点卡片的关键字段不能因为窄屏溢出或重叠。

## 10. 数据模型

第一版 SQLite 表：

- `topics`：主题名、描述、扫描频率、启停状态。
- `keywords`：种子关键词、所属主题、匹配模式、是否启用。
- `sources`：数据源类型、名称、域名/API 配置、权威等级、是否启用。
- `raw_items`：原始内容，包含 URL、标题、摘要、发布时间、来源。
- `events`：去重合并后的热点事件，包含摘要、可信度、热度、假冒风险、通知等级。
- `event_evidence`：事件关联来源证据。
- `scan_runs`：每轮扫描状态、耗时、候选数、错误信息。
- `notifications`：邮件发送记录、收件人、主题、状态、错误信息。
- `reports`：按主题生成的周期汇总报告。

字段设计要保留 `created_at`、`updated_at`，关键实体使用稳定 ID。与未来多用户相关的字段暂不加入，避免单用户 MVP 被复杂化。

## 11. API 设计

REST API 第一版：

- `GET /api/health`：服务健康检查。
- `GET /api/events`：热点信息流，支持主题、关键词、可信度、通知状态筛选。
- `GET /api/events/:id`：事件详情和证据来源。
- `POST /api/scans`：手动触发扫描。
- `GET /api/scans`：扫描记录列表。
- `GET /api/scans/:id`：单次扫描详情。
- `GET /api/topics`：主题列表。
- `POST /api/topics`：创建主题。
- `PATCH /api/topics/:id`：更新主题。
- `GET /api/keywords`：关键词列表。
- `POST /api/keywords`：创建关键词。
- `PATCH /api/keywords/:id`：更新关键词。
- `GET /api/sources`：数据源列表。
- `POST /api/sources`：创建数据源。
- `PATCH /api/sources/:id`：更新数据源。
- `GET /api/config/status`：返回 Tavily、OpenRouter、SMTP 是否已配置，不返回密钥。
- `POST /api/test-email`：发送测试邮件。
- `GET /api/reports/latest`：查看最近汇总报告。

API 错误响应使用统一结构：

```json
{
  "error": {
    "code": "CONFIG_MISSING",
    "message": "OpenRouter API Key 未配置",
    "requestId": "req_..."
  }
}
```

## 12. Agent Skill 设计

Agent Skill 第一版承担“配置 + 扫描 + 报告”，不负责长期驻留。

能力：

- 查看主题和关键词。
- 新增、更新、启停主题和关键词。
- 手动触发一次扫描。
- 查询最新热点。
- 按主题生成中文报告。
- 输出结构化结果，方便其他 AI 继续处理。

Skill 调用方式：

- 首选调用本地 API。
- 可提供 CLI 包装命令作为备用入口。
- Skill 不直接读写 SQLite，避免绕开核心业务规则。

边界：

- 定时扫描由 Node 服务负责。
- 邮件通知由 Node 服务负责。
- Skill 不保存敏感配置，不接管后台任务生命周期。

## 13. 配置与安全

敏感配置只放 `.env`：

- `TAVILY_API_KEY`
- `OPENROUTER_API_KEY`
- `OPENROUTER_MODELS`
- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_SECURE`
- `SMTP_USER`
- `SMTP_PASS`
- `MAIL_FROM`
- `MAIL_TO`

Web 设置只保存非敏感配置：

- 主题、关键词、扫描频率。
- 数据源启停状态。
- 邮件通知策略和收件人展示信息。

安全要求：

- `.env` 不提交到 Git。
- Web API 不返回密钥，只返回能力是否已配置。
- 服务默认只面向本机或受信任网络。
- 如果未来公网访问，必须先增加认证和访问控制。
- 日志不得输出 API Key、SMTP 密码、完整 prompt 或邮件认证信息。

## 14. 错误处理

- 数据源失败：记录到 `scan_runs`，其他源继续扫描。
- Tavily 超时或限流：记录错误并跳过当前查询。
- OpenRouter 调用失败：按单条事件重试，仍失败则标记为待分析。
- 结构化 JSON 解析失败：重试或启用响应修复策略，仍失败则不发通知。
- 邮件发送失败：记录 `notifications.status = failed` 和错误摘要。
- SQLite 写入失败：当前扫描标记失败，保留已处理上下文日志。
- 配置缺失：启动和 Web 状态页都明确提示缺失项。

Express API 使用集中错误处理中间件，404 和业务错误都返回统一 JSON。

## 15. 测试策略

第一版测试保持轻量，但必须覆盖主链路：

- 单元测试：去重、通知阈值、可信度规则、配置校验。
- 集成测试：Tavily、OpenRouter、Nodemailer 使用 mock，验证一轮扫描能产出事件和通知决策。
- API 测试：热点列表、手动扫描、主题/关键词管理、配置状态。
- 前端冒烟测试：首页信息流、设置页保存、扫描状态读取。
- 手动端到端验证：使用测试主题、测试关键词和测试邮箱跑一轮完整扫描。

## 16. MVP 里程碑

1. 基础项目与配置跑通  
   Node/Express API、React/Vite 前端、SQLite、`.env` 配置、健康检查可运行。

2. 采集与 AI 判定跑通  
   支持主题 + 种子关键词；用 Tavily 拉取结果；通过 OpenRouter 结构化判定并入库。

3. 信息流与邮件通知跑通  
   Web 首页展示热点、证据、可信度和通知状态；高可信事件能发邮件。

4. Agent Skill 能力跑通  
   其他 AI 可以配置主题/关键词、触发扫描、读取热点并生成报告。

## 17. 验收标准

- 能在本机或个人服务器用一条启动命令跑起来。
- 能配置至少 1 个主题和多个种子关键词。
- 能每 1-2 小时自动扫描，也能手动触发扫描。
- 能从 Tavily 和至少一类权威/社区源拿到候选内容。
- 能用 OpenRouter 输出结构化判定。
- 能识别低可信、疑似假冒或重复内容，并避免误发邮件。
- 能在 Web 首页看到热点信息流和证据来源。
- 高可信新事件能发送邮件。
- 重复事件不会短时间反复刷屏。
- Agent Skill 能完成配置、扫描、报告的基本闭环。
- 核心链路有 mock 测试和一次手动端到端验证记录。

## 18. 文档查证记录

本规格阶段已使用 Context7 查询当前文档：

- Vite：确认标准 `dev`、`build`、`preview` 脚本，`import.meta.env` 环境变量和 dev server proxy 能力。来源：`/vitejs/vite`，Vite 官方文档。
- Express：确认 REST 路由、404、集中错误处理中间件的行为和中间件顺序要求。来源：`/expressjs/express`，Express 官方文档。
- Tavily JS：确认 `@tavily/core` 的 `search()` 支持 `topic: "news"`、`days`、`timeRange`、`includeAnswer`、域名过滤、raw content 和 usage。来源：`/tavily-ai/tavily-js`，Tavily 官方文档。
- Nodemailer：确认 SMTP `createTransport()`、`sendMail()` 和 `verify()` 的使用方式。来源：`/nodemailer/nodemailer`，Nodemailer 官方文档。
- OpenRouter：确认 OpenAI 兼容接口、OpenAI TypeScript SDK 接入、`@openrouter/sdk`、多模型路由和 JSON Schema 结构化输出。来源：`/websites/openrouter_ai`，OpenRouter 官方文档。

实现阶段继续按项目 AGENTS.md 要求：涉及库、框架、SDK、API、CLI 或云服务时，先用 `ctx7` 查询最新文档，再写实现计划或代码。
