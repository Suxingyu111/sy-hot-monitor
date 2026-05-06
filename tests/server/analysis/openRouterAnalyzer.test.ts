import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createOpenAICompatibleClient,
  createOpenRouterAnalyzer,
  createOpenRouterClient,
  createProviderChainAnalyzer,
} from '../../../src/server/analysis/openRouterAnalyzer';

const { openAIConstructor } = vi.hoisted(() => ({
  openAIConstructor: vi.fn(function OpenAIMock() {
    return {
      chat: {
        completions: {
          create: vi.fn(),
        },
      },
    };
  }),
}));

vi.mock('openai', () => ({
  default: openAIConstructor,
}));

describe('OpenRouter analyzer', () => {
  beforeEach(() => {
    openAIConstructor.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('maps site metadata to OpenRouter client headers', () => {
    const client = createOpenRouterClient({
      apiKey: 'openrouter-key',
      siteUrl: 'https://hot.example.com',
      siteName: 'SY Hot Monitor',
    });

    expect(openAIConstructor).toHaveBeenCalledWith({
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: 'openrouter-key',
      timeout: 60_000,
      maxRetries: 0,
      defaultHeaders: {
        'HTTP-Referer': 'https://hot.example.com',
        'X-OpenRouter-Title': 'SY Hot Monitor',
      },
    });
    expect(client.chat.completions.create).toEqual(expect.any(Function));
  });

  it('uses empty default headers when site metadata is omitted', () => {
    createOpenRouterClient({ apiKey: 'openrouter-key' });

    expect(openAIConstructor).toHaveBeenCalledWith({
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: 'openrouter-key',
      timeout: 60_000,
      maxRetries: 0,
      defaultHeaders: {},
    });
  });

  it('creates a generic OpenAI-compatible client for direct providers', () => {
    createOpenAICompatibleClient({
      apiKey: 'deepseek-key',
      baseURL: 'https://api.deepseek.com',
    });

    expect(openAIConstructor).toHaveBeenCalledWith({
      baseURL: 'https://api.deepseek.com',
      apiKey: 'deepseek-key',
      timeout: 60_000,
      maxRetries: 0,
      defaultHeaders: {},
    });
  });

  it('parses structured JSON analysis', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              isRelevant: true,
              eventType: 'model_release',
              confidence: 'high',
              heatScore: 92,
              spoofRisk: 'low',
              shouldNotify: true,
              summary: '官方来源确认的模型更新。',
              evidence: ['官方博客确认'],
            }),
          },
        },
      ],
    });

    const analyzer = createOpenRouterAnalyzer({ chat: { completions: { create } } });

    const result = await analyzer.analyze({
      topicName: 'AI 大模型',
      keywords: ['OpenAI'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'search',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: {},
        },
      ],
    });

    expect(result.confidence).toBe('high');
    expect(result.notificationLevel).toBe('immediate');
    expect(create).toHaveBeenCalled();
  });

  it('sends OpenRouter strict structured output request payload', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              isRelevant: true,
              eventType: 'model_release',
              confidence: 'medium',
              heatScore: 65,
              spoofRisk: 'medium',
              shouldNotify: true,
              summary: '社区与官方信号共同指向一次模型更新。',
              evidence: ['官方页面更新', '社区讨论升温'],
            }),
          },
        },
      ],
    });

    const analyzer = createOpenRouterAnalyzer({ chat: { completions: { create } } });

    await analyzer.analyze({
      topicName: 'AI 大模型',
      keywords: ['OpenAI', 'GPT'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'official',
          platform: 'x',
          authorityLevel: 'community',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          publishedAt: '2026-05-02T00:00:00.000Z',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          engagementJson: {
            likes: 1200,
            replies: 80,
            retweets: 240,
            quotes: 35,
            reliabilityScore: 92,
            sourceTrustTier: 'official',
            momentumScore: 76,
            priorityScore: 86,
          },
          rawJson: {
            reliability: {
              score: 92,
              sourceTrustTier: 'official',
              evidenceLevel: 'official_link',
            },
            momentum: {
              score: 76,
              velocityScore: 82,
              controversyScore: 12,
              engagementPattern: 'fast_spreading',
            },
          },
        },
      ],
    });

    const payload = create.mock.calls[0][0];
    const responseFormat = payload.response_format;
    const [systemMessage, userMessage] = payload.messages;
    const userContent = JSON.parse(userMessage.content);

    expect(payload.model).toBe('openai/gpt-5-mini');
    expect(payload.models).toBeUndefined();
    expect(payload.max_completion_tokens).toBe(500);
    expect(payload.max_tokens).toBeUndefined();
    expect(payload.temperature).toBe(0);
    expect(payload.provider).toBeUndefined();
    expect(create.mock.calls[0][1]).toEqual({ timeout: 60_000, maxRetries: 0 });
    expect(responseFormat).toMatchObject({
      type: 'json_schema',
      json_schema: {
        name: 'hot_event_analysis',
        strict: true,
      },
    });
    expect(responseFormat.json_schema.schema.required).toEqual([
      'isRelevant',
      'eventType',
      'confidence',
      'heatScore',
      'spoofRisk',
      'shouldNotify',
      'summary',
      'evidence',
    ]);
    expect(payload.plugins).toBeUndefined();
    expect(systemMessage.role).toBe('system');
    expect(systemMessage.content).toContain('evidence(string[])');
    expect(userMessage.role).toBe('user');
    expect(userContent).toMatchObject({
      topicName: 'AI 大模型',
      keywords: ['OpenAI', 'GPT'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'official',
          platform: 'x',
          authorityLevel: 'community',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          publishedAt: '2026-05-02T00:00:00.000Z',
          score: 0.95,
          engagement: {
            likes: 1200,
            replies: 80,
            retweets: 240,
            quotes: 35,
            reliabilityScore: 92,
            sourceTrustTier: 'official',
            momentumScore: 76,
            priorityScore: 86,
          },
          reliability: {
            score: 92,
            sourceTrustTier: 'official',
            evidenceLevel: 'official_link',
          },
          momentum: {
            score: 76,
            velocityScore: 82,
            controversyScore: 12,
            engagementPattern: 'fast_spreading',
          },
        },
      ],
    });
  });

  it('trims candidate content before sending analysis requests', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              isRelevant: true,
              eventType: 'model_release',
              confidence: 'medium',
              heatScore: 65,
              spoofRisk: 'medium',
              shouldNotify: true,
              summary: '社区与官方信号共同指向一次模型更新。',
              evidence: ['官方页面更新'],
            }),
          },
        },
      ],
    });
    const analyzer = createOpenRouterAnalyzer({ chat: { completions: { create } } });

    await analyzer.analyze({
      topicName: 'AI 大模型',
      keywords: ['OpenAI'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'search',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'x'.repeat(10_000),
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: {},
        },
      ],
    });

    const payload = create.mock.calls[0][0];
    const [, userMessage] = payload.messages;
    const userContent = JSON.parse(userMessage.content);

    expect(userContent.items[0].content).toHaveLength(1200);
  });

  it('normalizes string evidence from json object responses', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              isRelevant: true,
              eventType: 'model_release',
              confidence: 'medium',
              heatScore: 65,
              spoofRisk: 'medium',
              shouldNotify: true,
              summary: '社区与官方信号共同指向一次模型更新。',
              evidence: '官方页面更新',
            }),
          },
        },
      ],
    });
    const analyzer = createOpenRouterAnalyzer({ chat: { completions: { create } } });

    const result = await analyzer.analyze({
      topicName: 'AI 大模型',
      keywords: ['OpenAI'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'search',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: {},
        },
      ],
    });

    expect(result.evidence).toEqual(['官方页面更新']);
  });

  it('uses the first configured OpenRouter model', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              isRelevant: true,
              eventType: 'model_release',
              confidence: 'high',
              heatScore: 90,
              spoofRisk: 'low',
              shouldNotify: true,
              summary: '官方来源确认的模型更新。',
              evidence: ['官方博客确认'],
            }),
          },
        },
      ],
    });

    const analyzer = createOpenRouterAnalyzer(
      { chat: { completions: { create } } },
      { models: ['anthropic/claude-sonnet-4.5', 'openai/gpt-5-mini'] },
    );

    await analyzer.analyze({
      topicName: 'AI 大模型',
      keywords: ['OpenAI'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'search',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: {},
        },
      ],
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].model).toBe('anthropic/claude-sonnet-4.5');
    expect(create.mock.calls[0][0].models).toBeUndefined();
  });

  it('tries the next configured model when a model returns invalid structure', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content: JSON.stringify({
                isRelevant: true,
                confidence: 'high',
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
                isRelevant: true,
                eventType: 'model_release',
                confidence: 'high',
                heatScore: 90,
                spoofRisk: 'low',
                shouldNotify: true,
                summary: '官方来源确认的模型更新。',
                evidence: ['官方博客确认'],
              }),
            },
          },
        ],
      });

    const analyzer = createOpenRouterAnalyzer(
      { chat: { completions: { create } } },
      { models: ['deepseek/deepseek-v4-flash', 'deepseek/deepseek-v4-pro'] },
    );

    const result = await analyzer.analyze({
      topicName: 'AI 大模型',
      keywords: ['OpenAI'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'search',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: {},
        },
      ],
    });

    expect(result.eventType).toBe('model_release');
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0].model).toBe('deepseek/deepseek-v4-flash');
    expect(create.mock.calls[1][0].model).toBe('deepseek/deepseek-v4-pro');
  });

  it('tries the next configured model when OpenRouter returns an upstream error', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({
        error: {
          message: 'Provider returned error',
        },
      })
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content: JSON.stringify({
                isRelevant: true,
                eventType: 'model_release',
                confidence: 'high',
                heatScore: 90,
                spoofRisk: 'low',
                shouldNotify: true,
                summary: '官方来源确认的模型更新。',
                evidence: ['官方博客确认'],
              }),
            },
          },
        ],
      });

    const analyzer = createOpenRouterAnalyzer(
      { chat: { completions: { create } } },
      { models: ['deepseek/deepseek-v4-flash', 'deepseek/deepseek-v4-pro'] },
    );

    await expect(
      analyzer.analyze({
        topicName: 'AI 大模型',
        keywords: ['OpenAI'],
        groupTitle: 'OpenAI model update',
        items: [
          {
            sourceType: 'search',
            url: 'https://openai.com/news/model',
            title: 'OpenAI model update',
            content: 'Official update',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.95,
            rawJson: {},
          },
        ],
      }),
    ).resolves.toMatchObject({
      eventType: 'model_release',
      analysisProvider: 'openrouter',
      analysisModel: 'deepseek/deepseek-v4-pro',
    });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('falls back from direct DeepSeek to OpenRouter when the first provider has no balance', async () => {
    const deepSeekCreate = vi.fn().mockResolvedValue({
      error: {
        message: '402 Insufficient Balance',
      },
    });
    const openRouterCreate = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              isRelevant: true,
              eventType: 'model_release',
              confidence: 'high',
              heatScore: 90,
              spoofRisk: 'low',
              shouldNotify: true,
              summary: '官方来源确认的模型更新。',
              evidence: ['官方博客确认'],
            }),
          },
        },
      ],
    });

    const analyzer = createProviderChainAnalyzer([
      {
        id: 'deepseek',
        label: 'DeepSeek',
        client: { chat: { completions: { create: deepSeekCreate } } },
        models: ['deepseek-v4-flash'],
      },
      {
        id: 'openrouter',
        label: 'OpenRouter',
        client: { chat: { completions: { create: openRouterCreate } } },
        models: ['deepseek/deepseek-v4-flash'],
      },
    ]);

    await expect(
      analyzer.analyze({
        topicName: 'AI 大模型',
        keywords: ['OpenAI'],
        groupTitle: 'OpenAI model update',
        items: [
          {
            sourceType: 'search',
            url: 'https://openai.com/news/model',
            title: 'OpenAI model update',
            content: 'Official update',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.95,
            rawJson: {},
          },
        ],
      }),
    ).resolves.toMatchObject({ eventType: 'model_release' });
    expect(deepSeekCreate).toHaveBeenCalledTimes(1);
    expect(openRouterCreate).toHaveBeenCalledTimes(1);
    expect(deepSeekCreate.mock.calls[0][0].model).toBe('deepseek-v4-flash');
    expect(openRouterCreate.mock.calls[0][0].model).toBe('deepseek/deepseek-v4-flash');
  });

  it('uses max_tokens for direct DeepSeek providers', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              isRelevant: true,
              eventType: 'model_release',
              confidence: 'high',
              heatScore: 90,
              spoofRisk: 'low',
              shouldNotify: true,
              summary: '官方来源确认的模型更新。',
              evidence: ['官方博客确认'],
            }),
          },
        },
      ],
    });
    const analyzer = createProviderChainAnalyzer([
      {
        id: 'deepseek',
        label: 'DeepSeek',
        client: { chat: { completions: { create } } },
        models: ['deepseek-v4-flash'],
        maxTokensParam: 'max_tokens',
      },
    ]);

    const result = await analyzer.analyze({
      topicName: 'AI 大模型',
      keywords: ['DeepSeek'],
      groupTitle: 'DeepSeek model update',
      items: [
        {
          sourceType: 'search',
          url: 'https://example.com/deepseek',
          title: 'DeepSeek model update',
          content: 'Official update',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: {},
        },
      ],
    });

    expect(result).toMatchObject({
      analysisProvider: 'deepseek',
      analysisModel: 'deepseek-v4-flash',
    });
    expect(create.mock.calls[0][0].max_tokens).toBe(500);
    expect(create.mock.calls[0][0].max_completion_tokens).toBeUndefined();
  });

  it('limits OpenRouter model attempts to the supported maximum of three models', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              isRelevant: true,
              eventType: 'model_release',
              confidence: 'high',
              heatScore: 90,
              spoofRisk: 'low',
              shouldNotify: true,
              summary: '官方来源确认的模型更新。',
              evidence: ['官方博客确认'],
            }),
          },
        },
      ],
    });

    const analyzer = createOpenRouterAnalyzer(
      { chat: { completions: { create } } },
      {
        models: [
          'deepseek/deepseek-v4-flash',
          'openai/gpt-5-mini',
          'anthropic/claude-sonnet-4.5',
          'google/gemini-3-flash-preview',
        ],
      },
    );

    await analyzer.analyze({
      topicName: 'AI 大模型',
      keywords: ['OpenAI'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'search',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: {},
        },
      ],
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].model).toBe('deepseek/deepseek-v4-flash');
  });

  it('wraps invalid JSON responses in a stable error', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: '{not-json',
          },
        },
      ],
    });

    const analyzer = createOpenRouterAnalyzer({ chat: { completions: { create } } });

    await expect(
      analyzer.analyze({
        topicName: 'AI 大模型',
        keywords: ['OpenAI'],
        groupTitle: 'OpenAI model update',
        items: [
          {
            sourceType: 'search',
            url: 'https://openai.com/news/model',
            title: 'OpenAI model update',
            content: 'Official update',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.95,
            rawJson: {},
          },
        ],
      }),
    ).rejects.toThrow('OpenRouter 返回结构不合法');
  });

  it('wraps OpenRouter error responses in a stable error', async () => {
    const create = vi.fn().mockResolvedValue({
      error: {
        message: 'Provider response_format validation failed',
      },
    });

    const analyzer = createOpenRouterAnalyzer({ chat: { completions: { create } } });

    await expect(
      analyzer.analyze({
        topicName: 'AI 大模型',
        keywords: ['OpenAI'],
        groupTitle: 'OpenAI model update',
        items: [
          {
            sourceType: 'search',
            url: 'https://openai.com/news/model',
            title: 'OpenAI model update',
            content: 'Official update',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.95,
            rawJson: {},
          },
        ],
      }),
    ).rejects.toThrow('OpenRouter 返回错误：Provider response_format validation failed');
  });

  it('normalizes aborted OpenRouter analysis requests to a stable timeout', async () => {
    const create = vi.fn().mockRejectedValue(new Error('The operation was aborted'));
    const analyzer = createOpenRouterAnalyzer({ chat: { completions: { create } } });

    await expect(
      analyzer.analyze({
        topicName: 'AI 大模型',
        keywords: ['OpenAI'],
        groupTitle: 'OpenAI model update',
        items: [
          {
            sourceType: 'search',
            url: 'https://openai.com/news/model',
            title: 'OpenAI model update',
            content: 'Official update',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.95,
            rawJson: {},
          },
        ],
      }),
    ).rejects.toThrow('OpenRouter 请求超时');
  });

  it('wraps rejected OpenRouter provider errors in a stable error', async () => {
    const create = vi.fn().mockRejectedValue(new Error('503 Provider returned error'));
    const analyzer = createOpenRouterAnalyzer({ chat: { completions: { create } } });

    await expect(
      analyzer.analyze({
        topicName: 'AI 大模型',
        keywords: ['OpenAI'],
        groupTitle: 'OpenAI model update',
        items: [
          {
            sourceType: 'search',
            url: 'https://openai.com/news/model',
            title: 'OpenAI model update',
            content: 'Official update',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.95,
            rawJson: {},
          },
        ],
      }),
    ).rejects.toThrow('OpenRouter 返回错误：503 Provider returned error');
  });

  it('fails stalled OpenRouter analysis requests with a stable timeout', async () => {
    vi.useFakeTimers();
    const create = vi.fn(() => new Promise<never>(() => {}));
    const analyzer = createOpenRouterAnalyzer({ chat: { completions: { create } } });

    const promise = analyzer.analyze({
      topicName: 'AI 大模型',
      keywords: ['OpenAI'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'search',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: {},
        },
      ],
    });
    const expectation = expect(promise).rejects.toThrow('OpenRouter 请求超时');

    await vi.advanceTimersByTimeAsync(60_000);
    await expectation;
  });

  it.each([
    ['isRelevant', { isRelevant: 'yes' }],
    ['eventType', { eventType: 42 }],
    ['confidence', { confidence: 'certain' }],
    ['heatScore', { heatScore: Number.NaN }],
    ['spoofRisk', { spoofRisk: 'unknown' }],
    ['shouldNotify', { shouldNotify: 'yes' }],
    ['summary', { summary: null }],
    ['evidence', { evidence: ['官方博客确认', 7] }],
  ])('rejects invalid structured output field %s', async (_fieldName, override) => {
    const create = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              isRelevant: true,
              eventType: 'model_release',
              confidence: 'high',
              heatScore: 92,
              spoofRisk: 'low',
              shouldNotify: true,
              summary: '官方来源确认的模型更新。',
              evidence: ['官方博客确认'],
              ...override,
            }),
          },
        },
      ],
    });

    const analyzer = createOpenRouterAnalyzer({ chat: { completions: { create } } });

    await expect(
      analyzer.analyze({
        topicName: 'AI 大模型',
        keywords: ['OpenAI'],
        groupTitle: 'OpenAI model update',
        items: [
          {
            sourceType: 'search',
            url: 'https://openai.com/news/model',
            title: 'OpenAI model update',
            content: 'Official update',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.95,
            rawJson: {},
          },
        ],
      }),
    ).rejects.toThrow('OpenRouter 返回结构不合法');
  });
});
