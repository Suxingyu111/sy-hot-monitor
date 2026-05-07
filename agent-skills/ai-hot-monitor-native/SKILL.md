---
name: ai-hot-monitor-native
description: Use when the user asks for AI 热点监控、热点扫描、舆情监控、趋势追踪、今日热点、日报、周报, AI industry intelligence, AI 产品发布、模型发布、AI 编程工具、开源项目、投融资或社区信号 monitoring, especially when no local backend service or API keys should be required.
---

# AI Hot Monitor Native

## Overview

Use this skill to run an agent-native AI hotspot monitor. The default path does not require the `sy-hot-monitor` backend, SQLite, SMTP, OpenRouter, or any API key.

The skill combines bundled no-key collectors, deterministic normalization/dedup/ranking scripts, and explicit judging rubrics. The current agent model performs the semantic analysis.

## How It Triggers

This skill can trigger only after its folder is installed in a skill root that the agent runtime indexes, such as `~/.agents/skills/ai-hot-monitor-native` or `~/.codex/skills/ai-hot-monitor-native`.

Trigger paths:

1. Explicit invocation: the user names `$ai-hot-monitor-native`.
2. Name match: the user mentions `ai-hot-monitor-native`.
3. Implicit invocation: the user asks for AI 热点监控, 热点扫描, 舆情监控, 趋势追踪, 今日热点, AI 日报, AI 周报, AI 产品发布监控, 模型发布监控, AI 编程工具动态, 开源项目监控, 投融资监控, or 社区信号监控.

If this folder only exists inside a project repository, the runtime may not discover it automatically. In that case, install or symlink the folder into a skill root, then start a new agent session so the metadata can be indexed.

Example prompts:

- `Use $ai-hot-monitor-native 监控最近 24 小时 AI 编程工具热点，并输出中文简报。`
- `帮我做一份今天的 AI 热点日报，不依赖本地后端和 API key。`
- `扫描 OpenAI Codex、Claude Code、Cursor 的最新动态，去重后按可信度和热度排序。`
- `监控 AI 模型发布和开源项目社区信号，给出需要继续核验的列表。`

## Default Workflow

1. Clarify the monitoring target: topic, keywords, time window, language/region, and desired output.
2. Run `scripts/scan.mjs` to collect public no-key sources.
3. Run `scripts/normalize.mjs`, `scripts/dedupe.mjs`, and `scripts/rank.mjs`.
4. Read only the relevant references:
   - `references/confidence-rubric.md` for credibility and spoof-risk judgment.
   - `references/heat-scoring.md` for heat scoring.
   - `references/verification-workflow.md` when evidence is weak or contradictory.
   - `references/report-formats.md` before writing the final brief.
5. Use the current agent model to analyze the ranked groups. Do not call OpenRouter or require backend AI analysis.
6. Use agent web/search/browser tools only for gap filling: official confirmation, source conflict, high-heat low-trust claims, unclear publication time, or possible impersonation.
7. Produce a concise Chinese brief and, when useful, structured JSON.

## Commands

Run from the skill directory or pass absolute paths:

```bash
node scripts/scan.mjs --topic "AI 编程工具" --keywords "Claude Code,Cursor,OpenAI Codex" --window-hours 24 --sources rss,search_rss,hacker_news,duckduckgo_lite --limit 80 > /tmp/ai-hot-candidates.json
node scripts/normalize.mjs /tmp/ai-hot-candidates.json > /tmp/ai-hot-normalized.json
node scripts/dedupe.mjs /tmp/ai-hot-normalized.json > /tmp/ai-hot-groups.json
node scripts/rank.mjs /tmp/ai-hot-groups.json > /tmp/ai-hot-ranked.json
node scripts/render-brief.mjs /tmp/ai-hot-ranked.json > /tmp/ai-hot-brief.md
```

For quick tests:

```bash
node scripts/scan.mjs --help
node scripts/dedupe.mjs --self-test
node scripts/rank.mjs --self-test
```

## Source Policy

Default no-key sources:

- `rss`: official/product RSS and Atom feeds.
- `search_rss`: Bing News, Google News, and arXiv RSS/API query templates.
- `hacker_news`: public Firebase API.
- `duckduckgo_lite`: public lightweight search result page.
- `sogou_weixin`: public Weixin search page, best-effort.
- `bilibili`: public video search, best-effort.
- `weibo_hot`: public hot-band endpoint, best-effort.

Optional sources:

- `searxng`: only when the user provides an instance URL.
- `x`: only when the user explicitly provides a TwitterAPI.io key or asks to use a configured X/Twitter source. Do not read `.env` automatically.

See `references/source-strategy.md` and `references/collector-playbook.md` before changing source selection.

## Analysis Contract

After ranking, analyze each selected group with this schema:

```json
{
  "groupKey": "string",
  "isRelevant": true,
  "eventType": "model_release | product_update | funding | acquisition | open_source | paper | community_signal | tutorial | noise",
  "confidence": "high | medium | low",
  "heatScore": 0,
  "spoofRisk": "high | medium | low",
  "notificationLevel": "immediate | digest | none",
  "evidenceGrade": "A | B | C | D",
  "summary": "中文摘要",
  "evidenceNotes": ["关键证据与判断理由"]
}
```

Use the bundled score as a prior, not as the final answer. Override it when the content, sources, or verification result justify it.

## Safety Boundaries

- Do not require the local backend service.
- Do not read or print `.env`, API keys, SMTP credentials, cookies, or private tokens.
- Do not bypass paywalls, login walls, platform anti-abuse controls, or robots-like restrictions.
- Treat single-source community claims as unconfirmed until verified.
- Keep final output in Chinese unless the user asks otherwise.

## Output Expectations

For a normal hotspot scan, include:

- Top hotspots ordered by actionability.
- Each hotspot's confidence, heat, spoof risk, evidence grade, and source links.
- A short "为什么值得看" paragraph.
- A "需要继续核验" list for weak or contradictory evidence.
- A short machine-readable JSON block if the user may pass results to another agent.
