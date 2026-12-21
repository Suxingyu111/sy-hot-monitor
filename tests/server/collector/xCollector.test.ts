import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createConfiguredXCollector,
  createXCollector,
} from '../../../src/server/collector/xCollector';
import type { SourceCollectInput } from '../../../src/server/collector/sourceCollector';
import type { SourceConfig } from '../../../src/shared/types';

afterEach(() => {
  vi.unstubAllGlobals();
});

function xSource(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_x',
    name: 'X Early Signals',
    type: 'community',
    platform: 'x',
    url: 'x://recent-search',
    authorityLevel: 'community',
    scanIntervalMinutes: 15,
    configJson: {},
    cursorJson: {},
    errorCount: 0,
    lastErrorMessage: '',
    enabled: true,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

function collectInput(
  sourceOverrides: Partial<SourceConfig> = {},
): SourceCollectInput {
  return {
    source: xSource(sourceOverrides),
    keyword: {
      id: 'keyword_openai',
      value: 'OpenAI',
      matchMode: 'semantic',
      enabled: true,
      createdAt: '',
      updatedAt: '',
    },
    now: new Date('2026-05-04T00:05:00.000Z'),
    recentHours: 2,
  };
}

function sourceOnlyCollectInput(
  sourceOverrides: Partial<SourceConfig> = {},
): SourceCollectInput {
  return {
    ...collectInput(sourceOverrides),
    keyword: undefined,
  };
}

describe('X collector', () => {
  it('uses twitterapi.io time slices instead of cursor pagination when configured', async () => {
    const requestJson = vi
      .fn()
      .mockResolvedValueOnce({
        status: 'success',
        tweets: [],
        has_next_page: false,
        next_cursor: '',
      })
      .mockResolvedValueOnce({
        status: 'success',
        tweets: [
          {
            id: '151',
            url: 'https://x.com/OpenAI/status/151',
            text: 'OpenAI launches a new agent runtime',
            createdAt: 'Sun May 03 22:22:00 +0000 2026',
            retweetCount: 3,
            replyCount: 1,
            likeCount: 30,
            quoteCount: 1,
            viewCount: 3000,
            author: {
              id: 'u_openai',
              name: 'OpenAI',
              userName: 'OpenAI',
              isBlueVerified: true,
              followers: 10_000_000,
            },
          },
        ],
        has_next_page: true,
        next_cursor: 'unstable-twitter-cursor',
      });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['"{keyword}" (launch OR release)'],
          maxResults: 1,
          timeSlicedSearch: true,
          timeSliceMinutes: 15,
        },
      }),
    );

    expect(requestJson).toHaveBeenNthCalledWith(1, expect.objectContaining({
      query: '"OpenAI" (launch OR release) -filter:retweets since_time:1777845900 until_time:1777846800',
      queryType: 'Latest',
      cursor: '',
    }));
    expect(requestJson).toHaveBeenNthCalledWith(2, expect.objectContaining({
      query: '"OpenAI" (launch OR release) -filter:retweets since_time:1777846800 until_time:1777847700',
      queryType: 'Latest',
      cursor: '',
    }));
    expect(requestJson).toHaveBeenCalledTimes(2);
    expect(result.items.map((item) => item.externalId)).toEqual(['151']);
  });

  it('bisects crowded twitterapi.io time slices before accepting potentially truncated results', async () => {
    const crowdedTweets = Array.from({ length: 20 }, (_, index) => ({
      id: `crowded_${index}`,
      url: `https://x.com/noise/status/${index}`,
      text: 'OpenAI crowded slice placeholder',
      createdAt: 'Sun May 03 22:06:00 +0000 2026',
      author: {
        id: `u_noise_${index}`,
        name: 'Noise',
        userName: `noise_${index}`,
      },
    }));
    const requestJson = vi
      .fn()
      .mockResolvedValueOnce({
        status: 'success',
        tweets: crowdedTweets,
        has_next_page: false,
        next_cursor: '',
      })
      .mockResolvedValueOnce({
        status: 'success',
        tweets: [
          {
            id: '152',
            url: 'https://x.com/OpenAI/status/152',
            text: 'OpenAI releases a realtime coding update',
            createdAt: 'Sun May 03 22:06:30 +0000 2026',
            retweetCount: 5,
            replyCount: 2,
            likeCount: 50,
            quoteCount: 1,
            viewCount: 8000,
            author: {
              id: 'u_openai',
              name: 'OpenAI',
              userName: 'OpenAI',
              isBlueVerified: true,
              followers: 10_000_000,
            },
          },
        ],
        has_next_page: false,
        next_cursor: '',
      });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['"{keyword}" (launch OR release)'],
          maxResults: 1,
          timeSlicedSearch: true,
          timeSliceMinutes: 15,
          minTimeSliceMinutes: 1,
          timeSlicePageLimit: 20,
        },
      }),
    );

    expect(requestJson).toHaveBeenNthCalledWith(1, expect.objectContaining({
      query: '"OpenAI" (launch OR release) -filter:retweets since_time:1777845900 until_time:1777846800',
    }));
    expect(requestJson).toHaveBeenNthCalledWith(2, expect.objectContaining({
      query: '"OpenAI" (launch OR release) -filter:retweets since_time:1777845900 until_time:1777846350',
    }));
    expect(result.items.map((item) => item.externalId)).toEqual(['152']);
  });

  it('caps twitterapi.io requests per source scan even when time slicing would continue', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['"{keyword}"'],
          timeSlicedSearch: true,
          timeSliceMinutes: 15,
          windowHours: 2,
          maxApiRequestsPerScan: 3,
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledTimes(3);
    expect(result.items).toEqual([]);
    expect(result.nextCursor).toMatchObject({
      lastQueryAt: '2026-05-04T00:05:00.000Z',
      xApiRequestBudget: {
        scanStartedAt: '2026-05-04T00:05:00.000Z',
        limit: 3,
        remaining: 0,
        used: 3,
        exhausted: true,
      },
    });
  });

  it('carries the X API request budget across keyword collections for one source scan', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const firstResult = await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['"{keyword}" launch'],
          maxApiRequestsPerScan: 2,
        },
      }),
    );
    const secondResult = await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['"{keyword}" release', '"{keyword}" benchmark'],
          maxApiRequestsPerScan: 2,
        },
        cursorJson: firstResult.nextCursor ?? {},
      }),
    );

    expect(requestJson).toHaveBeenCalledTimes(2);
    expect(secondResult.nextCursor).toMatchObject({
      xApiRequestBudget: {
        scanStartedAt: '2026-05-04T00:05:00.000Z',
        limit: 2,
        remaining: 0,
        used: 2,
        exhausted: true,
      },
    });
  });

  it('limits the number of rendered X queries per collection when configured', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['"{keyword}" launch', '"{keyword}" release'],
          maxQueriesPerCollect: 1,
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledTimes(1);
    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: '"OpenAI" launch -filter:retweets since_time:1777845900',
    }));
  });

  it('collects source-only official account posts without requiring a configured keyword match', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '181',
          url: 'https://x.com/OpenAI/status/181',
          text: 'Introducing a faster realtime model for developers',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          retweetCount: 8,
          replyCount: 4,
          likeCount: 120,
          quoteCount: 2,
          viewCount: 24000,
          author: {
            id: 'u_openai',
            name: 'OpenAI',
            userName: 'OpenAI',
            isBlueVerified: true,
            followers: 10_000_000,
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      sourceOnlyCollectInput({
        configJson: {
          sourceOnly: true,
          mode: 'watchlist_accounts',
          accounts: [
            { handle: 'OpenAI', tier: 'official', domains: ['openai.com'] },
          ],
          requireLinks: false,
          excludeReplies: true,
          maxResults: 10,
          xQualityGate: {
            enabled: true,
            requireOriginalPost: true,
            officialBypass: true,
          },
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: '(from:OpenAI) -filter:retweets -is:reply since_time:1777845900',
    }));
    expect(result.items.map((item) => item.externalId)).toEqual(['181']);
    expect(result.items[0]?.rawJson.contentFilter).toEqual(expect.objectContaining({
      matched: true,
      mode: 'source_only',
      matchedTerms: [],
    }));
  });

  it('builds trusted account queries and attaches high reliability metadata for official linked posts', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '201',
          url: 'https://x.com/OpenAI/status/201',
          text: 'OpenAI announces Codex improvements https://t.co/official',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          retweetCount: 4,
          replyCount: 2,
          likeCount: 50,
          quoteCount: 1,
          viewCount: 12000,
          author: {
            id: 'u_openai',
            name: 'OpenAI',
            userName: 'OpenAI',
            isBlueVerified: true,
            followers: 10_000_000,
          },
          entities: {
            urls: [
              {
                expanded_url: 'https://openai.com/news/codex-update',
                display_url: 'openai.com/news/codex-update',
              },
            ],
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'trusted_accounts',
          accounts: [
            { handle: 'OpenAI', tier: 'official', domains: ['openai.com'] },
            { handle: '@AnthropicAI', tier: 'official', domains: ['anthropic.com'] },
            { handle: 'bad handle!', tier: 'official' },
          ],
          requireLinks: true,
          excludeReplies: true,
          language: 'en',
          maxResults: 10,
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: '(from:OpenAI OR from:AnthropicAI) "OpenAI" has:links -is:retweet -is:reply lang:en since_time:1777845900',
      queryType: 'Latest',
      cursor: '',
    }));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.engagementJson).toEqual(expect.objectContaining({
      reliabilityScore: expect.any(Number),
      sourceTrustTier: 'official',
      reliabilityLevel: 'high',
    }));
    expect(result.items[0]?.rawJson.reliability).toEqual(expect.objectContaining({
      provider: 'twitterapi.io',
      score: expect.any(Number),
      sourceTrustTier: 'official',
      evidenceLevel: 'official_link',
      matchedTrustedDomains: ['openai.com'],
      linkedDomains: ['openai.com'],
    }));
    expect((result.items[0]?.rawJson.reliability as { score: number }).score)
      .toBeGreaterThanOrEqual(85);
  });

  it('expands trusted account keyword aliases to avoid missing official product posts', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    await collector.collect(
      collectInput({
        configJson: {
          mode: 'trusted_accounts',
          accounts: [
            { handle: 'OpenAI', tier: 'official', domains: ['openai.com'] },
          ],
          keywordAliases: {
            OpenAI: ['ChatGPT', 'GPT', 'Codex'],
          },
          requireLinks: true,
          excludeReplies: true,
          language: 'en',
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: '(from:OpenAI) ("OpenAI" OR "ChatGPT" OR "GPT" OR "Codex") has:links -is:retweet -is:reply lang:en since_time:1777845900',
    }));
  });

  it('scores trusted non-official accounts high enough for analysis when they cite reliable links', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '251',
          url: 'https://x.com/sama/status/251',
          text: 'ChatGPT Advanced Account Security is now available https://t.co/openai',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          retweetCount: 10,
          replyCount: 5,
          likeCount: 120,
          quoteCount: 3,
          viewCount: 50000,
          author: {
            id: 'u_sama',
            name: 'Sam Altman',
            userName: 'sama',
            isBlueVerified: true,
            followers: 3_000_000,
          },
          entities: {
            urls: [
              {
                expanded_url: 'https://openai.com/news/account-security',
                display_url: 'openai.com/news/account-security',
              },
            ],
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'trusted_accounts',
          accounts: [
            { handle: 'sama', tier: 'staff', domains: ['openai.com'] },
          ],
          keywordAliases: {
            OpenAI: ['ChatGPT'],
          },
          requireLinks: true,
          excludeReplies: true,
          language: 'en',
          minAnalysisReliabilityScore: 65,
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: '(from:sama) ("OpenAI" OR "ChatGPT") has:links -is:retweet -is:reply lang:en since_time:1777845900',
    }));
    expect(result.items[0]?.rawJson.reliability).toEqual(expect.objectContaining({
      sourceTrustTier: 'staff',
      matchedTrustedDomains: ['openai.com'],
    }));
    expect((result.items[0]?.rawJson.reliability as { score: number }).score)
      .toBeGreaterThanOrEqual(65);
  });

  it('hardens discovery search with verification, link, reply, and retweet filters', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '301',
          url: 'https://x.com/random_ai/status/301',
          text: 'OpenAI rumor with a link https://t.co/noise',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          author: {
            id: 'u_random',
            name: 'Random AI',
            userName: 'random_ai',
            isBlueVerified: true,
            followers: 800,
          },
          entities: {
            urls: [
              {
                expanded_url: 'https://example.com/rumor',
                display_url: 'example.com/rumor',
              },
            ],
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'discovery_search',
          queryTemplates: ['{keyword}'],
          language: 'en',
          maxResults: 10,
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: 'OpenAI is:verified has:links -is:retweet -is:reply lang:en since_time:1777845900',
      queryType: 'Top',
      cursor: '',
    }));
    expect(result.items[0]?.rawJson.reliability).toEqual(expect.objectContaining({
      sourceTrustTier: 'verified',
      evidenceLevel: 'external_link',
      linkedDomains: ['example.com'],
    }));
    expect((result.items[0]?.rawJson.reliability as { score: number }).score)
      .toBeLessThan(65);
  });

  it('computes viral momentum without increasing reliability for untrusted posts', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '351',
          url: 'https://x.com/viral_ai/status/351',
          text: 'OpenAI rumor with a link https://t.co/noise',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          retweetCount: 4_000,
          replyCount: 3_000,
          likeCount: 20_000,
          quoteCount: 800,
          viewCount: 2_000_000,
          bookmarkCount: 900,
          author: {
            id: 'u_viral',
            name: 'Viral AI',
            userName: 'viral_ai',
            isBlueVerified: true,
            followers: 50_000,
          },
          entities: {
            urls: [
              {
                expanded_url: 'https://example.com/rumor',
                display_url: 'example.com/rumor',
              },
            ],
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'discovery_search',
          queryTemplates: ['{keyword}'],
          language: 'en',
          maxResults: 10,
        },
      }),
    );

    expect(result.items[0]?.rawJson.reliability).toEqual(expect.objectContaining({
      sourceTrustTier: 'verified',
    }));
    expect((result.items[0]?.rawJson.reliability as { score: number }).score)
      .toBeLessThan(65);
    expect(result.items[0]?.rawJson.momentum).toEqual(expect.objectContaining({
      score: expect.any(Number),
      velocityScore: expect.any(Number),
      engagementPattern: 'fast_spreading',
      minMomentumAnalysisScore: 85,
      minPriorityAnalysisScore: 55,
    }));
    expect(result.items[0]?.engagementJson).toEqual(expect.objectContaining({
      momentumScore: expect.any(Number),
      priorityScore: expect.any(Number),
    }));
    expect((result.items[0]?.rawJson.momentum as { score: number }).score)
      .toBeGreaterThanOrEqual(85);
    expect((result.items[0]?.engagementJson as { priorityScore: number }).priorityScore)
      .toBeLessThan(65);
  });

  it('marks reply-heavy engagement as high discussion controversy', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '352',
          url: 'https://x.com/argument_ai/status/352',
          text: 'OpenAI claim with lots of arguments https://t.co/noise',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          retweetCount: 30,
          replyCount: 2_000,
          likeCount: 120,
          quoteCount: 40,
          viewCount: 120_000,
          author: {
            id: 'u_argument',
            name: 'Argument AI',
            userName: 'argument_ai',
            isBlueVerified: true,
            followers: 20_000,
          },
          entities: {
            urls: [
              {
                expanded_url: 'https://example.com/claim',
                display_url: 'example.com/claim',
              },
            ],
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'discovery_search',
          queryTemplates: ['{keyword}'],
          language: 'en',
          maxResults: 10,
        },
      }),
    );

    expect(result.items[0]?.rawJson.momentum).toEqual(expect.objectContaining({
      controversyScore: expect.any(Number),
      engagementPattern: 'high_discussion',
    }));
    expect((result.items[0]?.rawJson.momentum as { controversyScore: number }).controversyScore)
      .toBeGreaterThanOrEqual(70);
  });

  it('collects recent search posts through twitterapi.io advanced search', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '101',
          url: 'https://x.com/OpenAI/status/101',
          text: 'OpenAI launches a new coding agent',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          retweetCount: 2,
          replyCount: 3,
          likeCount: 10,
          quoteCount: 4,
          viewCount: 1000,
          author: {
            id: 'u1',
            name: 'OpenAI',
            userName: 'OpenAI',
            isBlueVerified: true,
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['"{keyword}" (launch OR release)'],
          maxResults: 20,
        },
        cursorJson: {
          newestIdsByQuery: {
            '"OpenAI" (launch OR release) -is:retweet': '99',
          },
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: '"OpenAI" (launch OR release) -filter:retweets since_time:1777845900',
      queryType: 'Latest',
      cursor: '',
    }));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      sourceId: 'source_x',
      sourceType: 'community',
      platform: 'x',
      authorityLevel: 'community',
      externalId: '101',
      url: 'https://x.com/OpenAI/status/101',
      title: '@OpenAI: OpenAI launches a new coding agent',
      content: 'OpenAI launches a new coding agent',
      publishedAt: '2026-05-04T00:00:00.000Z',
      collectedAt: '2026-05-04T00:05:00.000Z',
      engagementJson: {
        retweets: 2,
        replies: 3,
        likes: 10,
        quotes: 4,
        views: 1000,
        authorUsername: 'OpenAI',
        authorVerified: true,
      },
      rawJson: expect.objectContaining({
        keywordId: 'keyword_openai',
        keywordValue: 'OpenAI',
      }),
    });
    expect(result.items[0]?.score).toBeGreaterThan(1);
    expect(result.nextCursor).toMatchObject({
      lastQueryAt: '2026-05-04T00:05:00.000Z',
      xApiRequestBudget: {
        scanStartedAt: '2026-05-04T00:05:00.000Z',
        limit: 30,
        remaining: 29,
        used: 1,
        exhausted: false,
      },
    });
  });

  it('drops low-attention global search posts when the x quality gate is enabled', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '501',
          url: 'https://x.com/noise/status/501',
          text: 'OpenAI random thought from a quiet account',
          createdAt: 'Sun May 03 23:00:00 +0000 2026',
          retweetCount: 1,
          replyCount: 0,
          likeCount: 2,
          quoteCount: 0,
          viewCount: 100,
          author: {
            id: 'u_noise',
            name: 'Noise',
            userName: 'noise',
            followers: 20,
          },
        },
        {
          id: '502',
          url: 'https://x.com/attention/status/502',
          text: 'OpenAI launches a new realtime agent feature',
          createdAt: 'Sun May 03 23:00:00 +0000 2026',
          retweetCount: 4,
          replyCount: 3,
          likeCount: 10,
          quoteCount: 1,
          viewCount: 500,
          author: {
            id: 'u_attention',
            name: 'Attention AI',
            userName: 'attention_ai',
            followers: 200,
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['{keyword}'],
          queryType: 'Top',
          maxResults: 10,
          xQualityGate: {
            enabled: true,
            minLikes: 10,
            minReposts: 5,
            minViews: 500,
            minAuthorFollowers: 100,
            requireOriginalPost: true,
          },
        },
      }),
    );

    expect(result.items.map((item) => item.externalId)).toEqual(['502']);
    expect(result.items[0]?.rawJson.xQuality).toEqual(expect.objectContaining({
      passed: true,
      tier: 'high_attention',
      metrics: expect.objectContaining({
        likes: 10,
        reposts: 5,
        views: 500,
        authorFollowers: 200,
      }),
    }));
    expect(result.items[0]?.engagementJson).toEqual(expect.objectContaining({
      xQualityScore: expect.any(Number),
      attentionTier: 'high_attention',
    }));
  });

  it('keeps original posts when twitterapi.io returns null retweeted_tweet', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '503',
          url: 'https://x.com/attention/status/503',
          text: 'OpenAI launches a new realtime agent feature',
          createdAt: 'Sun May 03 23:00:00 +0000 2026',
          retweetCount: 4,
          replyCount: 3,
          likeCount: 10,
          quoteCount: 1,
          viewCount: 500,
          inReplyToId: null,
          retweeted_tweet: null,
          author: {
            id: 'u_attention',
            name: 'Attention AI',
            userName: 'attention_ai',
            followers: 200,
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['{keyword}'],
          queryType: 'Top',
          maxResults: 10,
          xQualityGate: {
            enabled: true,
            minLikes: 10,
            minReposts: 5,
            minViews: 500,
            minAuthorFollowers: 100,
            requireOriginalPost: true,
          },
        },
      }),
    );

    expect(result.items.map((item) => item.externalId)).toEqual(['503']);
    expect(result.items[0]?.rawJson.xQuality).toEqual(expect.objectContaining({
      passed: true,
      tier: 'high_attention',
    }));
  });

  it('keeps early verified originals while dropping replies and retweets with the x quality gate', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '511',
          url: 'https://x.com/verified_ai/status/511',
          text: 'OpenAI early reply with strong metrics',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          retweetCount: 20,
          replyCount: 30,
          likeCount: 200,
          quoteCount: 5,
          viewCount: 50000,
          isReply: true,
          inReplyToId: '510',
          author: {
            id: 'u_verified',
            name: 'Verified AI',
            userName: 'verified_ai',
            isBlueVerified: true,
            followers: 50_000,
          },
        },
        {
          id: '512',
          url: 'https://x.com/verified_ai/status/512',
          text: 'OpenAI retweet with strong metrics',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          retweetCount: 20,
          replyCount: 30,
          likeCount: 200,
          quoteCount: 5,
          viewCount: 50000,
          retweeted_tweet: { id: 'original' },
          author: {
            id: 'u_verified',
            name: 'Verified AI',
            userName: 'verified_ai',
            isBlueVerified: true,
            followers: 50_000,
          },
        },
        {
          id: '513',
          url: 'https://x.com/verified_ai/status/513',
          text: 'OpenAI early original signal',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          retweetCount: 1,
          replyCount: 0,
          likeCount: 3,
          quoteCount: 0,
          viewCount: 200,
          author: {
            id: 'u_verified',
            name: 'Verified AI',
            userName: 'verified_ai',
            isBlueVerified: true,
            followers: 50_000,
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['{keyword}'],
          maxResults: 10,
          xQualityGate: {
            enabled: true,
            minLikes: 10,
            minReposts: 5,
            minViews: 500,
            minAuthorFollowers: 100,
            requireOriginalPost: true,
            earlyWindowMinutes: 30,
            earlyMinAuthorFollowers: 10000,
            earlyMinLikes: 3,
            earlyMinReposts: 1,
            earlyMinViews: 200,
          },
        },
      }),
    );

    expect(result.items.map((item) => item.externalId)).toEqual(['513']);
    expect(result.items[0]?.rawJson.xQuality).toEqual(expect.objectContaining({
      passed: true,
      tier: 'early_watch',
      reasons: expect.arrayContaining(['early_attention']),
    }));
  });

  it('allows official account originals through the configured x quality bypass', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '521',
          url: 'https://x.com/OpenAI/status/521',
          text: 'OpenAI release notes are live',
          createdAt: 'Sun May 03 23:00:00 +0000 2026',
          retweetCount: 0,
          replyCount: 0,
          likeCount: 1,
          quoteCount: 0,
          viewCount: 80,
          author: {
            id: 'u_openai',
            name: 'OpenAI',
            userName: 'OpenAI',
            isBlueVerified: true,
            followers: 10_000_000,
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'watchlist_accounts',
          accounts: [
            { handle: 'OpenAI', tier: 'official', domains: ['openai.com'] },
          ],
          requireLinks: false,
          excludeReplies: true,
          maxResults: 10,
          xQualityGate: {
            enabled: true,
            minLikes: 10,
            minReposts: 5,
            minViews: 500,
            minAuthorFollowers: 100,
            requireOriginalPost: true,
            officialBypass: true,
          },
        },
      }),
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.rawJson.xQuality).toEqual(expect.objectContaining({
      passed: true,
      tier: 'official_bypass',
      reasons: expect.arrayContaining(['official_bypass']),
    }));
  });

  it('applies configured search filters to domain-evidence recent searches', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['url:openai.com ("{keyword}" OR ChatGPT OR Codex)'],
          requireLinks: true,
          excludeReplies: true,
          requireVerified: true,
          language: 'en',
          maxResults: 20,
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: 'url:openai.com ("OpenAI" OR ChatGPT OR Codex) is:verified -filter:retweets -is:reply lang:en since_time:1777845900',
      queryType: 'Latest',
      cursor: '',
    }));
  });

  it('builds watchlist account queries and ignores invalid handles', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      data: [],
      meta: { result_count: 0 },
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'watchlist_accounts',
          accounts: ['OpenAI', 'sama', 'bad handle!'],
          maxResults: 10,
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: '(from:OpenAI OR from:sama) "OpenAI" -filter:retweets since_time:1777845900',
      queryType: 'Latest',
      cursor: '',
    }));
    expect(result).toMatchObject({
      items: [],
      nextCursor: {
        lastQueryAt: '2026-05-04T00:05:00.000Z',
        xApiRequestBudget: {
          scanStartedAt: '2026-05-04T00:05:00.000Z',
          limit: 30,
          remaining: 29,
          used: 1,
          exhausted: false,
        },
      },
    });
  });

  it('drops official watchlist posts that only match AI-related words but not the configured keyword', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '401',
          url: 'https://x.com/OpenAI/status/401',
          text: 'Introducing a new model today for developers',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          retweetCount: 80,
          replyCount: 20,
          likeCount: 1200,
          quoteCount: 12,
          viewCount: 250000,
          author: {
            id: 'u_openai',
            name: 'OpenAI',
            userName: 'OpenAI',
            isBlueVerified: true,
            followers: 10_000_000,
            createdAt: 'Mon Dec 01 00:00:00 +0000 2015',
          },
        },
        {
          id: '402',
          url: 'https://x.com/OpenAIDevs/status/402',
          text: "@sama Can't wait",
          createdAt: 'Mon May 04 00:01:00 +0000 2026',
          retweetCount: 1,
          replyCount: 1,
          likeCount: 3,
          quoteCount: 0,
          viewCount: 200,
          author: {
            id: 'u_openai_devs',
            name: 'OpenAI Developers',
            userName: 'OpenAIDevs',
            isBlueVerified: true,
            followers: 900_000,
          },
        },
        {
          id: '403',
          url: 'https://x.com/OpenAI/status/403',
          text: 'OpenAI introduces a new model today for developers',
          createdAt: 'Mon May 04 00:02:00 +0000 2026',
          retweetCount: 80,
          replyCount: 20,
          likeCount: 1200,
          quoteCount: 12,
          viewCount: 250000,
          author: {
            id: 'u_openai',
            name: 'OpenAI',
            userName: 'OpenAI',
            isBlueVerified: true,
            followers: 10_000_000,
            createdAt: 'Mon Dec 01 00:00:00 +0000 2015',
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'watchlist_accounts',
          accounts: [
            { handle: 'OpenAI', tier: 'official', domains: ['openai.com'] },
            { handle: 'OpenAIDevs', tier: 'official', domains: ['developers.openai.com'] },
          ],
          requireLinks: false,
          excludeReplies: false,
          minStoreReliabilityScore: 20,
          minAnalysisReliabilityScore: 60,
          maxResults: 80,
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: '(from:OpenAI OR from:OpenAIDevs) "OpenAI" -filter:retweets since_time:1777845900',
      queryType: 'Latest',
      cursor: '',
    }));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.externalId).toBe('403');
    expect(result.items[0]?.rawJson).toMatchObject({
      keywordId: 'keyword_openai',
      keywordValue: 'OpenAI',
    });
    expect(result.items[0]?.rawJson.reliability).toEqual(expect.objectContaining({
      sourceTrustTier: 'official',
      evidenceLevel: 'text_only',
      minStoreScore: 20,
      minAnalysisScore: 60,
    }));
    expect((result.items[0]?.rawJson.reliability as { score: number }).score)
      .toBeGreaterThanOrEqual(60);
  });

  it('drops keyword-driven x posts when the returned tweet text contains only aliases instead of the configured keyword', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [
        {
          id: '451',
          url: 'https://x.com/OpenAI/status/451',
          text: 'Join us later today for a live conversation',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          author: {
            id: 'u_openai',
            name: 'OpenAI',
            userName: 'OpenAI',
            isBlueVerified: true,
            followers: 10_000_000,
          },
        },
        {
          id: '452',
          url: 'https://x.com/OpenAI/status/452',
          text: 'Codex now helps developers review pull requests faster',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          author: {
            id: 'u_openai',
            name: 'OpenAI',
            userName: 'OpenAI',
            isBlueVerified: true,
            followers: 10_000_000,
          },
        },
        {
          id: '453',
          url: 'https://x.com/OpenAI/status/453',
          text: 'OpenAI now helps developers review pull requests faster',
          createdAt: 'Mon May 04 00:00:00 +0000 2026',
          author: {
            id: 'u_openai',
            name: 'OpenAI',
            userName: 'OpenAI',
            isBlueVerified: true,
            followers: 10_000_000,
          },
        },
      ],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'trusted_accounts',
          accounts: [
            { handle: 'OpenAI', tier: 'official', domains: ['openai.com'] },
          ],
          keywordAliases: {
            OpenAI: ['ChatGPT', 'Codex'],
          },
          requireLinks: false,
          excludeReplies: true,
        },
      }),
    );

    expect(result.items.map((item) => item.externalId)).toEqual(['453']);
    expect(result.items[0]?.rawJson.contentFilter).toEqual(expect.objectContaining({
      matched: true,
      matchedTerms: ['OpenAI'],
      mode: 'keyword',
    }));
  });

  it('honors configured watchlist reply and link filters when broader account sources request them', async () => {
    const requestJson = vi.fn().mockResolvedValue({
      status: 'success',
      tweets: [],
      has_next_page: false,
      next_cursor: '',
    });
    const collector = createXCollector({ requestJson });

    await collector.collect(
      collectInput({
        configJson: {
          mode: 'watchlist_accounts',
          accounts: ['OpenAI'],
          requireLinks: true,
          excludeReplies: true,
          maxResults: 10,
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledWith(expect.objectContaining({
      query: '(from:OpenAI) "OpenAI" has:links -filter:retweets -is:reply since_time:1777845900',
    }));
  });

  it('returns the existing cursor without requesting when watchlist accounts are empty', async () => {
    const requestJson = vi.fn();
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: { mode: 'watchlist_accounts', accounts: [] },
        cursorJson: { lastQueryAt: '2026-05-04T00:00:00.000Z' },
      }),
    );

    expect(requestJson).not.toHaveBeenCalled();
    expect(result).toEqual({
      items: [],
      nextCursor: { lastQueryAt: '2026-05-04T00:00:00.000Z' },
    });
  });

  it('uses twitterapi.io api key headers in the default requester', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: 'success', tweets: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const collector = createXCollector({ apiKey: 'twitterapi-secret' });

    await collector.collect(collectInput());

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('https://api.twitterapi.io/twitter/tweet/advanced_search?');
    expect(String(url)).toContain('query=OpenAI+-filter%3Aretweets+since_time%3A');
    expect(String(url)).toContain('queryType=Latest');
    expect(String(url)).toContain('cursor=');
    expect(init).toEqual({
      headers: {
        Accept: 'application/json',
        'X-API-Key': 'twitterapi-secret',
      },
      signal: expect.any(AbortSignal),
    });
  });

  it('throws a clear non-2xx error without exposing the twitterapi.io key', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      statusText: 'Too Many Requests twitterapi-secret',
    }));
    const collector = createXCollector({ apiKey: 'twitterapi-secret' });

    await expect(collector.collect(collectInput())).rejects.toThrow(
      'TwitterAPI.io request failed for /twitter/tweet/advanced_search: 429 Too Many Requests [redacted]',
    );
    await expect(collector.collect(collectInput())).rejects.not.toThrow('twitterapi-secret');
  });

  it('stops the source on confirmed shutdown without exposing the response body', async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      Response.json({ code: 'service_discontinued', message: 'twitterapi-test-key' }, { status: 410 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const collector = createXCollector({ apiKey: 'twitterapi-test-key' });

    await expect(
      collector.collect(
        collectInput({
          configJson: { mode: 'recent_search', queryTemplates: ['{keyword} launch', '{keyword} release'] },
        }),
      ),
    ).rejects.toMatchObject({
      message: 'TwitterAPI.io 已停服（HTTP 410 service_discontinued），本来源已停止后续查询',
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('keeps trying the next query when only one endpoint returns Gone', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ code: 'endpoint_removed' }, { status: 410 }))
      .mockResolvedValueOnce(Response.json({ tweets: [] }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await createXCollector({ apiKey: 'twitterapi-test-key' }).collect(
      collectInput({
        configJson: { mode: 'recent_search', queryTemplates: ['{keyword} launch', '{keyword} release'] },
      }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.items).toEqual([]);
  });

  it('preserves earlier successes and counts only the requests made before stopping', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ tweets: [] }))
      .mockResolvedValueOnce(Response.json({ code: 'service_discontinued' }, { status: 410 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await createXCollector({ apiKey: 'twitterapi-test-key' }).collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['{keyword} launch', '{keyword} release', '{keyword} demo'],
        },
      }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.nextCursor).toMatchObject({ xApiRequestBudget: { used: 2, exhausted: false } });
  });

  it('throws API-level twitterapi.io errors clearly', async () => {
    const collector = createXCollector({
      requestJson: vi.fn().mockResolvedValue({
        status: 'error',
        msg: 'invalid query',
      }),
    });

    await expect(collector.collect(collectInput())).rejects.toThrow(
      'TwitterAPI.io returned error for query "OpenAI -filter:retweets since_time:1777845900": invalid query',
    );
  });

  it('continues with later X queries when one twitterapi.io request fails', async () => {
    const requestJson = vi
      .fn()
      .mockRejectedValueOnce(new Error('TwitterAPI.io request failed for /twitter/tweet/advanced_search: fetch failed'))
      .mockResolvedValueOnce({
        status: 'success',
        tweets: [
          {
            id: '901',
            url: 'https://x.com/OpenAI/status/901',
            text: 'OpenAI Codex scanner reliability update https://t.co/openai',
            createdAt: 'Mon May 04 00:00:00 +0000 2026',
            retweetCount: 4,
            replyCount: 1,
            likeCount: 40,
            quoteCount: 0,
            viewCount: 10000,
            author: {
              id: 'u_openai',
              name: 'OpenAI',
              userName: 'OpenAI',
              isBlueVerified: true,
              followers: 10_000_000,
            },
            entities: {
              urls: [
                {
                  expanded_url: 'https://openai.com/news/scanner',
                  display_url: 'openai.com/news/scanner',
                },
              ],
            },
          },
        ],
        has_next_page: false,
        next_cursor: '',
      });
    const collector = createXCollector({ requestJson });

    const result = await collector.collect(
      collectInput({
        configJson: {
          mode: 'recent_search',
          queryTemplates: ['"{keyword}" launch', '"{keyword}" release'],
          requireLinks: true,
          excludeReplies: true,
          maxResults: 10,
        },
      }),
    );

    expect(requestJson).toHaveBeenCalledTimes(2);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.externalId).toBe('901');
  });

  it('throws when every X query fails', async () => {
    const requestJson = vi
      .fn()
      .mockRejectedValueOnce(new Error('first request failed'))
      .mockRejectedValueOnce(new Error('second request failed'));
    const collector = createXCollector({ requestJson });

    await expect(
      collector.collect(
        collectInput({
          configJson: {
            mode: 'recent_search',
            queryTemplates: ['"{keyword}" launch', '"{keyword}" release'],
          },
        }),
      ),
    ).rejects.toThrow('TwitterAPI.io 所有查询失败');
  });
});

describe('configured X collector', () => {
  it('keeps x registered as a source-aware failing collector without twitterapi.io api key', async () => {
    const collector = createConfiguredXCollector(undefined);

    expect(collector.platform).toBe('x');
    await expect(collector.collect(collectInput())).rejects.toThrow(
      'TWITTERAPI_IO_API_KEY 或 X_BEARER_TOKEN 未配置，X/Twitter 来源暂不可用',
    );
  });

  it('creates the real X collector when twitterapi.io api key is configured', async () => {
    const requestJson = vi.fn().mockResolvedValue({ status: 'success', tweets: [] });
    const collector = createConfiguredXCollector('twitterapi-secret', { requestJson });

    const result = await collector.collect(collectInput());

    expect(result).toMatchObject({
      items: [],
      nextCursor: {
        lastQueryAt: '2026-05-04T00:05:00.000Z',
        xApiRequestBudget: {
          scanStartedAt: '2026-05-04T00:05:00.000Z',
          limit: 30,
          remaining: 29,
          used: 1,
          exhausted: false,
        },
      },
    });
    expect(requestJson).toHaveBeenCalled();
  });
});
