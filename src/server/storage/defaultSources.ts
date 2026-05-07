import type { CreateSourceInput } from './sourcesRepository.js';
import type { AppDatabase } from './database.js';
import { createSourcesRepository } from './sourcesRepository.js';
import { realtimeWindowHours } from '../collector/freshness.js';

const rssSources: CreateSourceInput[] = [
  {
    name: 'OpenAI Blog RSS',
    type: 'official',
    platform: 'rss',
    url: 'https://openai.com/news/rss.xml',
    authorityLevel: 'official',
    scanIntervalMinutes: 60,
    configJson: {
      windowHours: realtimeWindowHours,
      feedUrl: 'https://openai.com/news/rss.xml',
    },
    enabled: true,
  },
  {
    name: 'Google DeepMind Blog RSS',
    type: 'official',
    platform: 'rss',
    url: 'https://deepmind.google/blog/rss.xml',
    authorityLevel: 'official',
    scanIntervalMinutes: 60,
    configJson: {
      windowHours: realtimeWindowHours,
      feedUrl: 'https://deepmind.google/blog/rss.xml',
    },
    enabled: true,
  },
  {
    name: 'Hugging Face Blog RSS',
    type: 'official',
    platform: 'rss',
    url: 'https://huggingface.co/blog/feed.xml',
    authorityLevel: 'official',
    scanIntervalMinutes: 60,
    configJson: {
      windowHours: realtimeWindowHours,
      feedUrl: 'https://huggingface.co/blog/feed.xml',
    },
    enabled: true,
  },
  {
    name: 'Microsoft AI Blog RSS',
    type: 'official',
    platform: 'rss',
    url: 'https://blogs.microsoft.com/ai/feed/',
    authorityLevel: 'official',
    scanIntervalMinutes: 60,
    configJson: {
      windowHours: realtimeWindowHours,
      feedUrl: 'https://blogs.microsoft.com/ai/feed/',
    },
    enabled: true,
  },
  {
    name: 'GitHub AI & ML Blog RSS',
    type: 'official',
    platform: 'rss',
    url: 'https://github.blog/ai-and-ml/feed/',
    authorityLevel: 'official',
    scanIntervalMinutes: 60,
    configJson: {
      windowHours: realtimeWindowHours,
      feedUrl: 'https://github.blog/ai-and-ml/feed/',
    },
    enabled: true,
  },
];

const xOfficialAccounts = [
  {
    handle: 'OpenAI',
    tier: 'official',
    domains: ['openai.com'],
  },
  {
    handle: 'OpenAIDevs',
    tier: 'official',
    domains: ['developers.openai.com', 'openai.com'],
  },
  {
    handle: 'AnthropicAI',
    tier: 'official',
    domains: ['anthropic.com'],
  },
  {
    handle: 'GoogleDeepMind',
    tier: 'official',
    domains: ['deepmind.google', 'googleblog.com', 'blog.google'],
  },
  {
    handle: 'MistralAI',
    tier: 'official',
    domains: ['mistral.ai'],
  },
  {
    handle: 'huggingface',
    tier: 'official',
    domains: ['huggingface.co'],
  },
  {
    handle: 'deepseek_ai',
    tier: 'official',
    domains: ['deepseek.com'],
  },
  {
    handle: 'AIatMeta',
    tier: 'official',
    domains: ['meta.ai', 'ai.meta.com', 'go.meta.com'],
  },
  {
    handle: 'xai',
    tier: 'official',
    domains: ['x.ai'],
  },
];

const xTrustedNetworkAccounts = [
  ...xOfficialAccounts,
  {
    handle: 'sama',
    tier: 'staff',
    domains: ['openai.com'],
  },
  {
    handle: 'gdb',
    tier: 'staff',
    domains: ['openai.com'],
  },
  {
    handle: 'karpathy',
    tier: 'trusted',
    domains: ['karpathy.ai'],
  },
  {
    handle: 'TechCrunch',
    tier: 'media',
    domains: ['techcrunch.com'],
  },
  {
    handle: 'verge',
    tier: 'media',
    domains: ['theverge.com'],
  },
  {
    handle: 'MIT_CSAIL',
    tier: 'research',
    domains: ['csail.mit.edu', 'mit.edu'],
  },
  {
    handle: 'StanfordHAI',
    tier: 'research',
    domains: ['hai.stanford.edu', 'stanford.edu'],
  },
];

const strictXQualityGate = {
  enabled: true,
  minLikes: 10,
  minReposts: 5,
  minViews: 500,
  minAuthorFollowers: 100,
  requireOriginalPost: true,
  officialBypass: false,
  earlyWindowMinutes: 30,
  earlyMinAuthorFollowers: 10000,
  earlyMinLikes: 3,
  earlyMinReposts: 1,
  earlyMinViews: 200,
};

const trustedXQualityGate = {
  enabled: true,
  minLikes: 5,
  minReposts: 2,
  minViews: 300,
  minAuthorFollowers: 100,
  requireOriginalPost: true,
  officialBypass: true,
  earlyWindowMinutes: 30,
  earlyMinAuthorFollowers: 10000,
  earlyMinLikes: 3,
  earlyMinReposts: 1,
  earlyMinViews: 200,
};

const xDefaultMaxApiRequestsPerScan = 12;
const xOfficialMaxApiRequestsPerScan = 5;
const xBackfillMaxApiRequestsPerScan = 10;

const officialXQualityGate = {
  enabled: true,
  minLikes: 10,
  minReposts: 5,
  minViews: 500,
  minAuthorFollowers: 100,
  requireOriginalPost: true,
  officialBypass: true,
  earlyWindowMinutes: 30,
  earlyMinAuthorFollowers: 10000,
  earlyMinLikes: 3,
  earlyMinReposts: 1,
  earlyMinViews: 200,
};

const xSources: CreateSourceInput[] = [
  {
    name: 'X/Twitter Early Signals',
    type: 'community',
    platform: 'x',
    url: 'x://trusted-accounts',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      mode: 'trusted_accounts',
      windowHours: realtimeWindowHours,
      maxResults: 50,
      pages: 1,
      timeSlicedSearch: false,
      maxApiRequestsPerScan: xDefaultMaxApiRequestsPerScan,
      maxQueriesPerCollect: 1,
      requireLinks: false,
      excludeReplies: true,
      minStoreReliabilityScore: 35,
      minAnalysisReliabilityScore: 65,
      minMomentumAnalysisScore: 75,
      minPriorityAnalysisScore: 50,
      xQualityGate: trustedXQualityGate,
      accounts: xTrustedNetworkAccounts,
      exampleAccounts: ['OpenAI', 'OpenAIDevs', 'sama', 'TechCrunch', 'MIT_CSAIL'],
    },
    enabled: true,
  },
  {
    name: 'X/Twitter Official Accounts',
    type: 'community',
    platform: 'x',
    url: 'x://official-accounts',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      sourceOnly: true,
      mode: 'watchlist_accounts',
      windowHours: realtimeWindowHours,
      maxResults: 50,
      pages: 1,
      timeSlicedSearch: false,
      maxApiRequestsPerScan: xOfficialMaxApiRequestsPerScan,
      maxQueriesPerCollect: 1,
      requireLinks: false,
      excludeReplies: true,
      minStoreReliabilityScore: 20,
      minAnalysisReliabilityScore: 60,
      minMomentumAnalysisScore: 70,
      minPriorityAnalysisScore: 45,
      xQualityGate: officialXQualityGate,
      accounts: xOfficialAccounts,
      exampleAccounts: ['OpenAI', 'OpenAIDevs', 'AnthropicAI', 'GoogleDeepMind'],
    },
    enabled: true,
  },
  {
    name: 'X/Twitter Global Attention',
    type: 'community',
    platform: 'x',
    url: 'x://global-attention',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      mode: 'recent_search',
      windowHours: realtimeWindowHours,
      maxResults: 30,
      pages: 1,
      timeSlicedSearch: false,
      maxApiRequestsPerScan: xBackfillMaxApiRequestsPerScan,
      maxQueriesPerCollect: 1,
      requireVerified: false,
      requireLinks: false,
      excludeReplies: true,
      queryType: 'Top',
      minStoreReliabilityScore: 35,
      minAnalysisReliabilityScore: 65,
      minMomentumAnalysisScore: 75,
      minPriorityAnalysisScore: 50,
      xQualityGate: strictXQualityGate,
      queryTemplates: [
        '"{keyword}" (announce OR announces OR announced OR release OR released OR launch OR launched OR benchmark OR paper OR model OR agent OR API)',
      ],
    },
    enabled: true,
  },
  {
    name: 'X/Twitter Verified Discovery',
    type: 'community',
    platform: 'x',
    url: 'x://verified-discovery',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      mode: 'discovery_search',
      windowHours: realtimeWindowHours,
      maxResults: 30,
      pages: 1,
      timeSlicedSearch: false,
      maxApiRequestsPerScan: xBackfillMaxApiRequestsPerScan,
      maxQueriesPerCollect: 1,
      requireVerified: true,
      requireLinks: true,
      excludeReplies: true,
      queryType: 'Top',
      minStoreReliabilityScore: 40,
      minAnalysisReliabilityScore: 65,
      minMomentumAnalysisScore: 75,
      minPriorityAnalysisScore: 50,
      xQualityGate: strictXQualityGate,
      queryTemplates: [
        '"{keyword}" (announce OR announces OR announced OR release OR released OR launch OR launched OR benchmark OR paper OR "new model" OR "model release" OR API OR agent OR coding)',
      ],
    },
    enabled: true,
  },
  {
    name: 'X/Twitter Domain Evidence',
    type: 'community',
    platform: 'x',
    url: 'x://domain-evidence',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      mode: 'recent_search',
      windowHours: realtimeWindowHours,
      maxResults: 30,
      pages: 1,
      timeSlicedSearch: false,
      maxApiRequestsPerScan: xBackfillMaxApiRequestsPerScan,
      maxQueriesPerCollect: 1,
      requireLinks: true,
      excludeReplies: true,
      minStoreReliabilityScore: 35,
      minAnalysisReliabilityScore: 60,
      minMomentumAnalysisScore: 70,
      minPriorityAnalysisScore: 45,
      xQualityGate: trustedXQualityGate,
      queryTemplates: [
        '(url:openai.com OR url:developers.openai.com OR url:anthropic.com OR url:deepmind.google OR url:huggingface.co OR url:mistral.ai OR url:deepseek.com OR url:meta.ai OR url:x.ai) "{keyword}"',
      ],
    },
    enabled: true,
  },
];

const defaultSources: CreateSourceInput[] = [
  ...rssSources,
  {
    name: 'Hacker News AI',
    type: 'community',
    platform: 'hacker_news',
    url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      windowHours: realtimeWindowHours,
      includeUpdates: true,
      lists: ['newstories', 'topstories'],
      maxItems: 30,
    },
    enabled: true,
  },
  ...xSources,
  {
    name: 'Bing News RSS Search',
    type: 'search',
    platform: 'search_rss',
    url: 'https://www.bing.com/news/search',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    configJson: {
      provider: 'bing_news',
      windowHours: realtimeWindowHours,
      maxResults: 10,
      maxQueriesPerCollect: 3,
      urlTemplate: 'https://www.bing.com/news/search?q={query}&format=rss',
      queryTemplates: [
        '"{keyword}" AI announcement',
        '"{keyword}" release',
        '"{keyword}" launch',
        '"{keyword}" ("model release" OR "new model" OR API OR agent)',
        '"{keyword}" benchmark',
        '"{keyword}" (paper OR arXiv OR research)',
        '"{keyword}" (funding OR acquisition OR partnership)',
        '"{keyword}" (open source OR GitHub)',
        '"{keyword}" (security OR safety OR vulnerability)',
      ],
    },
    enabled: true,
  },
  {
    name: 'Google News RSS Search',
    type: 'search',
    platform: 'search_rss',
    url: 'https://news.google.com/rss/search',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    configJson: {
      provider: 'google_news',
      windowHours: realtimeWindowHours,
      maxResults: 10,
      maxQueriesPerCollect: 3,
      urlTemplate: 'https://news.google.com/rss/search?q={query}&hl=en-US&gl=US&ceid=US:en',
      queryTemplates: [
        '"{keyword}" AI when:1d',
        '"{keyword}" announcement when:1d',
        '"{keyword}" release when:1d',
        '"{keyword}" ("model release" OR "new model" OR API OR agent) when:1d',
        '"{keyword}" benchmark when:1d',
        '"{keyword}" (paper OR arXiv OR research) when:1d',
        '"{keyword}" (funding OR acquisition OR partnership) when:1d',
        '"{keyword}" (open source OR GitHub) when:1d',
        '"{keyword}" (security OR safety OR vulnerability) when:1d',
      ],
    },
    enabled: true,
  },
  {
    name: 'Official AI Vendor News Search',
    type: 'search',
    platform: 'search_rss',
    url: 'https://news.google.com/rss/search',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    configJson: {
      provider: 'official_domain_news',
      windowHours: realtimeWindowHours,
      maxResults: 20,
      maxQueriesPerCollect: 3,
      urlTemplate: 'https://news.google.com/rss/search?q={query}&hl=en-US&gl=US&ceid=US:en',
      queryTemplates: [
        'site:openai.com "{keyword}"',
        'site:developers.openai.com "{keyword}"',
        'site:anthropic.com/news "{keyword}"',
        'site:deepmind.google "{keyword}"',
        'site:huggingface.co/blog "{keyword}"',
        'site:mistral.ai/news "{keyword}"',
        'site:deepseek.com "{keyword}"',
        'site:ai.meta.com "{keyword}"',
        'site:x.ai "{keyword}"',
        'site:github.blog "{keyword}" (AI OR "machine learning" OR Copilot)',
        'site:blogs.microsoft.com/ai "{keyword}"',
      ],
    },
    enabled: true,
  },
  {
    name: 'arXiv AI Search',
    type: 'official',
    platform: 'search_rss',
    url: 'https://export.arxiv.org/api/query',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    configJson: {
      provider: 'arxiv',
      windowHours: realtimeWindowHours,
      maxResults: 10,
      maxQueriesPerCollect: 2,
      urlTemplate:
        'https://export.arxiv.org/api/query?search_query={query}&start=0&max_results=10&sortBy=submittedDate&sortOrder=descending',
      queryTemplates: [
        '(cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:cs.CV OR cat:stat.ML) AND all:"{keyword}"',
        '(cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:cs.CV OR cat:stat.ML) AND ti:"{keyword}"',
        '(cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:cs.CV OR cat:stat.ML) AND abs:"{keyword}"',
      ],
    },
    enabled: true,
  },
  {
    name: 'DuckDuckGo Lite Backfill',
    type: 'search',
    platform: 'duckduckgo_lite',
    url: 'https://lite.duckduckgo.com/lite/',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      windowHours: realtimeWindowHours,
      maxResults: 10,
      maxQueriesPerCollect: 2,
      queryTemplates: [
        '"{keyword}" AI',
        '"{keyword}" release',
        '"{keyword}" announcement',
        '"{keyword}" model',
        '"{keyword}" benchmark',
        '"{keyword}" paper',
      ],
    },
    enabled: false,
  },
  {
    name: 'Sogou Weixin Articles',
    type: 'search',
    platform: 'sogou_weixin',
    url: 'https://weixin.sogou.com/weixin',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      pages: 1,
      maxResults: 10,
      windowHours: realtimeWindowHours,
      maxQueriesPerCollect: 2,
      queryTemplates: [
        '"{keyword}" 发布',
        '"{keyword}" 大模型',
        '"{keyword}" 智能体',
        '"{keyword}" 融资',
      ],
    },
    enabled: false,
  },
  {
    name: 'Bilibili AI Videos',
    type: 'community',
    platform: 'bilibili',
    url: 'https://api.bilibili.com/x/web-interface/wbi/search/type',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      searchType: 'video',
      order: 'pubdate',
      pages: 1,
      maxResults: 10,
      windowHours: realtimeWindowHours,
      maxQueriesPerCollect: 2,
      duration: 0,
      tids: 0,
      queryTemplates: [
        '"{keyword}" 发布',
        '"{keyword}" 大模型',
        '"{keyword}" 智能体',
        '"{keyword}" 评测',
      ],
    },
    enabled: false,
  },
  {
    name: 'Weibo Hot Search',
    type: 'community',
    platform: 'weibo_hot',
    url: 'https://weibo.com/ajax/statuses/hot_band',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      maxResults: 50,
      mode: 'search_with_hot_seeds',
      sourceOnly: false,
      windowHours: realtimeWindowHours,
      maxQueriesPerCollect: 2,
      queryTemplates: [
        '"{keyword}"',
        '"{keyword}" AI',
        '"{keyword}" 大模型',
        '"{keyword}" 发布',
        '"{keyword}" 智能体',
        '"{keyword}" 融资',
      ],
    },
    enabled: false,
  },
];

function shouldUpgradeExistingDefaultSource(
  existing: {
    name: string;
    type: string;
    platform: string;
    url: string;
    authorityLevel: string;
    scanIntervalMinutes: number;
    configJson: Record<string, unknown>;
  },
  source: CreateSourceInput,
): boolean {
  if (source.name !== existing.name || source.platform !== existing.platform) {
    return false;
  }

  const isKnownDefaultSource = defaultSources.some(
    (defaultSource) => defaultSource.name === existing.name,
  );
  if (!isKnownDefaultSource) {
    return false;
  }

  if (
    existing.platform !== 'x' ||
    source.platform !== 'x'
  ) {
    return (
      existing.type !== source.type ||
      existing.url !== source.url ||
      existing.authorityLevel !== source.authorityLevel ||
      existing.scanIntervalMinutes !== source.scanIntervalMinutes ||
      JSON.stringify(existing.configJson) !== JSON.stringify(source.configJson ?? {})
    );
  }

  return (
    hasRetiredGitHubDomain(existing.configJson) ||
    existing.configJson.windowHours !== realtimeWindowHours ||
    existing.configJson.maxResults !== source.configJson?.maxResults ||
    existing.configJson.pages !== source.configJson?.pages ||
    existing.configJson.timeSlicedSearch !== source.configJson?.timeSlicedSearch ||
    existing.configJson.timeSliceMinutes !== source.configJson?.timeSliceMinutes ||
    existing.configJson.maxQueriesPerCollect !== source.configJson?.maxQueriesPerCollect ||
    existing.configJson.maxApiRequestsPerScan !== source.configJson?.maxApiRequestsPerScan ||
    existing.configJson.requireLinks !== source.configJson?.requireLinks ||
    existing.configJson.excludeReplies !== source.configJson?.excludeReplies ||
    existing.configJson.queryType !== source.configJson?.queryType ||
    existing.configJson.sourceOnly !== source.configJson?.sourceOnly ||
    existing.configJson.xQualityGate === undefined ||
    existing.configJson.contentKeywords !== undefined ||
    existing.configJson.keywordAliases !== undefined ||
    JSON.stringify(existing.configJson) !== JSON.stringify(source.configJson ?? {})
  );
}

function shouldUseDefaultEnabledOnUpgrade(
  existing: {
    platform: string;
  },
  source: CreateSourceInput,
): boolean {
  return existing.platform === 'x' && source.platform === 'x';
}

function hasRetiredGitHubDomain(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.trim().toLowerCase() === 'github.io';
  }

  if (Array.isArray(value)) {
    return value.some(hasRetiredGitHubDomain);
  }

  if (value && typeof value === 'object') {
    return Object.values(value).some(hasRetiredGitHubDomain);
  }

  return false;
}

export function seedDefaultSources(db: AppDatabase): void {
  const sources = createSourcesRepository(db);
  const existingByName = new Map(sources.list().map((source) => [source.name, source]));

  for (const source of defaultSources) {
    const existing = existingByName.get(source.name);

    if (existing) {
      if (shouldUpgradeExistingDefaultSource(existing, source)) {
        const useDefaultEnabled =
          shouldUseDefaultEnabledOnUpgrade(existing, source) ||
          source.name === 'X/Twitter Early Signals';
        const updated = sources.update(existing.id, {
          type: source.type,
          platform: source.platform,
          url: source.url,
          authorityLevel: source.authorityLevel,
          scanIntervalMinutes: source.scanIntervalMinutes,
          configJson: source.configJson,
          enabled: useDefaultEnabled ? source.enabled : existing.enabled,
        });
        if (updated) {
          existingByName.set(updated.name, updated);
        }
      }
      continue;
    }

    const created = sources.create(source);
    existingByName.set(created.name, created);
  }
}
