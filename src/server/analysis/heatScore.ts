import type { RawCandidate, SourceAuthorityLevel } from '../../shared/types.js';
import { evaluateCandidateFreshness } from '../collector/freshness.js';

const aiSignalTerms = [
  'ai',
  '大模型',
  'llm',
  'gpt',
  'openai',
  'claude',
  'gemini',
  'deepseek',
  '智能体',
  'agent',
  'aigc',
  '推理',
  '开源模型',
];

const engagementWeights = new Map<string, number>([
  ['likes', 1],
  ['like', 1],
  ['reposts', 3],
  ['retweets', 3],
  ['shares', 3],
  ['comments', 4],
  ['replies', 4],
  ['quotes', 4],
  ['favorites', 2],
  ['coins', 2],
  ['danmaku', 2],
  ['views', 0.01],
  ['score', 0.5],
]);

function authorityScore(authorityLevel: SourceAuthorityLevel | undefined): number {
  if (authorityLevel === 'official') {
    return 30;
  }

  if (authorityLevel === 'trusted') {
    return 20;
  }

  return 10;
}

function recencyScore(candidate: RawCandidate, now: Date): number {
  const freshness = evaluateCandidateFreshness(candidate.publishedAt, now);
  const status = candidate.freshnessStatus ?? freshness.status;
  const ageHours = freshness.ageHours ?? Number.POSITIVE_INFINITY;

  if (status === 'late') {
    return 8;
  }

  if (status !== 'fresh') {
    return 0;
  }

  if (ageHours <= 1) {
    return 35;
  }

  if (ageHours <= 6) {
    return 30;
  }

  return 22;
}

function engagementVelocityScore(candidate: RawCandidate, now: Date): number {
  const freshness = evaluateCandidateFreshness(candidate.publishedAt, now);
  const ageHours = Math.max(1, freshness.ageHours ?? 24);
  const engagement = candidate.engagementJson ?? {};
  let weightedEngagement = 0;

  for (const [key, value] of Object.entries(engagement)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      continue;
    }

    weightedEngagement += value * (engagementWeights.get(key) ?? 0.5);
  }

  const velocity = weightedEngagement / ageHours;
  return Math.min(25, Math.log10(velocity + 1) * 10);
}

function keywordStrengthScore(candidate: RawCandidate): number {
  const keywordValue =
    typeof candidate.rawJson.keywordValue === 'string'
      ? candidate.rawJson.keywordValue.trim().toLowerCase()
      : '';
  const haystack = `${candidate.title}\n${candidate.content}`.toLowerCase();

  if (keywordValue && candidate.title.toLowerCase().includes(keywordValue)) {
    return 10;
  }

  if (keywordValue && haystack.includes(keywordValue)) {
    return 7;
  }

  return aiSignalTerms.some((term) => haystack.includes(term)) ? 6 : 0;
}

function collectorPriorityScore(candidate: RawCandidate): number {
  const rawScore = Number(candidate.score);
  if (!Number.isFinite(rawScore) || rawScore <= 0) {
    return 0;
  }

  return rawScore <= 1 ? rawScore * 10 : Math.min(10, rawScore / 10);
}

export function scoreCandidateHeat(candidate: RawCandidate, now = new Date()): number {
  const score =
    recencyScore(candidate, now) +
    authorityScore(candidate.authorityLevel) +
    engagementVelocityScore(candidate, now) +
    keywordStrengthScore(candidate) +
    collectorPriorityScore(candidate);

  return Math.max(0, Math.min(100, Math.round(score)));
}

export function scoreGroupHeat(items: RawCandidate[], now = new Date()): number {
  if (items.length === 0) {
    return 0;
  }

  const baseScore = Math.max(...items.map((item) => scoreCandidateHeat(item, now)));
  const platforms = new Set(items.map((item) => item.platform ?? 'unknown'));
  const authorities = new Set(items.map((item) => item.authorityLevel ?? 'community'));
  const crossSourceBoost = Math.min(15, Math.max(0, platforms.size - 1) * 8);
  const officialBoost = authorities.has('official') && platforms.size > 1 ? 5 : 0;

  return Math.max(0, Math.min(100, baseScore + crossSourceBoost + officialBoost));
}
