import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export type ResolveHostname = (hostname: string) => Promise<string[]>;
export type FetchImpl = (input: string, init: RequestInit) => Promise<Response>;

const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const DEFAULT_RSS_REQUEST_TIMEOUT_MS = 20_000;
const DEFAULT_RSS_MAX_ATTEMPTS = 3;
const DEFAULT_RSS_RETRY_DELAY_MS = 600;
const RSS_REQUEST_HEADERS = {
  Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.8',
  'User-Agent': 'sy-hot-monitor/0.1 (+https://localhost)',
};

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function isAllowedProtocol(url: URL): boolean {
  return url.protocol === 'http:' || url.protocol === 'https:';
}

function isLocalhost(hostname: string): boolean {
  const normalized = stripIpv6Brackets(hostname).toLowerCase().replace(/\.+$/, '');
  return normalized === 'localhost' || normalized.endsWith('.localhost');
}

function parseIpv4(address: string): number[] | undefined {
  const parts = address.split('.');
  if (parts.length !== 4) {
    return undefined;
  }

  const bytes = parts.map((part) => Number(part));
  return bytes.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)
    ? bytes
    : undefined;
}

function ipv4InCidr(bytes: number[], base: number[], prefix: number): boolean {
  let remaining = prefix;

  for (let index = 0; index < 4; index += 1) {
    if (remaining <= 0) {
      return true;
    }

    const bits = Math.min(remaining, 8);
    const mask = (0xff << (8 - bits)) & 0xff;

    if ((bytes[index] & mask) !== (base[index] & mask)) {
      return false;
    }

    remaining -= bits;
  }

  return true;
}

function isUnsafeIpv4(address: string): boolean {
  const bytes = parseIpv4(address);
  if (!bytes) {
    return true;
  }

  const blockedCidrs: Array<[number[], number]> = [
    [[0, 0, 0, 0], 8],
    [[10, 0, 0, 0], 8],
    [[100, 64, 0, 0], 10],
    [[127, 0, 0, 0], 8],
    [[169, 254, 0, 0], 16],
    [[172, 16, 0, 0], 12],
    [[192, 0, 0, 0], 24],
    [[192, 0, 2, 0], 24],
    [[192, 168, 0, 0], 16],
    [[198, 51, 100, 0], 24],
    [[203, 0, 113, 0], 24],
    [[224, 0, 0, 0], 4],
    [[240, 0, 0, 0], 4],
  ];

  return blockedCidrs.some(([base, prefix]) => ipv4InCidr(bytes, base, prefix));
}

function parseIpv6(address: string): number[] | undefined {
  const withoutZone = stripIpv6Brackets(address).split('%')[0].toLowerCase();
  const ipv4Match = withoutZone.match(/(.+:)(\d+\.\d+\.\d+\.\d+)$/);
  const normalized = ipv4Match
    ? `${ipv4Match[1]}${ipv4ToGroups(ipv4Match[2])?.join(':') ?? ''}`
    : withoutZone;

  const parts = normalized.split('::');
  if (parts.length > 2) {
    return undefined;
  }

  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const missing = 8 - head.length - tail.length;

  if (missing < 0 || (parts.length === 1 && missing !== 0)) {
    return undefined;
  }

  const groups = [
    ...head,
    ...Array.from({ length: parts.length === 2 ? missing : 0 }, () => '0'),
    ...tail,
  ];

  if (groups.length !== 8) {
    return undefined;
  }

  const words = groups.map((group) => Number.parseInt(group, 16));
  if (
    words.some(
      (word, index) =>
        !Number.isInteger(word) ||
        word < 0 ||
        word > 0xffff ||
        !/^[0-9a-f]{1,4}$/.test(groups[index]),
    )
  ) {
    return undefined;
  }

  return words.flatMap((word) => [word >> 8, word & 0xff]);
}

function ipv4ToGroups(address: string): string[] | undefined {
  const bytes = parseIpv4(address);
  if (!bytes) {
    return undefined;
  }

  return [
    ((bytes[0] << 8) | bytes[1]).toString(16),
    ((bytes[2] << 8) | bytes[3]).toString(16),
  ];
}

function bytesInCidr(bytes: number[], base: number[], prefix: number): boolean {
  let remaining = prefix;

  for (let index = 0; index < bytes.length; index += 1) {
    if (remaining <= 0) {
      return true;
    }

    const bits = Math.min(remaining, 8);
    const mask = (0xff << (8 - bits)) & 0xff;

    if ((bytes[index] & mask) !== (base[index] & mask)) {
      return false;
    }

    remaining -= bits;
  }

  return true;
}

function isIpv4MappedIpv6(bytes: number[]): boolean {
  return (
    bytes.slice(0, 10).every((byte) => byte === 0) &&
    bytes[10] === 0xff &&
    bytes[11] === 0xff
  );
}

function isUnsafeIpv6(address: string): boolean {
  const bytes = parseIpv6(address);
  if (!bytes) {
    return true;
  }

  if (isIpv4MappedIpv6(bytes)) {
    return isUnsafeIpv4(bytes.slice(12).join('.'));
  }

  const blockedCidrs: Array<[number[], number]> = [
    [Array.from({ length: 16 }, () => 0), 128],
    [[...Array.from({ length: 15 }, () => 0), 1], 128],
    [[0x10, 0x0, ...Array.from({ length: 14 }, () => 0)], 64],
    [[0x20, 0x01, 0x0d, 0xb8, ...Array.from({ length: 12 }, () => 0)], 32],
    [[0xfc, ...Array.from({ length: 15 }, () => 0)], 7],
    [[0xfe, 0x80, ...Array.from({ length: 14 }, () => 0)], 10],
    [[0xff, ...Array.from({ length: 15 }, () => 0)], 8],
  ];

  return blockedCidrs.some(([base, prefix]) => bytesInCidr(bytes, base, prefix));
}

function isUnsafeAddress(address: string): boolean {
  const normalized = stripIpv6Brackets(address);
  const version = isIP(normalized);

  if (version === 4) {
    return isUnsafeIpv4(normalized);
  }

  if (version === 6) {
    return isUnsafeIpv6(normalized);
  }

  return true;
}

async function defaultResolveHostname(hostname: string): Promise<string[]> {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

function unsafeUrlError(reason: string): Error {
  return new Error(`RSS feed URL 不安全: ${reason}`);
}

export function isRssFeedUrlBasicallySafe(value: string): boolean {
  const url = parseUrl(value);
  if (!url || !isAllowedProtocol(url) || isLocalhost(url.hostname)) {
    return false;
  }

  return isIP(stripIpv6Brackets(url.hostname)) === 0;
}

export async function assertSafeRssFeedUrl(
  value: string,
  options: { resolveHostname?: ResolveHostname } = {},
): Promise<void> {
  const url = parseUrl(value);

  if (!url) {
    throw unsafeUrlError('URL 格式不合法');
  }

  if (!isAllowedProtocol(url)) {
    throw unsafeUrlError('仅允许 http/https 协议');
  }

  const hostname = stripIpv6Brackets(url.hostname);
  if (!hostname || isLocalhost(hostname)) {
    throw unsafeUrlError('目标主机不允许访问');
  }

  if (isIP(hostname) !== 0) {
    throw unsafeUrlError('目标主机不允许访问');
  }

  const resolveHostname = options.resolveHostname ?? defaultResolveHostname;
  let addresses: string[];

  try {
    addresses = await resolveHostname(hostname);
  } catch {
    throw unsafeUrlError('目标主机无法解析');
  }

  if (addresses.length === 0 || addresses.some(isUnsafeAddress)) {
    throw unsafeUrlError('目标主机不允许访问');
  }
}

export async function safeFetchRssText(
  value: string,
  options: {
    fetchImpl?: FetchImpl;
    maxRedirects?: number;
    resolveHostname?: ResolveHostname;
    requestTimeoutMs?: number;
    maxAttempts?: number;
    retryDelayMs?: number;
  } = {},
): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_RSS_REQUEST_TIMEOUT_MS;
  const maxAttempts = options.maxAttempts ?? DEFAULT_RSS_MAX_ATTEMPTS;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RSS_RETRY_DELAY_MS;
  let currentUrl = value;

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    await assertSafeRssFeedUrl(currentUrl, {
      resolveHostname: options.resolveHostname,
    });

    const response = await fetchRssWithRetries(fetchImpl, currentUrl, {
      requestTimeoutMs,
      maxAttempts,
      retryDelayMs,
    });

    if (!REDIRECT_STATUSES.has(response.status)) {
      if (!response.ok) {
        throw new Error(
          `RSS feed request failed: ${response.status} ${response.statusText}`.trim(),
        );
      }

      return response.text();
    }

    if (redirectCount >= maxRedirects) {
      throw unsafeUrlError('重定向次数过多');
    }

    const location = response.headers.get('location');
    if (!location) {
      throw unsafeUrlError('重定向缺少 Location');
    }

    currentUrl = new URL(location, currentUrl).toString();
  }

  throw unsafeUrlError('重定向次数过多');
}

function isRetryableRssStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchRssAttempt(
  fetchImpl: FetchImpl,
  url: string,
  requestTimeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);

  try {
    return await fetchImpl(url, {
      redirect: 'manual',
      headers: RSS_REQUEST_HEADERS,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchRssWithRetries(
  fetchImpl: FetchImpl,
  url: string,
  options: {
    requestTimeoutMs: number;
    maxAttempts: number;
    retryDelayMs: number;
  },
): Promise<Response> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    try {
      const response = await fetchRssAttempt(fetchImpl, url, options.requestTimeoutMs);
      if (
        !REDIRECT_STATUSES.has(response.status) &&
        !response.ok &&
        isRetryableRssStatus(response.status) &&
        attempt < options.maxAttempts
      ) {
        await delay(options.retryDelayMs * attempt);
        continue;
      }

      return response;
    } catch (error) {
      lastError = error;
      if (attempt < options.maxAttempts) {
        await delay(options.retryDelayMs * attempt);
        continue;
      }
      throw error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
