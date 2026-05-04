import type { CreateSourceInput } from './sourcesRepository.js';
import type { AppDatabase } from './database.js';
import { createSourcesRepository } from './sourcesRepository.js';

const rssSources: CreateSourceInput[] = [
  {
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
  },
  {
    name: 'Anthropic News RSS',
    type: 'official',
    platform: 'rss',
    url: 'https://www.anthropic.com/news',
    authorityLevel: 'official',
    scanIntervalMinutes: 60,
    configJson: {
      feedUrl: 'https://www.anthropic.com/news/rss.xml',
      feedUnavailable: true,
      sourcePage: 'https://www.anthropic.com/news',
    },
    enabled: false,
  },
  {
    name: 'Google DeepMind Blog RSS',
    type: 'official',
    platform: 'rss',
    url: 'https://deepmind.google/blog/rss.xml',
    authorityLevel: 'official',
    scanIntervalMinutes: 60,
    configJson: {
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
      feedUrl: 'https://huggingface.co/blog/feed.xml',
    },
    enabled: true,
  },
];

const defaultSources: CreateSourceInput[] = [
  ...rssSources,
  {
    name: 'GitHub AI Watchlist',
    type: 'community',
    platform: 'github',
    url: 'github://watchlist',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      repos: [],
      exampleRepos: [
        'openai/openai-python',
        'anthropics/anthropic-sdk-typescript',
        'huggingface/transformers',
      ],
      eventTypes: ['ReleaseEvent', 'WatchEvent', 'ForkEvent', 'PushEvent'],
    },
    enabled: true,
  },
  {
    name: 'Hacker News AI',
    type: 'community',
    platform: 'hacker_news',
    url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
    authorityLevel: 'community',
    scanIntervalMinutes: 30,
    configJson: {
      lists: ['newstories', 'topstories'],
      maxItems: 30,
    },
    enabled: true,
  },
  {
    name: 'Tavily AI News',
    type: 'search',
    platform: 'tavily',
    url: 'tavily://ai-news',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    configJson: {
      windowHours: 2,
      topic: 'news',
      searchDepth: 'basic',
      maxResults: 10,
      includeDomains: [],
      excludeDomains: [],
      queryTemplates: [
        '"{keyword}" latest AI news',
        '"{keyword}" announcement',
        '"{keyword}" release',
        '"{keyword}" launch',
        '"{keyword}" benchmark',
      ],
    },
    enabled: true,
  },
  {
    name: 'Tavily 24h Backfill',
    type: 'search',
    platform: 'tavily',
    url: 'tavily://ai-news/backfill',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 1440,
    configJson: {
      windowHours: 24,
      topic: 'news',
      searchDepth: 'advanced',
      maxResults: 10,
      includeDomains: [],
      excludeDomains: [],
      queryTemplates: [
        '"{keyword}" AI news past 24 hours',
        '"{keyword}" product announcement',
        '"{keyword}" research release',
        '"{keyword}" GitHub release',
      ],
    },
    enabled: true,
  },
  {
    name: 'X/Twitter Early Signals',
    type: 'community',
    platform: 'x',
    url: 'x://trusted-accounts',
    authorityLevel: 'community',
    scanIntervalMinutes: 15,
    configJson: {
      mode: 'trusted_accounts',
      windowHours: 2,
      maxResults: 10,
      requireLinks: true,
      excludeReplies: true,
      minStoreReliabilityScore: 45,
      minAnalysisReliabilityScore: 65,
      minMomentumAnalysisScore: 85,
      minPriorityAnalysisScore: 55,
      keywordAliases: {
        OpenAI: ['ChatGPT', 'GPT', 'Codex'],
        Anthropic: ['Claude'],
        'Google DeepMind': ['Gemini', 'DeepMind'],
        Mistral: ['Le Chat', 'Mixtral'],
        'Hugging Face': ['Transformers', 'Gradio', 'smolagents'],
      },
      accounts: [
        {
          handle: 'OpenAI',
          tier: 'official',
          domains: ['openai.com'],
        },
        {
          handle: 'AnthropicAI',
          tier: 'official',
          domains: ['anthropic.com'],
        },
        {
          handle: 'GoogleDeepMind',
          tier: 'official',
          domains: ['deepmind.google', 'googleblog.com'],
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
          domains: ['karpathy.ai', 'github.io'],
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
      ],
      exampleAccounts: ['OpenAI', 'sama', 'TechCrunch', 'MIT_CSAIL'],
    },
    enabled: false,
  },
  {
    name: 'Bing News RSS Search',
    type: 'search',
    platform: 'search_rss',
    url: 'https://www.bing.com/news/search',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 60,
    configJson: {
      provider: 'bing_news',
      windowHours: 24,
      maxResults: 10,
      urlTemplate: 'https://www.bing.com/news/search?q={query}&format=rss',
      queryTemplates: [
        '"{keyword}" AI announcement',
        '"{keyword}" release',
        '"{keyword}" launch',
        '"{keyword}" benchmark',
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
      windowHours: 24,
      maxResults: 10,
      urlTemplate: 'https://news.google.com/rss/search?q={query}&hl=en-US&gl=US&ceid=US:en',
      queryTemplates: [
        '"{keyword}" AI when:1d',
        '"{keyword}" announcement when:1d',
        '"{keyword}" release when:1d',
        '"{keyword}" benchmark when:1d',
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
    scanIntervalMinutes: 240,
    configJson: {
      provider: 'arxiv',
      windowHours: 168,
      maxResults: 10,
      urlTemplate:
        'https://export.arxiv.org/api/query?search_query={query}&start=0&max_results=10&sortBy=submittedDate&sortOrder=descending',
      queryTemplates: [
        'all:"{keyword}"',
        'ti:"{keyword}"',
      ],
    },
    enabled: true,
  },
  {
    name: 'SearXNG Meta Search',
    type: 'search',
    platform: 'searxng',
    url: 'http://127.0.0.1:8080/search',
    authorityLevel: 'community',
    scanIntervalMinutes: 60,
    configJson: {
      baseUrl: 'http://127.0.0.1:8080',
      engines: ['duckduckgo', 'bing'],
      categories: ['general', 'news'],
      language: 'en',
      timeRange: 'day',
      pages: 1,
      maxResults: 10,
      queryTemplates: [
        '"{keyword}" AI',
        '"{keyword}" release',
        '"{keyword}" announcement',
      ],
    },
    enabled: false,
  },
  {
    name: 'DuckDuckGo Lite Backfill',
    type: 'search',
    platform: 'duckduckgo_lite',
    url: 'https://lite.duckduckgo.com/lite/',
    authorityLevel: 'community',
    scanIntervalMinutes: 120,
    configJson: {
      maxResults: 10,
      queryTemplates: [
        '"{keyword}" AI',
        '"{keyword}" release',
        '"{keyword}" announcement',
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
    scanIntervalMinutes: 180,
    configJson: {
      pages: 1,
      maxResults: 10,
    },
    enabled: false,
  },
  {
    name: 'Bilibili AI Videos',
    type: 'community',
    platform: 'bilibili',
    url: 'https://api.bilibili.com/x/web-interface/wbi/search/type',
    authorityLevel: 'community',
    scanIntervalMinutes: 120,
    configJson: {
      searchType: 'video',
      order: 'pubdate',
      pages: 1,
      maxResults: 10,
      duration: 0,
      tids: 0,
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
      sourceOnly: true,
    },
    enabled: false,
  },
];

export function seedDefaultSources(db: AppDatabase): void {
  const sources = createSourcesRepository(db);
  const existingNames = new Set(sources.list().map((source) => source.name));

  for (const source of defaultSources) {
    if (existingNames.has(source.name)) {
      continue;
    }

    sources.create(source);
    existingNames.add(source.name);
  }
}
