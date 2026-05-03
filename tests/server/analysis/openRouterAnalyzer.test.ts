import { describe, expect, it, vi } from 'vitest';
import { createOpenRouterAnalyzer } from '../../../src/server/analysis/openRouterAnalyzer';

describe('OpenRouter analyzer', () => {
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
});
