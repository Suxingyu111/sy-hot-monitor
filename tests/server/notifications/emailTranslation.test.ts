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
        max_completion_tokens: expect.any(Number),
        response_format: { type: 'json_object' },
      }),
      expect.objectContaining({ maxRetries: 0 }),
    );
    expect(create.mock.calls[0][0].max_tokens).toBeUndefined();
    expect(create.mock.calls[0][0].max_completion_tokens).toBeLessThanOrEqual(180);
  });

  it('falls back to a free model and plain JSON prompting when paid models have no credits', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(
        new Error(
          '402 This request requires more credits, or fewer max_tokens.',
        ),
      )
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content: null,
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content:
                '以下是 JSON：{"title":"埃隆·马斯克曾希望 OpenAI 商业化","content":"OpenAI 总裁称，埃隆·马斯克曾希望 OpenAI 走向商业化。"}',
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
      { models: ['deepseek/deepseek-v4-flash'] },
    );

    await expect(
      translator.translate(
        translationInput({
          title:
            'Elon Musk Wanted OpenAI to Go Commercial, Company President Says',
          content:
            'OpenAI president said Elon Musk once wanted OpenAI to go commercial.',
        }),
      ),
    ).resolves.toEqual({
      title: '埃隆·马斯克曾希望 OpenAI 商业化',
      content: 'OpenAI 总裁称，埃隆·马斯克曾希望 OpenAI 走向商业化。',
      model: 'minimax/minimax-m2.5:free',
    });
    expect(create).toHaveBeenCalledTimes(3);
    expect(create.mock.calls[0][0]).toMatchObject({
      model: 'deepseek/deepseek-v4-flash',
      max_completion_tokens: expect.any(Number),
    });
    expect(create.mock.calls[0][0].max_tokens).toBeUndefined();
    expect(create.mock.calls[1][0]).toMatchObject({
      model: 'minimax/minimax-m2.5:free',
      response_format: { type: 'json_object' },
    });
    expect(create.mock.calls[2][0]).toMatchObject({
      model: 'minimax/minimax-m2.5:free',
    });
    expect(create.mock.calls[2][0].response_format).toBeUndefined();
  });

  it('tries another free translation model when the first free model is rate limited', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new Error('402 insufficient credits'))
      .mockRejectedValueOnce(new Error('429 Provider returned error'))
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: '埃隆·马斯克希望 OpenAI 商业化',
                content: 'OpenAI 总裁称，埃隆·马斯克希望 OpenAI 商业化。',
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
      { models: ['deepseek/deepseek-v4-flash'] },
    );

    await expect(
      translator.translate(
        translationInput({
          title: 'Elon Musk Wanted OpenAI to Go Commercial',
          content: 'OpenAI president said Elon Musk wanted OpenAI to go commercial.',
        }),
      ),
    ).resolves.toEqual({
      title: '埃隆·马斯克希望 OpenAI 商业化',
      content: 'OpenAI 总裁称，埃隆·马斯克希望 OpenAI 商业化。',
      model: 'inclusionai/ling-2.6-1t:free',
    });
    expect(create).toHaveBeenCalledTimes(3);
    expect(create.mock.calls.map((call) => call[0].model)).toEqual([
      'deepseek/deepseek-v4-flash',
      'minimax/minimax-m2.5:free',
      'inclusionai/ling-2.6-1t:free',
    ]);
  });

  it('rejects untranslated English titles and continues to the next model', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: 'Elon Musk Wanted OpenAI to Go Commercial',
                content: 'OpenAI 总裁表示，埃隆·马斯克希望 OpenAI 商业化。',
              }),
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: '埃隆·马斯克希望 OpenAI 商业化',
                content: 'OpenAI 总裁表示，埃隆·马斯克希望 OpenAI 商业化。',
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
      { models: ['free/model-one', 'free/model-two'] },
    );

    await expect(
      translator.translate(
        translationInput({
          title: 'Elon Musk Wanted OpenAI to Go Commercial',
          content: 'OpenAI president said Elon Musk wanted OpenAI to go commercial.',
        }),
      ),
    ).resolves.toEqual({
      title: '埃隆·马斯克希望 OpenAI 商业化',
      content: 'OpenAI 总裁表示，埃隆·马斯克希望 OpenAI 商业化。',
      model: 'free/model-two',
    });
    expect(create.mock.calls.map((call) => call[0].model)).toEqual([
      'free/model-one',
      'free/model-two',
    ]);
  });
});
