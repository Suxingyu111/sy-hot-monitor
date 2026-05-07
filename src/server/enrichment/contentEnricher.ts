import { createHash } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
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
  maxBytes?: number;
  maxRedirects?: number;
  resolveHostname?: (hostname: string) => Promise<readonly string[]>;
}

const defaultTimeoutMs = 6_000;
const defaultMaxCharacters = 500_000;
const defaultMaxBytes = 2_000_000;
const defaultMaxRedirects = 3;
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

class ContentBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContentBlockedError';
  }
}

function isContentBlockedError(error: unknown): error is ContentBlockedError {
  return error instanceof Error && error.name === 'ContentBlockedError';
}

async function defaultResolveHostname(hostname: string): Promise<string[]> {
  const addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  return addresses.map((address) => address.address);
}

function normalizedHostname(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1).toLowerCase()
    : hostname.toLowerCase();
}

function isLocalHostname(hostname: string): boolean {
  const normalized = normalizedHostname(hostname);
  return normalized === 'localhost' || normalized.endsWith('.localhost');
}

function ipv4Parts(address: string): [number, number, number, number] | undefined {
  const parts = address.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return undefined;
  }

  return parts as [number, number, number, number];
}

function isBlockedIpv4(address: string): boolean {
  const parts = ipv4Parts(address);
  if (!parts) return true;

  const [first, second] = parts;
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    first === 169 && second === 254 ||
    first === 172 && second >= 16 && second <= 31 ||
    first === 192 && (second === 0 || second === 168) ||
    first === 100 && second >= 64 && second <= 127 ||
    first === 198 && (second === 18 || second === 19) ||
    first >= 224
  );
}

function isBenchmarkIpv4(address: string): boolean {
  const parts = ipv4Parts(address);
  if (!parts) return false;

  const [first, second] = parts;
  return first === 198 && (second === 18 || second === 19);
}

function isBlockedIpv6(address: string): boolean {
  const normalized = address.toLowerCase();
  const mappedIpv4 = normalized.startsWith('::ffff:')
    ? normalized.slice('::ffff:'.length)
    : undefined;
  if (mappedIpv4 && isIP(mappedIpv4) === 4) {
    return isBlockedIpv4(mappedIpv4);
  }

  return (
    normalized === '::' ||
    normalized === '::1' ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb') ||
    normalized.startsWith('ff') ||
    normalized.startsWith('2001:db8:')
  );
}

function isBlockedNetworkAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isBlockedIpv4(address);
  if (version === 6) return isBlockedIpv6(address);
  return true;
}

function isAllowedResolvedProxyAddress(address: string): boolean {
  return isIP(address) === 4 && isBenchmarkIpv4(address);
}

async function assertSafeFetchUrl(
  url: string,
  resolveHostname: NonNullable<HttpContentEnricherOptions['resolveHostname']>,
): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ContentBlockedError('Blocked malformed URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ContentBlockedError('Blocked non-HTTP URL');
  }

  const hostname = normalizedHostname(parsed.hostname);
  if (!hostname || isLocalHostname(hostname)) {
    throw new ContentBlockedError('Blocked local hostname');
  }

  if (isIP(hostname)) {
    if (isBlockedNetworkAddress(hostname)) {
      throw new ContentBlockedError('Blocked private network URL');
    }
    return;
  }

  const addresses = await resolveHostname(hostname);
  if (
    addresses.length === 0 ||
    addresses.some(
      (address) => isBlockedNetworkAddress(address) && !isAllowedResolvedProxyAddress(address),
    )
  ) {
    throw new ContentBlockedError('Blocked private network URL');
  }
}

function googleNewsArticleId(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'news.google.com') return undefined;

    const parts = parsed.pathname.split('/').filter(Boolean);
    const markerIndex = parts.findIndex((part) => part === 'articles');
    const articleId = markerIndex >= 0 ? parts[markerIndex + 1] : undefined;
    return articleId?.trim() ? articleId : undefined;
  } catch {
    return undefined;
  }
}

function googleNewsDecoderParams(html: string): {
  signature: string;
  timestamp: string;
} | undefined {
  const $ = load(html);
  const element = $('[data-n-a-sg][data-n-a-ts]').first();
  const signature = element.attr('data-n-a-sg')?.trim();
  const timestamp = element.attr('data-n-a-ts')?.trim();

  return signature && timestamp ? { signature, timestamp } : undefined;
}

function googleNewsBatchPayload(
  articleId: string,
  params: { signature: string; timestamp: string },
): string {
  const request = [
    'garturlreq',
    [
      ['X', 'X', ['X', 'X'], null, null, 1, 1, 'US:en', null, 1, null, null, null, null, null, 0, 1],
      'X',
      'X',
      1,
      [1, 1, 1],
      1,
      1,
      null,
      0,
      0,
      null,
      0,
    ],
    articleId,
    Number(params.timestamp),
    params.signature,
  ];

  return `f.req=${encodeURIComponent(JSON.stringify([
    [
      [
        'Fbv4je',
        JSON.stringify(request),
      ],
    ],
  ]))}`;
}

function urlsFromValue(value: unknown, urls: string[]): void {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      urlsFromValue(parsed, urls);
    } catch {
      const matches = value.match(/https?:\/\/[^"\\\]\s]+/g);
      if (matches) urls.push(...matches);
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      urlsFromValue(item, urls);
    }
    return;
  }

  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) {
      urlsFromValue(item, urls);
    }
  }
}

function googleBatchResponseBody(text: string): string {
  const payloadStart = text.indexOf('\n\n');
  return payloadStart >= 0 ? text.slice(payloadStart + 2).trim() : text.trim();
}

function decodedUrlFromGoogleBatchResponse(text: string): string | undefined {
  const body = googleBatchResponseBody(text);
  if (!body) return undefined;

  try {
    const parsed = JSON.parse(body) as unknown;
    const urls: string[] = [];
    urlsFromValue(parsed, urls);
    return urls.find((url) => {
      try {
        return new URL(url).hostname !== 'news.google.com';
      } catch {
        return false;
      }
    });
  } catch {
    return undefined;
  }
}

async function decodeGoogleNewsUrl(
  fetchImpl: typeof fetch,
  url: string,
  signal: AbortSignal,
  resolveHostname: NonNullable<HttpContentEnricherOptions['resolveHostname']>,
): Promise<string | undefined> {
  const articleId = googleNewsArticleId(url);
  if (!articleId) return undefined;

  const paramsHtml = await fetchGoogleNewsDecoderHtml(
    fetchImpl,
    `https://news.google.com/articles/${articleId}`,
    signal,
    resolveHostname,
  );
  if (!paramsHtml) return undefined;

  const params = googleNewsDecoderParams(paramsHtml);
  if (!params) return undefined;

  const batchUrl = 'https://news.google.com/_/DotsSplashUi/data/batchexecute';
  await assertSafeFetchUrl(batchUrl, resolveHostname);
  const batchResponse = await fetchImpl(batchUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'User-Agent': 'sy-hot-monitor/0.1 enrichment bot',
    },
    body: googleNewsBatchPayload(articleId, params),
    redirect: 'manual',
    signal,
  });
  if (!batchResponse.ok) return undefined;

  const decodedUrl = decodedUrlFromGoogleBatchResponse(
    await readResponseText(batchResponse, defaultMaxBytes),
  );
  if (!decodedUrl) return undefined;

  await assertSafeFetchUrl(decodedUrl, resolveHostname);
  return decodedUrl;
}

async function fetchGoogleNewsDecoderHtml(
  fetchImpl: typeof fetch,
  url: string,
  signal: AbortSignal,
  resolveHostname: NonNullable<HttpContentEnricherOptions['resolveHostname']>,
): Promise<string | undefined> {
  let currentUrl = url;

  for (let redirectCount = 0; redirectCount <= defaultMaxRedirects; redirectCount += 1) {
    await assertSafeFetchUrl(currentUrl, resolveHostname);
    const response = await fetchImpl(currentUrl, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'sy-hot-monitor/0.1 enrichment bot',
      },
      redirect: 'manual',
      signal,
    });

    if (isRedirectResponse(response)) {
      const location = response.headers.get('location');
      if (!location) return undefined;
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    return response.ok ? readResponseText(response, defaultMaxBytes) : undefined;
  }

  return undefined;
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
  maxBytes: number,
  maxRedirects: number,
  resolveHostname: NonNullable<HttpContentEnricherOptions['resolveHostname']>,
): Promise<{ response: Response; html?: string; finalUrl: string }> {
  return withTimeout(async (signal) => {
    let currentUrl = await decodeGoogleNewsUrl(
      fetchImpl,
      url,
      signal,
      resolveHostname,
    ) ?? url;

    for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
      await assertSafeFetchUrl(currentUrl, resolveHostname);
      const response = await fetchImpl(currentUrl, {
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'User-Agent': 'sy-hot-monitor/0.1 enrichment bot',
        },
        redirect: 'manual',
        signal,
      });

      if (response.url && response.url !== currentUrl) {
        await assertSafeFetchUrl(response.url, resolveHostname);
      }

      if (isRedirectResponse(response)) {
        const location = response.headers.get('location');
        if (!location) {
          return { response, finalUrl: currentUrl };
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      if (!response.ok) {
        return { response, finalUrl: currentUrl };
      }

      assertHtmlResponse(response);
      return { response, html: await readResponseText(response, maxBytes), finalUrl: currentUrl };
    }

    throw new ContentBlockedError('Too many redirects while fetching article');
  }, timeoutMs);
}

function isRedirectResponse(response: Response): boolean {
  return response.status >= 300 && response.status < 400;
}

function responseHeader(response: Response, name: string): string | null {
  return response.headers?.get(name) ?? null;
}

function assertHtmlResponse(response: Response): void {
  const contentType = responseHeader(response, 'content-type')
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase();

  if (contentType !== 'text/html' && contentType !== 'application/xhtml+xml') {
    throw new ContentBlockedError(
      `Unsupported content type: ${contentType || 'missing'}`,
    );
  }
}

function declaredContentLength(response: Response): number | undefined {
  const value = responseHeader(response, 'content-length');
  if (!value) return undefined;

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

async function readResponseText(response: Response, maxBytes: number): Promise<string> {
  const declaredLength = declaredContentLength(response);
  if (declaredLength !== undefined && declaredLength > maxBytes) {
    throw new ContentBlockedError('Response exceeds enrichment byte limit');
  }

  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new ContentBlockedError('Response exceeds enrichment byte limit');
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let bytesRead = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ContentBlockedError('Response exceeds enrichment byte limit');
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }

    chunks.push(decoder.decode());
    return chunks.join('');
  } finally {
    reader.releaseLock();
  }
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

function fallbackEnrichmentFromCandidate(
  candidate: RawCandidate,
  attemptedEnrichment: Omit<UpsertRawItemEnrichmentInput, 'rawItemId'>,
): Omit<UpsertRawItemEnrichmentInput, 'rawItemId'> {
  const collectorContent = cleanReadableText(candidate.content);
  const titleContent = cleanReadableText(candidate.title);
  const fullText = collectorContent || titleContent;
  if (!fullText) {
    return attemptedEnrichment;
  }

  return {
    ...attemptedEnrichment,
    excerpt: excerptFromFullText(fullText),
    fullText,
    status: 'success',
    errorMessage: attemptedEnrichment.errorMessage,
    contentFingerprint: contentFingerprint(
      attemptedEnrichment.extractedTitle ?? candidate.title,
      fullText,
    ),
    metadataJson: {
      ...attemptedEnrichment.metadataJson,
      fallback: collectorContent ? 'collector_content' : 'collector_title',
      fallbackReason: attemptedEnrichment.status,
    },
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
  const maxBytes = options.maxBytes ?? defaultMaxBytes;
  const maxRedirects = options.maxRedirects ?? defaultMaxRedirects;
  const resolveHostname = options.resolveHostname ?? defaultResolveHostname;

  return {
    async enrich(candidate: RawCandidate): Promise<ContentEnrichmentResult> {
      if (!isSafeHttpUrl(candidate.url)) {
        const enrichment = failureEnrichment('blocked', 'Blocked unsafe URL');
        return { candidate: candidateWithEnrichment(candidate, enrichment), enrichment };
      }

      try {
        const { response, html, finalUrl } = await fetchHtmlWithTimeout(
          fetchImpl,
          candidate.url,
          timeoutMs,
          maxBytes,
          maxRedirects,
          resolveHostname,
        );

        if (!response.ok) {
          const status =
            response.status === 401 || response.status === 403
              ? 'blocked'
              : 'fetch_failed';
          const failedEnrichment = {
            ...failureEnrichment(status, `HTTP ${response.status}`),
            resolvedUrl: response.url || finalUrl || candidate.url,
          };
          const enrichment = fallbackEnrichmentFromCandidate(candidate, failedEnrichment);
          return { candidate: candidateWithEnrichment(candidate, enrichment), enrichment };
        }

        const enrichment = extractArticleEnrichment(
          html ?? '',
          response.url || finalUrl || candidate.url,
          maxCharacters,
        );
        const usableEnrichment = enrichment.status === 'extract_failed'
          ? fallbackEnrichmentFromCandidate(candidate, enrichment)
          : enrichment;
        return {
          candidate: candidateWithEnrichment(candidate, usableEnrichment),
          enrichment: usableEnrichment,
        };
      } catch (error) {
        const failedEnrichment = isAbortError(error)
          ? failureEnrichment('fetch_timeout')
          : isContentBlockedError(error)
            ? failureEnrichment('blocked', error.message)
          : failureEnrichment(
              'fetch_failed',
              error instanceof Error ? error.message : String(error),
            );
        const enrichment = isContentBlockedError(error)
          ? failedEnrichment
          : fallbackEnrichmentFromCandidate(candidate, failedEnrichment);
        return { candidate: candidateWithEnrichment(candidate, enrichment), enrichment };
      }
    },
  };
}
