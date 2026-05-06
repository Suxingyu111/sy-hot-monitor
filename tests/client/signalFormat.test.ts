import { describe, expect, it } from 'vitest';
import { enrichmentMissingLabel } from '../../src/client/signalFormat';

describe('signalFormat', () => {
  it('explains that enrichment has not run yet', () => {
    expect(enrichmentMissingLabel(undefined)).toBe('尚未补采原文信息');
  });

  it('explains known enrichment missing reasons', () => {
    expect(enrichmentMissingLabel({
      status: 'metadata_missing',
      missingReasons: ['metadata_missing', 'fetch_timeout'],
    })).toBe('页面未暴露发布时间或作者；补采超时');
  });
});
