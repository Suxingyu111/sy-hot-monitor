#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import process from 'node:process';

function usage() {
  return `Usage: node scripts/dedupe.mjs <normalized-json-file>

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

function hash(value) {
  return crypto.createHash('sha1').update(value).digest('hex').slice(0, 16);
}

function words(value) {
  const matches = String(value ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu);
  return new Set(matches ?? []);
}

function jaccard(left, right) {
  const a = words(left);
  const b = words(right);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  return intersection / (a.size + b.size - intersection);
}

function bestTitle(items) {
  return [...items].sort((left, right) => {
    const authorityScore = (item) => item.authorityLevel === 'official' ? 3 : item.authorityLevel === 'trusted' ? 2 : 1;
    if (authorityScore(right) !== authorityScore(left)) return authorityScore(right) - authorityScore(left);
    return String(right.title).length - String(left.title).length;
  })[0]?.title ?? '未命名热点';
}

function itemIdentity(item) {
  return [
    item.normalizedUrl || item.url || '',
    item.platform || '',
    item.sourceName || '',
    item.title || '',
  ].join('\n').toLowerCase();
}

function pushUniqueItem(items, item) {
  const identity = itemIdentity(item);
  if (items.some((existing) => itemIdentity(existing) === identity)) {
    return;
  }
  items.push(item);
}

function addToGroups(groups, item) {
  const exact = groups.find((group) => group.items.some((existing) => existing.normalizedUrl === item.normalizedUrl));
  if (exact) {
    pushUniqueItem(exact.items, item);
    return;
  }
  const similar = groups.find((group) => {
    const sameKeyword = !item.keyword || group.keywords.includes(item.keyword);
    return sameKeyword && jaccard(group.title, item.title) >= 0.62;
  });
  if (similar) {
    pushUniqueItem(similar.items, item);
    if (item.keyword && !similar.keywords.includes(item.keyword)) similar.keywords.push(item.keyword);
    return;
  }
  groups.push({
    title: item.title,
    keywords: item.keyword ? [item.keyword] : [],
    items: [item],
  });
}

export function dedupe(input) {
  const groups = [];
  for (const item of Array.isArray(input.items) ? input.items : []) {
    addToGroups(groups, item);
  }
  return groups.map((group) => {
    const platforms = Array.from(new Set(group.items.map((item) => item.platform).filter(Boolean)));
    const authorityLevels = Array.from(new Set(group.items.map((item) => item.authorityLevel).filter(Boolean)));
    const sourceTypes = Array.from(new Set(group.items.map((item) => item.sourceType).filter(Boolean)));
    const title = bestTitle(group.items);
    return {
      groupKey: `group_${hash(`${title}\n${group.items.map((item) => item.normalizedUrl).sort().join('\n')}`)}`,
      title,
      keywords: Array.from(new Set(group.items.map((item) => item.keyword).filter(Boolean))),
      platforms,
      authorityLevels,
      sourceTypes,
      firstSeenAt: group.items.map((item) => item.publishedAt || item.collectedAt).sort()[0],
      lastSeenAt: group.items.map((item) => item.collectedAt).sort().at(-1),
      items: group.items,
    };
  });
}

function selfTest() {
  const result = dedupe({
    items: [
      { title: 'OpenAI releases new model', normalizedUrl: 'https://openai.com/a', platform: 'rss', authorityLevel: 'official', sourceType: 'official', keyword: 'OpenAI', collectedAt: '2026-01-01T00:00:00.000Z' },
      { title: 'OpenAI releases new model', normalizedUrl: 'https://openai.com/a', platform: 'search_rss', authorityLevel: 'trusted', sourceType: 'search', keyword: 'OpenAI', collectedAt: '2026-01-01T00:01:00.000Z' },
      { title: 'OpenAI releases new model', normalizedUrl: 'https://openai.com/a', platform: 'search_rss', authorityLevel: 'trusted', sourceType: 'search', keyword: 'OpenAI', collectedAt: '2026-01-01T00:02:00.000Z' },
      { title: 'Different topic', normalizedUrl: 'https://example.com/b', platform: 'rss', authorityLevel: 'community', sourceType: 'community', keyword: 'Other', collectedAt: '2026-01-01T00:02:00.000Z' },
    ],
  });
  if (result.length !== 2 || result[0].items.length !== 2) {
    throw new Error('dedupe self-test failed');
  }
  process.stdout.write('dedupe self-test passed\n');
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
    groups: dedupe(input),
    errors: Array.isArray(input.errors) ? input.errors : [],
  }, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
