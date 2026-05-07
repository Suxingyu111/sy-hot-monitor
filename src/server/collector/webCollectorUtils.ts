import { canonicalizeUrl } from '../analysis/dedupe.js';
import { positiveInteger, stringArray } from './sourceConfig.js';

const maxQueryTemplatesPerCollect = 20;

export interface QueryFailure {
  query: string;
  reason: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

export function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
}

export function configuredMaxResults(config: Record<string, unknown>, fallback = 10): number {
  return Math.min(100, Math.max(1, positiveInteger(config.maxResults, fallback)));
}

export function configuredPages(config: Record<string, unknown>, fallback = 1): number {
  return Math.min(5, Math.max(1, positiveInteger(config.pages, fallback)));
}

export function queryTemplates(config: Record<string, unknown>, fallback = ['{keyword}']): string[] {
  const templates = stringArray(config.queryTemplates);
  const selectedTemplates = templates.length > 0 ? templates : fallback;
  const maxQueries = positiveInteger(config.maxQueriesPerCollect, selectedTemplates.length);

  return selectedTemplates.slice(0, Math.min(maxQueryTemplatesPerCollect, maxQueries));
}

export function renderQuery(template: string, keyword: string, recentHours: number): string {
  return template
    .replaceAll('{keyword}', keyword)
    .replaceAll('{recentHours}', String(recentHours))
    .replace(/\s+/g, ' ')
    .trim();
}

export function renderUrlTemplate(
  template: string,
  values: { query: string; keyword: string; recentHours: number },
): string {
  return template
    .replaceAll('{query}', encodeURIComponent(values.query))
    .replaceAll('{keyword}', encodeURIComponent(values.keyword))
    .replaceAll('{recentHours}', String(values.recentHours));
}

export function cleanText(value: string): string {
  return value
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripHtml(value: string): string {
  return cleanText(value.replace(/<[^>]*>/g, ' '));
}

export function keywordTokens(keyword: string): string[] {
  const normalizedKeyword = keyword.trim().toLowerCase();
  if (!normalizedKeyword) {
    return [];
  }

  const tokens = normalizedKeyword
    .split(/[^a-z0-9\u4e00-\u9fff]+/i)
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);

  return tokens.length > 0 ? tokens : [normalizedKeyword];
}

export function hasKeywordSignal(values: Array<string | undefined>, keyword: string | undefined): boolean {
  const normalizedKeyword = keyword?.trim().toLowerCase();
  if (!normalizedKeyword) {
    return true;
  }

  const haystack = values
    .map((value) => value ?? '')
    .join('\n')
    .toLowerCase();

  if (haystack.includes(normalizedKeyword)) {
    return true;
  }

  const tokens = keywordTokens(normalizedKeyword);
  return tokens.length > 0 && tokens.every((token) => haystack.includes(token));
}

export function isWithinRecentWindow(
  publishedAt: string | undefined,
  recentHours: number,
  now: number,
): boolean {
  if (!publishedAt) {
    return true;
  }

  const timestamp = Date.parse(publishedAt);
  if (!Number.isFinite(timestamp)) {
    return true;
  }

  return timestamp >= now - recentHours * 60 * 60 * 1000;
}

export function dedupeKey(rawUrl: string): string {
  try {
    return canonicalizeUrl(rawUrl);
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim()
    : String(error);
}

export function hostProvider(url: string, fallback: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return fallback;
  }
}

export function absoluteUrl(value: string, baseUrl: string): string | undefined {
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return undefined;
  }
}

export function optionalStringArray(value: unknown): string[] {
  return stringArray(value);
}
