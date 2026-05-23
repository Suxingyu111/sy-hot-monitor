# AI 热点监控开源准备设计方案

## 1. 背景

AI 热点监控当前是一个面向单用户、本地优先运行的 AI 行业情报雷达。项目已经具备 Web 工作台、后端 API、SQLite 本地存储、多来源采集、模型分析、邮件通知、CLI 和 Agent Skill 等能力。项目计划开源后，代码、文档、Git 历史、Issue/PR 流程、自动化检查和发布产物都会成为公开资产，因此需要在正式公开前建立一套可重复执行的安全审查和开源治理流程。

本方案基于当前仓库审查、Gitleaks 扫描、`npm audit`、`npm pack --dry-run`、GitHub 官方文档、npm 官方文档和 OpenSSF Scorecard 文档整理。目标不是只做一次性清理，而是让后续每次提交、发布和外部贡献都能自动经过同一套安全门禁。

## 2. 目标

- 确保已提交文件和 Git 历史中不包含 API Key、SMTP 密码、cookie、私有 token、个人路径、真实数据库或工具状态文件。
- 建立开源仓库的基础治理文件，包括许可证、安全策略、贡献指南和变更记录。
- 建立 CI 安全基线，包括类型检查、测试、构建、依赖更新、CodeQL、OpenSSF Scorecard 和密钥扫描。
- 明确 GitHub 开源和 npm 发布的边界，避免把本地 `dist/`、数据库、工具状态或历史产物误发布。
- 在 README 中清晰描述项目安全模型、隐私边界、第三方来源合规提醒和部署限制。

## 3. 非目标

- 不在本阶段把项目改造成多用户系统。
- 不在本阶段引入账号体系、权限体系或云端同步。
- 不在本阶段承诺公网部署安全，只为本地或受信任网络部署提供默认安全基线。
- 不在本阶段重写采集器业务逻辑，除非安全审计发现必须修复的问题。

## 4. 当前审查结论

### 4.1 已提交内容

已对 `HEAD` 导出的仅 Git 跟踪文件执行 Gitleaks 扫描，结果为 `no leaks found`。已对 117 个 Git 历史提交执行 Gitleaks 扫描，结果为 `no leaks found`。

当前 `.env.example` 只包含空密钥模板和本地默认值，不包含真实密钥。`.gitignore` 已忽略 `.env`、`.env.*`、`node_modules/`、`dist/`、`coverage/`、`.superpowers/`、`data/`、`.DS_Store`、`.gstack/`。

### 4.2 未跟踪本地文件

工作目录整体扫描发现未跟踪 `.env` 中存在真实密钥变量：

- `TWITTERAPI_IO_API_KEY`
- `DEEPSEEK_API_KEY`
- `OPENROUTER_API_KEY`

这些变量当前未被 Git 跟踪，并且已被 `.gitignore` 排除。开源时必须只发布 Git 仓库内容，不能发布当前工作目录压缩包。

### 4.3 个人环境信息

首次审查时以下文档包含本机绝对路径 `/Users/suxingyu/ai-code/sy-hot-monitor`，实现阶段已统一替换为 `<repo-root>`：

- `docs/superpowers/specs/2026-05-03-ai-hot-monitor-design.md`
- `docs/superpowers/specs/2026-05-04-multi-source-collection-design.md`
- `docs/superpowers/specs/2026-05-06-info-value-display-enrichment-design.md`
- `docs/superpowers/specs/2026-05-07-hot-signal-source-article-redesign.md`

该信息不是密钥，但属于个人环境暴露。后续提交应通过 `npm run open-source:check` 阻止本机绝对路径重新进入仓库。

### 4.4 依赖漏洞

首次审查时 `npm audit --omit=dev` 报告 4 个漏洞：

- `fast-xml-builder`：高危。
- `nodemailer`：中危，升级到修复版本可能涉及破坏性变更。
- `qs`：中危。
- `ws`：中危。

实现阶段已升级相关依赖并通过 `npm audit fix` 清理间接依赖漏洞。后续 CI 通过 `npm run audit:prod` 保持生产依赖审计。

### 4.5 发布产物风险

`npm pack --dry-run --json` 显示，如果直接从当前工作目录执行 npm 打包，包内容可能包含本地未跟踪的 `dist/` 产物。由于 `dist/` 当前未被 Git 跟踪，GitHub 开源不受影响，但 npm 发布前必须通过 `files` 白名单或清理脚本控制发布内容。

## 5. 风险分级

| 等级 | 风险 | 当前状态 | 处理策略 |
| --- | --- | --- | --- |
| P0 | Git 已提交密钥或 Git 历史密钥 | 未发现 | 保持 Gitleaks 历史扫描为开源前硬门禁 |
| P0 | 误发布 `.env`、数据库、`.gstack` 状态文件 | 工作目录存在但未跟踪 | 禁止工作目录压缩包开源；只从 Git 远端发布 |
| P1 | 已提交个人路径 | 已修复 | 通过 `npm run open-source:check` 防止回归 |
| P1 | 生产依赖漏洞 | 已修复 | CI 保留 `npm run audit:prod` |
| P1 | 缺少许可证 | 已补齐 | `LICENSE` 和 `package.json` 使用 MIT |
| P1 | 缺少安全披露流程 | 已补齐 | `SECURITY.md` 已新增，GitHub private vulnerability reporting 已启用 |
| P2 | 缺少 CI 安全基线 | 已补齐配置 | CI、Dependabot、CodeQL、Gitleaks、Scorecard 已新增 |
| P2 | npm 发布边界不清 | 已补齐基础治理 | 保留 `private: true`，新增 `files` 白名单和 pack 内容检查 |

## 6. 目标架构

开源准备体系分为四层：

1. **内容清理层**：清理已提交文档、示例配置、测试快照、构建产物和本地路径。
2. **自动化门禁层**：在本地和 CI 中运行密钥扫描、依赖审计、类型检查、测试、构建、CodeQL 和 Scorecard。
3. **治理文档层**：通过 `LICENSE`、`SECURITY.md`、`CONTRIBUTING.md`、`CHANGELOG.md` 和 README 安全章节明确协作规则。
4. **发布控制层**：区分 GitHub 源码开源和 npm 包发布，分别定义可公开内容、不可公开内容和验收命令。

```mermaid
flowchart TD
  A["开发者提交变更"] --> B["本地开源检查脚本"]
  B --> C["GitHub Pull Request"]
  C --> D["CI: typecheck/test/build"]
  C --> E["Security: Gitleaks/CodeQL/Scorecard"]
  C --> F["Dependabot / npm audit"]
  D --> G["代码审查"]
  E --> G
  F --> G
  G --> H["合并到 main"]
  H --> I["GitHub 开源仓库"]
  H --> J{"是否发布 npm"}
  J -->|否| K["保持 private: true"]
  J -->|是| L["npm pack dry-run + files 白名单 + provenance"]
```

## 7. 文件设计

### 7.1 新增治理文件

| 文件 | 目的 | 关键内容 |
| --- | --- | --- |
| `LICENSE` | 明确开源授权 | 建议 MIT 或 Apache-2.0 |
| `SECURITY.md` | 漏洞披露流程 | 报告方式、响应时限、支持版本、披露规则 |
| `CONTRIBUTING.md` | 外部贡献指南 | 本地启动、测试、提交规范、敏感信息规则 |
| `CHANGELOG.md` | 记录版本变化 | 按版本列出新增、修复、安全变更 |
| `.github/dependabot.yml` | 自动依赖更新 | npm 和 GitHub Actions 每周检查 |
| `.github/workflows/ci.yml` | 基础质量门禁 | `npm ci`、typecheck、test、build |
| `.github/workflows/codeql.yml` | 静态安全扫描 | JavaScript/TypeScript CodeQL |
| `.github/workflows/scorecard.yml` | 开源安全评分 | OpenSSF Scorecard + SARIF 上传 |

### 7.2 推荐脚本

建议在 `package.json` 中新增脚本：

```json
{
  "scripts": {
    "audit:prod": "npm audit --omit=dev --audit-level=moderate",
    "open-source:check": "npm run typecheck && npm run test:run && npm run build && npm run audit:prod && npm pack --dry-run"
  }
}
```

Gitleaks 建议由 GitHub Action 或开发者本地 Docker 命令执行，避免把平台相关二进制加入项目依赖：

```bash
docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:latest detect --source=/repo --redact --verbose
```

## 8. GitHub 仓库设置

正式公开前，GitHub 仓库应启用：

- Secret scanning。
- Push protection。
- Dependabot alerts。
- Dependabot security updates。
- Code scanning。
- Private vulnerability reporting。
- Branch protection：保护 `main`，要求 PR、至少 1 个 review、CI 全绿后合并。

如果仓库在组织下，应限制默认 `GITHUB_TOKEN` 权限为只读，并在 workflow 中为单个 job 显式授予所需权限。

## 9. npm 发布策略

### 9.1 仅 GitHub 开源

如果短期只公开源码，不发布 npm 包：

- 保留 `package.json` 中的 `"private": true`。
- README 明确说明“当前不发布 npm 包，请从源码运行”。
- 不需要 `files` 字段，但仍建议保持 `npm pack --dry-run` 检查，防止未来误发布。

### 9.2 发布 npm 包

如果未来要发布 npm 包：

- 移除 `"private": true`。
- 补充 `license`、`repository`、`bugs`、`homepage`、`engines`。
- 新增 `files` 白名单，只包含运行所需内容，例如：

```json
{
  "files": [
    "dist/",
    "src/server/storage/schema.sql",
    "README.md",
    "LICENSE",
    ".env.example"
  ]
}
```

- 发布前清理旧 `dist/`，重新执行 `npm run build`。
- 使用 `npm publish --provenance` 或 GitHub Actions OIDC provenance。
- 发布前必须检查 `npm pack --dry-run --json` 输出，不允许出现 `.env`、`data/`、`.gstack/`、`.superpowers/`、测试数据库、个人路径和过期产物。

## 10. README 调整方案

README 应新增“开源与安全”章节，包含：

- **默认安全模型**：服务默认监听 `127.0.0.1`，面向单用户本地运行，不提供多用户隔离。
- **敏感信息规则**：不要提交 `.env`、API Key、SMTP 密码、cookie、数据库和工具状态文件。
- **数据隐私**：SQLite 会保存关键词、来源文章、事件、通知记录和用户动作状态。
- **公网部署提醒**：如果部署到公网，需要自行增加认证、反向代理、TLS、访问控制和速率限制。
- **第三方来源合规**：X/Twitter、Bilibili、微博、搜狗微信、搜索源均应遵守平台条款和频率限制。
- **安全能力说明**：URL 安全检查、错误响应脱敏、配置状态不返回密钥、X API 错误脱敏、HTML 转义。

## 11. 实施阶段

### 阶段一：开源阻断项清理

- 替换 4 个设计文档中的本机绝对路径。
- 修复 `npm audit --omit=dev` 报告的生产依赖漏洞。
- 确认 `.env`、`data/`、`.gstack/`、`.superpowers/` 都未被 Git 跟踪。
- 重新运行 Gitleaks 当前文件和 Git 历史扫描。

### 阶段二：治理文件补齐

- 新增 `LICENSE`。
- 新增 `SECURITY.md`。
- 新增 `CONTRIBUTING.md`。
- 新增 `CHANGELOG.md`。
- README 增加开源与安全章节。

### 阶段三：CI 与安全自动化

- 新增基础 CI workflow。
- 新增 Dependabot 配置。
- 新增 CodeQL workflow。
- 新增 OpenSSF Scorecard workflow。
- 将 Gitleaks 放入 CI 或开源前人工门禁。

### 阶段四：发布策略确认

- 当前已选择 GitHub 源码开源优先：保留 `"private": true`，README 写清源码运行方式。
- 如果发布 npm：新增发布白名单、provenance 和 `npm pack` 验收。

## 12. 验收标准

开源前必须全部满足：

- `git status --short --ignored` 中 `.env`、`data/`、`.gstack/`、`.superpowers/` 仍为 ignored 或未跟踪状态，不进入提交。
- `docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:latest detect --source=/repo --redact --verbose` 通过。
- `git archive HEAD` 导出的临时目录执行 Gitleaks 通过。
- Git 历史 Gitleaks 扫描通过。
- `git grep -n -I -e '/Users/suxingyu' -- docs README.md agent-skills design-system src tests` 无结果。
- `npm audit --omit=dev --audit-level=moderate` 通过，或仅剩已记录且无法立即修复的非运行时风险。
- `npm run typecheck` 通过。
- `npm run test:run` 通过。
- `npm run build` 通过。
- `npm pack --dry-run --json` 不包含 `.env`、数据库、`.gstack`、`.superpowers`、个人路径或过期构建产物。
- GitHub 仓库已启用 secret scanning、push protection、Dependabot alerts、Dependabot security updates、private vulnerability reporting 和 branch protection；code scanning 由 CodeQL workflow 提供。

## 13. 资料来源

- GitHub Docs: Best practices for repositories, secret scanning, Dependabot alerts, code scanning, security policy, private vulnerability reporting。
- npm CLI Docs: `package.json` 中 `private`、`license`、`files` 字段和 npm publish provenance。
- OpenSSF Scorecard: GitHub Action、SARIF 输出和开源安全检查项。
- 本仓库本地审计命令：`git ls-files`、`git status --short --ignored`、`git grep`、`npm audit --omit=dev`、`npm pack --dry-run --json`、Gitleaks Docker 扫描。
