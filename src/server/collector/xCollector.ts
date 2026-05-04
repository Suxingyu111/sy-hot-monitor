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

interface XCollectorDeps {
  apiKey?: string;
  requestJson?: (params: Record<string, string>) => Promise<unknown>;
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

function maxResultsConfig(value: unknown): number {
  const configured = positiveInteger(value, MAX_RESULTS_DEFAULT);
  return Math.min(MAX_RESULTS_LIMIT, Math.max(1, configured));
}

function pagesConfig(value: unknown): number {
  return Math.min(MAX_PAGES_LIMIT, positiveInteger(value, 1));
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

  if (!hasTimeFilter(query)) {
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
    appendQueryFilters(query, input.source.configJson, input.now, recentHours),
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
  return tweet.retweeted_tweet !== undefined;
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

function engagementJson(
  tweet: TwitterApiTweet,
  user: TwitterApiUser | undefined,
  reliability: Record<string, unknown>,
  momentum: Record<string, unknown>,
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

  return result;
}

function engagementScore(engagement: Record<string, unknown>): number {
  return numberValue(engagement.momentumScore) ?? 0;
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
  const username = stringValue(user?.userName);
  const reliability = reliabilityMetadata(input, tweet, user);
  const momentum = momentumMetadata(input, tweet, user, reliability);
  const engagement = engagementJson(tweet, user, reliability, momentum);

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
      reliability,
      momentum,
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

async function defaultRequestJson(
  params: Record<string, string>,
  apiKey: string | undefined,
): Promise<unknown> {
  const url = new URL(`${TWITTERAPI_IO_BASE_URL}${ADVANCED_SEARCH_PATH}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  let response: Response;

  try {
    response = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        ...(apiKey ? { 'X-API-Key': apiKey } : {}),
      },
    });
  } catch (error) {
    throw new Error(
      `TwitterAPI.io request failed for ${ADVANCED_SEARCH_PATH}: ${redactToken(errorMessage(error), apiKey)}`,
    );
  }

  if (!response.ok) {
    throw new Error(
      `TwitterAPI.io request failed for ${ADVANCED_SEARCH_PATH}: ${response.status} ${redactToken(response.statusText, apiKey)}`.trim(),
    );
  }

  try {
    return await response.json();
  } catch (error) {
    throw new Error(
      `TwitterAPI.io response JSON parse failed for ${ADVANCED_SEARCH_PATH}: ${redactToken(errorMessage(error), apiKey)}`,
    );
  }
}

async function collectQuery(
  input: SourceCollectInput,
  query: string,
  requestJson: (params: Record<string, string>) => Promise<unknown>,
): Promise<RawCandidate[]> {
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
    defaultRequestJson(params, deps.apiKey));

  return {
    platform: 'x',
    async collect(input): Promise<SourceCollectResult> {
      const recentHours = positiveInteger(input.source.configJson.windowHours, input.recentHours);
      const mode = modeConfig(input.source.configJson.mode);
      const queries = mode === 'watchlist_accounts'
        ? watchlistQueries(input, recentHours)
        : mode === 'trusted_accounts'
          ? trustedAccountQueries(input, recentHours)
          : mode === 'discovery_search'
            ? discoverySearchQueries(input, recentHours)
            : recentSearchQueries(input, recentHours);
      const items: RawCandidate[] = [];

      if (queries.length === 0) {
        return {
          items,
          nextCursor: input.source.cursorJson,
        };
      }

      for (const query of queries) {
        items.push(...await collectQuery(input, query, requestJson));
      }

      return {
        items,
        nextCursor: { lastQueryAt: input.now.toISOString() },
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
