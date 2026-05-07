#!/usr/bin/env node
import fs from 'node:fs/promises';
import process from 'node:process';

function usage() {
  return `Usage: node scripts/render-brief.mjs <ranked-json-file>

Renders a draft Chinese markdown brief from ranked groups. The agent should still
apply the confidence/heat/verification rubrics before presenting final claims.
`;
}

async function readInput(path) {
  if (!path || path === '-') {
    return JSON.parse(await new Promise((resolve, reject) => {
      let data = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => { data += chunk; });
      process.stdin.on('end', () => resolve(data));
      process.stdin.on('error', reject);
    }));
  }
  return JSON.parse(await fs.readFile(path, 'utf8'));
}

function firstSentence(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '暂无摘要，需阅读来源后判断。';
  return text.split(/(?<=[。.!?！？])\s/)[0].slice(0, 220);
}

function sourceLine(item) {
  return `- [${item.sourceName || item.platform || 'source'}](${item.url})：${item.title}`;
}

function uniqueItems(items) {
  const seen = new Set();
  const result = [];
  for (const item of items ?? []) {
    const key = `${item.url || ''}\n${item.sourceName || ''}\n${item.title || ''}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function renderGroup(group, index) {
  const topItems = uniqueItems(group.items).slice(0, 4);
  const verificationText = group.needsAgentVerification ? '需要补充核验' : '证据较完整';
  return `### ${index + 1}. ${group.title}

- 预热度：${group.preHeatScore ?? 'N/A'}
- 证据先验：${group.evidenceGradePrior ?? 'N/A'}
- 平台：${(group.platforms ?? []).join('、') || '未知'}
- 关键词：${(group.keywords ?? []).join('、') || '无'}
- 核验状态：${verificationText}
- 初步摘要：${firstSentence(topItems[0]?.content)}

关键来源：
${topItems.map(sourceLine).join('\n') || '- 暂无来源'}
`;
}

async function main() {
  if (process.argv.includes('--help')) {
    process.stdout.write(usage());
    return;
  }
  const input = await readInput(process.argv[2]);
  const groups = Array.isArray(input.groups) ? input.groups : [];
  const title = input.topic ? `# ${input.topic} 热点监控草稿` : '# AI 热点监控草稿';
  const body = groups.length > 0
    ? groups.slice(0, 12).map(renderGroup).join('\n')
    : '暂无候选热点。';
  const errors = Array.isArray(input.errors) && input.errors.length > 0
    ? `\n## 采集错误\n\n${input.errors.slice(0, 10).map((error) => `- ${error.source || 'source'}：${error.message || JSON.stringify(error)}`).join('\n')}\n`
    : '';

  process.stdout.write(`${title}

生成时间：${input.generatedAt || new Date().toISOString()}

> 这是脚本生成的预简报。最终可信度、热度、假冒风险和通知等级必须由 Agent 按 references 中的规则复核。

${body}
${errors}`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
