import OpenAI from 'openai';
import type { Confidence, NotificationLevel, RawCandidate, SpoofRisk } from '../../shared/types.js';
import { decideNotificationLevel } from './notificationPolicy.js';

export interface AnalysisInput {
  topicName: string;
  keywords: string[];
  groupTitle: string;
  items: RawCandidate[];
}

export interface AnalysisResult {
  isRelevant: boolean;
  eventType: string;
  confidence: Confidence;
  heatScore: number;
  spoofRisk: SpoofRisk;
  shouldNotify: boolean;
  summary: string;
  evidence: string[];
  notificationLevel: NotificationLevel;
}

export interface OpenRouterClientConfig {
  apiKey: string;
  siteUrl?: string;
  siteName?: string;
}

export interface OpenRouterAnalyzerOptions {
  models?: string[];
}

export interface OpenRouterChatClient {
  chat: {
    completions: {
      create(input: Record<string, unknown>): Promise<{
        choices: Array<{
          message: {
            content: string | null;
          };
        }>;
      }>;
    };
  };
}

type StructuredAnalysis = Omit<AnalysisResult, 'notificationLevel'>;

const invalidAnalysisErrorMessage = 'OpenRouter 返回结构不合法';

const analysisResponseSchema = {
  type: 'object',
  properties: {
    isRelevant: { type: 'boolean' },
    eventType: { type: 'string' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    heatScore: { type: 'number' },
    spoofRisk: { type: 'string', enum: ['high', 'medium', 'low'] },
    shouldNotify: { type: 'boolean' },
    summary: { type: 'string' },
    evidence: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: [
    'isRelevant',
    'eventType',
    'confidence',
    'heatScore',
    'spoofRisk',
    'shouldNotify',
    'summary',
    'evidence',
  ],
  additionalProperties: false,
} as const;

function isConfidence(value: unknown): value is Confidence {
  return value === 'high' || value === 'medium' || value === 'low';
}

function isSpoofRisk(value: unknown): value is SpoofRisk {
  return value === 'high' || value === 'medium' || value === 'low';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStructuredAnalysis(value: unknown): value is StructuredAnalysis {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.isRelevant === 'boolean' &&
    typeof value.eventType === 'string' &&
    isConfidence(value.confidence) &&
    typeof value.heatScore === 'number' &&
    Number.isFinite(value.heatScore) &&
    isSpoofRisk(value.spoofRisk) &&
    typeof value.shouldNotify === 'boolean' &&
    typeof value.summary === 'string' &&
    Array.isArray(value.evidence) &&
    value.evidence.every((item) => typeof item === 'string')
  );
}

function parseStructuredAnalysis(content: string): StructuredAnalysis {
  let parsed: unknown;

  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(invalidAnalysisErrorMessage);
  }

  if (!isStructuredAnalysis(parsed)) {
    throw new Error(invalidAnalysisErrorMessage);
  }

  return parsed;
}

function normalizeHeatScore(value: unknown): number {
  const numericValue = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.round(Math.min(100, Math.max(0, numericValue)));
}

function simplifyItem(item: RawCandidate): Record<string, unknown> {
  return {
    title: item.title,
    url: item.url,
    content: item.content,
    score: item.score,
    sourceType: item.sourceType,
    publishedAt: item.publishedAt,
  };
}

export function createOpenRouterClient(config: OpenRouterClientConfig): OpenRouterChatClient {
  const defaultHeaders: Record<string, string> = {
    ...(config.siteUrl ? { 'HTTP-Referer': config.siteUrl } : {}),
    ...(config.siteName ? { 'X-OpenRouter-Title': config.siteName } : {}),
  };

  return new OpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey: config.apiKey,
    defaultHeaders,
  }) as unknown as OpenRouterChatClient;
}

export function createOpenRouterAnalyzer(
  client: OpenRouterChatClient,
  options: OpenRouterAnalyzerOptions = {},
): {
  analyze(input: AnalysisInput): Promise<AnalysisResult>;
} {
  const models = options.models && options.models.length > 0 ? options.models : ['openai/gpt-5-mini'];

  return {
    async analyze(input) {
      const completion = await client.chat.completions.create({
        models,
        messages: [
          {
            role: 'system',
            content:
              '你是 AI 热点监控系统的分析器。请判断候选内容是否与主题相关，识别事件类型、可信度、热度、假冒风险和是否需要通知，只返回符合 JSON Schema 的结构化结果。',
          },
          {
            role: 'user',
            content: JSON.stringify(
              {
                topicName: input.topicName,
                keywords: input.keywords,
                groupTitle: input.groupTitle,
                items: input.items.map(simplifyItem),
              },
              null,
              2,
            ),
          },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'hot_event_analysis',
            strict: true,
            schema: analysisResponseSchema,
          },
        },
        provider: { require_parameters: true },
        plugins: [{ id: 'response-healing' }],
      });

      const content = completion.choices[0]?.message.content;

      if (!content) {
        throw new Error('OpenRouter 返回空内容');
      }

      const parsed = parseStructuredAnalysis(content);
      const heatScore = normalizeHeatScore(parsed.heatScore);

      return {
        ...parsed,
        heatScore,
        notificationLevel: decideNotificationLevel({
          isRelevant: parsed.isRelevant,
          confidence: parsed.confidence,
          heatScore,
          spoofRisk: parsed.spoofRisk,
          shouldNotify: parsed.shouldNotify,
        }),
      };
    },
  };
}
