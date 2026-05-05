import { describe, expect, it, vi } from 'vitest';
import {
  createCachedEmailTranslator,
  createOpenRouterEmailTranslator,
  type EmailTranslationInput,
} from '../../../src/server/notifications/emailTranslation';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';

function translationInput(
  overrides: Partial<EmailTranslationInput> = {},
): EmailTranslationInput {
  return {
    rawItemId: 'raw_1',
    contentFingerprint: 'fingerprint_1',
    title: 'OpenAI launches a new model',
    content: 'OpenAI launched a new model today.',
    url: 'https://openai.com/news/model',
    platform: 'rss',
    authorityLevel: 'official',
    ...overrides,
  };
}

describe('email translation', () => {
  it('reuses a cached translation for the same raw item fingerprint', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [rawItem] = createRawItemsRepository(db).saveMany([
        {
          sourceType: 'official',
          platform: 'rss',
          authorityLevel: 'official',
          url: 'https://openai.com/news/model',
          title: 'OpenAI launches a new model',
          content: 'OpenAI launched a new model today.',
          collectedAt: '2026-05-05T02:05:00.000Z',
          score: 0.98,
          rawJson: { keywordValue: 'OpenAI' },
        },
      ]);
      const translate = vi.fn().mockResolvedValue({
        title: 'OpenAI 发布新模型',
        content: 'OpenAI 今天发布了一款新模型。',
        model: 'test-translator',
      });
      const translator = createCachedEmailTranslator(db, { translate });
      const input = translationInput({
        rawItemId: rawItem?.id,
        contentFingerprint: rawItem?.contentFingerprint,
      });

      await expect(translator.translate(input)).resolves.toMatchObject({
        title: 'OpenAI 发布新模型',
        content: 'OpenAI 今天发布了一款新模型。',
      });
      await expect(translator.translate(input)).resolves.toMatchObject({
        title: 'OpenAI 发布新模型',
        content: 'OpenAI 今天发布了一款新模型。',
      });

      expect(translate).toHaveBeenCalledTimes(1);
    } finally {
      db.close();
    }
  });

  it('translates article content with an OpenRouter-compatible client', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              title: 'OpenAI 发布新模型',
              content: 'OpenAI 今天发布了一款新模型。',
            }),
          },
        },
      ],
    });
    const translator = createOpenRouterEmailTranslator(
      {
        chat: {
          completions: {
            create,
          },
        },
      },
      { models: ['test/model'] },
    );

    await expect(translator.translate(translationInput())).resolves.toEqual({
      title: 'OpenAI 发布新模型',
      content: 'OpenAI 今天发布了一款新模型。',
      model: 'test/model',
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'test/model',
        response_format: { type: 'json_object' },
      }),
      expect.objectContaining({ maxRetries: 0 }),
    );
  });
});
