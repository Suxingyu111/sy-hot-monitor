# AI 热点监控多源采集升级设计规格

日期：2026-05-04
状态：待用户审阅
项目路径：`/Users/suxingyu/ai-code/sy-hot-monitor`

## 1. 背景

当前系统已经跑通 Tavily 搜索采集、OpenRouter 结构化判定、SQLite 存储、邮件通知和 Web 信息流，但实际信息来源只有 Tavily 一条主链路。原始 MVP 设计要求“权威源 + 社区源 + Tavily 搜索 API 采集”，实现与设计存在偏差：`sources` 表和 `official/community/search` 类型已经存在，但扫描服务没有读取来源配置，也没有 RSS、GitHub、Hacker News 等 collector。

本次升级目标是把采集层从“关键词驱动的单一 Tavily 搜索”改造成“来源注册表 + 多 collector + 统一候选流水线”。第一期真正落地权威源、社区源和 Tavily 三路采集，第二期接入 X/Twitter 作为社区早期信号源。

## 2. 目标

1. 提升信息覆盖面：同时覆盖官方发布、代码仓库动态、开发者社区讨论和广域搜索。
2. 提升新鲜度：官方源、GitHub 和 HN 使用更短扫描频率，Tavily 用作补漏而不是唯一入口。
3. 提升可信度：候选内容保留来源类型、平台、权威等级和原始证据，后续判定可区分官方确认、社区爆料和搜索转载。
4. 保持 MVP 可控：第一期只实现 RSS、GitHub、HN、Tavily；Reddit、Product Hunt、arXiv、X filtered stream 等能力不进入第一期。
5. 为 X/Twitter 留出扩展点：第一期完成 collector registry、source config、cursor 和 health 机制，第二期新增 `xCollector` 时不重写扫描主流程。

## 3. 非目标

- 不做秒级实时流式监控。
- 不做分布式任务队列和爬虫集群。
- 不接入绕过登录或反爬的页面抓取。
- 不把 X/Twitter 作为第一期必需数据源。
- 不把社区单点爆料直接当作高可信通知依据。
- 不做复杂 BI 看板，只展示必要的来源状态和扫描结果。

## 4. 来源分层

### 4.1 第一期来源

| 来源类型 | 平台 | Collector | 角色 | 默认权威等级 |
| --- | --- | --- | --- | --- |
| 权威源 | RSS / Atom | `rssCollector` | 官方博客、新闻页、changelog、release notes | `official` 或 `trusted` |
| 权威/代码源 | GitHub | `githubCollector` | watchlist repo 的 releases、events、activity | `official` 或 `trusted` |
| 社区源 | Hacker News | `hackerNewsCollector` | `new/top/best` 故事和讨论热度 | `community` |
| 搜索补漏 | Tavily | `tavilyCollector` | 新闻/通用搜索、指定域名搜索、关键词扩展 | `trusted` 或 `community` |

第一期默认内置以下可编辑来源：

- RSS：OpenAI Blog、Anthropic News、Google DeepMind Blog、Hugging Face Blog、Cursor changelog、GitHub Blog。
- GitHub：用户配置 watchlist repos，例如 `openai/openai-cookbook`、`anthropics/anthropic-sdk-typescript`、`huggingface/transformers`、重要 AI 工具仓库。
- HN：`newstories`、`topstories`，按关键词过滤标题和正文。
- Tavily：关键词广域搜索、AI 官方域名 include domains 补漏。

### 4.2 第二期 X/Twitter 来源

第二期新增 `xCollector`，来源类型为 `community`，平台为 `x`，角色是早期信号源。它支持两种模式：

- `recent_search`：轮询 `/2/tweets/search/recent`，用于关键词、产品名、模型名和发布词组合。
- `watchlist_accounts`：监听指定账号的近期发文，包括官方账号、创始人、研究员、核心开发者和产品负责人。

`filtered_stream` 不作为第二期默认实现，只保留配置兼容空间。原因是流式连接对运行稳定性、重连、规则管理和 API 权限要求更高，适合后续增强。

X 命中的候选默认不直接触发高可信即时通知，除非来自官方账号或已被官方源、GitHub、HN、Tavily 任一独立来源确认。

## 5. 数据模型

现有 `sources` 表需要从“配置壳”升级为可调度来源表。新增字段：

```text
platform TEXT NOT NULL DEFAULT 'tavily'
scan_interval_minutes INTEGER NOT NULL DEFAULT 60
config_json TEXT NOT NULL DEFAULT '{}'
cursor_json TEXT NOT NULL DEFAULT '{}'
last_scanned_at TEXT
last_success_at TEXT
error_count INTEGER NOT NULL DEFAULT 0
last_error_message TEXT NOT NULL DEFAULT ''
```

字段含义：

- `platform`：collector registry 的分发键，例如 `rss`、`github`、`hacker_news`、`tavily`、`x`。
- `scan_interval_minutes`：该来源自己的扫描频率。
- `config_json`：不同平台的来源配置。RSS 存 feed URL；GitHub 存 repo list；HN 存 story type；Tavily 存 query templates 和 include domains；X 存账号和搜索 query。
- `cursor_json`：来源水位线。RSS 存已见 guid/link；GitHub 存 last event id 或 last seen timestamp；HN 存 last story id；Tavily 存最近查询时间；X 存 newest_id。
- `last_scanned_at` / `last_success_at` / `error_count` / `last_error_message`：来源健康状态。

`raw_items` 新增字段：

```text
source_type TEXT NOT NULL DEFAULT 'search'
platform TEXT NOT NULL DEFAULT 'tavily'
authority_level TEXT NOT NULL DEFAULT 'community'
external_id TEXT
engagement_json TEXT NOT NULL DEFAULT '{}'
```

这些字段让后续判定能区分同一条候选来自官方 RSS、GitHub release、HN 讨论、Tavily 搜索或 X 早期信号。

## 6. Collector 接口

新增统一接口：

```ts
export interface SourceCollectInput {
  source: SourceConfig;
  keyword?: Keyword;
  now: Date;
  recentHours: number;
}

export interface SourceCollectResult {
  items: RawCandidate[];
  nextCursor?: Record<string, unknown>;
}

export interface SourceCollector {
  platform: string;
  collect(input: SourceCollectInput): Promise<SourceCollectResult>;
}
```

新增第一期 registry：

```ts
const collectorRegistry = {
  rss: rssCollector,
  github: githubCollector,
  hacker_news: hackerNewsCollector,
  tavily: tavilyCollector,
};
```

第一期同时在 platform 类型和 source 配置校验中保留 `x`，但不把 `x` 注册为可运行 collector。扫描遇到启用的 `x` source 时记录“X collector 尚未启用”的来源级错误，不影响其他 source 扫描。第二期新增真实 `xCollector` 后只需要注册到 registry，不重写扫描主流程。

## 7. 扫描流程

现有流程：

```text
enabled keywords -> Tavily -> raw_items -> dedupe -> OpenRouter -> events
```

升级后流程：

```text
enabled sources
  -> filter due sources by source scan interval
  -> for each source:
       source-only collect 或 source + enabled keywords collect
       update cursor and health
  -> save raw_items
  -> dedupe / group candidates
  -> score and cap analysis groups
  -> OpenRouter analysis
  -> notification policy
  -> events and notifications
```

来源是否需要关键词：

- RSS：默认先 source-only 拉取 feed，再按关键词和主题做本地匹配。
- GitHub：以 watchlist repo 为主，release/event 标题和正文按关键词匹配。
- HN：按 story title/text/url 与关键词匹配，热门讨论可不依赖单一关键词进入候选。
- Tavily：按关键词和 query templates 主动搜索。
- X：第二期按账号和 query 两种模式采集。

## 8. Tavily 搜索策略

Tavily 保留为搜索补漏源，但从单 query 升级为 query matrix。每个启用关键词生成多条查询：

```text
"{keyword}" latest AI news
"{keyword}" announcement
"{keyword}" release
"{keyword}" launch
"{keyword}" changelog
"{keyword}" benchmark
"{keyword}" GitHub release
```

Tavily 配置支持：

- `topic`: `news` 或 `general`
- `search_depth`: 默认 `basic`，重要关键词可用 `advanced`
- `time_range`: `day`，同时本地按 `recentHours` 二次过滤
- `max_results`: 默认每 query 5-10 条
- `include_domains`: 官方域名补漏，例如 `openai.com`、`anthropic.com`、`deepmind.google`、`huggingface.co`、`github.com`
- `exclude_domains`: 排除低质量聚合站或重复转载站

## 9. 频率策略

默认频率：

| 来源 | 第一期开启 | 默认频率 |
| --- | --- | --- |
| RSS 官方源 | 是 | 15 分钟 |
| GitHub releases/events | 是 | 15 分钟 |
| Hacker News | 是 | 10 分钟 |
| Tavily 广域搜索 | 是 | 60 分钟 |
| Tavily 24 小时补漏 | 是 | 1440 分钟，`config_json.windowHours = 24` |
| X recent search | 第二期 | 10-15 分钟 |

调度器第一期仍使用服务内 `setInterval`，但扫描时根据每个 source 的 `last_scanned_at` 和 `scan_interval_minutes` 判断是否到期。避免为了 HN 的 10 分钟频率让 Tavily 也每 10 分钟跑一次。

## 10. 判定策略

新增来源维度的判定信号：

- `sourceAuthorityScore`：官方源最高，可信 GitHub repo 次之，HN/Tavily/X 社区来源较低。
- `recencyScore`：发布时间越近越高。
- `crossSourceScore`：多个独立平台出现同一事件时提高可信度。
- `engagementVelocity`：HN points/comments、GitHub stars/reactions、X likes/reposts/replies 等作为热度信号。
- `spoofRiskPenalty`：社区单点爆料、截图搬运、标题党和非官方转述降低可信度。

通知策略：

- 官方 RSS 或 GitHub release 命中且模型判定相关：允许 `immediate`。
- HN/Tavily 单来源命中：默认最多 `digest`，除非热度高且来源可信。
- X 单来源命中：默认 `pending` 或 `digest`，等待交叉验证；官方 X 账号可提高一档。
- 多源交叉验证后，允许提高 `confidence` 和 `notificationLevel`。

## 11. API 和前端影响

后端新增或扩展：

- `GET /api/sources`：返回来源配置和健康状态。
- `POST /api/sources`：创建来源，支持 `platform` 和 `configJson`。
- `PATCH /api/sources/:id`：启停来源、更新频率、更新配置。
- `POST /api/scans`：仍触发一次扫描，默认只扫描到期来源；请求体传入 `sourceId` 时手动扫描单个来源并忽略该来源的间隔限制。

前端第一期只需要最小增强：

- 来源列表显示平台、类型、权威等级、启用状态、扫描频率。
- 显示每个来源的最后成功时间、错误次数、最近错误。
- 文章和事件证据显示平台标签，例如 `RSS`、`GitHub`、`HN`、`Tavily`。

## 12. 错误处理

- 单个 source 失败不应导致整轮扫描失败。
- 每个 source 独立记录 `last_error_message` 和 `error_count`。
- 连续失败的 source 保持启用，但在前端显示异常状态。
- 认证失败类错误，例如 GitHub token 或未来 X bearer token 无效，应记录清晰错误。
- Tavily 或 OpenRouter 的现有错误处理保留，但扫描记录需要区分“采集失败”和“分析失败”。

## 13. 测试策略

第一期测试覆盖：

- `sourcesRepository`：新增字段、默认值、更新配置、健康状态更新。
- `collectorRegistry`：按 platform 分发，未知 platform 报可恢复错误。
- `rssCollector`：解析 RSS/Atom，去重 guid/link，映射 `RawCandidate`。
- `githubCollector`：映射 release/event/activity 响应，保留 repo 和 event metadata。
- `hackerNewsCollector`：拉取 story 列表和 item，按关键词过滤并保留 points/comments。
- `tavilyCollector`：query matrix、include domains、时间过滤、结果映射。
- `scanService`：多 source 扫描、单 source 失败隔离、cursor 更新、raw items 入库、分析分组上限。
- 路由测试：sources 增删改查和扫描触发。

第二期测试覆盖：

- `xCollector` recent search 查询构造、分页 cursor、账号 watchlist 映射、速率限制错误。
- X 单来源候选的通知降级策略。

## 14. 实施边界

第一期交付完成的判断标准：

1. 系统能通过 `sources` 配置同时启用 RSS、GitHub、HN、Tavily。
2. 扫描服务会读取到期来源并分发到对应 collector。
3. 每个 collector 产出的候选进入统一 `raw_items`。
4. Web 页面能看到来源健康状态和证据平台标签。
5. 任一 source 失败不影响其他 source 完成扫描。
6. 自动调度不再只有全局 120 分钟，而是支持来源级扫描频率。
7. X/Twitter 的 source platform、配置类型和 registry 扩展点存在，但不调用 X API。

第二期交付完成的判断标准：

1. 配置 `X_BEARER_TOKEN` 后可启用 `xCollector`。
2. 支持 recent search 和账号 watchlist 两种模式。
3. X 候选默认以早期信号处理，通知等级受来源可信度约束。
4. X cursor 和 rate limit 错误可观测。

## 15. 文档依据

- Tavily Search API：确认 `topic`、`search_depth`、`time_range`、`include_domains`、`exclude_domains`、`max_results` 等参数。
- GitHub REST API：确认 repo activity、repo events、release payload 等端点可支撑 GitHub collector。
- X API v2：确认 recent search、filtered stream、watchlist 相关字段和速率限制，用于第二期设计。
- Hacker News API：采用公开 item/story API 模型，用于第一期社区源。
