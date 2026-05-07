#!/usr/bin/env node
import fs from 'node:fs/promises';
import process from 'node:process';

function usage() {
  return `Usage: node scripts/rank.mjs <groups-json-file>

Options:
  --self-test   Run a small deterministic test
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

function authorityScore(levels) {
  if (levels.includes('official')) return 35;
  if (levels.includes('trusted')) return 26;
  return 12;
}

function recencyScore(group) {
  const value = group.firstSeenAt || group.lastSeenAt;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return 8;
  const hours = Math.max(0, (Date.now() - parsed) / 3600000);
  if (hours <= 6) return 25;
  if (hours <= 24) return 19;
  if (hours <= 72) return 12;
  return 5;
}

function crossSourceScore(group) {
  const platforms = group.platforms?.length ?? 0;
  const sources = new Set((group.items ?? []).map((item) => item.sourceName).filter(Boolean)).size;
  return Math.min(20, Math.max(platforms * 6, sources * 4));
}

function engagementScore(group) {
  let score = 0;
  for (const item of group.items ?? []) {
    const engagement = item.engagement || {};
    const numeric = Object.values(engagement).filter((value) => typeof value === 'number');
    const sum = numeric.reduce((total, value) => total + Math.max(0, value), 0);
    score += Math.min(8, Math.log10(sum + 1) * 2);
  }
  return Math.min(10, score);
}

function keywordScore(group) {
  const keywords = group.keywords ?? [];
  if (keywords.length === 0) return 0;
  const title = String(group.title ?? '').toLowerCase();
  return keywords.some((keyword) => title.includes(String(keyword).toLowerCase())) ? 10 : 5;
}

function evidenceGrade(group) {
  const levels = group.authorityLevels ?? [];
  const platformCount = group.platforms?.length ?? 0;
  if (levels.includes('official') && platformCount >= 2) return 'A';
  if (levels.includes('official') || (levels.includes('trusted') && platformCount >= 2)) return 'B';
  if (platformCount >= 2) return 'C';
  return 'D';
}

export function rank(input) {
  return (Array.isArray(input.groups) ? input.groups : [])
    .map((group) => {
      const sourceAuthorityScore = authorityScore(group.authorityLevels ?? []);
      const freshnessScore = recencyScore(group);
      const sourceSpreadScore = crossSourceScore(group);
      const socialScore = engagementScore(group);
      const titleKeywordScore = keywordScore(group);
      const preHeatScore = Math.round(Math.min(100, sourceAuthorityScore + freshnessScore + sourceSpreadScore + socialScore + titleKeywordScore));
      const grade = evidenceGrade(group);
      const needsAgentVerification = (
        grade === 'D' ||
        (preHeatScore >= 65 && !(group.authorityLevels ?? []).some((level) => level === 'official' || level === 'trusted')) ||
        (group.platforms?.length ?? 0) <= 1
      );
      return {
        ...group,
        preHeatScore,
        sourceAuthorityScore,
        recencyScore: freshnessScore,
        crossSourceScore: sourceSpreadScore,
        engagementScore: Math.round(socialScore),
        keywordScore: titleKeywordScore,
        evidenceGradePrior: grade,
        needsAgentVerification,
      };
    })
    .sort((left, right) => right.preHeatScore - left.preHeatScore);
}

function selfTest() {
  const result = rank({
    groups: [
      { title: 'Official update', authorityLevels: ['official'], platforms: ['rss', 'search_rss'], keywords: ['update'], items: [{ sourceName: 'A', engagement: { comments: 20 } }], firstSeenAt: new Date().toISOString() },
      { title: 'Random rumor', authorityLevels: ['community'], platforms: ['weibo_hot'], keywords: ['rumor'], items: [{ sourceName: 'B', engagement: { rawHot: 1000 } }], firstSeenAt: new Date().toISOString() },
    ],
  });
  if (result[0].title !== 'Official update' || result[0].evidenceGradePrior !== 'A') {
    throw new Error('rank self-test failed');
  }
  process.stdout.write('rank self-test passed\n');
}

async function main() {
  if (process.argv.includes('--help')) {
    process.stdout.write(usage());
    return;
  }
  if (process.argv.includes('--self-test')) {
    selfTest();
    return;
  }
  const input = await readInput(process.argv[2]);
  process.stdout.write(`${JSON.stringify({
    topic: input.topic,
    keywords: input.keywords,
    generatedAt: input.generatedAt || new Date().toISOString(),
    groups: rank(input),
    errors: Array.isArray(input.errors) ? input.errors : [],
  }, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
