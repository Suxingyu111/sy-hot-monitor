# 贡献指南

感谢你愿意参与 AI 热点监控。这个项目是一个单用户、本地优先的 AI 行业情报雷达，贡献时请优先保持安全边界清晰、依赖轻量、实现可测试。

## 本地开发

```bash
npm install
cp .env.example .env
npm run dev
```

默认地址：

- 前端工作台：`http://127.0.0.1:5173`
- 后端 API：`http://127.0.0.1:3001`

项目可以在没有模型、X/Twitter Key 和 SMTP 配置时启动。缺少外部凭据时，对应能力会跳过或降级。

## 提交前检查

提交前建议运行：

```bash
npm run typecheck
npm run test:run
npm run build
npm run audit:prod
npm run open-source:check
```

如果变更涉及依赖、构建、发布、CI 或文档安全边界，请同时检查：

```bash
npm pack --dry-run --json
```

## 敏感信息规则

不要提交以下内容：

- `.env`、API Key、SMTP 密码、cookie、私有 token。
- `data/` 下的 SQLite 数据库、WAL、SHM 文件。
- `.gstack/`、`.superpowers/`、本地浏览器状态、终端 token、个人工具状态。
- 包含真实账号、真实收件人、真实密钥、真实数据库内容的日志或截图。
- 本机绝对路径，例如 `/Users/<name>/...`。

测试中需要密钥形态时，请使用明显的占位符，例如 `openrouter-test-key`、`secret-password`，并断言响应不会泄露这些值。

## 代码风格

- 默认使用 TypeScript。
- 前后端共享结构优先放在 `src/shared/`。
- 后端接口变更必须同步更新 README 或 `docs/api/` 中的接口说明。
- 每完成一个独立功能，必须同步更新 `docs/status/` 中的状态文档。
- 不要引入与当前目标无关的大规模重构。

## Pull Request 要求

PR 描述应包含：

- 本次变更目的。
- 主要改动点。
- 用户可见变化。
- 安全、隐私或兼容性影响。
- 已执行的验证命令和结果。

依赖升级 PR 应说明升级原因、漏洞编号或兼容性注意事项。

