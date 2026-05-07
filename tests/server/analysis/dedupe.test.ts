import { describe, expect, it } from 'vitest';
import { canonicalizeUrl, groupCandidates } from '../../../src/server/analysis/dedupe';
import type { RawCandidate } from '../../../src/shared/types';

const baseCandidate: RawCandidate = {
  topicId: 'topic_1',
  sourceType: 'search',
  url: 'https://example.com/news',
  title: 'OpenAI announces a new model update',
  content: 'Official update content',
  collectedAt: '2026-05-03T00:00:00.000Z',
  score: 0.9,
  rawJson: {},
};

describe('dedupe', () => {
  it('canonicalizes common tracking parameters', () => {
    expect(canonicalizeUrl('https://example.com/a?utm_source=x&id=1#section')).toBe(
      'https://example.com/a?id=1',
    );
    expect(canonicalizeUrl('https://example.com/a/?id=1&utm_source=x')).toBe(
      'https://example.com/a?id=1',
    );
    expect(canonicalizeUrl('https://m.example.com/a/?utm_source=x&id=1')).toBe(
      'https://example.com/a?id=1',
    );
  });

  it('groups candidates by canonical url and normalized title', () => {
    const groups = groupCandidates([
      baseCandidate,
      {
        ...baseCandidate,
        url: 'https://example.com/news?utm_campaign=launch',
        title: 'OpenAI announces new model update',
      },
      {
        ...baseCandidate,
        url: 'https://another.example.com/cursor',
        title: 'Cursor releases agent mode',
      },
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0].items).toHaveLength(2);
    expect(groups[0].title).toBe('OpenAI announces a new model update');
  });

  it('groups identical canonical urls even when sources use different titles', () => {
    const groups = groupCandidates([
      baseCandidate,
      {
        ...baseCandidate,
        url: 'https://m.example.com/news?utm_campaign=launch',
        title: 'A source-specific headline that still points to the same URL',
        platform: 'search_rss',
      },
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].items).toHaveLength(2);
    expect(groups[0].key).toBe('topic_1:url:https://example.com/news');
  });

  it('groups strongly similar titles across different source urls', () => {
    const groups = groupCandidates([
      {
        ...baseCandidate,
        url: 'https://openai.com/news/realtime-model',
        title: 'OpenAI launches realtime model for developers',
        platform: 'rss',
        authorityLevel: 'official',
      },
      {
        ...baseCandidate,
        url: 'https://news.example.com/openai-realtime-model',
        title: 'OpenAI launches realtime model developers',
        platform: 'search_rss',
        authorityLevel: 'trusted',
      },
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].items).toHaveLength(2);
  });

  it('groups candidates by explicit event claim keys before title similarity', () => {
    const groups = groupCandidates([
      {
        ...baseCandidate,
        url: 'https://x.com/OpenAI/status/9001',
        title: '@OpenAI: Introducing a faster realtime model',
        platform: 'x',
        rawJson: {
          claimKey: 'openai:released:realtime-model',
        },
      },
      {
        ...baseCandidate,
        url: 'https://news.example.com/ai-lab-update',
        title: 'AI lab ships developer latency improvements',
        platform: 'search_rss',
        rawJson: {
          claimKey: 'openai:released:realtime-model',
        },
      },
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].key).toBe('topic_1:claim:openai:released:realtime-model');
    expect(groups[0].items).toHaveLength(2);
  });

  it('infers claim groups from common subject action and object language', () => {
    const groups = groupCandidates([
      {
        ...baseCandidate,
        url: 'https://x.com/OpenAI/status/9100',
        title: '@OpenAI: OpenAI launches realtime model for developers',
        platform: 'x',
      },
      {
        ...baseCandidate,
        url: 'https://news.example.com/latency-improvements',
        title: 'OpenAI release brings realtime model latency improvements',
        platform: 'search_rss',
      },
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].key).toBe('topic_1:url:https://x.com/OpenAI/status/9100');
    expect(groups[0].items).toHaveLength(2);
  });
});
