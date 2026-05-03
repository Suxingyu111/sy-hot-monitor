import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createOpenRouterAnalyzer,
  createOpenRouterClient,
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

  it('maps site metadata to OpenRouter client headers', () => {
    const client = createOpenRouterClient({
      apiKey: 'openrouter-key',
      siteUrl: 'https://hot.example.com',
      siteName: 'SY Hot Monitor',
    });

    expect(openAIConstructor).toHaveBeenCalledWith({
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: 'openrouter-key',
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

  it('sends OpenRouter structured output request payload', async () => {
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
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          publishedAt: '2026-05-02T00:00:00.000Z',
          collectedAt: '2026-05-03T00:00:00.000Z',
          score: 0.95,
          rawJson: {},
        },
      ],
    });

    const payload = create.mock.calls[0][0];
    const responseFormat = payload.response_format;
    const schema = responseFormat.json_schema.schema;
    const [systemMessage, userMessage] = payload.messages;
    const userContent = JSON.parse(userMessage.content);

    expect(payload.models).toEqual(['openai/gpt-5-mini']);
    expect(payload.provider).toEqual({ require_parameters: true });
    expect(responseFormat.type).toBe('json_schema');
    expect(responseFormat.json_schema.name).toBe('hot_event_analysis');
    expect(responseFormat.json_schema.strict).toBe(true);
    expect(schema.required).toEqual(
      expect.arrayContaining([
        'isRelevant',
        'eventType',
        'confidence',
        'heatScore',
        'spoofRisk',
        'shouldNotify',
        'summary',
        'evidence',
      ]),
    );
    expect(schema.properties.confidence.enum).toEqual(['high', 'medium', 'low']);
    expect(schema.properties.spoofRisk.enum).toEqual(['high', 'medium', 'low']);
    expect(schema.properties.evidence.items.type).toBe('string');
    expect(payload.plugins).toEqual(expect.arrayContaining([{ id: 'response-healing' }]));
    expect(systemMessage.role).toBe('system');
    expect(userMessage.role).toBe('user');
    expect(userContent).toMatchObject({
      topicName: 'AI 大模型',
      keywords: ['OpenAI', 'GPT'],
      groupTitle: 'OpenAI model update',
      items: [
        {
          sourceType: 'official',
          url: 'https://openai.com/news/model',
          title: 'OpenAI model update',
          content: 'Official update',
          publishedAt: '2026-05-02T00:00:00.000Z',
          score: 0.95,
        },
      ],
    });
  });

  it('uses configured OpenRouter model routing options', async () => {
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

    expect(create.mock.calls[0][0].models).toEqual([
      'anthropic/claude-sonnet-4.5',
      'openai/gpt-5-mini',
    ]);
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
