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
];

export function seedDefaultSources(db: AppDatabase): void {
  const sources = createSourcesRepository(db);

  if (sources.list().length !== 0) {
    return;
  }

  for (const source of defaultSources) {
    sources.create(source);
  }
}
