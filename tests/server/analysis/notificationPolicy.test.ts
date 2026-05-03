import { describe, expect, it } from 'vitest';
import { decideNotificationLevel } from '../../../src/server/analysis/notificationPolicy';

describe('notification policy', () => {
  it('sends high confidence high relevance events immediately', () => {
    expect(
      decideNotificationLevel({
        isRelevant: true,
        confidence: 'high',
        heatScore: 90,
        spoofRisk: 'low',
        shouldNotify: true,
      }),
    ).toBe('immediate');
  });

  it('keeps unverified community buzz in digest', () => {
    expect(
      decideNotificationLevel({
        isRelevant: true,
        confidence: 'medium',
        heatScore: 80,
        spoofRisk: 'medium',
        shouldNotify: true,
      }),
    ).toBe('digest');
  });

  it('suppresses irrelevant or spoof-risky events', () => {
    expect(
      decideNotificationLevel({
        isRelevant: false,
        confidence: 'high',
        heatScore: 99,
        spoofRisk: 'low',
        shouldNotify: true,
      }),
    ).toBe('none');
  });
});
