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
        response_format: expect.objectContaining({
          type: 'json_schema',
          json_schema: expect.objectContaining({
            name: 'email_translation',
            strict: true,
          }),
        }),
        plugins: [{ id: 'response-healing' }],
      }),
      expect.objectContaining({ maxRetries: 0 }),
    );
    expect(create.mock.calls[0][0].max_tokens).toBeUndefined();
    expect(create.mock.calls[0][0].max_completion_tokens).toBeLessThanOrEqual(600);
  });

  it('accepts labeled Chinese text when a model translates but ignores JSON formatting', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: [
              '标题：介绍 ChatGPT Futures 2026 届',
              '正文：OpenAI 介绍了 ChatGPT Futures 2026 届获奖者，他们在大学四年中一直使用 ChatGPT。',
            ].join('\n'),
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
      { models: ['test/model'], fallbackModels: [] },
    );

    await expect(
      translator.translate(
        translationInput({
          title: 'Introducing the ChatGPT Futures Class of 2026',
          content:
            'Introducing the ChatGPT Futures Class of 2026 honorees from the first graduating class to have had ChatGPT throughout all four years of university.',
          url: 'https://x.com/OpenAI/status/2052025532485902368',
          platform: 'x',
          authorityLevel: 'community',
        }),
      ),
    ).resolves.toEqual({
      title: '介绍 ChatGPT Futures 2026 届',
      content:
        'OpenAI 介绍了 ChatGPT Futures 2026 届获奖者，他们在大学四年中一直使用 ChatGPT。',
      model: 'test/model',
    });
    expect(create).toHaveBeenCalledOnce();
  });

  it('accepts common alternative JSON field names from weaker translation models', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              translated_title: 'OpenAI 发布新模型',
              translated_text: 'OpenAI 今天发布了一款新模型。',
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
      { models: ['test/model'], fallbackModels: [] },
    );

    await expect(translator.translate(translationInput())).resolves.toEqual({
      title: 'OpenAI 发布新模型',
      content: 'OpenAI 今天发布了一款新模型。',
      model: 'test/model',
    });
  });

  it('uses direct-provider token parameters and does not mix in OpenRouter-only fallback models', async () => {
    const create = vi
      .fn()
      .mockRejectedValue(
        new Error(
          '400 The supported API model names are deepseek-v4-pro or deepseek-v4-flash, but you passed nvidia/nemotron-3-nano-30b-a3b:free.',
        ),
      );
    const translator = createOpenRouterEmailTranslator(
      {
        chat: {
          completions: {
            create,
          },
        },
      },
      {
        models: ['deepseek-v4-flash'],
        providerLabel: 'DeepSeek',
        fallbackModels: [],
        maxTokensParam: 'max_tokens',
      },
    );

    await expect(translator.translate(translationInput())).rejects.toThrow(
      'DeepSeek 翻译失败：400 The supported API model names',
    );
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0][0]).toMatchObject({
      model: 'deepseek-v4-flash',
      max_tokens: expect.any(Number),
    });
    expect(create.mock.calls[0][0].max_completion_tokens).toBeUndefined();
    expect(create.mock.calls[0][0].plugins).toBeUndefined();
  });

  it('falls back to plain prompting for direct providers that reject json_schema', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new Error('response_format json_schema is not supported'))
      .mockResolvedValueOnce({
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
      {
        models: ['deepseek-v4-flash'],
        providerLabel: 'DeepSeek',
        fallbackModels: [],
        maxTokensParam: 'max_tokens',
      },
    );

    await expect(translator.translate(translationInput())).resolves.toEqual({
      title: 'OpenAI 发布新模型',
      content: 'OpenAI 今天发布了一款新模型。',
      model: 'deepseek-v4-flash',
    });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0]).toMatchObject({
      model: 'deepseek-v4-flash',
      max_tokens: expect.any(Number),
      response_format: expect.objectContaining({ type: 'json_schema' }),
    });
    expect(create.mock.calls[0][0].plugins).toBeUndefined();
    expect(create.mock.calls[1][0]).toMatchObject({
      model: 'deepseek-v4-flash',
      max_tokens: expect.any(Number),
    });
    expect(create.mock.calls[1][0].response_format).toBeUndefined();
    expect(create.mock.calls[1][0].plugins).toBeUndefined();
  });

  it('keeps medium-length article translation in one request to avoid slow email fan-out', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              title: 'OpenAI 发布新模型',
              content: 'OpenAI 今天发布新模型，并公布了完整背景。',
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
      { models: ['test/model'], fallbackModels: [] },
    );

    await expect(
      translator.translate(
        translationInput({
          content: [
            'OpenAI announced a new model for enterprise coding workflows.',
            'The release notes describe reliability, deployment, and safety updates.',
            'Customers can use the model in agentic coding and internal automation.',
            'The company said more documentation and evaluations will follow soon.',
            'Reuters also reported that large enterprise customers are asking for consulting capacity.',
            'The broader context includes data integration, workflow automation, and internal rollout support.',
            'Executives said the model is designed for complex tasks that require long-running reasoning.',
            'The announcement included examples for code review, migration planning, and production debugging.',
          ].join('\n\n'),
        }),
      ),
    ).resolves.toMatchObject({
      title: 'OpenAI 发布新模型',
      model: 'test/model',
    });
    expect(create).toHaveBeenCalledOnce();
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
      response_format: expect.objectContaining({ type: 'json_schema' }),
      plugins: [{ id: 'response-healing' }],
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
