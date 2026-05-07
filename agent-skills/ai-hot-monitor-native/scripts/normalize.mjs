#!/usr/bin/env node
import fs from 'node:fs/promises';
import process from 'node:process';

const trackingParams = new Set(['fbclid', 'gclid', 'igshid', 'spm', 'from', 'ref']);

function usage() {
  return `Usage: node scripts/normalize.mjs <scan-json-file>

Reads scan output from a file or stdin and writes normalized candidate JSON.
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

function cleanText(value) {
  return String(value ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUrl(value) {
  try {
    const url = new URL(value);
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith('utm_') || trackingParams.has(key)) {
        url.searchParams.delete(key);
      }
    }
    url.hostname = url.hostname.toLowerCase();
    const text = url.toString();
    return text.endsWith('/') && url.pathname !== '/' ? text.slice(0, -1) : text;
  } catch {
    return String(value ?? '').trim();
  }
}

function normalizeTitle(value) {
  return cleanText(value)
    .replace(/\s[-|]\s(?:YouTube|Hacker News|Google News|Bing News)$/i, '')
    .trim();
}

function normalizeItem(item, index) {
  const url = normalizeUrl(item.url);
  const title = normalizeTitle(item.title);
  const content = cleanText(item.content);
  return {
    id: item.id || `candidate_${index + 1}`,
    topic: cleanText(item.topic),
    platform: cleanText(item.platform || 'unknown'),
    sourceName: cleanText(item.sourceName || item.platform || 'unknown'),
    sourceType: cleanText(item.sourceType || 'search'),
    authorityLevel: cleanText(item.authorityLevel || 'community'),
    url,
    normalizedUrl: url.toLowerCase(),
    title,
    normalizedTitle: title.toLowerCase(),
    content,
    publishedAt: cleanText(item.publishedAt) || undefined,
    collectedAt: cleanText(item.collectedAt) || new Date().toISOString(),
    keyword: cleanText(item.keyword) || undefined,
    engagement: item.engagement && typeof item.engagement === 'object' ? item.engagement : {},
    score: Number.isFinite(item.score) ? item.score : 0,
    raw: item.raw && typeof item.raw === 'object' ? item.raw : {},
  };
}

async function main() {
  if (process.argv.includes('--help')) {
    process.stdout.write(usage());
    return;
  }
  const input = await readInput(process.argv[2]);
  const items = Array.isArray(input.items) ? input.items : [];
  process.stdout.write(`${JSON.stringify({
    topic: input.topic,
    keywords: Array.isArray(input.keywords) ? input.keywords : [],
    windowHours: input.windowHours,
    generatedAt: input.generatedAt || new Date().toISOString(),
    items: items.map(normalizeItem).filter((item) => item.title && item.url),
    errors: Array.isArray(input.errors) ? input.errors : [],
  }, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
