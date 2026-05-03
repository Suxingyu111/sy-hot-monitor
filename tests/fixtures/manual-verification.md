# 手动端到端验证记录

日期：`2026-05-03`

## 环境

- Node.js：
- npm：
- 操作系统：

## 配置状态

- Tavily：已配置 / 未配置
- OpenRouter：已配置 / 未配置
- SMTP：已配置 / 未配置

## 验证步骤

1. 运行 `npm install`
2. 运行 `cp .env.example .env`
3. 填写 `.env`
4. 运行 `npm run dev`
5. 打开 `http://127.0.0.1:5173`
6. 创建主题“AI 编程”，并添加关键词 `Cursor`、`Claude Code`、`OpenAI Codex`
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

无
