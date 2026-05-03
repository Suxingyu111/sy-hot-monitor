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
      create(
        input: Record<string, unknown>,
        options?: { timeout?: number; maxRetries?: number },
      ): Promise<{
        error?: {
          message?: string;
        };
        choices?: Array<{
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
const maxOpenRouterRoutingModels = 3;
const maxAnalysisOutputTokens = 500;
const maxAnalysisContentCharacters = 1200;
const openRouterRequestTimeoutMs = 60_000;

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

function getOpenRouterErrorMessage(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const error = value.error;
  if (!isRecord(error)) {
    return undefined;
  }

  return typeof error.message === 'string' ? error.message : undefined;
}

function isOpenRouterTimeoutMessage(message: string): boolean {
  const normalizedMessage = message.toLowerCase();
  return normalizedMessage.includes('aborted') || normalizedMessage.includes('timeout');
}

function toStableOpenRouterError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);

  if (isOpenRouterTimeoutMessage(message)) {
    return new Error('OpenRouter 请求超时');
  }

  return error instanceof Error ? error : new Error(message);
}

function normalizeEvidence(value: unknown): string[] | undefined {
  if (typeof value === 'string') {
    return [value];
  }

  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value;
  }

  return undefined;
}

function normalizeStructuredAnalysis(value: unknown): StructuredAnalysis | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const evidence = normalizeEvidence(value.evidence);
  if (!evidence) {
    return undefined;
  }

  const normalized = {
    ...value,
    evidence,
  };

  return isStructuredAnalysis(normalized) ? normalized : undefined;
}

function parseStructuredAnalysis(content: string): StructuredAnalysis {
  let parsed: unknown;

  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(invalidAnalysisErrorMessage);
  }

  const normalized = normalizeStructuredAnalysis(parsed);

  if (!normalized) {
    throw new Error(invalidAnalysisErrorMessage);
  }

  return normalized;
}

function normalizeHeatScore(value: unknown): number {
  const numericValue = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.round(Math.min(100, Math.max(0, numericValue)));
}

function simplifyItem(item: RawCandidate): Record<string, unknown> {
  return {
    title: item.title,
    url: item.url,
    content: item.content.slice(0, maxAnalysisContentCharacters),
    score: item.score,
    sourceType: item.sourceType,
    publishedAt: item.publishedAt,
  };
}

async function withOpenRouterTimeout<T>(operation: Promise<T>): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(
      () => reject(new Error('OpenRouter 请求超时')),
      openRouterRequestTimeoutMs,
    );
  });

  try {
    return await Promise.race([operation, timeoutPromise]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

export function createOpenRouterClient(config: OpenRouterClientConfig): OpenRouterChatClient {
  const defaultHeaders: Record<string, string> = {
    ...(config.siteUrl ? { 'HTTP-Referer': config.siteUrl } : {}),
    ...(config.siteName ? { 'X-OpenRouter-Title': config.siteName } : {}),
  };

  return new OpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey: config.apiKey,
    timeout: openRouterRequestTimeoutMs,
    maxRetries: 0,
    defaultHeaders,
  }) as unknown as OpenRouterChatClient;
}

export function createOpenRouterAnalyzer(
  client: OpenRouterChatClient,
  options: OpenRouterAnalyzerOptions = {},
): {
  analyze(input: AnalysisInput): Promise<AnalysisResult>;
} {
  const models = (
    options.models && options.models.length > 0 ? options.models : ['openai/gpt-5-mini']
  ).slice(0, maxOpenRouterRoutingModels);

  return {
    async analyze(input) {
      const completion = await withOpenRouterTimeout(
        client.chat.completions.create(
          {
            models,
            max_tokens: maxAnalysisOutputTokens,
            messages: [
              {
                role: 'system',
                content:
                  '你是 AI 热点监控系统的分析器。只返回一个 JSON 对象，字段必须是：isRelevant(boolean), eventType(string), confidence("high"|"medium"|"low"), heatScore(number), spoofRisk("high"|"medium"|"low"), shouldNotify(boolean), summary(string), evidence(string[])。evidence 必须是字符串数组。请保守识别假冒或转述内容，只有高可信来源才建议通知。',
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
            response_format: { type: 'json_object' },
          },
          { timeout: openRouterRequestTimeoutMs, maxRetries: 0 },
        ),
      ).catch((error: unknown) => {
        throw toStableOpenRouterError(error);
      });

      const errorMessage = getOpenRouterErrorMessage(completion);
      if (errorMessage) {
        if (isOpenRouterTimeoutMessage(errorMessage)) {
          throw new Error('OpenRouter 请求超时');
        }

        throw new Error(`OpenRouter 返回错误：${errorMessage}`);
      }

      const content = completion.choices?.[0]?.message.content;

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
