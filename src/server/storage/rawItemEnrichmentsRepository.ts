import type {
  ContentEnrichmentDetail,
  ContentEnrichmentSummary,
  EnrichmentStatus,
} from '../../shared/types.js';
import { createId, nowIso, type AppDatabase } from './database.js';

export interface UpsertRawItemEnrichmentInput {
  rawItemId: string;
  canonicalUrl?: string;
  resolvedUrl?: string;
  extractedTitle?: string;
  excerpt?: string;
  fullText?: string;
  author?: string;
  siteName?: string;
  language?: string;
  imageUrl?: string;
  publishedAt?: string;
  publishedAtSource?: string;
  metadataJson?: Record<string, unknown>;
  status: EnrichmentStatus;
  errorMessage?: string;
  fetchedAt?: string;
  contentFingerprint?: string;
}

interface RawItemEnrichmentRow {
  raw_item_id: string;
  canonical_url: string | null;
  resolved_url: string | null;
  extracted_title: string | null;
  excerpt: string | null;
  full_text: string | null;
  author: string | null;
  site_name: string | null;
  language: string | null;
  image_url: string | null;
  published_at: string | null;
  published_at_source: string | null;
  metadata_json: string | null;
  status: EnrichmentStatus;
  error_message: string | null;
  fetched_at: string | null;
  content_fingerprint: string | null;
}

const maxFullTextPreviewLength = 600;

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

function previewFullText(value: string | null): string | undefined {
  if (!value?.trim()) return undefined;
  if (value.length <= maxFullTextPreviewLength) return value;
  return `${value.slice(0, maxFullTextPreviewLength)}...`;
}

function missingReasons(row: RawItemEnrichmentRow): string[] {
  const reasons = new Set<string>();

  if (row.status !== 'success') {
    reasons.add(row.status);
  }
  if (!row.published_at) {
    reasons.add('metadata_missing');
  }
  if (!row.full_text?.trim()) {
    reasons.add('extract_failed');
  }

  return [...reasons];
}

function toSummary(row: RawItemEnrichmentRow): ContentEnrichmentSummary {
  return {
    canonicalUrl: row.canonical_url ?? undefined,
    resolvedUrl: row.resolved_url ?? undefined,
    extractedTitle: row.extracted_title ?? undefined,
    excerpt: row.excerpt ?? undefined,
    fullTextPreview: previewFullText(row.full_text),
    author: row.author ?? undefined,
    siteName: row.site_name ?? undefined,
    language: row.language ?? undefined,
    imageUrl: row.image_url ?? undefined,
    publishedAt: row.published_at ?? undefined,
    publishedAtSource: row.published_at_source ?? undefined,
    metadataJson: parseJsonObject(row.metadata_json),
    status: row.status,
    errorMessage: row.error_message?.trim() ? row.error_message : undefined,
    fetchedAt: row.fetched_at ?? undefined,
    contentFingerprint: row.content_fingerprint ?? undefined,
    missingReasons: missingReasons(row),
  };
}

function toDetail(row: RawItemEnrichmentRow): ContentEnrichmentDetail {
  return {
    ...toSummary(row),
    fullText: row.full_text?.trim() ? row.full_text : undefined,
  };
}

function addIdFilter(
  params: Record<string, unknown>,
  ids: readonly string[],
): string {
  return ids
    .map((id, index) => {
      const key = `id${index}`;
      params[key] = id;
      return `@${key}`;
    })
    .join(', ');
}

export function createRawItemEnrichmentsRepository(db: AppDatabase) {
  const upsertEnrichment = db.prepare(
    `INSERT INTO raw_item_enrichments (
      id,
      raw_item_id,
      canonical_url,
      resolved_url,
      extracted_title,
      excerpt,
      full_text,
      author,
      site_name,
      language,
      image_url,
      published_at,
      published_at_source,
      metadata_json,
      status,
      error_message,
      fetched_at,
      content_fingerprint,
      created_at,
      updated_at
    ) VALUES (
      @id,
      @rawItemId,
      @canonicalUrl,
      @resolvedUrl,
      @extractedTitle,
      @excerpt,
      @fullText,
      @author,
      @siteName,
      @language,
      @imageUrl,
      @publishedAt,
      @publishedAtSource,
      @metadataJson,
      @status,
      @errorMessage,
      @fetchedAt,
      @contentFingerprint,
      @createdAt,
      @updatedAt
    )
    ON CONFLICT(raw_item_id)
    DO UPDATE SET
      canonical_url = excluded.canonical_url,
      resolved_url = excluded.resolved_url,
      extracted_title = excluded.extracted_title,
      excerpt = excluded.excerpt,
      full_text = excluded.full_text,
      author = excluded.author,
      site_name = excluded.site_name,
      language = excluded.language,
      image_url = excluded.image_url,
      published_at = excluded.published_at,
      published_at_source = excluded.published_at_source,
      metadata_json = excluded.metadata_json,
      status = excluded.status,
      error_message = excluded.error_message,
      fetched_at = excluded.fetched_at,
      content_fingerprint = excluded.content_fingerprint,
      updated_at = excluded.updated_at`,
  );

  return {
    upsert(input: UpsertRawItemEnrichmentInput): void {
      const timestamp = nowIso();
      upsertEnrichment.run({
        id: createId('enrichment'),
        rawItemId: input.rawItemId,
        canonicalUrl: input.canonicalUrl ?? null,
        resolvedUrl: input.resolvedUrl ?? null,
        extractedTitle: input.extractedTitle ?? null,
        excerpt: input.excerpt ?? null,
        fullText: input.fullText ?? null,
        author: input.author ?? null,
        siteName: input.siteName ?? null,
        language: input.language ?? null,
        imageUrl: input.imageUrl ?? null,
        publishedAt: input.publishedAt ?? null,
        publishedAtSource: input.publishedAtSource ?? null,
        metadataJson: JSON.stringify(input.metadataJson ?? {}),
        status: input.status,
        errorMessage: input.errorMessage ?? '',
        fetchedAt: input.fetchedAt ?? null,
        contentFingerprint: input.contentFingerprint ?? null,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    },

    findSummaryByRawItemIds(ids: string[]): Map<string, ContentEnrichmentSummary> {
      if (ids.length === 0) {
        return new Map();
      }

      const params: Record<string, unknown> = {};
      const idFilter = addIdFilter(params, ids);
      const rows = db
        .prepare(
          `SELECT
            raw_item_id,
            canonical_url,
            resolved_url,
            extracted_title,
            excerpt,
            full_text,
            author,
            site_name,
            language,
            image_url,
            published_at,
            published_at_source,
            metadata_json,
            status,
            error_message,
            fetched_at,
            content_fingerprint
          FROM raw_item_enrichments
          WHERE raw_item_id IN (${idFilter})`,
        )
        .all(params) as RawItemEnrichmentRow[];

      return new Map(rows.map((row) => [row.raw_item_id, toSummary(row)]));
    },

    findDetailByRawItemId(id: string): ContentEnrichmentDetail | undefined {
      const row = db
        .prepare(
          `SELECT
            raw_item_id,
            canonical_url,
            resolved_url,
            extracted_title,
            excerpt,
            full_text,
            author,
            site_name,
            language,
            image_url,
            published_at,
            published_at_source,
            metadata_json,
            status,
            error_message,
            fetched_at,
            content_fingerprint
          FROM raw_item_enrichments
          WHERE raw_item_id = @id
          LIMIT 1`,
        )
        .get({ id }) as RawItemEnrichmentRow | undefined;

      return row ? toDetail(row) : undefined;
    },
  };
}
