---
name: ai-hot-monitor
description: Use when an agent needs to query, scan, or summarize the local AI hot monitor service.
---

# AI Hot Monitor

## 使用前

先确认本地 AI hot monitor 服务已启动。默认 API 地址是 `http://127.0.0.1:3001`；如需改用其他地址，设置 `AI_HOT_MONITOR_API_URL`。

## 命令

- `npx ai-hot-monitor latest`：查询最新热点事件；不传命令时也执行此操作。
- `npx ai-hot-monitor scan`：触发一次扫描。
- `npx ai-hot-monitor report`：生成最新中文热点汇总报告。
- `npx ai-hot-monitor topics`：查看监控主题。

## 输出要求

- 查询热点时，总结标题、可信度、热度、通知等级和关键来源。
- 触发扫描后，报告状态、候选数、事件数和通知数。
- 生成报告时，保留中文报告正文。
- 不读取 `.env`，不输出 API Key、SMTP 密码或内部错误堆栈。
