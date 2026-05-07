# 采集 Playbook

## 查询生成

为每个关键词生成多种意图查询：

- `"{keyword}" AI announcement`
- `"{keyword}" release`
- `"{keyword}" launch`
- `"{keyword}" benchmark`
- `"{keyword}" paper`
- `"{keyword}" agent`
- `"{keyword}" coding`
- `site:official-domain "{keyword}"` 当已知官方域名时使用。

中文关键词可追加：

- `"{keyword}" 发布`
- `"{keyword}" 大模型`
- `"{keyword}" 智能体`
- `"{keyword}" 评测`
- `"{keyword}" 融资`

## 来源失败处理

单个来源失败不代表扫描失败。记录到 `errors[]`，继续处理其他来源。

常见失败：

- RSS XML 无法解析：保留来源错误，跳过。
- 搜狗微信/Bilibili/微博返回风控或空结果：降级为 best-effort，不重试刷请求。
- HN item 拉取失败：跳过该 item。
- Search RSS 返回聚合包装链接：保留原链接，并让 normalize 尽量使用可读标题。

## 结果限制

每个来源和关键词都应有限制，避免把 Agent 淹没：

- 默认每个关键词最多 20 条。
- 默认总候选不超过 200 条。
- rank 后交给 Agent 深读的组默认不超过 12 个。

## 可选 X/Twitter

只有用户显式提供 key 时才启用。不要自动读取项目 `.env`。

X 结果必须经过更严格降噪：

- 官方账号或官方域名链接可以提高可信度。
- 高互动未知账号只提高热度，不提高可信度。
- 单条 X 爆料默认不能进入 `immediate`。
