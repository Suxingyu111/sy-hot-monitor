import { describe, expect, it } from 'vitest';
import { evaluateCandidateFreshness } from '../../../src/server/collector/freshness';

describe('CandidateFreshnessPolicy', () => {
  const now = new Date('2026-05-04T12:00:00.000Z');

  it('classifies exact timestamps into fresh late and stale buckets', () => {
    expect(evaluateCandidateFreshness('2026-05-04T00:30:00.000Z', now)).toMatchObject({
      status: 'fresh',
      precision: 'exact',
    });
    expect(evaluateCandidateFreshness('2026-05-03T05:00:00.000Z', now)).toMatchObject({
      status: 'late',
      precision: 'exact',
    });
    expect(evaluateCandidateFreshness('2026-05-01T12:00:00.000Z', now)).toMatchObject({
      status: 'stale',
      precision: 'exact',
    });
  });

  it('keeps date-only values conservative and marks unknown dates', () => {
    expect(evaluateCandidateFreshness('2026-05-04', now)).toMatchObject({
      status: 'fresh',
      precision: 'date',
      publishedAt: '2026-05-04T23:59:59.999Z',
    });
    expect(evaluateCandidateFreshness(undefined, now)).toMatchObject({
      status: 'unknown',
      precision: 'unknown',
    });
  });
});
