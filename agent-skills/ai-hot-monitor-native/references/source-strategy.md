# 来源策略

## 核心原则

优先使用不需要 API key 的公开来源。来源不是越多越好，而是要覆盖不同信号角色：官方确认、新闻补漏、开发者社区、中文舆论、视频内容和热搜观察。

## 来源角色

| 来源 | 角色 | 可信度基线 | 适合发现 |
| --- | --- | --- | --- |
| 官方 RSS/Atom | 官方确认 | 高 | 模型发布、产品更新、官方公告、changelog |
| Search RSS | 新闻/网页补漏 | 中到高 | 媒体报道、官方站点索引、arXiv、跨域扩散 |
| Hacker News | 开发者社区 | 中 | 工程圈热议、开源项目、争议讨论 |
| DuckDuckGo Lite | 搜索补漏 | 中 | 小站、博客、文档、非新闻结果 |
| 搜狗微信 | 中文内容补漏 | 中低 | 中文公众号文章、二次解读、国内讨论 |
| Bilibili | 视频内容观察 | 中低 | 评测、教程、国内传播 |
| 微博热搜 | 大众热度观察 | 低到中 | 国内突发舆论、消费级 AI 话题 |
| SearXNG | 可选元搜索 | 取决于实例 | 私有/自建搜索补漏 |
| X/Twitter | 可选早期信号 | 取决于账号和链接 | 早期爆料、官方账号、研究员发文 |

## 默认组合

英文/全球 AI：

```text
rss,search_rss,hacker_news,duckduckgo_lite
```

中文 AI：

```text
search_rss,duckduckgo_lite,sogou_weixin,bilibili,weibo_hot
```

抢早期信号：

```text
rss,search_rss,hacker_news,x
```

`x` 只有用户显式提供 key 或要求使用时才加入。

## 采集窗口

- 突发监控：`windowHours = 6` 到 `12`。
- 日报：`windowHours = 24`。
- 周报/选题池：`windowHours = 72` 到 `168`。

窗口越长，越要依赖 dedupe 和 rank 控噪。
