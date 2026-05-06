import { createHash } from 'node:crypto';
import { load, type CheerioAPI } from 'cheerio';
import {
  cleanReadableText,
  extractReadableText,
} from '../notifications/articleContentFetcher.js';
import type { UpsertRawItemEnrichmentInput } from '../storage/rawItemEnrichmentsRepository.js';
import type { RawCandidate } from '../../shared/types.js';

export interface ContentEnrichmentResult {
  candidate: RawCandidate;
  enrichment: Omit<UpsertRawItemEnrichmentInput, 'rawItemId'>;
}

export interface ContentEnricher {
  enrich(candidate: RawCandidate): Promise<ContentEnrichmentResult>;
}

export interface HttpContentEnricherOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxCharacters?: number;
}

const defaultTimeoutMs = 6_000;
const defaultMaxCharacters = 500_000;
const articleTypes = new Set(['article', 'newsarticle', 'blogposting', 'report']);

function nowIso(): string {
  return new Date().toISOString();
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function absoluteSafeUrl(value: string | undefined, baseUrl: string): string | undefined {
  if (!value?.trim()) {
    return undefined;
  }

  try {
    const parsed = new URL(value.trim(), baseUrl).toString();
    return isSafeHttpUrl(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function metaContent(
  $: CheerioAPI,
  selectors: readonly string[],
): string | undefined {
  for (const selector of selectors) {
    const content = $(selector).first().attr('content')?.trim();
    if (content) {
      return content;
    }
  }

  return undefined;
}

function cleanMetadataText(value: string | undefined): string | undefined {
  const text = value?.replace(/\s+/g, ' ').trim();
  return text || undefined;
}

function stringFromJsonLd(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return cleanMetadataText(value);
  }

  if (Array.isArray(value)) {
    const parts = value
      .map((item) => stringFromJsonLd(item))
      .filter((item): item is string => Boolean(item));
    return parts.length > 0 ? parts.join(', ') : undefined;
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return stringFromJsonLd(record.name);
  }

  return undefined;
}

function jsonLdImageUrl(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const url = jsonLdImageUrl(item);
      if (url) {
        return url;
      }
    }
    return undefined;
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return jsonLdImageUrl(record.url ?? record.contentUrl);
  }

  return undefined;
}

function recordTypes(record: Record<string, unknown>): string[] {
  const type = record['@type'];
  const types = Array.isArray(type) ? type : [type];
  return types
    .map((item) => (typeof item === 'string' ? item.toLowerCase() : undefined))
    .filter((item): item is string => Boolean(item));
}

function collectJsonLdRecords(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectJsonLdRecords(item));
  }

  if (!value || typeof value !== 'object') {
    return [];
  }

  const record = value as Record<string, unknown>;
  const graphRecords = collectJsonLdRecords(record['@graph']);
  const mainEntityRecords = collectJsonLdRecords(record.mainEntity);

  if (graphRecords.length > 0) {
    return [...graphRecords, ...mainEntityRecords, record];
  }

  return [record, ...mainEntityRecords];
}

function parseJsonLdRecords($: CheerioAPI): Record<string, unknown>[] {
  const records: Record<string, unknown>[] = [];

  $('script[type="application/ld+json"]').each((_index, element) => {
    const rawJson = $(element).text().trim();
    if (!rawJson) {
      return;
    }

    try {
      records.push(...collectJsonLdRecords(JSON.parse(rawJson) as unknown));
    } catch {
      // Ignore malformed structured data and continue with visible metadata.
    }
  });

  return records;
}

function selectJsonLdRecord(
  records: readonly Record<string, unknown>[],
): Record<string, unknown> | undefined {
  return (
    records.find((record) => recordTypes(record).some((type) => articleTypes.has(type))) ??
    records[0]
  );
}

function isoDate(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? undefined : new Date(timestamp).toISOString();
}

function firstIsoDate(
  candidates: readonly { value: string | undefined; source: string }[],
): { value: string; source: string } | undefined {
  for (const candidate of candidates) {
    const value = isoDate(candidate.value);
    if (value) {
      return { value, source: candidate.source };
    }
  }

  return undefined;
}

function firstCleanText(values: readonly (string | undefined)[]): string | undefined {
  for (const value of values) {
    const text = cleanMetadataText(value);
    if (text) {
      return text;
    }
  }

  return undefined;
}

function excerptFromFullText(fullText: string): string | undefined {
  const excerpt = fullText.replace(/\s+/g, ' ').trim();
  if (!excerpt) {
    return undefined;
  }

  return excerpt.length > 300 ? `${excerpt.slice(0, 297)}...` : excerpt;
}

function contentFingerprint(title: string | undefined, fullText: string): string {
  return createHash('sha256').update(`${title ?? ''}\n${fullText}`).digest('hex');
}

function jsonLdMetadata(record: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!record) {
    return {};
  }

  return {
    type: record['@type'],
    headline: stringFromJsonLd(record.headline),
    datePublished: stringFromJsonLd(record.datePublished),
    author: stringFromJsonLd(record.author),
    publisher: stringFromJsonLd(record.publisher),
    inLanguage: stringFromJsonLd(record.inLanguage),
    image: jsonLdImageUrl(record.image),
  };
}

export function extractArticleEnrichment(
  html: string,
  url: string,
  maxCharacters = defaultMaxCharacters,
): Omit<UpsertRawItemEnrichmentInput, 'rawItemId'> {
  const $ = load(html);
  const jsonLdRecords = parseJsonLdRecords($);
  const jsonLdRecord = selectJsonLdRecord(jsonLdRecords);
  const jsonLdDate = stringFromJsonLd(jsonLdRecord?.datePublished);

  const openGraph = {
    title: metaContent($, ['meta[property="og:title"]', 'meta[name="og:title"]']),
    siteName: metaContent($, [
      'meta[property="og:site_name"]',
      'meta[name="og:site_name"]',
    ]),
    image: metaContent($, [
      'meta[property="og:image"]',
      'meta[name="og:image"]',
      'meta[name="twitter:image"]',
    ]),
    publishedTime: metaContent($, [
      'meta[property="article:published_time"]',
      'meta[name="article:published_time"]',
      'meta[property="og:published_time"]',
    ]),
  };
  const title = firstCleanText([
    stringFromJsonLd(jsonLdRecord?.headline),
    openGraph.title ?? metaContent($, ['meta[name="twitter:title"]']),
    $('title').first().text(),
    $('h1').first().text(),
  ]);
  const author = cleanMetadataText(
    stringFromJsonLd(jsonLdRecord?.author) ??
      metaContent($, [
        'meta[name="author"]',
        'meta[property="article:author"]',
        'meta[name="article:author"]',
      ]),
  );
  const siteName = cleanMetadataText(
    stringFromJsonLd(jsonLdRecord?.publisher) ??
      openGraph.siteName ??
      metaContent($, ['meta[name="application-name"]']),
  );
  const language = cleanMetadataText(
    stringFromJsonLd(jsonLdRecord?.inLanguage) ??
      $('html').first().attr('lang') ??
      metaContent($, ['meta[property="og:locale"]', 'meta[http-equiv="content-language"]']),
  );
  const imageUrl = absoluteSafeUrl(
    jsonLdImageUrl(jsonLdRecord?.image) ?? openGraph.image,
    url,
  );
  const canonicalUrl = absoluteSafeUrl(
    $('link[rel~="canonical"]').first().attr('href'),
    url,
  );
  const publishedAt = firstIsoDate([
    { value: jsonLdDate, source: 'json-ld.datePublished' },
    { value: openGraph.publishedTime, source: 'meta.published_time' },
    {
      value: metaContent($, ['meta[name="date"]', 'meta[name="pubdate"]']),
      source: 'meta.published_time',
    },
  ]);
  const fullText = cleanReadableText(extractReadableText(html, maxCharacters));
  const status = fullText ? 'success' : 'extract_failed';

  return {
    canonicalUrl,
    resolvedUrl: url,
    extractedTitle: title,
    excerpt: excerptFromFullText(fullText),
    fullText: fullText || undefined,
    author,
    siteName,
    language,
    imageUrl,
    publishedAt: publishedAt?.value,
    publishedAtSource: publishedAt?.source,
    metadataJson: {
      jsonLd: jsonLdMetadata(jsonLdRecord),
      openGraph,
    },
    status,
    fetchedAt: nowIso(),
    contentFingerprint: contentFingerprint(title, fullText),
  };
}

function abortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Aborted', 'AbortError');
  }

  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === 'AbortError'
    : error instanceof Error && error.name === 'AbortError';
}

async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    const timeout = setTimeout(() => {
      controller.abort();
      reject(abortError());
    }, timeoutMs);

    controller.signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timeout);
      },
      { once: true },
    );
  });

  try {
    return await Promise.race([operation(controller.signal), timeoutPromise]);
  } finally {
    controller.abort();
  }
}

async function fetchHtmlWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number,
): Promise<{ response: Response; html?: string }> {
  return withTimeout(async (signal) => {
    const response = await fetchImpl(url, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'sy-hot-monitor/0.1 enrichment bot',
      },
      signal,
    });

    if (!response.ok) {
      return { response };
    }

    return { response, html: await response.text() };
  }, timeoutMs);
}

function failureEnrichment(
  status: Omit<UpsertRawItemEnrichmentInput, 'rawItemId'>['status'],
  errorMessage?: string,
): Omit<UpsertRawItemEnrichmentInput, 'rawItemId'> {
  return {
    status,
    errorMessage,
    fetchedAt: nowIso(),
    metadataJson: {},
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function definedRecord(
  value: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).filter((entry) => entry[1] !== undefined),
  );
}

function candidateWithEnrichment(
  candidate: RawCandidate,
  enrichment: Omit<UpsertRawItemEnrichmentInput, 'rawItemId'>,
): RawCandidate {
  const existingEnrichment = isPlainRecord(candidate.rawJson.enrichment)
    ? candidate.rawJson.enrichment
    : {};

  return {
    ...candidate,
    title: enrichment.extractedTitle ?? candidate.title,
    content: enrichment.fullText ?? candidate.content,
    publishedAt: enrichment.publishedAt ?? candidate.publishedAt,
    rawJson: {
      ...candidate.rawJson,
      enrichment: {
        ...existingEnrichment,
        ...definedRecord({
          canonicalUrl: enrichment.canonicalUrl,
          author: enrichment.author,
          siteName: enrichment.siteName,
          status: enrichment.status,
        }),
      },
    },
  };
}

export function createHttpContentEnricher(
  options: HttpContentEnricherOptions = {},
): ContentEnricher {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  const maxCharacters = options.maxCharacters ?? defaultMaxCharacters;

  return {
    async enrich(candidate: RawCandidate): Promise<ContentEnrichmentResult> {
      if (!isSafeHttpUrl(candidate.url)) {
        const enrichment = failureEnrichment('blocked', 'Blocked unsafe URL');
        return { candidate: candidateWithEnrichment(candidate, enrichment), enrichment };
      }

      try {
        const { response, html } = await fetchHtmlWithTimeout(
          fetchImpl,
          candidate.url,
          timeoutMs,
        );

        if (!response.ok) {
          const status =
            response.status === 401 || response.status === 403
              ? 'blocked'
              : 'fetch_failed';
          const enrichment = failureEnrichment(status, `HTTP ${response.status}`);
          return { candidate: candidateWithEnrichment(candidate, enrichment), enrichment };
        }

        const enrichment = extractArticleEnrichment(
          html ?? '',
          response.url || candidate.url,
          maxCharacters,
        );
        return { candidate: candidateWithEnrichment(candidate, enrichment), enrichment };
      } catch (error) {
        const enrichment = isAbortError(error)
          ? failureEnrichment('fetch_timeout')
          : failureEnrichment(
              'fetch_failed',
              error instanceof Error ? error.message : String(error),
            );
        return { candidate: candidateWithEnrichment(candidate, enrichment), enrichment };
      }
    },
  };
}
