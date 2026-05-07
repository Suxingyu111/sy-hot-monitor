import { describe, expect, it } from 'vitest';
import { seedDefaultSources } from '../../../src/server/storage/defaultSources';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createSourcesRepository } from '../../../src/server/storage/sourcesRepository';

describe('default sources seeding', () => {
  it('creates the default source set only when sources are empty', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      seedDefaultSources(db);

      const sources = createSourcesRepository(db).list();

      expect(sources.map((source) => source.name)).toEqual([
        'OpenAI Blog RSS',
        'Google DeepMind Blog RSS',
        'Hugging Face Blog RSS',
        'Microsoft AI Blog RSS',
        'GitHub AI & ML Blog RSS',
        'Hacker News AI',
        'X/Twitter Early Signals',
        'X/Twitter Official Accounts',
        'X/Twitter Global Attention',
        'X/Twitter Verified Discovery',
        'X/Twitter Domain Evidence',
        'Bing News RSS Search',
        'Google News RSS Search',
        'Official AI Vendor News Search',
        'arXiv AI Search',
        'DuckDuckGo Lite Backfill',
        'Sogou Weixin Articles',
        'Bilibili AI Videos',
        'Weibo Hot Search',
      ]);
      expect(sources.map((source) => source.platform)).toEqual([
        'rss',
        'rss',
        'rss',
        'rss',
        'rss',
        'hacker_news',
        'x',
        'x',
        'x',
        'x',
        'x',
        'search_rss',
        'search_rss',
        'search_rss',
        'search_rss',
        'duckduckgo_lite',
        'sogou_weixin',
        'bilibili',
        'weibo_hot',
      ]);

      const openAiSource = sources.find((source) => source.name === 'OpenAI Blog RSS');
      expect(openAiSource?.url).toBe('https://openai.com/news/rss.xml');
      expect(openAiSource?.configJson.feedUrl).toBe('https://openai.com/news/rss.xml');

      const deepMindSource = sources.find((source) => source.name === 'Google DeepMind Blog RSS');
      expect(deepMindSource?.url).toBe('https://deepmind.google/blog/rss.xml');
      expect(deepMindSource?.configJson.feedUrl).toBe('https://deepmind.google/blog/rss.xml');

      const huggingFaceSource = sources.find((source) => source.name === 'Hugging Face Blog RSS');
      expect(huggingFaceSource?.url).toBe('https://huggingface.co/blog/feed.xml');
      expect(huggingFaceSource?.configJson.feedUrl).toBe('https://huggingface.co/blog/feed.xml');

      const microsoftSource = sources.find((source) => source.name === 'Microsoft AI Blog RSS');
      expect(microsoftSource?.configJson.feedUrl).toBe('https://blogs.microsoft.com/ai/feed/');

      const githubSource = sources.find((source) => source.name === 'GitHub AI & ML Blog RSS');
      expect(githubSource?.configJson.feedUrl).toBe('https://github.blog/ai-and-ml/feed/');

      expect(sources.every((source) => source.scanIntervalMinutes >= 60)).toBe(true);

      const hackerNewsSource = sources.find((source) => source.name === 'Hacker News AI');
      expect(hackerNewsSource?.configJson).toMatchObject({
        includeUpdates: true,
        lists: ['newstories', 'topstories'],
        maxItems: 30,
      });

      const xSource = sources.find((source) => source.name === 'X/Twitter Early Signals');
      expect(xSource).toMatchObject({
        enabled: true,
        platform: 'x',
        url: 'x://trusted-accounts',
        scanIntervalMinutes: 60,
      });
      expect(xSource?.configJson).toMatchObject({
        mode: 'trusted_accounts',
        windowHours: 24,
        maxResults: 50,
        pages: 1,
        timeSlicedSearch: false,
        maxApiRequestsPerScan: 12,
        maxQueriesPerCollect: 1,
        requireLinks: false,
        excludeReplies: true,
        minStoreReliabilityScore: 35,
        minAnalysisReliabilityScore: 65,
        minMomentumAnalysisScore: 75,
        minPriorityAnalysisScore: 50,
      });
      expect(xSource?.configJson.xQualityGate).toMatchObject({
        enabled: true,
        minLikes: 5,
        minReposts: 2,
        minViews: 300,
        minAuthorFollowers: 100,
        requireOriginalPost: true,
        officialBypass: true,
      });
      expect(xSource?.configJson.keywordAliases).toBeUndefined();
      expect(xSource?.configJson.contentKeywords).toBeUndefined();
      expect(xSource?.configJson.accounts).toEqual(expect.arrayContaining([
        expect.objectContaining({
          handle: 'OpenAI',
          tier: 'official',
          domains: ['openai.com'],
        }),
        expect.objectContaining({
          handle: 'AnthropicAI',
          tier: 'official',
          domains: ['anthropic.com'],
        }),
        expect.objectContaining({
          handle: 'sama',
          tier: 'staff',
        }),
        expect.objectContaining({
          handle: 'TechCrunch',
          tier: 'media',
        }),
        expect.objectContaining({
          handle: 'MIT_CSAIL',
          tier: 'research',
        }),
        expect.objectContaining({
          handle: 'karpathy',
          tier: 'trusted',
        }),
        expect.objectContaining({
          handle: 'OpenAIDevs',
          tier: 'official',
        }),
        expect.objectContaining({
          handle: 'deepseek_ai',
          tier: 'official',
        }),
      ]));
      expect(
        (xSource?.configJson.accounts as Array<{ tier: string }>).some(
          (account) => account.tier !== 'official',
        ),
      ).toBe(true);

      const xOfficialSource = sources.find((source) => source.name === 'X/Twitter Official Accounts');
      expect(xOfficialSource).toMatchObject({
        enabled: true,
        platform: 'x',
        url: 'x://official-accounts',
        scanIntervalMinutes: 60,
      });
      expect(xOfficialSource?.configJson).toMatchObject({
        sourceOnly: true,
        mode: 'watchlist_accounts',
        windowHours: 24,
        maxResults: 50,
        pages: 1,
        timeSlicedSearch: false,
        maxApiRequestsPerScan: 5,
        maxQueriesPerCollect: 1,
        requireLinks: false,
        excludeReplies: true,
        minStoreReliabilityScore: 20,
        minAnalysisReliabilityScore: 60,
      });
      expect(xOfficialSource?.configJson.xQualityGate).toMatchObject({
        enabled: true,
        requireOriginalPost: true,
        officialBypass: true,
      });
      expect(xOfficialSource?.configJson.contentKeywords).toBeUndefined();
      expect(xOfficialSource?.configJson.accounts).toEqual(expect.arrayContaining([
        expect.objectContaining({ handle: 'OpenAI', tier: 'official' }),
        expect.objectContaining({ handle: 'AnthropicAI', tier: 'official' }),
        expect.objectContaining({ handle: 'GoogleDeepMind', tier: 'official' }),
        expect.objectContaining({ handle: 'AIatMeta', tier: 'official' }),
        expect.objectContaining({ handle: 'xai', tier: 'official' }),
      ]));

      const xDiscoverySource = sources.find(
        (source) => source.name === 'X/Twitter Verified Discovery',
      );
      expect(xDiscoverySource).toMatchObject({
        enabled: true,
        platform: 'x',
        url: 'x://verified-discovery',
        scanIntervalMinutes: 60,
      });
      expect(xDiscoverySource?.configJson).toMatchObject({
        mode: 'discovery_search',
        windowHours: 24,
        maxResults: 30,
        pages: 1,
        timeSlicedSearch: false,
        maxApiRequestsPerScan: 10,
        maxQueriesPerCollect: 1,
        requireVerified: true,
        requireLinks: true,
        excludeReplies: true,
        queryType: 'Top',
      });
      expect(xDiscoverySource?.configJson.xQualityGate).toMatchObject({
        enabled: true,
        minLikes: 10,
        minReposts: 5,
        minViews: 500,
        minAuthorFollowers: 100,
        requireOriginalPost: true,
      });
      expect(xDiscoverySource?.configJson.keywordAliases).toBeUndefined();
      expect(xDiscoverySource?.configJson.contentKeywords).toBeUndefined();

      const xGlobalSource = sources.find(
        (source) => source.name === 'X/Twitter Global Attention',
      );
      expect(xGlobalSource).toMatchObject({
        enabled: true,
        platform: 'x',
        url: 'x://global-attention',
        scanIntervalMinutes: 60,
      });
      expect(xGlobalSource?.configJson).toMatchObject({
        mode: 'recent_search',
        windowHours: 24,
        maxResults: 30,
        pages: 1,
        timeSlicedSearch: false,
        maxApiRequestsPerScan: 10,
        maxQueriesPerCollect: 1,
        requireVerified: false,
        requireLinks: false,
        excludeReplies: true,
        queryType: 'Top',
      });
      expect(xGlobalSource?.configJson.xQualityGate).toMatchObject({
        enabled: true,
        minLikes: 10,
        minReposts: 5,
        minViews: 500,
        minAuthorFollowers: 100,
        requireOriginalPost: true,
        officialBypass: false,
      });

      const xDomainSource = sources.find(
        (source) => source.name === 'X/Twitter Domain Evidence',
      );
      expect(xDomainSource).toMatchObject({
        enabled: true,
        platform: 'x',
        url: 'x://domain-evidence',
        scanIntervalMinutes: 60,
      });
      expect(xDomainSource?.configJson).toMatchObject({
        mode: 'recent_search',
        windowHours: 24,
        maxResults: 30,
        pages: 1,
        timeSlicedSearch: false,
        maxApiRequestsPerScan: 10,
        maxQueriesPerCollect: 1,
        requireLinks: true,
        excludeReplies: true,
      });
      expect(xDomainSource?.configJson.xQualityGate).toMatchObject({
        enabled: true,
        minLikes: 5,
        minReposts: 2,
        minViews: 300,
        minAuthorFollowers: 100,
        requireOriginalPost: true,
        officialBypass: true,
      });
      expect(xDomainSource?.configJson.queryTemplates).toEqual([
        '(url:openai.com OR url:developers.openai.com OR url:anthropic.com OR url:deepmind.google OR url:huggingface.co OR url:mistral.ai OR url:deepseek.com OR url:meta.ai OR url:x.ai) "{keyword}"',
      ]);
      expect(xDomainSource?.configJson.contentKeywords).toBeUndefined();

      const bingSource = sources.find((source) => source.name === 'Bing News RSS Search');
      expect(bingSource).toMatchObject({
        platform: 'search_rss',
        url: 'https://www.bing.com/news/search',
        enabled: true,
      });
      expect(bingSource?.configJson).toMatchObject({
        provider: 'bing_news',
        maxQueriesPerCollect: 3,
        urlTemplate: 'https://www.bing.com/news/search?q={query}&format=rss',
      });
      expect(bingSource?.configJson.queryTemplates).toEqual(expect.arrayContaining([
        '"{keyword}" ("model release" OR "new model" OR API OR agent)',
        '"{keyword}" (funding OR acquisition OR partnership)',
        '"{keyword}" (security OR safety OR vulnerability)',
      ]));

      const googleSource = sources.find((source) => source.name === 'Google News RSS Search');
      expect(googleSource?.configJson).toMatchObject({
        provider: 'google_news',
        maxQueriesPerCollect: 3,
        urlTemplate: 'https://news.google.com/rss/search?q={query}&hl=en-US&gl=US&ceid=US:en',
      });

      const officialDomainSearch = sources.find(
        (source) => source.name === 'Official AI Vendor News Search',
      );
      expect(officialDomainSearch).toMatchObject({
        platform: 'search_rss',
        authorityLevel: 'trusted',
        enabled: true,
      });
      expect(officialDomainSearch?.configJson.maxQueriesPerCollect).toBe(3);
      expect(officialDomainSearch?.configJson.queryTemplates).toEqual(expect.arrayContaining([
        'site:anthropic.com/news "{keyword}"',
        'site:mistral.ai/news "{keyword}"',
        'site:github.blog "{keyword}" (AI OR "machine learning" OR Copilot)',
      ]));

      const arxivSource = sources.find((source) => source.name === 'arXiv AI Search');
      expect(arxivSource?.scanIntervalMinutes).toBe(60);
      expect(arxivSource?.configJson).toMatchObject({
        provider: 'arxiv',
        windowHours: 24,
        maxQueriesPerCollect: 2,
        urlTemplate:
          'https://export.arxiv.org/api/query?search_query={query}&start=0&max_results=10&sortBy=submittedDate&sortOrder=descending',
      });
      expect(arxivSource?.configJson.queryTemplates).toEqual(expect.arrayContaining([
        '(cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:cs.CV OR cat:stat.ML) AND all:"{keyword}"',
        '(cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:cs.CV OR cat:stat.ML) AND abs:"{keyword}"',
      ]));

      const duckDuckGoSource = sources.find((source) => source.name === 'DuckDuckGo Lite Backfill');
      expect(duckDuckGoSource).toMatchObject({
        platform: 'duckduckgo_lite',
        scanIntervalMinutes: 60,
        enabled: false,
      });
      expect(duckDuckGoSource?.configJson.maxQueriesPerCollect).toBe(2);

      const sogouSource = sources.find((source) => source.name === 'Sogou Weixin Articles');
      expect(sogouSource).toMatchObject({
        platform: 'sogou_weixin',
        scanIntervalMinutes: 60,
        enabled: false,
      });
      expect(sogouSource?.configJson.maxQueriesPerCollect).toBe(2);

      const bilibiliSource = sources.find((source) => source.name === 'Bilibili AI Videos');
      expect(bilibiliSource).toMatchObject({
        platform: 'bilibili',
        scanIntervalMinutes: 60,
        enabled: false,
      });
      expect(bilibiliSource?.configJson.maxQueriesPerCollect).toBe(2);
      expect(bilibiliSource?.configJson.queryTemplates).toEqual(expect.arrayContaining([
        '"{keyword}" 发布',
        '"{keyword}" 大模型',
      ]));

      const weiboSource = sources.find((source) => source.name === 'Weibo Hot Search');
      expect(weiboSource).toMatchObject({
        platform: 'weibo_hot',
        enabled: false,
      });
      expect(weiboSource?.configJson).toMatchObject({
        mode: 'search_with_hot_seeds',
        windowHours: 24,
        sourceOnly: false,
        maxQueriesPerCollect: 2,
      });
      expect(weiboSource?.configJson.queryTemplates).toEqual(expect.arrayContaining([
        '"{keyword}" 发布',
        '"{keyword}" 大模型',
      ]));

      seedDefaultSources(db);

      expect(createSourcesRepository(db).list()).toHaveLength(19);
    } finally {
      db.close();
    }
  });

  it('backfills missing default sources without duplicating existing defaults', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      sources.create({
        name: 'OpenAI Blog RSS',
        type: 'official',
        platform: 'rss',
        url: 'https://openai.com/news/rss.xml',
        authorityLevel: 'official',
        scanIntervalMinutes: 60,
        configJson: {
          feedUrl: 'https://openai.com/news/rss.xml',
        },
        enabled: true,
      });
      sources.create({
        name: 'Custom Private Feed',
        type: 'official',
        platform: 'rss',
        url: 'https://example.com/private.xml',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 60,
        enabled: true,
      });

      seedDefaultSources(db);

      const seededSources = createSourcesRepository(db).list();
      expect(
        seededSources.filter((source) => source.name === 'OpenAI Blog RSS'),
      ).toHaveLength(1);
      expect(seededSources.some((source) => source.name === 'Custom Private Feed')).toBe(true);
      expect(seededSources.some((source) => source.name === 'Bing News RSS Search')).toBe(true);
      expect(seededSources.some((source) => source.name === 'Weibo Hot Search')).toBe(true);
      expect(seededSources).toHaveLength(20);
    } finally {
      db.close();
    }
  });

  it('upgrades the legacy X early-signal default so existing databases stop using the narrow old query', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const sources = createSourcesRepository(db);
      sources.create({
        name: 'X/Twitter Early Signals',
        type: 'community',
        platform: 'x',
        url: 'x://trusted-accounts',
        authorityLevel: 'community',
        scanIntervalMinutes: 60,
        configJson: {
          mode: 'trusted_accounts',
          windowHours: 2,
          maxResults: 10,
          requireLinks: true,
          excludeReplies: true,
          minStoreReliabilityScore: 45,
          minAnalysisReliabilityScore: 65,
          keywordAliases: {
            OpenAI: ['ChatGPT', 'Codex'],
          },
          contentKeywords: ['AI', 'model'],
          accounts: [{ handle: 'OpenAI', tier: 'official', domains: ['openai.com'] }],
        },
        enabled: true,
      });
      sources.create({
        name: 'Custom X Experiment',
        type: 'community',
        platform: 'x',
        url: 'x://custom',
        authorityLevel: 'community',
        scanIntervalMinutes: 60,
        configJson: {
          mode: 'recent_search',
          windowHours: 2,
          maxResults: 5,
        },
        enabled: false,
      });

      seedDefaultSources(db);

      const seededSources = createSourcesRepository(db).list();
      const upgraded = seededSources.find(
        (source) => source.name === 'X/Twitter Early Signals',
      );
      const custom = seededSources.find((source) => source.name === 'Custom X Experiment');

      expect(upgraded).toMatchObject({
        enabled: true,
        scanIntervalMinutes: 60,
      });
      expect(upgraded?.configJson).toMatchObject({
        mode: 'trusted_accounts',
        windowHours: 24,
        maxResults: 50,
        pages: 1,
        timeSlicedSearch: false,
        maxApiRequestsPerScan: 12,
        maxQueriesPerCollect: 1,
        requireLinks: false,
        excludeReplies: true,
        minStoreReliabilityScore: 35,
        minAnalysisReliabilityScore: 65,
      });
      expect(upgraded?.configJson.xQualityGate).toMatchObject({
        enabled: true,
        minLikes: 5,
        minReposts: 2,
        minViews: 300,
        minAuthorFollowers: 100,
        requireOriginalPost: true,
      });
      expect(upgraded?.configJson.accounts).toEqual(expect.arrayContaining([
        expect.objectContaining({ handle: 'OpenAI' }),
        expect.objectContaining({ handle: 'OpenAIDevs' }),
        expect.objectContaining({ handle: 'deepseek_ai' }),
      ]));
      expect(upgraded?.configJson.keywordAliases).toBeUndefined();
      expect(upgraded?.configJson.contentKeywords).toBeUndefined();
      expect(seededSources.some((source) => source.name === 'X/Twitter Official Accounts'))
        .toBe(true);
      expect(seededSources.some((source) => source.name === 'X/Twitter Verified Discovery'))
        .toBe(true);
      expect(seededSources.some((source) => source.name === 'X/Twitter Global Attention'))
        .toBe(true);
      expect(seededSources.some((source) => source.name === 'X/Twitter Domain Evidence'))
        .toBe(true);
      expect(custom?.configJson).toMatchObject({
        mode: 'recent_search',
        windowHours: 2,
        maxResults: 5,
      });
    } finally {
      db.close();
    }
  });

  it('removes legacy GitHub domains from existing default X source configs', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      seedDefaultSources(db);
      const sources = createSourcesRepository(db);
      const earlySignals = sources.list().find(
        (source) => source.name === 'X/Twitter Early Signals',
      );
      expect(earlySignals).toBeDefined();

      const legacyConfig = {
        ...earlySignals!.configJson,
        accounts: (earlySignals!.configJson.accounts as Array<Record<string, unknown>>).map(
          (account) =>
            account.handle === 'karpathy'
              ? { ...account, domains: ['karpathy.ai', 'github.io'] }
              : account,
        ),
      };
      sources.update(earlySignals!.id, { configJson: legacyConfig });

      seedDefaultSources(db);

      const upgraded = createSourcesRepository(db).list().find(
        (source) => source.name === 'X/Twitter Early Signals',
      );
      expect(upgraded?.configJson.accounts).toEqual(expect.arrayContaining([
        expect.objectContaining({
          handle: 'karpathy',
          domains: ['karpathy.ai'],
        }),
      ]));
    } finally {
      db.close();
    }
  });
});
