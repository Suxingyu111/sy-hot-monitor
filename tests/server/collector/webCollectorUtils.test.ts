import { describe, expect, it } from 'vitest';
import { queryTemplates } from '../../../src/server/collector/webCollectorUtils';

describe('web collector utilities', () => {
  it('limits configured query templates per collect when requested', () => {
    expect(queryTemplates({
      maxQueriesPerCollect: 2,
      queryTemplates: ['one', 'two', 'three'],
    })).toEqual(['one', 'two']);
  });

  it('keeps a hard cap on query templates even when config is too broad', () => {
    expect(queryTemplates({
      queryTemplates: Array.from({ length: 25 }, (_, index) => `query-${index}`),
    })).toHaveLength(20);
  });
});
