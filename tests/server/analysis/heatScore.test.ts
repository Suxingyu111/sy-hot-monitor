import { describe, expect, it } from 'vitest';
import {
  scoreCandidateHeat,
  scoreCandidateSignals,
  scoreGroupSignals,
  scoreGroupHeat,
} from '../../../src/server/analysis/heatScore';
import type { RawCandidate } from '../../../src/shared/types';

function candidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    sourceType: 'search',
    platform: 'search_rss',
    authorityLevel: 'community',
    url: 'https://example.com/news',
    title: 'OpenAI releases a new realtime model',
    content: 'OpenAI realtime model release for developers',
    publishedAt: '2026-05-04T11:00:00.000Z',
    collectedAt: '2026-05-04T12:00:00.000Z',
    score: 1,
    rawJson: { keywordValue: 'OpenAI' },
    ...overrides,
  };
}

describe('heat scoring', () => {
  const now = new Date('2026-05-04T12:00:00.000Z');

  it('scores fresh official high-engagement candidates above late community candidates', () => {
    const officialScore = scoreCandidateHeat(candidate({
      sourceType: 'official',
      platform: 'rss',
      authorityLevel: 'official',
      engagementJson: { likes: 2000, comments: 300, shares: 120 },
    }), now);
    const lateCommunityScore = scoreCandidateHeat(candidate({
      authorityLevel: 'community',
      publishedAt: '2026-05-03T05:00:00.000Z',
      freshnessStatus: 'late',
      engagementJson: { likes: 20, comments: 1 },
    }), now);

    expect(officialScore).toBeGreaterThan(lateCommunityScore);
    expect(officialScore).toBeGreaterThanOrEqual(70);
    expect(lateCommunityScore).toBeLessThan(60);
  });

  it('boosts groups with evidence from multiple platforms', () => {
    const singleSource = scoreGroupHeat([candidate()], now);
    const crossSource = scoreGroupHeat([
      candidate({ platform: 'search_rss', authorityLevel: 'trusted' }),
      candidate({
        platform: 'weibo_hot',
        url: 'https://weibo.com/detail/1',
        engagementJson: { likes: 500, reposts: 60, comments: 30 },
      }),
    ], now);

    expect(crossSource).toBeGreaterThan(singleSource);
  });

  it('grades official linked X evidence above viral text-only rumor signals', () => {
    const officialSignals = scoreCandidateSignals(candidate({
      platform: 'x',
      sourceType: 'community',
      authorityLevel: 'community',
      engagementJson: {
        likes: 120,
        retweets: 12,
        quotes: 4,
        views: 50000,
        reliabilityScore: 96,
        sourceTrustTier: 'official',
        momentumScore: 78,
        velocityScore: 82,
        priorityScore: 90,
      },
      rawJson: {
        keywordValue: 'OpenAI',
        reliability: {
          evidenceLevel: 'official_link',
          sourceTrustTier: 'official',
          score: 96,
        },
      },
    }), now);
    const rumorSignals = scoreCandidateSignals(candidate({
      platform: 'x',
      title: 'OpenAI GPT-6 leak is free on a mirror',
      content: 'Unconfirmed OpenAI GPT-6 leak free mirror access',
      engagementJson: {
        likes: 12000,
        retweets: 3000,
        replies: 2000,
        quotes: 500,
        views: 2_000_000,
        reliabilityScore: 35,
        sourceTrustTier: 'verified',
        momentumScore: 95,
        velocityScore: 96,
        priorityScore: 56,
      },
      rawJson: {
        keywordValue: 'OpenAI',
        reliability: {
          evidenceLevel: 'text_only',
          sourceTrustTier: 'verified',
          score: 35,
        },
      },
    }), now);

    expect(officialSignals.evidenceGrade).toBe('A');
    expect(officialSignals.credibilityScore).toBeGreaterThan(rumorSignals.credibilityScore);
    expect(rumorSignals.evidenceGrade).toBe('D');
    expect(rumorSignals.riskScore).toBeGreaterThanOrEqual(70);
    expect(officialSignals.preAnalysisScore).toBeGreaterThan(rumorSignals.preAnalysisScore);
  });

  it('summarizes group signal coverage and strongest evidence grade', () => {
    const signals = scoreGroupSignals([
      candidate({
        platform: 'x',
        rawJson: {
          keywordValue: 'OpenAI',
          reliability: {
            evidenceLevel: 'official_link',
            sourceTrustTier: 'official',
            score: 95,
          },
        },
      }),
      candidate({
        platform: 'search_rss',
        authorityLevel: 'trusted',
        url: 'https://news.example.com/openai-model',
      }),
    ], now);

    expect(signals.evidenceGrade).toBe('A');
    expect(signals.coverageScore).toBeGreaterThanOrEqual(60);
    expect(signals.platforms).toEqual(['x', 'search_rss']);
  });
});
