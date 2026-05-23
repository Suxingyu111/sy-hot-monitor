# 开源准备设计状态

## 当前已完成

- 已根据当前仓库安全审查结果生成正式开源准备设计方案：`docs/architecture/open-source-readiness-design.md`。
- 已在方案中记录已执行的关键审计结论：
  - `HEAD` 已提交文件 Gitleaks 扫描未发现泄露。
  - 117 个 Git 历史提交 Gitleaks 扫描未发现泄露。
  - 未跟踪 `.env` 中存在真实密钥变量，但已被 `.gitignore` 排除。
  - 4 个历史设计文档曾包含本机绝对路径，已替换为 `<repo-root>`。
  - `npm audit --omit=dev` 曾存在生产依赖漏洞，已通过依赖升级和 `npm audit fix` 清理。
  - `npm pack --dry-run --json` 暴露出未来 npm 发布前需要治理发布白名单，已在 `package.json` 增加 `files` 白名单，并新增开源内容检查脚本。
- 已新增开源治理文件：`LICENSE`、`SECURITY.md`、`CONTRIBUTING.md`、`CHANGELOG.md`。
- 已新增 GitHub Actions 和 Dependabot 配置：CI、CodeQL、Gitleaks、OpenSSF Scorecard、Dependabot。
- 已在 README 增加开源与安全说明。
- 已通过 GitHub API 启用远端仓库安全设置：
  - `secret_scanning`: enabled
  - `secret_scanning_push_protection`: enabled
  - `dependabot_security_updates`: enabled
  - Dependabot alerts endpoint 已启用。
  - Automated security fixes endpoint 已启用。
  - Private vulnerability reporting 已启用并确认 `enabled: true`。
  - `main` 分支保护已启用，要求 PR、1 个 approving review、conversation resolution，并要求 `Typecheck, test, and build` 与 `Secret scan` 状态检查通过。
- 已将当前策略确定为 GitHub 源码开源优先，`package.json` 保留 `"private": true` 防止误发布 npm 包。

## 涉及文档

- 新增架构设计文档：`docs/architecture/open-source-readiness-design.md`
- 新增状态文档：`docs/status/2026-05-24-open-source-readiness-status.md`
- 新增开源治理文件：`LICENSE`、`SECURITY.md`、`CONTRIBUTING.md`、`CHANGELOG.md`
- 新增自动化配置：`.github/dependabot.yml`、`.github/workflows/ci.yml`、`.github/workflows/codeql.yml`、`.github/workflows/gitleaks.yml`、`.github/workflows/scorecard.yml`
- 新增检查脚本：`scripts/open-source-check.mjs`
- 更新发布元数据和依赖：`package.json`、`package-lock.json`
- 更新 README 开源与安全章节：`README.md`

## 当前未完成

- GitHub API 返回 `secret_scanning_non_provider_patterns` 和 `secret_scanning_validity_checks` 仍为 `disabled`；这两个开关通常受 GitHub 计划或功能可用性影响，后续可在 GitHub UI 中继续确认。
- 如果未来决定发布 npm 包，仍需要移除 `"private": true` 并重新执行 npm 发布前验收。

## 已执行验证

- 已执行依赖安装与修复：`npm install`、`npm audit fix`。
- 已执行完整验证：
  - `npm run typecheck`：通过。
  - `npm run test:run`：46 个测试文件、461 个测试全部通过。
  - `npm run build`：通过，构建前会执行 `npm run clean` 清理旧 `dist/`。
  - `npm run audit:prod`：通过，`found 0 vulnerabilities`。
  - `npm run open-source:check`：通过。
  - `docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:latest detect --source=/repo --redact --verbose`：117 个 Git 历史提交扫描通过，`no leaks found`。
  - 将 Git 候选文件复制到临时目录后执行 Gitleaks `--no-git` 扫描：通过，`no leaks found`。
  - `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`：通过。
  - `git diff --check`：通过。
  - `npm pack --dry-run --json`：通过，包内容 81 个条目，不包含 `.env`、`data/`、`.gstack/`、`.superpowers/`、`.DS_Store` 或旧构建残留。

## 下一步建议

1. 在 GitHub UI 中继续确认 `secret_scanning_non_provider_patterns` 和 `secret_scanning_validity_checks` 是否可用；当前 API 返回仍为 `disabled`。
2. 如果未来决定发布 npm 包，先移除 `private: true`，再重新执行 `npm pack --dry-run --json` 并确认包内容。
3. 每次开源相关变更合并前运行完整开源验收命令。
