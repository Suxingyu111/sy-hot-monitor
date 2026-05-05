import { describe, expect, it } from 'vitest';
import {
  scoreCandidateHeat,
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
});
