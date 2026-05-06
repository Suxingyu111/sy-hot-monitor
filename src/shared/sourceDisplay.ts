import type {
  SourceConfig,
  SourcePlatform,
  SourcePlatformGroup,
} from './types.js';

export interface SourceDisplayInput {
  name?: string;
  platform?: SourcePlatform;
  url?: string;
  configJson?: Record<string, unknown>;
  rawJson?: Record<string, unknown>;
}

export interface SourcePlatformGroupDefinition {
  id: SourcePlatformGroup;
  label: string;
  mark: string;
  logoUrl: string;
  tone: 'muted' | 'cyan' | 'green' | 'amber' | 'hot' | 'red' | 'violet';
}

export const sourcePlatformGroupDefinitions = [
  { id: 'x-twitter', label: 'X/Twitter', mark: 'X', logoUrl: 'https://x.com/favicon.ico', tone: 'hot' },
  { id: 'google', label: 'Google', mark: 'G', logoUrl: 'https://www.google.com/favicon.ico', tone: 'green' },
  { id: 'bing', label: 'Bing', mark: 'B', logoUrl: 'https://www.bing.com/favicon.ico', tone: 'cyan' },
  { id: 'openai', label: 'OpenAI', mark: 'OAI', logoUrl: 'https://cdn.openai.com/API/images/openai-logomark.png', tone: 'green' },
  { id: 'hugging-face', label: 'Hugging Face', mark: 'HF', logoUrl: 'https://huggingface.co/front/assets/huggingface_logo-noborder.svg', tone: 'amber' },
  { id: 'hacker-news', label: 'Hacker News', mark: 'HN', logoUrl: 'https://news.ycombinator.com/y18.svg', tone: 'amber' },
  { id: 'arxiv', label: 'arXiv', mark: 'arXiv', logoUrl: 'https://arxiv.org/favicon.ico', tone: 'violet' },
  { id: 'duckduckgo', label: 'DuckDuckGo', mark: 'DDG', logoUrl: 'https://duckduckgo.com/favicon.ico', tone: 'amber' },
  { id: 'sogou-weixin', label: '搜狗', mark: '搜狗', logoUrl: 'https://search.sogoucdn.com/websearch/pc/static/img/logo_150x58.0192f43c.png', tone: 'green' },
  { id: 'bilibili', label: 'Bilibili', mark: 'B站', logoUrl: 'https://www.bilibili.com/favicon.ico', tone: 'hot' },
  { id: 'weibo', label: '微博', mark: '微博', logoUrl: 'https://weibo.com/favicon.ico', tone: 'red' },
  { id: 'searxng', label: 'SearXNG', mark: 'SX', logoUrl: 'https://docs.searxng.org/_static/searxng-wordmark.svg', tone: 'green' },
  { id: 'rss', label: 'RSS', mark: 'RSS', logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/4/43/Feed-icon.svg', tone: 'cyan' },
  { id: 'search-rss', label: '搜索 RSS', mark: 'RSS', logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/4/43/Feed-icon.svg', tone: 'cyan' },
] as const satisfies readonly SourcePlatformGroupDefinition[];

export const filterableSourcePlatformGroupDefinitions = sourcePlatformGroupDefinitions.filter(
  (definition) => !['duckduckgo', 'searxng', 'rss', 'search-rss'].includes(definition.id),
);

const sourcePlatformGroupById = new Map<SourcePlatformGroup, SourcePlatformGroupDefinition>(
  sourcePlatformGroupDefinitions.map((definition) => [definition.id, definition]),
);

export const sourcePlatformGroupIds = sourcePlatformGroupDefinitions.map(
  (definition) => definition.id,
) as SourcePlatformGroup[];

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function normalized(value: string | undefined): string {
  return (value ?? '').toLowerCase();
}

export function sourceDisplayGroupFor(input: SourceDisplayInput): SourcePlatformGroup {
  const provider = stringValue(input.configJson?.provider) ?? stringValue(input.rawJson?.provider);
  const feedUrl = stringValue(input.configJson?.feedUrl) ?? input.url;
  const name = normalized(input.name);
  const url = normalized(feedUrl);

  if (input.platform === 'x') return 'x-twitter';
  if (input.platform === 'hacker_news') return 'hacker-news';
  if (input.platform === 'duckduckgo_lite') return 'duckduckgo';
  if (input.platform === 'sogou_weixin') return 'sogou-weixin';
  if (input.platform === 'bilibili') return 'bilibili';
  if (input.platform === 'weibo_hot') return 'weibo';
  if (input.platform === 'searxng') return 'searxng';
  if (provider === 'google_news' || name.includes('google') || url.includes('google')) {
    return 'google';
  }
  if (provider === 'bing_news' || name.includes('bing') || url.includes('bing.com')) {
    return 'bing';
  }
  if (provider === 'arxiv' || name.includes('arxiv') || url.includes('arxiv.org')) {
    return 'arxiv';
  }
  if (name.includes('openai') || url.includes('openai.com')) return 'openai';
  if (name.includes('hugging face') || url.includes('huggingface.co')) return 'hugging-face';
  if (input.platform === 'rss') return 'rss';
  if (input.platform === 'search_rss') return 'search-rss';
  return 'search-rss';
}

export function sourcePlatformGroupDefinition(
  group: SourcePlatformGroup,
): SourcePlatformGroupDefinition {
  return sourcePlatformGroupById.get(group) ?? sourcePlatformGroupById.get('search-rss')!;
}

export function sourcePlatformGroupLabel(group: SourcePlatformGroup): string {
  return sourcePlatformGroupDefinition(group).label;
}

export function sourcePlatformGroupMark(group: SourcePlatformGroup): string {
  return sourcePlatformGroupDefinition(group).mark;
}

export function sourceTypeLabel(source: Pick<SourceConfig, 'platform' | 'type' | 'configJson'>): string {
  if (source.platform === 'x') return '社区信号';
  if (source.platform === 'bilibili') return '视频搜索';
  if (source.platform === 'weibo_hot') return '热搜榜';
  if (source.platform === 'sogou_weixin') return '公众号搜索';
  if (source.platform === 'hacker_news') return '技术社区';
  if (stringValue(source.configJson.provider) === 'arxiv') return '论文搜索';
  if (source.type === 'official') return '官方发布';
  if (source.type === 'search') return '新闻搜索';
  return '社区信号';
}

export function sourceMethodLabel(source: Pick<SourceConfig, 'platform'>): string {
  if (source.platform === 'rss') return 'RSS';
  if (source.platform === 'search_rss') return 'RSS 搜索';
  if (source.platform === 'duckduckgo_lite') return 'Lite 搜索';
  if (source.platform === 'sogou_weixin') return '搜狗搜索';
  if (source.platform === 'weibo_hot') return '热搜接口';
  if (source.platform === 'bilibili') return '视频搜索';
  if (source.platform === 'hacker_news') return '社区 API';
  if (source.platform === 'x') return 'X 搜索';
  return source.platform;
}

export function sourceStrategyLabel(source: Pick<SourceConfig, 'name' | 'platform'>): string {
  if (source.name === 'X/Twitter Official Accounts') return '官方账号监听';
  if (source.name === 'X/Twitter Early Signals') return '可信账号早期信号';
  if (source.name === 'X/Twitter Verified Discovery') return '认证用户发现';
  if (source.name === 'X/Twitter Domain Evidence') return '官方域名证据';
  if (source.name === 'X/Twitter Global Attention') return '全局热度搜索';
  if (source.name === 'Google News RSS Search') return 'Google 新闻搜索';
  if (source.name === 'Bing News RSS Search') return 'Bing 新闻搜索';
  if (source.name === 'arXiv AI Search') return 'AI 论文搜索';
  if (source.name === 'DuckDuckGo Lite Backfill') return 'DuckDuckGo 补漏搜索';
  if (source.name === 'Sogou Weixin Articles') return '微信公众号搜索';
  if (source.name === 'Bilibili AI Videos') return 'AI 视频搜索';
  if (source.name === 'Weibo Hot Search') return '微博热搜搜索';
  if (source.platform === 'rss') return '官方 RSS';
  if (source.platform === 'hacker_news') return '社区讨论';
  return source.name;
}
