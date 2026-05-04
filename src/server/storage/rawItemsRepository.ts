import type { RawCandidate, SearchArticle } from '../../shared/types.js';
import { createId, type AppDatabase } from './database.js';

interface RawItemRow {
  id: string;
  source_id: string | null;
  topic_id: string | null;
  source_type: RawCandidate['sourceType'];
  platform: NonNullable<RawCandidate['platform']>;
  authority_level: NonNullable<RawCandidate['authorityLevel']>;
  external_id: string | null;
  engagement_json: string | null;
  url: string;
  title: string;
  content_excerpt: string | null;
  raw_summary: string | null;
  published_at: string | null;
  collected_at: string;
  score: number;
  keyword_value: string | null;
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
    topicId: row.topic_id ?? undefined,
    sourceType: row.source_type,
    platform: row.platform,
    authorityLevel: row.authority_level,
    externalId: row.external_id ?? undefined,
    engagementJson: parseJsonObject(row.engagement_json),
    url: row.url,
    title: row.title,
    summary: toSummary(row.raw_summary, row.content_excerpt),
    publishedAt: row.published_at ?? undefined,
    collectedAt: row.collected_at,
    score: row.score,
    keywordValue: row.keyword_value ?? undefined,
  };
}

export function createRawItemsRepository(db: AppDatabase) {
  const sourceExists = db.prepare('SELECT 1 FROM sources WHERE id = @id LIMIT 1');
  const insertRawItem = db.prepare(
    `INSERT INTO raw_items (
      id,
      source_id,
      topic_id,
      source_type,
      platform,
      authority_level,
      external_id,
      engagement_json,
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
      candidates.map((candidate) => {
        const savedCandidate: RawCandidate = {
          ...candidate,
          id: createId('raw'),
          platform: candidate.platform ?? 'tavily',
          authorityLevel: candidate.authorityLevel ?? 'community',
          engagementJson: candidate.engagementJson ?? {},
        };
        const sourceId =
          savedCandidate.sourceId && sourceExists.get({ id: savedCandidate.sourceId })
            ? savedCandidate.sourceId
            : null;

        insertRawItem.run({
          id: savedCandidate.id,
          sourceId,
          topicId: savedCandidate.topicId ?? null,
          sourceType: savedCandidate.sourceType,
          platform: savedCandidate.platform,
          authorityLevel: savedCandidate.authorityLevel,
          externalId: savedCandidate.externalId ?? null,
          engagementJson: JSON.stringify(savedCandidate.engagementJson),
          url: savedCandidate.url,
          title: savedCandidate.title,
          content: savedCandidate.content,
          publishedAt: savedCandidate.publishedAt ?? null,
          collectedAt: savedCandidate.collectedAt,
          score: savedCandidate.score,
          rawJson: JSON.stringify(savedCandidate.rawJson),
        });

        return savedCandidate;
      }),
  );

  const listAllRawItems = db.prepare(
    `SELECT
      id,
      source_id,
      topic_id,
      source_type,
      platform,
      authority_level,
      external_id,
      engagement_json,
      url,
      title,
      substr(content, 1, 600) AS content_excerpt,
      json_extract(raw_json, '$.content') AS raw_summary,
      published_at,
      collected_at,
      score,
      json_extract(raw_json, '$.keywordValue') AS keyword_value
    FROM raw_items
    ORDER BY collected_at DESC, id DESC`,
  );

  const searchRawItems = db.prepare(
    `SELECT
      id,
      source_id,
      topic_id,
      source_type,
      platform,
      authority_level,
      external_id,
      engagement_json,
      url,
      title,
      substr(content, 1, 600) AS content_excerpt,
      json_extract(raw_json, '$.content') AS raw_summary,
      published_at,
      collected_at,
      score,
      json_extract(raw_json, '$.keywordValue') AS keyword_value
    FROM raw_items
    WHERE title LIKE @query ESCAPE '\\'
      OR content LIKE @query ESCAPE '\\'
      OR url LIKE @query ESCAPE '\\'
      OR raw_json LIKE @query ESCAPE '\\'
    ORDER BY collected_at DESC, id DESC`,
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
  };
}
