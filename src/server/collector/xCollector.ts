import type { RawCandidate } from '../../shared/types.js';
import {
  positiveInteger,
  stringArray,
} from './sourceConfig.js';
import type {
  SourceCollectInput,
  SourceCollectResult,
  SourceCollector,
} from './sourceCollector.js';

const TWITTERAPI_IO_BASE_URL = 'https://api.twitterapi.io';
const ADVANCED_SEARCH_PATH = '/twitter/tweet/advanced_search';
const MAX_RESULTS_DEFAULT = 10;
const MAX_RESULTS_LIMIT = 100;
const MAX_PAGES_LIMIT = 5;
const defaultMaxApiRequestsPerScan = 30;
const defaultTwitterApiTimeoutMs = 20_000;
const defaultTwitterApiMaxAttempts = 1;
const twitterApiRetryBaseDelayMs = 750;

interface XCollectorDeps {
  apiKey?: string;
  requestJson?: (params: Record<string, string>) => Promise<unknown>;
  requestTimeoutMs?: number;
}

interface XConfiguredCollectorDeps {
  requestJson?: (params: Record<string, string>) => Promise<unknown>;
}

interface TwitterApiUser {
  id?: unknown;
  name?: unknown;
  userName?: unknown;
  isBlueVerified?: unknown;
  verifiedType?: unknown;
  followers?: unknown;
  createdAt?: unknown;
  isAutomated?: unknown;
  possiblySensitive?: unknown;
}

interface TwitterApiTweet {
  id?: unknown;
  url?: unknown;
  text?: unknown;
  createdAt?: unknown;
  retweetCount?: unknown;
  replyCount?: unknown;
  likeCount?: unknown;
  quoteCount?: unknown;
  viewCount?: unknown;
  bookmarkCount?: unknown;
  isReply?: unknown;
  inReplyToId?: unknown;
  retweeted_tweet?: unknown;
  entities?: unknown;
  author?: TwitterApiUser;
}

interface TwitterApiSearchResponse {
  tweets?: unknown;
  has_next_page?: unknown;
  next_cursor?: unknown;
  status?: unknown;
  msg?: unknown;
  message?: unknown;
  error?: unknown;
}

class XServiceDiscontinuedError extends Error {
  constructor() {
    super('TwitterAPI.io 已停服（HTTP 410 service_discontinued），本来源已停止后续查询');
  }
}

class XApiRequestBudgetExhaustedError extends Error {
  constructor(limit: number) {
    super(`X/Twitter API 请求预算已用完，本来源本次扫描最多允许 ${limit} 次请求`);
  }
}

interface XApiRequestBudget {
  requestJson(params: Record<string, string>): Promise<unknown>;
  cursorJson(): Record<string, unknown>;
}

type XCollectorMode =
  | 'recent_search'
  | 'watchlist_accounts'
  | 'trusted_accounts'
  | 'discovery_search';

type SourceTrustTier =
  | 'official'
  | 'staff'
  | 'media'
  | 'research'
  | 'trusted'
  | 'verified'
  | 'unknown';

interface AccountConfig {
  handle: string;
  tier: SourceTrustTier;
  domains: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function modeConfig(value: unknown): XCollectorMode {
  return value === 'watchlist_accounts' ||
    value === 'trusted_accounts' ||
    value === 'discovery_search'
    ? value
    : 'recent_search';
}

function booleanConfig(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function nonNegativeIntegerConfig(value: unknown, fallback: number): number {
  const configured = numberValue(value);
  return configured !== undefined && configured >= 0
    ? Math.floor(configured)
    : fallback;
}

function boundedPositiveIntegerConfig(
  value: unknown,
  fallback: number,
  options: { min: number; max: number },
): number {
  const configured = positiveInteger(value, fallback);
  return Math.min(options.max, Math.max(options.min, configured));
}

function maxResultsConfig(value: unknown): number {
  const configured = positiveInteger(value, MAX_RESULTS_DEFAULT);
  return Math.min(MAX_RESULTS_LIMIT, Math.max(1, configured));
}

function pagesConfig(value: unknown): number {
  return Math.min(MAX_PAGES_LIMIT, positiveInteger(value, 1));
}

function maxApiRequestsPerScanConfig(value: unknown): number {
  return boundedPositiveIntegerConfig(value, defaultMaxApiRequestsPerScan, {
    min: 1,
    max: 500,
  });
}

function maxQueriesPerCollectConfig(value: unknown, fallback: number): number {
  return boundedPositiveIntegerConfig(value, fallback, {
    min: 1,
    max: 50,
  });
}

function queryTypeConfig(value: unknown): 'Latest' | 'Top' {
  return value === 'Top' || value === 'top' || value === 'relevancy'
    ? 'Top'
    : 'Latest';
}

function languageConfig(value: unknown): string | undefined {
  const language = stringValue(value);
  return language && /^[a-z]{2}$/i.test(language) ? language.toLowerCase() : undefined;
}

function trustTierConfig(value: unknown): SourceTrustTier | undefined {
  return value === 'official' ||
    value === 'staff' ||
    value === 'media' ||
    value === 'research' ||
    value === 'trusted' ||
    value === 'verified' ||
    value === 'unknown'
    ? value
    : undefined;
}

function queryTemplates(config: Record<string, unknown>): string[] {
  const queries = stringArray(config.queries);
  if (queries.length > 0) {
    return queries;
  }

  const query = stringValue(config.query);
  if (query) {
    return [query];
  }

  const templates = stringArray(config.queryTemplates);
  return templates.length > 0 ? templates : ['{keyword}'];
}

function renderQuery(template: string, keyword: string, recentHours: number): string {
  return template
    .replaceAll('{keyword}', keyword)
    .replaceAll('{recentHours}', String(recentHours))
    .trim();
}

function quoteQueryTerm(value: string): string {
  return `"${value.replaceAll('"', ' ').replace(/\s+/g, ' ').trim()}"`;
}

function keywordTerms(config: Record<string, unknown>, keyword: string): string[] {
  const aliasesConfig = isRecord(config.keywordAliases) ? config.keywordAliases : {};
  const directAliases = stringArray(aliasesConfig[keyword]);
  const caseInsensitiveKey = Object.keys(aliasesConfig).find(
    (key) => key.toLowerCase() === keyword.toLowerCase(),
  );
  const aliases = caseInsensitiveKey && caseInsensitiveKey !== keyword
    ? stringArray(aliasesConfig[caseInsensitiveKey])
    : directAliases;
  const seen = new Set<string>();
  const terms: string[] = [];

  for (const term of [keyword, ...aliases]) {
    const normalized = term.replace(/\s+/g, ' ').trim();
    const key = normalized.toLowerCase();
    if (!normalized || seen.has(key)) {
      continue;
    }

    seen.add(key);
    terms.push(normalized);
  }

  return terms;
}

function keywordQueryExpression(config: Record<string, unknown>, keyword: string): string {
  const terms = keywordTerms(config, keyword).map(quoteQueryTerm);
  return terms.length === 1 ? terms[0] ?? quoteQueryTerm(keyword) : `(${terms.join(' OR ')})`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textContainsTerm(text: string, term: string): boolean {
  const normalizedTerm = term.replace(/\s+/g, ' ').trim();
  if (!normalizedTerm) {
    return false;
  }

  if (/^[a-z0-9][a-z0-9\s.+#/-]*$/i.test(normalizedTerm)) {
    const pattern = normalizedTerm
      .split(/\s+/)
      .map(escapeRegExp)
      .join('\\s+');
    return new RegExp(`(^|[^a-z0-9])${pattern}([^a-z0-9]|$)`, 'i').test(text);
  }

  return text.toLowerCase().includes(normalizedTerm.toLowerCase());
}

function contentFilterMetadata(
  input: SourceCollectInput,
  content: string,
): Record<string, unknown> {
  const keyword = input.keyword?.value.trim();
  if (!keyword && booleanConfig(input.source.configJson.sourceOnly, false)) {
    return {
      matched: true,
      mode: 'source_only',
      matchedTerms: [],
    };
  }

  const mode = keyword ? 'keyword' : 'missing_keyword';
  const terms = keyword ? [keyword] : [];
  const matchedTerms = terms.filter((term) => textContainsTerm(content, term));

  return {
    matched: matchedTerms.length > 0,
    mode,
    matchedTerms,
  };
}

function isValidHandle(value: string): boolean {
  return /^[A-Za-z0-9_]{1,15}$/.test(value);
}

function normalizeHandle(value: string): string {
  return value.replace(/^@/, '').trim();
}

function normalizeDomain(value: string): string | undefined {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    ?.trim();

  return normalized ? normalized : undefined;
}

function accountConfigs(config: Record<string, unknown>): AccountConfig[] {
  const seen = new Set<string>();
  const accounts: AccountConfig[] = [];

  const rawAccounts = Array.isArray(config.accounts) ? config.accounts : [];
  for (const account of rawAccounts) {
    const handle = typeof account === 'string'
      ? normalizeHandle(account)
      : isRecord(account)
        ? normalizeHandle(
          stringValue(account.handle) ??
          stringValue(account.userName) ??
          stringValue(account.username) ??
          '',
        )
        : '';

    if (!isValidHandle(handle) || seen.has(handle.toLowerCase())) {
      continue;
    }

    const domains = isRecord(account)
      ? stringArray(account.domains)
        .map(normalizeDomain)
        .filter((value): value is string => Boolean(value))
      : [];

    seen.add(handle.toLowerCase());
    accounts.push({
      handle,
      tier: isRecord(account)
        ? trustTierConfig(account.tier) ?? 'trusted'
        : 'trusted',
      domains,
    });
  }

  return accounts;
}

function configuredAccounts(config: Record<string, unknown>): string[] {
  return accountConfigs(config).map((account) => account.handle);
}

function recentSinceTime(now: Date, recentHours: number): number {
  return Math.floor((now.getTime() - recentHours * 60 * 60 * 1000) / 1000);
}

function hasTimeFilter(query: string): boolean {
  return /\b(since_time|until_time|since|until):/i.test(query);
}

function useTimeSlicedSearch(config: Record<string, unknown>): boolean {
  return booleanConfig(config.timeSlicedSearch, false);
}

function createApiRequestBudget(
  input: SourceCollectInput,
  requestJson: (params: Record<string, string>) => Promise<unknown>,
): XApiRequestBudget {
  const scanStartedAt = input.now.toISOString();
  const limit = maxApiRequestsPerScanConfig(input.source.configJson.maxApiRequestsPerScan);
  const existingBudget = isRecord(input.source.cursorJson.xApiRequestBudget)
    ? input.source.cursorJson.xApiRequestBudget
    : undefined;
  const canReuseBudget =
    existingBudget?.scanStartedAt === scanStartedAt &&
    numberValue(existingBudget.limit) === limit;
  let remaining = canReuseBudget
    ? Math.min(limit, Math.max(0, Math.floor(numberValue(existingBudget?.remaining) ?? limit)))
    : limit;
  let used = canReuseBudget
    ? Math.min(limit, Math.max(0, Math.floor(numberValue(existingBudget?.used) ?? 0)))
    : 0;
  let exhausted =
    canReuseBudget && (remaining <= 0 || booleanValue(existingBudget?.exhausted) === true);

  return {
    async requestJson(params) {
      if (remaining <= 0) {
        exhausted = true;
        throw new XApiRequestBudgetExhaustedError(limit);
      }

      remaining -= 1;
      used += 1;
      return requestJson(params);
    },
    cursorJson() {
      return {
        scanStartedAt,
        limit,
        remaining,
        used,
        exhausted,
      };
    },
  };
}

function timeSliceMinutes(config: Record<string, unknown>): number {
  return boundedPositiveIntegerConfig(config.timeSliceMinutes, 15, {
    min: 1,
    max: 120,
  });
}

function minTimeSliceSeconds(config: Record<string, unknown>): number {
  return boundedPositiveIntegerConfig(config.minTimeSliceMinutes, 1, {
    min: 1,
    max: 120,
  }) * 60;
}

function timeSlicePageLimit(config: Record<string, unknown>): number {
  return boundedPositiveIntegerConfig(config.timeSlicePageLimit, 20, {
    min: 1,
    max: 100,
  });
}

function timeSliceWindows(
  now: Date,
  recentHours: number,
  sliceMinutes: number,
): Array<{ sinceTime: number; untilTime: number }> {
  const start = recentSinceTime(now, recentHours);
  const end = Math.floor(now.getTime() / 1000);
  const sliceSeconds = sliceMinutes * 60;
  const windows: Array<{ sinceTime: number; untilTime: number }> = [];

  for (let sinceTime = start; sinceTime < end; sinceTime += sliceSeconds) {
    windows.push({
      sinceTime,
      untilTime: Math.min(end, sinceTime + sliceSeconds),
    });
  }

  return windows;
}

function withTimeWindow(
  query: string,
  window: { sinceTime: number; untilTime: number },
): string {
  return `${query} since_time:${window.sinceTime} until_time:${window.untilTime}`;
}

function appendQueryFilters(
  query: string,
  config: Record<string, unknown>,
  now: Date,
  recentHours: number,
  options: {
    requireVerified?: boolean;
    requireLinks?: boolean;
    excludeReplies?: boolean;
    retweetOperator?: '-filter:retweets' | '-is:retweet';
    omitSinceTime?: boolean;
  } = {},
): string {
  const parts = [query.trim()].filter(Boolean);
  const language = languageConfig(config.language);
  const includeRetweets = booleanConfig(config.includeRetweets, false);
  const retweetOperator = options.retweetOperator ?? '-filter:retweets';
  const normalizedQuery = query.toLowerCase();

  if (options.requireVerified && !normalizedQuery.includes('is:verified')) {
    parts.push('is:verified');
  }

  if (
    options.requireLinks &&
    !normalizedQuery.includes('has:links') &&
    !normalizedQuery.includes('url:')
  ) {
    parts.push('has:links');
  }

  if (
    !includeRetweets &&
    !normalizedQuery.includes('-filter:retweets') &&
    !normalizedQuery.includes('filter:retweets') &&
    !normalizedQuery.includes('-is:retweet') &&
    !normalizedQuery.includes('is:retweet')
  ) {
    parts.push(retweetOperator);
  }

  if (
    options.excludeReplies &&
    !normalizedQuery.includes('-is:reply') &&
    !normalizedQuery.includes('is:reply')
  ) {
    parts.push('-is:reply');
  }

  if (language) {
    parts.push(`lang:${language}`);
  }

  if (!options.omitSinceTime && !hasTimeFilter(query)) {
    parts.push(`since_time:${recentSinceTime(now, recentHours)}`);
  }

  return parts.join(' ');
}

function recentSearchQueries(input: SourceCollectInput, recentHours: number): string[] {
  const keyword = input.keyword?.value.trim();
  if (!keyword) {
    return [];
  }

  return queryTemplates(input.source.configJson).map((template) =>
    appendQueryFilters(
      renderQuery(template, keyword, recentHours),
      input.source.configJson,
      input.now,
      recentHours,
      {
        requireVerified: booleanConfig(input.source.configJson.requireVerified, false),
        requireLinks: booleanConfig(input.source.configJson.requireLinks, false),
        excludeReplies: booleanConfig(input.source.configJson.excludeReplies, false),
        omitSinceTime: useTimeSlicedSearch(input.source.configJson),
      },
    ),
  );
}

function watchlistQueries(input: SourceCollectInput, recentHours: number): string[] {
  const accounts = configuredAccounts(input.source.configJson);
  if (accounts.length === 0) {
    return [];
  }

  const accountQuery = accounts.map((account) => `from:${account}`).join(' OR ');
  const keyword = input.keyword?.value.trim();
  const query = keyword
    ? `(${accountQuery}) ${quoteQueryTerm(keyword)}`
    : `(${accountQuery})`;

  return [
    appendQueryFilters(
      query,
      input.source.configJson,
      input.now,
      recentHours,
      {
        requireLinks: booleanConfig(input.source.configJson.requireLinks, false),
        excludeReplies: booleanConfig(input.source.configJson.excludeReplies, false),
        omitSinceTime: useTimeSlicedSearch(input.source.configJson),
      },
    ),
  ];
}

function trustedAccountQueries(input: SourceCollectInput, recentHours: number): string[] {
  const accounts = configuredAccounts(input.source.configJson);
  const keyword = input.keyword?.value.trim();
  if (accounts.length === 0 || !keyword) {
    return [];
  }

  const accountQuery = accounts.map((account) => `from:${account}`).join(' OR ');
  return [
    appendQueryFilters(
      `(${accountQuery}) ${keywordQueryExpression(input.source.configJson, keyword)}`,
      input.source.configJson,
      input.now,
      recentHours,
      {
        requireLinks: booleanConfig(input.source.configJson.requireLinks, true),
        excludeReplies: booleanConfig(input.source.configJson.excludeReplies, true),
        retweetOperator: '-is:retweet',
        omitSinceTime: useTimeSlicedSearch(input.source.configJson),
      },
    ),
  ];
}

function discoverySearchQueries(input: SourceCollectInput, recentHours: number): string[] {
  const keyword = input.keyword?.value.trim();
  if (!keyword) {
    return [];
  }

  return queryTemplates(input.source.configJson).map((template) =>
    appendQueryFilters(
      renderQuery(template, keyword, recentHours),
      input.source.configJson,
      input.now,
      recentHours,
      {
        requireVerified: booleanConfig(input.source.configJson.requireVerified, true),
        requireLinks: booleanConfig(input.source.configJson.requireLinks, true),
        excludeReplies: booleanConfig(input.source.configJson.excludeReplies, true),
        retweetOperator: '-is:retweet',
        omitSinceTime: useTimeSlicedSearch(input.source.configJson),
      },
    ),
  );
}

function queryTypeForInput(input: SourceCollectInput): 'Latest' | 'Top' {
  const configured = input.source.configJson.queryType ?? input.source.configJson.sortOrder;
  if (configured !== undefined) {
    return queryTypeConfig(configured);
  }

  return modeConfig(input.source.configJson.mode) === 'discovery_search'
    ? 'Top'
    : 'Latest';
}

function baseParams(
  query: string,
  input: SourceCollectInput,
  cursor = '',
): Record<string, string> {
  return {
    query,
    queryType: queryTypeForInput(input),
    cursor,
  };
}

function asSearchResponse(value: unknown): TwitterApiSearchResponse {
  return isRecord(value) ? (value as TwitterApiSearchResponse) : {};
}

function apiErrorMessage(response: TwitterApiSearchResponse): string | undefined {
  if (response.status !== 'error') {
    return undefined;
  }

  const directMessage = stringValue(response.msg) ?? stringValue(response.message);
  if (directMessage) {
    return directMessage;
  }

  if (isRecord(response.error)) {
    return stringValue(response.error.message) ?? stringValue(response.error.error);
  }

  return 'unknown error';
}

function cleanPostText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function truncateTitle(value: string): string {
  return value.length <= 140 ? value : `${value.slice(0, 137)}...`;
}

function normalizedPublishedAt(value: unknown): string | undefined {
  const raw = stringValue(value);
  if (!raw) {
    return undefined;
  }

  const timestamp = Date.parse(raw);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : raw;
}

function postUrl(postId: string, tweet: TwitterApiTweet, user: TwitterApiUser | undefined): string {
  const url = stringValue(tweet.url);
  if (url) {
    return url.replace('https://twitter.com/', 'https://x.com/');
  }

  const username = stringValue(user?.userName);
  return username
    ? `https://x.com/${encodeURIComponent(username)}/status/${postId}`
    : `https://x.com/i/web/status/${postId}`;
}

function linkedDomains(tweet: TwitterApiTweet): string[] {
  const entities = isRecord(tweet.entities) ? tweet.entities : undefined;
  const urls = Array.isArray(entities?.urls) ? entities.urls : [];
  const domains = new Set<string>();

  for (const item of urls) {
    if (!isRecord(item)) {
      continue;
    }

    const rawUrl =
      stringValue(item.expanded_url) ??
      stringValue(item.expandedUrl) ??
      stringValue(item.url) ??
      stringValue(item.display_url);
    if (!rawUrl) {
      continue;
    }

    try {
      const url = rawUrl.startsWith('http')
        ? new URL(rawUrl)
        : new URL(`https://${rawUrl}`);
      const domain = normalizeDomain(url.hostname);
      if (domain) {
        domains.add(domain);
      }
    } catch {
      const domain = normalizeDomain(rawUrl);
      if (domain) {
        domains.add(domain);
      }
    }
  }

  return [...domains].sort();
}

function matchingAccountConfig(
  config: Record<string, unknown>,
  user: TwitterApiUser | undefined,
): AccountConfig | undefined {
  const username = stringValue(user?.userName)?.toLowerCase();
  if (!username) {
    return undefined;
  }

  return accountConfigs(config).find((account) => account.handle.toLowerCase() === username);
}

function matchingTrustedDomains(domains: string[], account: AccountConfig | undefined): string[] {
  if (!account || account.domains.length === 0 || domains.length === 0) {
    return [];
  }

  return domains.filter((domain) =>
    account.domains.some((trustedDomain) =>
      domain === trustedDomain || domain.endsWith(`.${trustedDomain}`),
    ),
  );
}

function isReplyTweet(tweet: TwitterApiTweet): boolean {
  return booleanValue(tweet.isReply) === true || stringValue(tweet.inReplyToId) !== undefined;
}

function isRetweet(tweet: TwitterApiTweet): boolean {
  return tweet.retweeted_tweet !== undefined && tweet.retweeted_tweet !== null;
}

function accountAgeYears(user: TwitterApiUser | undefined, now: Date): number | undefined {
  const createdAt = stringValue(user?.createdAt);
  if (!createdAt) {
    return undefined;
  }

  const timestamp = Date.parse(createdAt);
  if (!Number.isFinite(timestamp)) {
    return undefined;
  }

  return (now.getTime() - timestamp) / (365.25 * 24 * 60 * 60 * 1000);
}

function reliabilityLevel(score: number): 'high' | 'medium' | 'low' {
  if (score >= 85) return 'high';
  if (score >= 65) return 'medium';
  return 'low';
}

function scoreForTrustTier(tier: SourceTrustTier): number {
  if (tier === 'official') return 50;
  if (tier === 'staff' || tier === 'media' || tier === 'research' || tier === 'trusted') return 30;
  if (tier === 'verified') return 8;
  return 0;
}

function reliabilityMetadata(
  input: SourceCollectInput,
  tweet: TwitterApiTweet,
  user: TwitterApiUser | undefined,
): Record<string, unknown> {
  const account = matchingAccountConfig(input.source.configJson, user);
  const domains = linkedDomains(tweet);
  const matchedDomains = matchingTrustedDomains(domains, account);
  const authorVerified = booleanValue(user?.isBlueVerified) === true;
  const tier = account?.tier ?? (authorVerified ? 'verified' : 'unknown');
  const reasons: string[] = [];
  let score = scoreForTrustTier(tier);

  if (tier !== 'unknown') reasons.push(`source:${tier}`);

  if (matchedDomains.length > 0) {
    score += 30;
    reasons.push('official_or_trusted_domain');
  } else if (domains.length > 0) {
    score += 20;
    reasons.push('external_link');
  } else {
    score -= 20;
    reasons.push('missing_link');
  }

  if (!isReplyTweet(tweet)) {
    score += 10;
    reasons.push('not_reply');
  }

  if (!isRetweet(tweet)) {
    score += 10;
    reasons.push('not_retweet');
  }

  if (/\b(announce|announces|announced|release|released|launch|launched|introducing|benchmark|paper)\b/i.test(stringValue(tweet.text) ?? '')) {
    score += 8;
    reasons.push('release_language');
  }

  if (/\b(rumou?r|leak|unconfirmed|just heard|据传|爆料)\b/i.test(stringValue(tweet.text) ?? '')) {
    score -= 15;
    reasons.push('rumor_language');
  }

  const followers = numberValue(user?.followers) ?? 0;
  if (followers >= 100_000) {
    score += 10;
    reasons.push('large_following');
  }

  const ageYears = accountAgeYears(user, input.now);
  if (ageYears !== undefined && ageYears >= 2) {
    score += 8;
    reasons.push('established_account');
  }

  if (booleanValue(user?.isAutomated) === true) {
    score -= 25;
    reasons.push('automated_account');
  }

  if (booleanValue(user?.possiblySensitive) === true) {
    score -= 20;
    reasons.push('possibly_sensitive_account');
  }

  const normalizedScore = Math.min(100, Math.max(0, Math.round(score)));
  const evidenceLevel = matchedDomains.length > 0
    ? 'official_link'
    : domains.length > 0
      ? 'external_link'
      : 'text_only';

  return {
    provider: 'twitterapi.io',
    score: normalizedScore,
    level: reliabilityLevel(normalizedScore),
    sourceTrustTier: tier,
    evidenceLevel,
    reasons,
    linkedDomains: domains,
    matchedTrustedDomains: matchedDomains,
    minStoreScore: positiveInteger(input.source.configJson.minStoreReliabilityScore, 45),
    minAnalysisScore: positiveInteger(input.source.configJson.minAnalysisReliabilityScore, 65),
  };
}

function clampScore(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

function logarithmicScore(value: number, divisor: number): number {
  return clampScore((Math.log10(Math.max(0, value) + 1) / divisor) * 100);
}

function tweetAgeHours(tweet: TwitterApiTweet, now: Date): number {
  const publishedAt = stringValue(tweet.createdAt);
  if (!publishedAt) {
    return 2;
  }

  const timestamp = Date.parse(publishedAt);
  if (!Number.isFinite(timestamp)) {
    return 2;
  }

  return Math.max(0, (now.getTime() - timestamp) / (60 * 60 * 1000));
}

function momentumMetadata(
  input: SourceCollectInput,
  tweet: TwitterApiTweet,
  user: TwitterApiUser | undefined,
  reliability: Record<string, unknown>,
): Record<string, unknown> {
  const retweets = numberValue(tweet.retweetCount) ?? 0;
  const replies = numberValue(tweet.replyCount) ?? 0;
  const likes = numberValue(tweet.likeCount) ?? 0;
  const quotes = numberValue(tweet.quoteCount) ?? 0;
  const views = numberValue(tweet.viewCount) ?? 0;
  const bookmarks = numberValue(tweet.bookmarkCount) ?? 0;
  const followers = Math.max(numberValue(user?.followers) ?? 0, 1000);
  const ageHours = tweetAgeHours(tweet, input.now);
  const weightedEngagement =
    retweets * 3 +
    quotes * 3 +
    bookmarks * 2 +
    replies * 1.5 +
    likes +
    views / 300;
  const volumeScore = logarithmicScore(weightedEngagement, 5);
  const velocityScore = logarithmicScore(weightedEngagement / Math.max(ageHours, 0.5), 5);
  const engagementRateScore = logarithmicScore((weightedEngagement / followers) * 1000, 3);
  const controversyScore = clampScore(
    (replies / Math.max(likes + retweets + quotes, 1)) * 100,
  );
  const score = clampScore(
    volumeScore * 0.5 +
    velocityScore * 0.35 +
    engagementRateScore * 0.15,
  );
  const reliabilityScore = numberValue(reliability.score) ?? 0;
  const priorityScore = clampScore(reliabilityScore * 0.65 + score * 0.35);
  const engagementPattern =
    controversyScore >= 70
      ? 'high_discussion'
      : velocityScore >= 80
        ? 'fast_spreading'
        : score >= 65
          ? 'spreading'
          : 'normal';

  return {
    score,
    volumeScore,
    velocityScore,
    engagementRateScore,
    controversyScore,
    priorityScore,
    engagementPattern,
    weightedEngagement: Math.round(weightedEngagement),
    ageHours: Math.round(ageHours * 100) / 100,
    minMomentumAnalysisScore: positiveInteger(
      input.source.configJson.minMomentumAnalysisScore,
      85,
    ),
    minPriorityAnalysisScore: positiveInteger(
      input.source.configJson.minPriorityAnalysisScore,
      55,
    ),
  };
}

function xQualityGateConfig(config: Record<string, unknown>): Record<string, unknown> | undefined {
  if (isRecord(config.xQualityGate)) {
    return config.xQualityGate;
  }

  return isRecord(config.qualityGate) ? config.qualityGate : undefined;
}

function authorIsVerified(user: TwitterApiUser | undefined): boolean {
  return (
    booleanValue(user?.isBlueVerified) === true ||
    stringValue(user?.verifiedType) !== undefined
  );
}

function freshnessScoreForAge(ageHours: number): number {
  if (ageHours <= 1) return 100;
  if (ageHours <= 6) return 85;
  if (ageHours <= 24) return 65;
  return 30;
}

function qualityTierFromReliability(reliability: Record<string, unknown>): SourceTrustTier {
  return trustTierConfig(reliability.sourceTrustTier) ?? 'unknown';
}

function xQualityMetadata(
  input: SourceCollectInput,
  tweet: TwitterApiTweet,
  user: TwitterApiUser | undefined,
  reliability: Record<string, unknown>,
  momentum: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const gate = xQualityGateConfig(input.source.configJson);
  if (!gate || booleanConfig(gate.enabled, true) === false) {
    return undefined;
  }

  const minLikes = nonNegativeIntegerConfig(gate.minLikes, 10);
  const minReposts = nonNegativeIntegerConfig(gate.minReposts, 5);
  const minViews = nonNegativeIntegerConfig(gate.minViews, 500);
  const minAuthorFollowers = nonNegativeIntegerConfig(gate.minAuthorFollowers, 100);
  const minLikesWhenViewsMissing = nonNegativeIntegerConfig(
    gate.minLikesWhenViewsMissing,
    Math.max(25, minLikes * 3),
  );
  const minRepostsWhenViewsMissing = nonNegativeIntegerConfig(
    gate.minRepostsWhenViewsMissing,
    Math.max(8, minReposts * 2),
  );
  const requireOriginalPost = booleanConfig(gate.requireOriginalPost, true);
  const allowMissingViews = booleanConfig(gate.allowMissingViews, true);
  const officialBypass = booleanConfig(gate.officialBypass, false);
  const earlyWindowMinutes = nonNegativeIntegerConfig(gate.earlyWindowMinutes, 30);
  const earlyMinAuthorFollowers = nonNegativeIntegerConfig(
    gate.earlyMinAuthorFollowers,
    10_000,
  );
  const earlyMinLikes = nonNegativeIntegerConfig(gate.earlyMinLikes, 3);
  const earlyMinReposts = nonNegativeIntegerConfig(gate.earlyMinReposts, 1);
  const earlyMinViews = nonNegativeIntegerConfig(gate.earlyMinViews, 200);

  const retweets = numberValue(tweet.retweetCount) ?? 0;
  const replies = numberValue(tweet.replyCount) ?? 0;
  const likes = numberValue(tweet.likeCount) ?? 0;
  const quotes = numberValue(tweet.quoteCount) ?? 0;
  const reposts = retweets + quotes;
  const views = numberValue(tweet.viewCount);
  const bookmarks = numberValue(tweet.bookmarkCount) ?? 0;
  const authorFollowers = numberValue(user?.followers) ?? 0;
  const verified = authorIsVerified(user);
  const reply = isReplyTweet(tweet);
  const retweet = isRetweet(tweet);
  const ageHours = tweetAgeHours(tweet, input.now);
  const ageMinutes = ageHours * 60;
  const trustTier = qualityTierFromReliability(reliability);
  const reliabilityScore = numberValue(reliability.score) ?? 0;
  const momentumScore = numberValue(momentum.score) ?? 0;
  const attentionScore = clampScore(
    logarithmicScore(likes, 4) * 0.22 +
    logarithmicScore(reposts, 3) * 0.24 +
    logarithmicScore((views ?? 0) / 100, 3) * 0.22 +
    logarithmicScore(bookmarks, 3) * 0.08 +
    logarithmicScore(authorFollowers / 100, 4) * 0.14 +
    (verified ? 10 : 0),
  );
  const score = clampScore(
    attentionScore * 0.4 +
    momentumScore * 0.25 +
    reliabilityScore * 0.25 +
    freshnessScoreForAge(ageHours) * 0.1,
  );
  const metrics = {
    likes,
    retweets,
    quotes,
    reposts,
    replies,
    views,
    bookmarks,
    authorFollowers,
    authorVerified: verified,
    isReply: reply,
    isRetweet: retweet,
    ageMinutes: Math.round(ageMinutes * 100) / 100,
  };
  const thresholds = {
    minLikes,
    minReposts,
    minViews,
    minAuthorFollowers,
    minLikesWhenViewsMissing,
    minRepostsWhenViewsMissing,
    earlyWindowMinutes,
    earlyMinAuthorFollowers,
    earlyMinLikes,
    earlyMinReposts,
    earlyMinViews,
  };
  const reasons: string[] = [];

  if (requireOriginalPost && reply) {
    return {
      passed: false,
      tier: 'rejected',
      score,
      attentionScore,
      reasons: ['reply'],
      metrics,
      thresholds,
    };
  }

  if (requireOriginalPost && retweet) {
    return {
      passed: false,
      tier: 'rejected',
      score,
      attentionScore,
      reasons: ['retweet'],
      metrics,
      thresholds,
    };
  }

  if (!reply) reasons.push('not_reply');
  if (!retweet) reasons.push('not_retweet');

  if (officialBypass && trustTier === 'official') {
    return {
      passed: true,
      tier: 'official_bypass',
      score: Math.max(score, 75),
      attentionScore,
      reasons: [...reasons, 'official_bypass'],
      metrics,
      thresholds,
    };
  }

  const followersPass = authorFollowers >= minAuthorFollowers;
  const likesPass = likes >= minLikes;
  const repostsPass = reposts >= minReposts;
  const viewsPass =
    views === undefined
      ? allowMissingViews &&
        likes >= minLikesWhenViewsMissing &&
        reposts >= minRepostsWhenViewsMissing
      : views >= minViews;

  if (followersPass && likesPass && repostsPass && viewsPass) {
    return {
      passed: true,
      tier: 'high_attention',
      score,
      attentionScore,
      reasons: [
        ...reasons,
        'followers>=min',
        'likes>=min',
        'reposts>=min',
        views === undefined ? 'views_missing_strong_engagement' : 'views>=min',
      ],
      metrics,
      thresholds,
    };
  }

  const earlyAuthorPass =
    verified ||
    trustTier === 'staff' ||
    trustTier === 'media' ||
    trustTier === 'research' ||
    trustTier === 'trusted' ||
    authorFollowers >= earlyMinAuthorFollowers;
  const earlyAttentionPass =
    likes >= earlyMinLikes ||
    reposts >= earlyMinReposts ||
    (views !== undefined && views >= earlyMinViews);

  if (ageMinutes <= earlyWindowMinutes && earlyAuthorPass && earlyAttentionPass) {
    return {
      passed: true,
      tier: 'early_watch',
      score: Math.max(score, 55),
      attentionScore,
      reasons: [...reasons, 'early_attention'],
      metrics,
      thresholds,
    };
  }

  const rejectReasons = [...reasons];
  if (!followersPass) rejectReasons.push('low_author_followers');
  if (!likesPass) rejectReasons.push('low_likes');
  if (!repostsPass) rejectReasons.push('low_reposts');
  if (!viewsPass) rejectReasons.push(views === undefined ? 'missing_or_weak_views' : 'low_views');

  return {
    passed: false,
    tier: 'rejected',
    score,
    attentionScore,
    reasons: rejectReasons,
    metrics,
    thresholds,
  };
}

function engagementJson(
  tweet: TwitterApiTweet,
  user: TwitterApiUser | undefined,
  reliability: Record<string, unknown>,
  momentum: Record<string, unknown>,
  quality: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const retweets = numberValue(tweet.retweetCount);
  const replies = numberValue(tweet.replyCount);
  const likes = numberValue(tweet.likeCount);
  const quotes = numberValue(tweet.quoteCount);
  const views = numberValue(tweet.viewCount);
  const bookmarks = numberValue(tweet.bookmarkCount);
  const username = stringValue(user?.userName);
  const authorName = stringValue(user?.name);
  const authorVerified = booleanValue(user?.isBlueVerified);
  const authorVerifiedType = stringValue(user?.verifiedType);
  const authorFollowers = numberValue(user?.followers);

  if (retweets !== undefined) result.retweets = retweets;
  if (replies !== undefined) result.replies = replies;
  if (likes !== undefined) result.likes = likes;
  if (quotes !== undefined) result.quotes = quotes;
  if (views !== undefined) result.views = views;
  if (bookmarks !== undefined) result.bookmarks = bookmarks;
  if (username) result.authorUsername = username;
  if (authorName) result.authorName = authorName;
  if (authorVerified !== undefined) result.authorVerified = authorVerified;
  if (authorVerifiedType) result.authorVerifiedType = authorVerifiedType;
  if (authorFollowers !== undefined) result.authorFollowers = authorFollowers;
  result.reliabilityScore = reliability.score;
  result.reliabilityLevel = reliability.level;
  result.sourceTrustTier = reliability.sourceTrustTier;
  result.momentumScore = momentum.score;
  result.velocityScore = momentum.velocityScore;
  result.controversyScore = momentum.controversyScore;
  result.priorityScore = momentum.priorityScore;
  result.engagementPattern = momentum.engagementPattern;
  if (quality) {
    result.xQualityScore = quality.score;
    result.attentionScore = quality.attentionScore;
    result.attentionTier = quality.tier;
  }

  return result;
}

function engagementScore(engagement: Record<string, unknown>): number {
  return (
    numberValue(engagement.xQualityScore) ??
    numberValue(engagement.momentumScore) ??
    0
  );
}

function candidateFromTweet(
  input: SourceCollectInput,
  tweet: TwitterApiTweet,
): RawCandidate | undefined {
  const id = stringValue(tweet.id);
  const text = stringValue(tweet.text);

  if (!id || !text) {
    return undefined;
  }

  const user = isRecord(tweet.author) ? tweet.author : undefined;
  const content = cleanPostText(text);
  const contentFilter = contentFilterMetadata(input, content);

  if (contentFilter.matched !== true) {
    return undefined;
  }

  const username = stringValue(user?.userName);
  const reliability = reliabilityMetadata(input, tweet, user);
  const momentum = momentumMetadata(input, tweet, user, reliability);
  const xQuality = xQualityMetadata(input, tweet, user, reliability, momentum);

  if (xQuality && xQuality.passed !== true) {
    return undefined;
  }

  const engagement = engagementJson(tweet, user, reliability, momentum, xQuality);

  return {
    sourceId: input.source.id,
    sourceType: input.source.type,
    platform: 'x',
    authorityLevel: input.source.authorityLevel,
    externalId: id,
    engagementJson: engagement,
    url: postUrl(id, tweet, user),
    title: truncateTitle(`${username ? `@${username}` : 'X post'}: ${content}`),
    content,
    publishedAt: normalizedPublishedAt(tweet.createdAt),
    collectedAt: input.now.toISOString(),
    score: engagementScore(engagement),
    rawJson: {
      ...(tweet as Record<string, unknown>),
      keywordId: input.keyword?.id,
      keywordValue: input.keyword?.value,
      provider: 'twitterapi.io',
      contentFilter,
      reliability,
      momentum,
      ...(xQuality ? { xQuality } : {}),
    },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim()
    : String(error);
}

function redactToken(message: string, apiKey?: string): string {
  let redactedMessage = message.replace(/X-API-Key\s*[:=]\s*[^\s,;)}\]]+/gi, 'X-API-Key=[redacted]');

  if (apiKey) {
    redactedMessage = redactedMessage.split(apiKey).join('[redacted]');
  }

  return redactedMessage;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status >= 500;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function defaultRequestJson(
  params: Record<string, string>,
  apiKey: string | undefined,
  timeoutMs = defaultTwitterApiTimeoutMs,
): Promise<unknown> {
  const url = new URL(`${TWITTERAPI_IO_BASE_URL}${ADVANCED_SEARCH_PATH}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= defaultTwitterApiMaxAttempts; attempt += 1) {
    let response: Response;

    try {
      response = await fetchWithTimeout(
        url.toString(),
        {
          headers: {
            Accept: 'application/json',
            ...(apiKey ? { 'X-API-Key': apiKey } : {}),
          },
        },
        timeoutMs,
      );
    } catch (error) {
      lastError = new Error(
        `TwitterAPI.io request failed for ${ADVANCED_SEARCH_PATH}: ${redactToken(errorMessage(error), apiKey)}`,
      );
      if (attempt < defaultTwitterApiMaxAttempts) {
        await sleep(twitterApiRetryBaseDelayMs * attempt);
        continue;
      }
      throw lastError;
    }

    if (!response.ok) {
      if (response.status === 410) {
        const body: unknown = await response.json().catch(() => null);
        if (isRecord(body) && body.code === 'service_discontinued') {
          throw new XServiceDiscontinuedError();
        }
      }
      lastError = new Error(
        `TwitterAPI.io request failed for ${ADVANCED_SEARCH_PATH}: ${response.status} ${redactToken(response.statusText, apiKey)}`.trim(),
      );
      if (attempt < defaultTwitterApiMaxAttempts && isRetryableStatus(response.status)) {
        await sleep(twitterApiRetryBaseDelayMs * attempt);
        continue;
      }
      throw lastError;
    }

    try {
      return await response.json();
    } catch (error) {
      lastError = new Error(
        `TwitterAPI.io response JSON parse failed for ${ADVANCED_SEARCH_PATH}: ${redactToken(errorMessage(error), apiKey)}`,
      );
      if (attempt < defaultTwitterApiMaxAttempts) {
        await sleep(twitterApiRetryBaseDelayMs * attempt);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error(`TwitterAPI.io request failed for ${ADVANCED_SEARCH_PATH}`);
}

async function collectQuery(
  input: SourceCollectInput,
  query: string,
  requestJson: (params: Record<string, string>) => Promise<unknown>,
): Promise<RawCandidate[]> {
  if (useTimeSlicedSearch(input.source.configJson) && !hasTimeFilter(query)) {
    return collectTimeSlicedQuery(input, query, requestJson);
  }

  const items: RawCandidate[] = [];
  let cursor = '';
  const maxResults = maxResultsConfig(input.source.configJson.maxResults);
  const pages = pagesConfig(input.source.configJson.pages);

  for (let page = 0; page < pages && items.length < maxResults; page += 1) {
    const response = asSearchResponse(
      await requestJson(baseParams(query, input, cursor)),
    );
    const apiError = apiErrorMessage(response);
    if (apiError) {
      throw new Error(
        `TwitterAPI.io returned error for query "${query}": ${apiError}`,
      );
    }

    const tweets = Array.isArray(response.tweets)
      ? (response.tweets as TwitterApiTweet[])
      : [];

    for (const tweet of tweets) {
      const candidate = candidateFromTweet(input, tweet);
      if (candidate) {
        items.push(candidate);
      }

      if (items.length >= maxResults) {
        break;
      }
    }

    if (response.has_next_page !== true) {
      break;
    }

    const nextCursor = stringValue(response.next_cursor);
    if (!nextCursor) {
      break;
    }

    cursor = nextCursor;
  }

  return items;
}

async function collectTimeSlicedQuery(
  input: SourceCollectInput,
  query: string,
  requestJson: (params: Record<string, string>) => Promise<unknown>,
): Promise<RawCandidate[]> {
  const items: RawCandidate[] = [];
  const maxResults = maxResultsConfig(input.source.configJson.maxResults);
  const windows = timeSliceWindows(
    input.now,
    positiveInteger(input.source.configJson.windowHours, input.recentHours),
    timeSliceMinutes(input.source.configJson),
  );

  for (const window of windows) {
    const windowItems = await collectTimeWindow(input, query, window, requestJson, maxResults);
    for (const item of windowItems) {
      items.push(item);
      if (items.length >= maxResults) {
        return items;
      }
    }
  }

  return items;
}

async function collectTimeWindow(
  input: SourceCollectInput,
  query: string,
  window: { sinceTime: number; untilTime: number },
  requestJson: (params: Record<string, string>) => Promise<unknown>,
  maxResults: number,
): Promise<RawCandidate[]> {
  const windowedQuery = withTimeWindow(query, window);
  const response = asSearchResponse(
    await requestJson(baseParams(windowedQuery, input, '')),
  );
  const apiError = apiErrorMessage(response);
  if (apiError) {
    throw new Error(
      `TwitterAPI.io returned error for query "${windowedQuery}": ${apiError}`,
    );
  }

  const tweets = Array.isArray(response.tweets)
    ? (response.tweets as TwitterApiTweet[])
    : [];
  const shouldSplit =
    tweets.length >= timeSlicePageLimit(input.source.configJson) &&
    window.untilTime - window.sinceTime > minTimeSliceSeconds(input.source.configJson);

  if (shouldSplit) {
    const midpoint = Math.floor((window.sinceTime + window.untilTime) / 2);
    const items: RawCandidate[] = [];
    const subWindows = [
      { sinceTime: window.sinceTime, untilTime: midpoint },
      { sinceTime: midpoint, untilTime: window.untilTime },
    ];

    for (const subWindow of subWindows) {
      const subItems = await collectTimeWindow(input, query, subWindow, requestJson, maxResults);
      for (const item of subItems) {
        items.push(item);
        if (items.length >= maxResults) {
          return items;
        }
      }
    }

    return items;
  }

  const items: RawCandidate[] = [];
  for (const tweet of tweets) {
    const candidate = candidateFromTweet(input, tweet);
    if (candidate) {
      items.push(candidate);
    }

    if (items.length >= maxResults) {
      break;
    }
  }

  return items;
}

function createFailingXCollector(errorMessage: string): SourceCollector {
  return {
    platform: 'x',
    async collect(): Promise<SourceCollectResult> {
      throw new Error(errorMessage);
    },
  };
}

export function createXCollector(deps: XCollectorDeps = {}): SourceCollector {
  const requestJson = deps.requestJson ?? ((params: Record<string, string>) =>
    defaultRequestJson(params, deps.apiKey, deps.requestTimeoutMs));

  return {
    platform: 'x',
    async collect(input): Promise<SourceCollectResult> {
      const requestBudget = createApiRequestBudget(input, requestJson);
      const recentHours = positiveInteger(input.source.configJson.windowHours, input.recentHours);
      const mode = modeConfig(input.source.configJson.mode);
      const queries = mode === 'watchlist_accounts'
        ? watchlistQueries(input, recentHours)
        : mode === 'trusted_accounts'
          ? trustedAccountQueries(input, recentHours)
          : mode === 'discovery_search'
            ? discoverySearchQueries(input, recentHours)
            : recentSearchQueries(input, recentHours);
      const maxQueries = maxQueriesPerCollectConfig(
        input.source.configJson.maxQueriesPerCollect,
        queries.length,
      );
      const queriesToCollect = queries.slice(0, maxQueries);
      const items: RawCandidate[] = [];

      if (queriesToCollect.length === 0) {
        return {
          items,
          nextCursor: input.source.cursorJson,
        };
      }

      const queryErrors: string[] = [];
      let successfulQueries = 0;
      let budgetExhausted = false;
      for (const query of queriesToCollect) {
        try {
          items.push(...await collectQuery(input, query, requestBudget.requestJson));
          successfulQueries += 1;
        } catch (error) {
          if (error instanceof XServiceDiscontinuedError) {
            if (successfulQueries === 0) throw error;
            break;
          }
          if (error instanceof XApiRequestBudgetExhaustedError) {
            budgetExhausted = true;
            break;
          }

          queryErrors.push(errorMessage(error));
        }
      }

      if (successfulQueries === 0 && queryErrors.length > 0) {
        if (queryErrors.length === 1) {
          throw new Error(queryErrors[0]);
        }

        throw new Error(`TwitterAPI.io 所有查询失败: ${queryErrors.slice(0, 3).join('；')}`);
      }

      const budgetCursor = requestBudget.cursorJson();
      return {
        items,
        nextCursor: {
          ...input.source.cursorJson,
          lastQueryAt: input.now.toISOString(),
          xApiRequestBudget: {
            ...budgetCursor,
            exhausted: budgetExhausted || budgetCursor.exhausted === true,
          },
        },
      };
    },
  };
}

export function createConfiguredXCollector(
  apiKey: string | undefined,
  deps: XConfiguredCollectorDeps = {},
): SourceCollector {
  const trimmedApiKey = apiKey?.trim();

  if (!trimmedApiKey) {
    return createFailingXCollector(
      'TWITTERAPI_IO_API_KEY 或 X_BEARER_TOKEN 未配置，X/Twitter 来源暂不可用',
    );
  }

  return createXCollector({
    apiKey: trimmedApiKey,
    requestJson: deps.requestJson,
  });
}
