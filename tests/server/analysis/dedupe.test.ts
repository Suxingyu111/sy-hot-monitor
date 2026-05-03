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
});
