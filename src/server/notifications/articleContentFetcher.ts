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
const maxLinkedPages = 3;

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

export function extractReadableText(
  html: string,
  maxCharacters = defaultMaxCharacters,
): string {
  const $ = load(html);
  $('script, style, noscript, svg, canvas, iframe, nav, header, footer, aside, form').remove();

  const container =
    [$('article').first(), $('main').first(), $('[role="main"]').first()].find(
      (candidate) => candidate.length > 0,
    ) ?? $('body').first();
  const blocks: string[] = [];

  container
    .find('h1, h2, h3, h4, p, li, blockquote, pre')
    .each((_index, element) => {
      const text = textFromElement($, element);
      if (text && blocks[blocks.length - 1] !== text) {
        blocks.push(text);
      }
    });

  const content = blocks.length > 0 ? blocks.join('\n\n') : cleanText(container.text());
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
