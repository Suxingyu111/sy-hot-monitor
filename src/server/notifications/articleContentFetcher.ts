import { load, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { cleanText } from '../collector/webCollectorUtils.js';

export interface ArticleContentFetcher {
  fetch(url: string): Promise<string | undefined>;
}

export interface HttpArticleContentFetcherOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxCharacters?: number;
}

const defaultTimeoutMs = 6_000;
const defaultMaxCharacters = 500_000;
const maxLinkedPages = 5;
const articleContainerSelectors = [
  'article',
  '[itemprop="articleBody"]',
  '[data-testid="article-body"]',
  '[data-testid="story-body"]',
  '.article-body',
  '.story-body',
  '.entry-content',
  '.post-content',
  '.article-content',
  'main',
  '[role="main"]',
];

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function textFromElement($: CheerioAPI, element: Element): string {
  const tagName = element.tagName?.toLowerCase();
  const text = cleanText($(element).text());

  if (!text) {
    return '';
  }

  if (tagName === 'li') {
    return `- ${text}`;
  }

  return text;
}

function normalizeStructuredText(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((paragraph) => cleanText(paragraph))
    .filter(Boolean)
    .join('\n\n');
}

function structuredTextValue(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return normalizeStructuredText(value);
  }

  if (Array.isArray(value)) {
    const parts = value
      .map((item) => (typeof item === 'string' ? normalizeStructuredText(item) : ''))
      .filter(Boolean);
    return parts.length > 0 ? parts.join('\n\n') : undefined;
  }

  return undefined;
}

function collectStructuredArticleRecords(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectStructuredArticleRecords(item));
  }

  if (!value || typeof value !== 'object') {
    return [];
  }

  const record = value as Record<string, unknown>;
  const type = record['@type'];
  const types = Array.isArray(type) ? type : [type];
  const isArticle = types.some(
    (item) =>
      typeof item === 'string' &&
      ['article', 'newsarticle', 'blogposting', 'report'].includes(
        item.toLowerCase(),
      ),
  );
  const nested = [
    ...collectStructuredArticleRecords(record['@graph']),
    ...collectStructuredArticleRecords(record.mainEntity),
  ];

  return isArticle ? [record, ...nested] : nested;
}

function extractStructuredArticleText($: CheerioAPI): string[] {
  const candidates: string[] = [];

  $('script[type="application/ld+json"]').each((_index, element) => {
    const rawJson = $(element).text().trim();
    if (!rawJson) {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return;
    }

    for (const record of collectStructuredArticleRecords(parsed)) {
      const articleBody = structuredTextValue(record.articleBody);
      if (!articleBody) {
        continue;
      }

      const headline = structuredTextValue(record.headline);
      candidates.push(
        [headline, articleBody]
          .filter((part): part is string => Boolean(part))
          .join('\n\n'),
      );
    }
  });

  return candidates;
}

function readableTextFromContainer($: CheerioAPI, container: ReturnType<CheerioAPI>): string {
  const blocks: string[] = [];

  container
    .find('h1, h2, h3, h4, p, li, blockquote, pre')
    .each((_index, element) => {
      const text = textFromElement($, element);
      if (text && blocks[blocks.length - 1] !== text) {
        blocks.push(text);
      }
    });

  return blocks.length > 0 ? blocks.join('\n\n') : cleanText(container.text());
}

function scoreReadableText(content: string, sourceWeight: number): number {
  const paragraphs = content.split(/\n{2,}/).filter(Boolean).length;
  return content.length + paragraphs * 200 + sourceWeight;
}

export function extractReadableText(
  html: string,
  maxCharacters = defaultMaxCharacters,
): string {
  const $ = load(html);
  const candidates = extractStructuredArticleText($).map((content) => ({
    content,
    score: scoreReadableText(content, 5_000),
  }));

  $('script, style, noscript, svg, canvas, iframe, nav, header, footer, aside, form').remove();

  for (const [index, selector] of articleContainerSelectors.entries()) {
    $(selector).each((_elementIndex, element) => {
      const container = $(element);
      const content = readableTextFromContainer($, container);
      if (!content) {
        return;
      }

      candidates.push({
        content,
        score: scoreReadableText(content, 2_000 - index * 100),
      });
    });
  }

  const bodyContent = readableTextFromContainer($, $('body').first());
  if (bodyContent) {
    candidates.push({
      content: bodyContent,
      score: scoreReadableText(bodyContent, 0),
    });
  }

  const content =
    candidates.sort((left, right) => right.score - left.score)[0]?.content ??
    cleanText($('body').first().text());
  return content.slice(0, maxCharacters).trim();
}

function absoluteSafeUrl(value: string | undefined, baseUrl: string): string | undefined {
  if (!value) {
    return undefined;
  }

  try {
    const url = new URL(value, baseUrl).toString();
    return isSafeHttpUrl(url) ? url : undefined;
  } catch {
    return undefined;
  }
}

function addLinkedUrl(
  urls: string[],
  seen: Set<string>,
  value: string | undefined,
  baseUrl: string,
): void {
  const url = absoluteSafeUrl(value, baseUrl);
  if (!url || seen.has(url)) {
    return;
  }

  seen.add(url);
  urls.push(url);
}

function extractLinkedArticleUrls(html: string, baseUrl: string): string[] {
  const $ = load(html);
  const urls: string[] = [];
  const seen = new Set<string>([baseUrl]);

  $('link[rel~="canonical"], link[rel~="amphtml"]').each((_index, element) => {
    addLinkedUrl(urls, seen, $(element).attr('href'), baseUrl);
  });
  $('meta[property="og:url"], meta[name="og:url"], meta[name="twitter:url"]').each(
    (_index, element) => {
      addLinkedUrl(urls, seen, $(element).attr('content'), baseUrl);
    },
  );
  $('meta[http-equiv]').each((_index, element) => {
    const httpEquiv = $(element).attr('http-equiv')?.toLowerCase();
    const content = $(element).attr('content') ?? '';
    if (httpEquiv === 'refresh') {
      const match = content.match(/url=(.+)$/i);
      addLinkedUrl(urls, seen, match?.[1]?.trim(), baseUrl);
    }
  });
  $('article a[href], main a[href], body a[href]').each((_index, element) => {
    addLinkedUrl(urls, seen, $(element).attr('href'), baseUrl);
  });

  return urls.slice(0, maxLinkedPages);
}

export function cleanReadableText(value: string): string {
  const normalized = value.trim();
  if (!normalized) {
    return '';
  }

  const withoutMarkdownLinks = normalized.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,
    '$1',
  );
  const hasHtmlTags = /<\/?[a-z][\s\S]*>/i.test(withoutMarkdownLinks);

  if (hasHtmlTags) {
    return extractReadableText(withoutMarkdownLinks);
  }

  return withoutMarkdownLinks
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function createHttpArticleContentFetcher(
  options: HttpArticleContentFetcherOptions = {},
): ArticleContentFetcher {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  const maxCharacters = options.maxCharacters ?? defaultMaxCharacters;

  async function fetchHtml(url: string, signal: AbortSignal): Promise<string | undefined> {
    const response = await fetchImpl(url, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'sy-hot-monitor/0.1',
      },
      signal,
    });

    if (!response.ok) {
      return undefined;
    }

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType && !contentType.includes('text/html')) {
      return undefined;
    }

    return response.text();
  }

  async function fetchBestContent(
    url: string,
    signal: AbortSignal,
    seen = new Set<string>(),
    depth = 1,
  ): Promise<string | undefined> {
    if (seen.has(url)) {
      return undefined;
    }
    seen.add(url);

    const html = await fetchHtml(url, signal);
    if (!html) {
      return undefined;
    }

    let bestContent = extractReadableText(html, maxCharacters);
    if (depth <= 0) {
      return bestContent.length > 0 ? bestContent : undefined;
    }

    for (const linkedUrl of extractLinkedArticleUrls(html, url)) {
      const linkedContent = await fetchBestContent(
        linkedUrl,
        signal,
        seen,
        depth - 1,
      );
      if ((linkedContent?.length ?? 0) > bestContent.length) {
        bestContent = linkedContent ?? bestContent;
      }
    }

    return bestContent.length > 0 ? bestContent : undefined;
  }

  return {
    async fetch(url: string): Promise<string | undefined> {
      if (!isSafeHttpUrl(url)) {
        return undefined;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      try {
        return await fetchBestContent(url, controller.signal);
      } catch {
        return undefined;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
