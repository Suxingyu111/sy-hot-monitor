import { positiveInteger } from './sourceConfig.js';

export const realtimeWindowHours = 24;
export const maxAcceptedAgeHours = 48;
export const minSourceScanIntervalMinutes = 60;

export type PublishedAtPrecision = 'exact' | 'date' | 'relative' | 'unknown';
export type FreshnessStatus = 'fresh' | 'late' | 'stale' | 'unknown';

export interface CandidateFreshness {
  publishedAt?: string;
  precision: PublishedAtPrecision;
  status: FreshnessStatus;
  ageHours?: number;
}

const dateOnlyPattern = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const slashDatePattern = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/;
const looseDateOnlyPattern = /(\d{4})-(\d{1,2})-(\d{1,2})/;
const looseSlashDatePattern = /(\d{4})\/(\d{1,2})\/(\d{1,2})/;
const chineseMonthDayPattern = /(\d{1,2})月(\d{1,2})日(?:\s+(\d{1,2}):(\d{2}))?/;
const englishRelativeHoursPattern = /(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\s+ago/i;
const englishRelativeMinutesPattern = /(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\s+ago/i;
const chineseRelativeHoursPattern = /(\d+(?:\.\d+)?)\s*小时前/;
const chineseRelativeMinutesPattern = /(\d+(?:\.\d+)?)\s*分钟前/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function endOfUtcDay(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999)).toISOString();
}

export function configuredRealtimeWindowHours(
  config: Record<string, unknown>,
  fallbackHours: number,
): number {
  const configured = positiveInteger(config.windowHours, fallbackHours);
  return Math.min(maxAcceptedAgeHours, Math.max(1, configured));
}

function relativePublishedAt(raw: string, now: Date): string | undefined {
  const hours =
    englishRelativeHoursPattern.exec(raw)?.[1] ??
    chineseRelativeHoursPattern.exec(raw)?.[1];
  if (hours !== undefined) {
    return new Date(now.getTime() - Number(hours) * 60 * 60 * 1000).toISOString();
  }

  const minutes =
    englishRelativeMinutesPattern.exec(raw)?.[1] ??
    chineseRelativeMinutesPattern.exec(raw)?.[1];
  if (minutes !== undefined) {
    return new Date(now.getTime() - Number(minutes) * 60 * 1000).toISOString();
  }

  return undefined;
}

function parsePublishedAtWithPrecision(
  value: string | undefined,
  now = new Date(),
): { publishedAt: string; precision: PublishedAtPrecision } | undefined {
  const raw = value?.trim();
  if (!raw) {
    return undefined;
  }

  const dateOnly = dateOnlyPattern.exec(raw) ?? slashDatePattern.exec(raw);
  if (dateOnly) {
    return {
      publishedAt: endOfUtcDay(
        Number(dateOnly[1]),
        Number(dateOnly[2]),
        Number(dateOnly[3]),
      ),
      precision: 'date',
    };
  }

  const relative = relativePublishedAt(raw, now);
  if (relative) {
    return { publishedAt: relative, precision: 'relative' };
  }

  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) {
    return { publishedAt: new Date(parsed).toISOString(), precision: 'exact' };
  }

  const monthDay = chineseMonthDayPattern.exec(raw);
  if (monthDay) {
    const year = now.getUTCFullYear();
    const month = Number(monthDay[1]);
    const day = Number(monthDay[2]);
    const hour = monthDay[3] ? Number(monthDay[3]) : 23;
    const minute = monthDay[4] ? Number(monthDay[4]) : 59;

    return {
      publishedAt: new Date(
        Date.UTC(
          year,
          month - 1,
          day,
          hour,
          minute,
          monthDay[3] ? 0 : 59,
          monthDay[3] ? 0 : 999,
        ),
      ).toISOString(),
      precision: monthDay[3] ? 'exact' : 'date',
    };
  }

  return undefined;
}

export function parsePublishedAt(value: string | undefined, now = new Date()): string | undefined {
  return parsePublishedAtWithPrecision(value, now)?.publishedAt;
}

export function publishedAtFromText(text: string, now = new Date()): string | undefined {
  return parsePublishedAt(
    looseDateOnlyPattern.exec(text)?.[0] ??
      looseSlashDatePattern.exec(text)?.[0] ??
      chineseMonthDayPattern.exec(text)?.[0],
    now,
  );
}

export function stripLeadingPublishDate(text: string): string {
  return text
    .replace(/^\s*\d{4}[-/]\d{1,2}[-/]\d{1,2}\s*[-—:：]?\s*/, '')
    .replace(/^\s*\d{1,2}月\d{1,2}日(?:\s+\d{1,2}:\d{2})?\s*[-—:：]?\s*/, '')
    .trim();
}

export function evaluateCandidateFreshness(
  publishedAt: string | undefined,
  now: Date,
  primaryWindowHours = realtimeWindowHours,
): CandidateFreshness {
  const parsed = parsePublishedAtWithPrecision(publishedAt, now);
  if (!parsed) {
    return {
      precision: 'unknown',
      status: 'unknown',
    };
  }

  const timestamp = Date.parse(parsed.publishedAt);
  if (!Number.isFinite(timestamp)) {
    return {
      precision: 'unknown',
      status: 'unknown',
    };
  }

  const ageHours = (now.getTime() - timestamp) / (60 * 60 * 1000);
  const maxFutureSkewHours = 24;
  const effectivePrimaryWindowHours = Math.min(
    realtimeWindowHours,
    Math.max(1, primaryWindowHours),
  );

  if (ageHours < -maxFutureSkewHours || ageHours > maxAcceptedAgeHours) {
    return {
      publishedAt: parsed.publishedAt,
      precision: parsed.precision,
      status: 'stale',
      ageHours,
    };
  }

  return {
    publishedAt: parsed.publishedAt,
    precision: parsed.precision,
    status: ageHours <= effectivePrimaryWindowHours ? 'fresh' : 'late',
    ageHours,
  };
}

export function isFreshPublishedAt(
  publishedAt: string | undefined,
  now: Date,
  windowHours = realtimeWindowHours,
): boolean {
  const freshness = evaluateCandidateFreshness(publishedAt, now, windowHours);
  return freshness.status === 'fresh' || freshness.status === 'late';
}
