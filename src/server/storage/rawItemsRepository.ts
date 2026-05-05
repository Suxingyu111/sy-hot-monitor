import type { RawCandidate, SearchArticle } from '../../shared/types.js';
import { canonicalizeUrl } from '../analysis/dedupe.js';
import { evaluateCandidateFreshness } from '../collector/freshness.js';
import { createId, type AppDatabase } from './database.js';
import { createHash } from 'node:crypto';

interface RawItemRow {
  id: string;
  source_id: string | null;
  source_name: string | null;
  topic_id: string | null;
  source_type: RawCandidate['sourceType'];
  platform: NonNullable<RawCandidate['platform']>;
  authority_level: NonNullable<RawCandidate['authorityLevel']>;
  external_id: string | null;
  engagement_json: string | null;
  dedupe_key: string;
  content_fingerprint: string;
  published_at_precision: NonNullable<RawCandidate['publishedAtPrecision']>;
  freshness_status: NonNullable<RawCandidate['freshnessStatus']>;
  url: string;
  title: string;
  content_excerpt: string | null;
  raw_summary: string | null;
  published_at: string | null;
  collected_at: string;
  score: number;
  keyword_value: string | null;
}

interface RawCandidateRow {
  id: string;
  source_id: string | null;
  topic_id: string | null;
  source_type: RawCandidate['sourceType'];
  platform: NonNullable<RawCandidate['platform']>;
  authority_level: NonNullable<RawCandidate['authorityLevel']>;
  external_id: string | null;
  engagement_json: string | null;
  dedupe_key: string;
  content_fingerprint: string;
  published_at_precision: NonNullable<RawCandidate['publishedAtPrecision']>;
  freshness_status: NonNullable<RawCandidate['freshnessStatus']>;
  url: string;
  title: string;
  content: string;
  published_at: string | null;
  collected_at: string;
  score: number;
  raw_json: string;
}

function escapeLikeTerm(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function parseJsonObject(value: string | null): Record<string, unknown> {
  if (!value) return {};

  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const maxSummaryLength = 280;

function cleanSummary(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toSummary(...values: Array<string | null>): string {
  const summary = values
    .map((value) => cleanSummary(value ?? ''))
    .find((value) => value.length > 0);

  if (!summary) {
    return '暂无摘要';
  }

  if (summary.length <= maxSummaryLength) {
    return summary;
  }

  return `${summary.slice(0, maxSummaryLength)}...`;
}

function toSearchArticle(row: RawItemRow): SearchArticle {
  return {
    id: row.id,
    sourceId: row.source_id ?? undefined,
    sourceName: row.source_name ?? undefined,
    topicId: row.topic_id ?? undefined,
    sourceType: row.source_type,
    platform: row.platform,
    authorityLevel: row.authority_level,
    externalId: row.external_id ?? undefined,
    engagementJson: parseJsonObject(row.engagement_json),
    dedupeKey: row.dedupe_key,
    contentFingerprint: row.content_fingerprint,
    publishedAtPrecision: row.published_at_precision,
    freshnessStatus: row.freshness_status,
    url: row.url,
    title: row.title,
    summary: toSummary(row.raw_summary, row.content_excerpt),
    publishedAt: row.published_at ?? undefined,
    collectedAt: row.collected_at,
    score: row.score,
    keywordValue: row.keyword_value ?? undefined,
  };
}

function toRawCandidate(row: RawCandidateRow): RawCandidate {
  return {
    id: row.id,
    sourceId: row.source_id ?? undefined,
    topicId: row.topic_id ?? undefined,
    sourceType: row.source_type,
    platform: row.platform,
    authorityLevel: row.authority_level,
    externalId: row.external_id ?? undefined,
    engagementJson: parseJsonObject(row.engagement_json),
    dedupeKey: row.dedupe_key,
    contentFingerprint: row.content_fingerprint,
    publishedAtPrecision: row.published_at_precision,
    freshnessStatus: row.freshness_status,
    url: row.url,
    title: row.title,
    content: row.content,
    publishedAt: row.published_at ?? undefined,
    collectedAt: row.collected_at,
    score: row.score,
    rawJson: parseJsonObject(row.raw_json),
  };
}

function rawItemDedupeKey(candidate: RawCandidate): string {
  if (candidate.dedupeKey?.trim()) {
    return candidate.dedupeKey.trim();
  }

  try {
    return canonicalizeUrl(candidate.url);
  } catch {
    if (candidate.externalId?.trim()) {
      return `${candidate.platform ?? 'unknown'}:${candidate.externalId.trim()}`;
    }

    return candidate.url.trim().toLowerCase();
  }
}

function contentFingerprint(candidate: RawCandidate): string {
  if (candidate.contentFingerprint?.trim()) {
    return candidate.contentFingerprint.trim();
  }

  return createHash('sha256')
    .update(
      `${candidate.title.trim().toLowerCase()}\n${candidate.content.trim().toLowerCase()}`,
    )
    .digest('hex');
}

export function createRawItemsRepository(db: AppDatabase) {
  const sourceExists = db.prepare('SELECT 1 FROM sources WHERE id = @id LIMIT 1');
  const insertRawItem = db.prepare(
    `INSERT OR IGNORE INTO raw_items (
      id,
      source_id,
      topic_id,
      source_type,
      platform,
      authority_level,
      external_id,
      engagement_json,
      dedupe_key,
      content_fingerprint,
      published_at_precision,
      freshness_status,
      url,
      title,
      content,
      published_at,
      collected_at,
      score,
      raw_json
    ) VALUES (
      @id,
      @sourceId,
      @topicId,
      @sourceType,
      @platform,
      @authorityLevel,
      @externalId,
      @engagementJson,
      @dedupeKey,
      @contentFingerprint,
      @publishedAtPrecision,
      @freshnessStatus,
      @url,
      @title,
      @content,
      @publishedAt,
      @collectedAt,
      @score,
      @rawJson
    )`,
  );

  const saveManyInTransaction = db.transaction(
    (candidates: RawCandidate[]): RawCandidate[] =>
      candidates.flatMap((candidate) => {
        const freshness = evaluateCandidateFreshness(
          candidate.publishedAt,
          new Date(candidate.collectedAt),
        );
        const savedCandidate: RawCandidate = {
          ...candidate,
          id: createId('raw'),
          platform: candidate.platform ?? 'tavily',
          authorityLevel: candidate.authorityLevel ?? 'community',
          engagementJson: candidate.engagementJson ?? {},
          dedupeKey: rawItemDedupeKey(candidate),
          contentFingerprint: contentFingerprint(candidate),
          publishedAt: freshness.publishedAt ?? candidate.publishedAt,
          publishedAtPrecision: candidate.publishedAtPrecision ?? freshness.precision,
          freshnessStatus: candidate.freshnessStatus ?? freshness.status,
        };
        const sourceId =
          savedCandidate.sourceId && sourceExists.get({ id: savedCandidate.sourceId })
            ? savedCandidate.sourceId
            : null;

        const result = insertRawItem.run({
          id: savedCandidate.id,
          sourceId,
          topicId: savedCandidate.topicId ?? null,
          sourceType: savedCandidate.sourceType,
          platform: savedCandidate.platform,
          authorityLevel: savedCandidate.authorityLevel,
          externalId: savedCandidate.externalId ?? null,
          engagementJson: JSON.stringify(savedCandidate.engagementJson),
          dedupeKey: savedCandidate.dedupeKey,
          contentFingerprint: savedCandidate.contentFingerprint,
          publishedAtPrecision: savedCandidate.publishedAtPrecision,
          freshnessStatus: savedCandidate.freshnessStatus,
          url: savedCandidate.url,
          title: savedCandidate.title,
          content: savedCandidate.content,
          publishedAt: savedCandidate.publishedAt ?? null,
          collectedAt: savedCandidate.collectedAt,
          score: savedCandidate.score,
          rawJson: JSON.stringify(savedCandidate.rawJson),
        });

        return result.changes > 0 ? [savedCandidate] : [];
      }),
  );

  const listAllRawItems = db.prepare(
    `SELECT
      raw_items.id,
      raw_items.source_id,
      sources.name AS source_name,
      raw_items.topic_id,
      raw_items.source_type,
      raw_items.platform,
      raw_items.authority_level,
      raw_items.external_id,
      raw_items.engagement_json,
      raw_items.dedupe_key,
      raw_items.content_fingerprint,
      raw_items.published_at_precision,
      raw_items.freshness_status,
      raw_items.url,
      raw_items.title,
      substr(raw_items.content, 1, 600) AS content_excerpt,
      json_extract(raw_items.raw_json, '$.content') AS raw_summary,
      raw_items.published_at,
      raw_items.collected_at,
      raw_items.score,
      json_extract(raw_items.raw_json, '$.keywordValue') AS keyword_value
    FROM raw_items
    LEFT JOIN sources ON sources.id = raw_items.source_id
    WHERE raw_items.platform <> 'x'
      OR (
        json_extract(raw_items.raw_json, '$.keywordValue') IS NOT NULL
        AND instr(lower(raw_items.content), lower(json_extract(raw_items.raw_json, '$.keywordValue'))) > 0
      )
    ORDER BY raw_items.collected_at DESC, raw_items.id DESC`,
  );

  const searchRawItems = db.prepare(
    `SELECT
      raw_items.id,
      raw_items.source_id,
      sources.name AS source_name,
      raw_items.topic_id,
      raw_items.source_type,
      raw_items.platform,
      raw_items.authority_level,
      raw_items.external_id,
      raw_items.engagement_json,
      raw_items.dedupe_key,
      raw_items.content_fingerprint,
      raw_items.published_at_precision,
      raw_items.freshness_status,
      raw_items.url,
      raw_items.title,
      substr(raw_items.content, 1, 600) AS content_excerpt,
      json_extract(raw_items.raw_json, '$.content') AS raw_summary,
      raw_items.published_at,
      raw_items.collected_at,
      raw_items.score,
      json_extract(raw_items.raw_json, '$.keywordValue') AS keyword_value
    FROM raw_items
    LEFT JOIN sources ON sources.id = raw_items.source_id
    WHERE (
        raw_items.platform <> 'x'
        OR (
          json_extract(raw_items.raw_json, '$.keywordValue') IS NOT NULL
          AND instr(lower(raw_items.content), lower(json_extract(raw_items.raw_json, '$.keywordValue'))) > 0
        )
      )
      AND (
        raw_items.title LIKE @query ESCAPE '\\'
        OR raw_items.content LIKE @query ESCAPE '\\'
        OR raw_items.url LIKE @query ESCAPE '\\'
        OR raw_items.raw_json LIKE @query ESCAPE '\\'
      )
    ORDER BY raw_items.collected_at DESC, raw_items.id DESC`,
  );
  const getRawItemById = db.prepare(
    `SELECT
      id,
      source_id,
      topic_id,
      source_type,
      platform,
      authority_level,
      external_id,
      engagement_json,
      dedupe_key,
      content_fingerprint,
      published_at_precision,
      freshness_status,
      url,
      title,
      content,
      published_at,
      collected_at,
      score,
      raw_json
    FROM raw_items
    WHERE id = @id
    LIMIT 1`,
  );

  return {
    saveMany(candidates: RawCandidate[]): RawCandidate[] {
      if (candidates.length === 0) {
        return [];
      }

      return saveManyInTransaction(candidates);
    },

    list(options: { query?: string } = {}): SearchArticle[] {
      const query = options.query?.trim();
      const rows = query
        ? searchRawItems.all({ query: `%${escapeLikeTerm(query)}%` })
        : listAllRawItems.all();

      return (rows as RawItemRow[]).map(toSearchArticle);
    },

    findCandidatesByIds(ids: string[]): RawCandidate[] {
      const candidates: RawCandidate[] = [];

      for (const id of ids) {
        const row = getRawItemById.get({ id }) as RawCandidateRow | undefined;
        if (row) {
          candidates.push(toRawCandidate(row));
        }
      }

      return candidates;
    },
  };
}
