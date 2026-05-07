import type { RawCandidate, SourceAuthorityLevel } from '../../shared/types.js';
import { evaluateCandidateFreshness } from '../collector/freshness.js';

export type EvidenceGrade = 'A' | 'B' | 'C' | 'D';

export interface CandidateSignalScores {
  freshnessScore: number;
  relevanceScore: number;
  credibilityScore: number;
  momentumScore: number;
  coverageScore: number;
  noveltyScore: number;
  riskScore: number;
  evidenceStrengthScore: number;
  evidenceGrade: EvidenceGrade;
  preAnalysisScore: number;
}

export interface GroupSignalScores extends CandidateSignalScores {
  platforms: string[];
  sourceTypes: string[];
  authorityLevels: string[];
  candidateCount: number;
}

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

const riskTerms = [
  'rumor',
  'rumour',
  'leak',
  'leaked',
  'unconfirmed',
  'just heard',
  'free',
  'crack',
  'mirror',
  '据传',
  '爆料',
  '泄露',
  '破解',
  '免费',
  '镜像',
  '内测资格',
];

const lowNoveltyTerms = [
  'recap',
  'roundup',
  'summary',
  'explained',
  'tutorial',
  '解读',
  '教程',
  '汇总',
  '盘点',
];

function clampSignalScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function numberFromRecord(
  record: Record<string, unknown> | undefined,
  key: string,
): number | undefined {
  const value = record?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function recordFromUnknown(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringFromRecord(
  record: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function xReliability(candidate: RawCandidate): Record<string, unknown> | undefined {
  return recordFromUnknown(candidate.rawJson.reliability);
}

function candidateText(candidate: RawCandidate): string {
  return `${candidate.title}\n${candidate.content}`.toLowerCase();
}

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

function freshnessSignalScore(candidate: RawCandidate, now: Date): number {
  const freshness = evaluateCandidateFreshness(candidate.publishedAt, now);
  const status = candidate.freshnessStatus ?? freshness.status;
  const ageHours = freshness.ageHours ?? Number.POSITIVE_INFINITY;

  if (status === 'fresh' && ageHours <= 1) return 100;
  if (status === 'fresh' && ageHours <= 6) return 85;
  if (status === 'fresh') return 65;
  if (status === 'late') return 35;
  return 0;
}

function relevanceSignalScore(candidate: RawCandidate): number {
  const keywordValue =
    typeof candidate.rawJson.keywordValue === 'string'
      ? candidate.rawJson.keywordValue.trim().toLowerCase()
      : '';
  const text = candidateText(candidate);

  if (keywordValue && candidate.title.toLowerCase().includes(keywordValue)) {
    return 95;
  }

  if (keywordValue && text.includes(keywordValue)) {
    return 80;
  }

  return aiSignalTerms.some((term) => text.includes(term)) ? 55 : 25;
}

function credibilitySignalScore(candidate: RawCandidate): number {
  const reliability = xReliability(candidate);
  const reliabilityScore = numberFromRecord(reliability, 'score');
  if (reliabilityScore !== undefined) {
    return clampSignalScore(reliabilityScore);
  }

  if (candidate.sourceType === 'official' || candidate.authorityLevel === 'official') {
    return 95;
  }

  if (candidate.authorityLevel === 'trusted') {
    return 75;
  }

  if (candidate.sourceType === 'search') {
    return 55;
  }

  return 45;
}

function evidenceStrengthScore(candidate: RawCandidate): number {
  const reliability = xReliability(candidate);
  const evidenceLevel = stringFromRecord(reliability, 'evidenceLevel');

  if (evidenceLevel === 'official_link') return 100;
  if (evidenceLevel === 'external_link') return 70;
  if (evidenceLevel === 'text_only') return 25;
  if (candidate.sourceType === 'official' || candidate.authorityLevel === 'official') return 95;
  if (candidate.authorityLevel === 'trusted') return 75;
  if (candidate.sourceType === 'search') return 55;
  return 35;
}

function momentumSignalScore(candidate: RawCandidate, now: Date): number {
  const engagement = candidate.engagementJson;
  const explicitScore =
    numberFromRecord(engagement, 'velocityScore') ??
    numberFromRecord(engagement, 'momentumScore') ??
    numberFromRecord(engagement, 'xQualityScore') ??
    numberFromRecord(engagement, 'priorityScore');

  if (explicitScore !== undefined) {
    return clampSignalScore(explicitScore);
  }

  return clampSignalScore(engagementVelocityScore(candidate, now) * 4);
}

function noveltySignalScore(candidate: RawCandidate): number {
  const text = candidateText(candidate);
  return lowNoveltyTerms.some((term) => text.includes(term)) ? 35 : 65;
}

function riskSignalScore(candidate: RawCandidate): number {
  const text = candidateText(candidate);
  let score = 0;

  for (const term of riskTerms) {
    if (text.includes(term)) {
      score += 25;
    }
  }

  const reliability = xReliability(candidate);
  if (
    candidate.platform === 'x' &&
    stringFromRecord(reliability, 'evidenceLevel') === 'text_only'
  ) {
    score += 15;
  }

  const controversyScore = numberFromRecord(candidate.engagementJson, 'controversyScore') ?? 0;
  if (controversyScore >= 70) {
    score += 15;
  }

  return clampSignalScore(score);
}

function evidenceGradeForScores(
  candidate: RawCandidate,
  scores: {
    credibilityScore: number;
    evidenceStrengthScore: number;
    riskScore: number;
  },
): EvidenceGrade {
  const reliability = xReliability(candidate);
  const evidenceLevel = stringFromRecord(reliability, 'evidenceLevel');
  const trustTier = stringFromRecord(reliability, 'sourceTrustTier');

  if (
    candidate.sourceType === 'official' ||
    candidate.authorityLevel === 'official' ||
    evidenceLevel === 'official_link' ||
    trustTier === 'official'
  ) {
    return scores.riskScore >= 70 ? 'B' : 'A';
  }

  if (
    scores.evidenceStrengthScore >= 70 &&
    scores.credibilityScore >= 65 &&
    scores.riskScore < 70
  ) {
    return 'B';
  }

  if (scores.credibilityScore >= 55 && scores.riskScore < 70) {
    return 'C';
  }

  return 'D';
}

function gradeRank(grade: EvidenceGrade): number {
  return grade === 'A' ? 4 : grade === 'B' ? 3 : grade === 'C' ? 2 : 1;
}

function bestEvidenceGrade(grades: EvidenceGrade[]): EvidenceGrade {
  return grades.reduce<EvidenceGrade>(
    (best, grade) => (gradeRank(grade) > gradeRank(best) ? grade : best),
    'D',
  );
}

function average(values: number[]): number {
  return values.length === 0
    ? 0
    : values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function scoreCandidateSignals(
  candidate: RawCandidate,
  now = new Date(),
): CandidateSignalScores {
  const freshnessScore = freshnessSignalScore(candidate, now);
  const relevanceScore = relevanceSignalScore(candidate);
  const credibilityScore = credibilitySignalScore(candidate);
  const momentumScore = momentumSignalScore(candidate, now);
  const coverageScore = 20;
  const noveltyScore = noveltySignalScore(candidate);
  const riskScore = riskSignalScore(candidate);
  const evidenceStrength = evidenceStrengthScore(candidate);
  const evidenceGrade = evidenceGradeForScores(candidate, {
    credibilityScore,
    evidenceStrengthScore: evidenceStrength,
    riskScore,
  });
  const preAnalysisScore = clampSignalScore(
    relevanceScore * 0.22 +
    credibilityScore * 0.2 +
    momentumScore * 0.18 +
    freshnessScore * 0.15 +
    coverageScore * 0.12 +
    noveltyScore * 0.08 -
    riskScore * 0.15,
  );

  return {
    freshnessScore,
    relevanceScore,
    credibilityScore,
    momentumScore,
    coverageScore,
    noveltyScore,
    riskScore,
    evidenceStrengthScore: evidenceStrength,
    evidenceGrade,
    preAnalysisScore,
  };
}

export function scoreGroupSignals(
  items: RawCandidate[],
  now = new Date(),
): GroupSignalScores {
  if (items.length === 0) {
    return {
      freshnessScore: 0,
      relevanceScore: 0,
      credibilityScore: 0,
      momentumScore: 0,
      coverageScore: 0,
      noveltyScore: 0,
      riskScore: 0,
      evidenceStrengthScore: 0,
      evidenceGrade: 'D',
      preAnalysisScore: 0,
      platforms: [],
      sourceTypes: [],
      authorityLevels: [],
      candidateCount: 0,
    };
  }

  const candidateSignals = items.map((item) => scoreCandidateSignals(item, now));
  const platforms = Array.from(new Set(items.map((item) => item.platform ?? 'unknown')));
  const sourceTypes = Array.from(new Set(items.map((item) => item.sourceType)));
  const authorityLevels = Array.from(
    new Set(items.map((item) => item.authorityLevel ?? 'community')),
  );
  const hasOfficial =
    sourceTypes.includes('official') ||
    authorityLevels.includes('official') ||
    candidateSignals.some((signals) => signals.evidenceGrade === 'A');
  const coverageScore = clampSignalScore(
    25 +
    Math.max(0, platforms.length - 1) * 35 +
    Math.min(10, Math.max(0, items.length - 1) * 5) +
    (hasOfficial ? 20 : 0),
  );
  const maxCandidateScore = Math.max(
    ...candidateSignals.map((signals) => signals.preAnalysisScore),
  );
  const riskScore = Math.max(...candidateSignals.map((signals) => signals.riskScore));
  const preAnalysisScore = clampSignalScore(
    maxCandidateScore + coverageScore * 0.12 - riskScore * 0.05,
  );

  return {
    freshnessScore: Math.round(average(candidateSignals.map((signals) => signals.freshnessScore))),
    relevanceScore: Math.round(average(candidateSignals.map((signals) => signals.relevanceScore))),
    credibilityScore: Math.round(
      Math.max(...candidateSignals.map((signals) => signals.credibilityScore)),
    ),
    momentumScore: Math.round(Math.max(...candidateSignals.map((signals) => signals.momentumScore))),
    coverageScore,
    noveltyScore: Math.round(average(candidateSignals.map((signals) => signals.noveltyScore))),
    riskScore,
    evidenceStrengthScore: Math.round(
      Math.max(...candidateSignals.map((signals) => signals.evidenceStrengthScore)),
    ),
    evidenceGrade: bestEvidenceGrade(candidateSignals.map((signals) => signals.evidenceGrade)),
    preAnalysisScore,
    platforms,
    sourceTypes,
    authorityLevels,
    candidateCount: items.length,
  };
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
  const signalScore = scoreGroupSignals(items, now).preAnalysisScore;

  return Math.max(
    0,
    Math.min(100, Math.max(signalScore, baseScore + crossSourceBoost + officialBoost)),
  );
}
