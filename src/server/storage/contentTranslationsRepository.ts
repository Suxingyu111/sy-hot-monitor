import { createId, nowIso, type AppDatabase } from './database.js';

export interface ContentTranslation {
  id: string;
  rawItemId: string;
  contentFingerprint: string;
  targetLanguage: string;
  translatedTitle: string;
  translatedContent: string;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface SaveContentTranslationInput {
  rawItemId: string;
  contentFingerprint: string;
  targetLanguage: string;
  translatedTitle: string;
  translatedContent: string;
  model?: string;
}

interface ContentTranslationRow {
  id: string;
  raw_item_id: string;
  content_fingerprint: string;
  target_language: string;
  translated_title: string;
  translated_content: string;
  model: string;
  created_at: string;
  updated_at: string;
}

function mapTranslation(row: ContentTranslationRow): ContentTranslation {
  return {
    id: row.id,
    rawItemId: row.raw_item_id,
    contentFingerprint: row.content_fingerprint,
    targetLanguage: row.target_language,
    translatedTitle: row.translated_title,
    translatedContent: row.translated_content,
    model: row.model,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createContentTranslationsRepository(db: AppDatabase) {
  const getTranslation = db.prepare(
    `SELECT
      id,
      raw_item_id,
      content_fingerprint,
      target_language,
      translated_title,
      translated_content,
      model,
      created_at,
      updated_at
    FROM content_translations
    WHERE raw_item_id = @rawItemId
      AND content_fingerprint = @contentFingerprint
      AND target_language = @targetLanguage
    LIMIT 1`,
  );
  const upsertTranslation = db.prepare(
    `INSERT INTO content_translations (
      id,
      raw_item_id,
      content_fingerprint,
      target_language,
      translated_title,
      translated_content,
      model,
      created_at,
      updated_at
    ) VALUES (
      @id,
      @rawItemId,
      @contentFingerprint,
      @targetLanguage,
      @translatedTitle,
      @translatedContent,
      @model,
      @createdAt,
      @updatedAt
    )
    ON CONFLICT(raw_item_id, content_fingerprint, target_language)
    DO UPDATE SET
      translated_title = excluded.translated_title,
      translated_content = excluded.translated_content,
      model = excluded.model,
      updated_at = excluded.updated_at`,
  );

  function get(input: {
      rawItemId: string;
      contentFingerprint: string;
      targetLanguage: string;
    }): ContentTranslation | undefined {
    const row = getTranslation.get(input) as ContentTranslationRow | undefined;
    return row ? mapTranslation(row) : undefined;
  }

  return {
    get,
    save(input: SaveContentTranslationInput): ContentTranslation {
      const timestamp = nowIso();
      upsertTranslation.run({
        id: createId('translation'),
        rawItemId: input.rawItemId,
        contentFingerprint: input.contentFingerprint,
        targetLanguage: input.targetLanguage,
        translatedTitle: input.translatedTitle,
        translatedContent: input.translatedContent,
        model: input.model ?? '',
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const saved = get({
        rawItemId: input.rawItemId,
        contentFingerprint: input.contentFingerprint,
        targetLanguage: input.targetLanguage,
      });

      if (!saved) {
        throw new Error('Saved content translation could not be loaded');
      }

      return saved;
    },
  };
}
