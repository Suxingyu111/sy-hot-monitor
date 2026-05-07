#!/usr/bin/env node
import process from 'node:process';

const defaultSources = ['rss', 'search_rss', 'hacker_news', 'duckduckgo_lite'];
const defaultRssFeeds = [
  ['OpenAI Blog RSS', 'https://openai.com/news/rss.xml', 'official'],
  ['Google DeepMind Blog RSS', 'https://deepmind.google/blog/rss.xml', 'official'],
  ['Hugging Face Blog RSS', 'https://huggingface.co/blog/feed.xml', 'official'],
  ['Microsoft AI Blog RSS', 'https://blogs.microsoft.com/ai/feed/', 'official'],
  ['GitHub AI & ML Blog RSS', 'https://github.blog/ai-and-ml/feed/', 'official'],
];
const searchRssSources = [
  {
    name: 'Bing News RSS Search',
    provider: 'bing_news',
    authorityLevel: 'trusted',
    template: 'https://www.bing.com/news/search?q={query}&format=rss',
    queries: [
      '"{keyword}" AI announcement',
      '"{keyword}" release',
      '"{keyword}" launch',
      '"{keyword}" benchmark',
      '"{keyword}" paper',
      '"{keyword}" agent',
      '"{keyword}" coding',
    ],
  },
  {
    name: 'Google News RSS Search',
    provider: 'google_news',
    authorityLevel: 'trusted',
    template: 'https://news.google.com/rss/search?q={query}&hl=en-US&gl=US&ceid=US:en',
    queries: [
      '"{keyword}" AI when:1d',
      '"{keyword}" announcement when:1d',
      '"{keyword}" release when:1d',
      '"{keyword}" launch when:1d',
      '"{keyword}" benchmark when:1d',
      '"{keyword}" paper when:1d',
      '"{keyword}" agent when:1d',
    ],
  },
  {
    name: 'arXiv AI Search',
    provider: 'arxiv',
    authorityLevel: 'trusted',
    template: 'https://export.arxiv.org/api/query?search_query={query}&start=0&max_results=10&sortBy=submittedDate&sortOrder=descending',
    queries: [
      '(cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:cs.CV OR cat:stat.ML) AND all:"{keyword}"',
      '(cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:cs.CV OR cat:stat.ML) AND ti:"{keyword}"',
    ],
  },
];

function usage() {
  return `AI Hot Monitor Native scanner

Usage:
  node scripts/scan.mjs --topic "AI 编程工具" --keywords "Claude Code,Cursor" [options]

Options:
  --keywords <csv>        Required unless --topic alone is enough for source-only scans
  --topic <text>          Monitoring topic
  --window-hours <n>      Recent window, default 24
  --sources <csv>         rss,search_rss,hacker_news,duckduckgo_lite,sogou_weixin,bilibili,weibo_hot
  --limit <n>             Total item limit, default 120
  --per-source-limit <n>  Per collector/keyword limit, default 20
  --searxng-url <url>     Optional SearXNG instance URL
  --help                  Show this help
`;
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const [rawKey, inlineValue] = token.slice(2).split('=');
    if (inlineValue !== undefined) {
      args[rawKey] = inlineValue;
      continue;
    }
    const next = argv[index + 1];
    if (next && !next.startsWith('--')) {
      args[rawKey] = next;
      index += 1;
    } else {
      args[rawKey] = true;
    }
  }
  return args;
}

function csv(value, fallback = []) {
  if (typeof value !== 'string') return fallback;
  return Array.from(new Set(value.split(',').map((item) => item.trim()).filter(Boolean)));
}

function numberArg(value, fallback, min = 1, max = 10000) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min ? Math.min(parsed, max) : fallback;
}

function decodeHtml(value) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)));
}

function cleanText(value) {
  return decodeHtml(String(value ?? ''))
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(block, names) {
  for (const name of names) {
    const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i'));
    if (match?.[1]) return cleanText(match[1]);
  }
  return '';
}

function attr(block, tagName, attrName) {
  const match = block.match(new RegExp(`<${tagName}[^>]*\\s${attrName}=["']([^"']+)["'][^>]*>`, 'i'));
  return match?.[1] ? decodeHtml(match[1]).trim() : '';
}

function blocks(xml, name) {
  const result = [];
  const regex = new RegExp(`<${name}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${name}>`, 'gi');
  let match;
  while ((match = regex.exec(xml))) result.push(match[0]);
  return result;
}

function parseFeedItems(xml) {
  const items = [];
  for (const block of blocks(xml, 'item')) {
    const title = tag(block, ['title']);
    const url = tag(block, ['link']) || attr(block, 'link', 'href');
    if (!title || !url) continue;
    items.push({
      externalId: tag(block, ['guid', 'id']) || url,
      title,
      url,
      content: tag(block, ['description', 'content:encoded', 'summary']),
      publishedAt: tag(block, ['pubDate', 'published', 'updated']),
      raw: {},
    });
  }
  for (const block of blocks(xml, 'entry')) {
    const title = tag(block, ['title']);
    const url = attr(block, 'link', 'href') || tag(block, ['link']);
    if (!title || !url) continue;
    items.push({
      externalId: tag(block, ['id']) || url,
      title,
      url,
      content: tag(block, ['summary', 'content']),
      publishedAt: tag(block, ['published', 'updated']),
      raw: {},
    });
  }
  return items;
}

async function fetchText(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'user-agent': 'ai-hot-monitor-native/1.0 (+agent-skill)',
        accept: 'application/rss+xml, application/atom+xml, application/json, text/html, */*',
      },
    });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`.trim());
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, timeoutMs = 15000) {
  return JSON.parse(await fetchText(url, timeoutMs));
}

function containsKeyword(item, keyword) {
  const needle = keyword?.trim().toLowerCase();
  if (!needle) return true;
  return [item.title, item.content, item.url].some((value) => String(value ?? '').toLowerCase().includes(needle));
}

function withinWindow(publishedAt, windowHours, nowMs) {
  if (!publishedAt) return true;
  const parsed = Date.parse(publishedAt);
  if (!Number.isFinite(parsed)) return true;
  return parsed >= nowMs - windowHours * 60 * 60 * 1000;
}

function candidate(input, source, item, keyword, score = 0.4) {
  return {
    id: `candidate_${Math.random().toString(36).slice(2, 10)}`,
    topic: input.topic,
    platform: source.platform,
    sourceName: source.name,
    sourceType: source.sourceType,
    authorityLevel: source.authorityLevel,
    url: item.url,
    title: cleanText(item.title),
    content: cleanText(item.content ?? ''),
    publishedAt: item.publishedAt,
    collectedAt: input.now.toISOString(),
    keyword,
    engagement: item.engagement ?? {},
    score,
    raw: {
      externalId: item.externalId,
      provider: source.provider,
      ...item.raw,
    },
  };
}

async function collectRss(input) {
  const items = [];
  for (const [name, url, authorityLevel] of defaultRssFeeds) {
    try {
      const parsed = parseFeedItems(await fetchText(url));
      for (const item of parsed) {
        if (!withinWindow(item.publishedAt, input.windowHours, input.nowMs)) continue;
        const matchedKeyword = input.keywords.find((keyword) => containsKeyword(item, keyword));
        if (input.keywords.length > 0 && !matchedKeyword) continue;
        items.push(candidate(input, {
          platform: 'rss',
          name,
          sourceType: 'official',
          authorityLevel,
          provider: 'rss',
        }, item, matchedKeyword, 0.8));
        if (items.length >= input.perSourceLimit) break;
      }
    } catch (error) {
      input.errors.push({ source: name, message: String(error.message ?? error) });
    }
  }
  return items;
}

function renderTemplate(template, values) {
  return template.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(values[key] ?? ''));
}

async function collectSearchRss(input) {
  const items = [];
  for (const keyword of input.keywords) {
    for (const source of searchRssSources) {
      for (const queryTemplate of source.queries.slice(0, 3)) {
        const query = queryTemplate.replaceAll('{keyword}', keyword);
        const url = renderTemplate(source.template, { query, keyword });
        try {
          const parsed = parseFeedItems(await fetchText(url));
          for (const item of parsed) {
            if (!withinWindow(item.publishedAt, input.windowHours, input.nowMs)) continue;
            if (!containsKeyword(item, keyword)) continue;
            items.push(candidate(input, {
              platform: 'search_rss',
              name: source.name,
              sourceType: source.provider === 'arxiv' ? 'official' : 'search',
              authorityLevel: source.authorityLevel,
              provider: source.provider,
            }, item, keyword, source.provider === 'arxiv' ? 0.65 : 0.55));
            if (items.length >= input.perSourceLimit * input.keywords.length) break;
          }
        } catch (error) {
          input.errors.push({ source: source.name, query, message: String(error.message ?? error) });
        }
        if (items.length >= input.limit) return items;
      }
    }
  }
  return items;
}

async function collectHackerNews(input) {
  const storyIds = [];
  for (const list of ['newstories', 'topstories']) {
    try {
      const ids = await fetchJson(`https://hacker-news.firebaseio.com/v0/${list}.json`);
      if (Array.isArray(ids)) storyIds.push(...ids.slice(0, 40));
    } catch (error) {
      input.errors.push({ source: `Hacker News ${list}`, message: String(error.message ?? error) });
    }
  }
  const seen = new Set();
  const items = [];
  for (const id of storyIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    try {
      const story = await fetchJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
      if (!story || story.type !== 'story' || story.deleted || story.dead || !story.title) continue;
      const item = {
        externalId: String(story.id),
        title: story.title,
        url: story.url || `https://news.ycombinator.com/item?id=${story.id}`,
        content: story.text || '',
        publishedAt: story.time ? new Date(story.time * 1000).toISOString() : undefined,
        engagement: {
          points: Number.isFinite(story.score) ? story.score : undefined,
          comments: Number.isFinite(story.descendants) ? story.descendants : undefined,
          by: story.by,
        },
        raw: story,
      };
      if (!withinWindow(item.publishedAt, input.windowHours, input.nowMs)) continue;
      const matchedKeyword = input.keywords.find((keyword) => containsKeyword(item, keyword));
      if (input.keywords.length > 0 && !matchedKeyword) continue;
      items.push(candidate(input, {
        platform: 'hacker_news',
        name: 'Hacker News AI',
        sourceType: 'community',
        authorityLevel: 'community',
        provider: 'hacker_news',
      }, item, matchedKeyword, Math.min(1, ((story.score ?? 0) + (story.descendants ?? 0)) / 250)));
      if (items.length >= input.perSourceLimit) break;
    } catch (error) {
      input.errors.push({ source: 'Hacker News item', id, message: String(error.message ?? error) });
    }
  }
  return items;
}

function htmlLinks(html) {
  const links = [];
  const regex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = regex.exec(html))) {
    const url = decodeHtml(match[1]);
    const title = cleanText(match[2]);
    if (title && /^https?:\/\//.test(url)) links.push({ title, url, content: '', raw: {} });
  }
  return links;
}

async function collectDuckDuckGoLite(input) {
  const items = [];
  for (const keyword of input.keywords) {
    const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(`${keyword} AI news`)}`;
    try {
      for (const item of htmlLinks(await fetchText(url)).slice(0, input.perSourceLimit)) {
        if (!containsKeyword(item, keyword)) continue;
        items.push(candidate(input, {
          platform: 'duckduckgo_lite',
          name: 'DuckDuckGo Lite',
          sourceType: 'search',
          authorityLevel: 'community',
          provider: 'duckduckgo_lite',
        }, item, keyword, 0.35));
      }
    } catch (error) {
      input.errors.push({ source: 'DuckDuckGo Lite', keyword, message: String(error.message ?? error) });
    }
  }
  return items;
}

async function collectSogouWeixin(input) {
  const items = [];
  for (const keyword of input.keywords) {
    const url = `https://weixin.sogou.com/weixin?type=2&query=${encodeURIComponent(keyword)}`;
    try {
      for (const item of htmlLinks(await fetchText(url)).slice(0, input.perSourceLimit)) {
        items.push(candidate(input, {
          platform: 'sogou_weixin',
          name: 'Sogou Weixin Articles',
          sourceType: 'search',
          authorityLevel: 'community',
          provider: 'sogou_weixin',
        }, item, keyword, 0.3));
      }
    } catch (error) {
      input.errors.push({ source: 'Sogou Weixin', keyword, message: String(error.message ?? error) });
    }
  }
  return items;
}

async function collectBilibili(input) {
  const items = [];
  for (const keyword of input.keywords) {
    const url = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&order=pubdate&page=1&keyword=${encodeURIComponent(keyword)}`;
    try {
      const payload = await fetchJson(url);
      const result = Array.isArray(payload?.data?.result) ? payload.data.result : [];
      for (const video of result.slice(0, input.perSourceLimit)) {
        const item = {
          externalId: video.bvid || video.aid,
          title: cleanText(video.title || ''),
          url: video.arcurl || (video.bvid ? `https://www.bilibili.com/video/${video.bvid}` : ''),
          content: cleanText(video.description || ''),
          publishedAt: video.pubdate ? new Date(video.pubdate * 1000).toISOString() : undefined,
          engagement: {
            play: video.play,
            favorites: video.favorites,
            author: video.author,
          },
          raw: video,
        };
        if (!item.title || !item.url) continue;
        items.push(candidate(input, {
          platform: 'bilibili',
          name: 'Bilibili AI Videos',
          sourceType: 'community',
          authorityLevel: 'community',
          provider: 'bilibili',
        }, item, keyword, 0.35));
      }
    } catch (error) {
      input.errors.push({ source: 'Bilibili', keyword, message: String(error.message ?? error) });
    }
  }
  return items;
}

async function collectWeiboHot(input) {
  const items = [];
  try {
    const payload = await fetchJson('https://weibo.com/ajax/statuses/hot_band');
    const rows = Array.isArray(payload?.data?.band_list) ? payload.data.band_list : [];
    for (const row of rows) {
      const title = cleanText(row.word || row.note || '');
      if (!title) continue;
      const matchedKeyword = input.keywords.find((keyword) => title.toLowerCase().includes(keyword.toLowerCase()));
      if (input.keywords.length > 0 && !matchedKeyword) continue;
      items.push(candidate(input, {
        platform: 'weibo_hot',
        name: 'Weibo Hot Search',
        sourceType: 'community',
        authorityLevel: 'community',
        provider: 'weibo_hot',
      }, {
        externalId: row.word_scheme || title,
        title,
        url: `https://s.weibo.com/weibo?q=${encodeURIComponent(title)}`,
        content: title,
        engagement: { rawHot: row.raw_hot, category: row.category },
        raw: row,
      }, matchedKeyword, 0.3));
      if (items.length >= input.perSourceLimit) break;
    }
  } catch (error) {
    input.errors.push({ source: 'Weibo Hot Search', message: String(error.message ?? error) });
  }
  return items;
}

async function collectSearxng(input) {
  if (!input.searxngUrl) {
    input.errors.push({ source: 'SearXNG', message: 'Missing --searxng-url, skipped optional source' });
    return [];
  }
  const base = input.searxngUrl.replace(/\/+$/, '');
  const items = [];
  for (const keyword of input.keywords) {
    try {
      const payload = await fetchJson(`${base}/search?q=${encodeURIComponent(keyword)}&format=json`);
      const results = Array.isArray(payload?.results) ? payload.results : [];
      for (const result of results.slice(0, input.perSourceLimit)) {
        if (!result.title || !result.url) continue;
        items.push(candidate(input, {
          platform: 'searxng',
          name: 'SearXNG',
          sourceType: 'search',
          authorityLevel: 'community',
          provider: 'searxng',
        }, {
          externalId: result.url,
          title: result.title,
          url: result.url,
          content: result.content || '',
          raw: result,
        }, keyword, 0.35));
      }
    } catch (error) {
      input.errors.push({ source: 'SearXNG', keyword, message: String(error.message ?? error) });
    }
  }
  return items;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(usage());
    return;
  }
  const input = {
    topic: typeof args.topic === 'string' ? args.topic.trim() : '',
    keywords: csv(args.keywords),
    sources: csv(args.sources, defaultSources),
    windowHours: numberArg(args['window-hours'], 24, 1, 168),
    limit: numberArg(args.limit, 120, 1, 1000),
    perSourceLimit: numberArg(args['per-source-limit'], 20, 1, 200),
    searxngUrl: typeof args['searxng-url'] === 'string' ? args['searxng-url'] : '',
    now: new Date(),
    nowMs: Date.now(),
    errors: [],
  };
  if (input.keywords.length === 0 && !input.topic) {
    throw new Error('请提供 --keywords 或 --topic');
  }

  const collectors = {
    rss: collectRss,
    search_rss: collectSearchRss,
    hacker_news: collectHackerNews,
    duckduckgo_lite: collectDuckDuckGoLite,
    sogou_weixin: collectSogouWeixin,
    bilibili: collectBilibili,
    weibo_hot: collectWeiboHot,
    searxng: collectSearxng,
    x: async () => {
      input.errors.push({ source: 'X/Twitter', message: 'X/Twitter is optional and is not enabled by this no-key scanner. Provide explicit integration before use.' });
      return [];
    },
  };

  const collected = [];
  for (const source of input.sources) {
    const collector = collectors[source];
    if (!collector) {
      input.errors.push({ source, message: 'Unknown source, skipped' });
      continue;
    }
    collected.push(...await collector(input));
    if (collected.length >= input.limit) break;
  }

  process.stdout.write(`${JSON.stringify({
    topic: input.topic,
    keywords: input.keywords,
    windowHours: input.windowHours,
    generatedAt: input.now.toISOString(),
    items: collected.slice(0, input.limit),
    errors: input.errors,
  }, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
