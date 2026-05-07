import OpenAI from 'openai';
import type { Confidence, NotificationLevel, RawCandidate, SpoofRisk } from '../../shared/types.js';
import { decideNotificationLevel } from './notificationPolicy.js';
import { scoreCandidateSignals } from './heatScore.js';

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
  analysisProvider?: string;
  analysisModel?: string;
}

export interface OpenRouterClientConfig {
  apiKey: string;
  siteUrl?: string;
  siteName?: string;
}

export interface OpenAICompatibleClientConfig {
  apiKey: string;
  baseURL: string;
  defaultHeaders?: Record<string, string>;
}

export interface OpenRouterAnalyzerOptions {
  models?: string[];
}

export interface AnalysisProvider {
  id: string;
  label: string;
  client: OpenRouterChatClient;
  models: string[];
  maxTokensParam?: 'max_completion_tokens' | 'max_tokens';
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

const maxProviderModels = 3;
const maxAnalysisOutputTokens = 500;
const maxAnalysisContentCharacters = 1200;
const analysisRequestTimeoutMs = 25_000;

function invalidAnalysisErrorMessage(providerLabel: string): string {
  return `${providerLabel} 返回结构不合法`;
}

const analysisResponseSchema = {
  type: 'object',
  additionalProperties: false,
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
} as const;

const strictAnalysisResponseFormat = {
  type: 'json_schema',
  json_schema: {
    name: 'hot_event_analysis',
    strict: true,
    schema: analysisResponseSchema,
  },
} as const;

const jsonObjectResponseFormat = { type: 'json_object' } as const;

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

function isJsonSchemaUnsupportedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const normalizedMessage = message.toLowerCase();

  return (
    normalizedMessage.includes('json_schema') ||
    normalizedMessage.includes('response_format') ||
    normalizedMessage.includes('structured output')
  );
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

function parseStructuredAnalysis(content: string, providerLabel: string): StructuredAnalysis {
  let parsed: unknown;

  try {
    parsed = JSON.parse(extractJsonContent(content));
  } catch {
    throw new Error(invalidAnalysisErrorMessage(providerLabel));
  }

  const normalized = normalizeStructuredAnalysis(parsed);

  if (!normalized) {
    throw new Error(invalidAnalysisErrorMessage(providerLabel));
  }

  return normalized;
}

function extractJsonContent(content: string): string {
  const trimmed = content.trim();
  const fencedJson = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);

  return fencedJson?.[1] ?? trimmed;
}

function normalizeHeatScore(value: unknown): number {
  const numericValue = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.round(Math.min(100, Math.max(0, numericValue)));
}

function reliabilityForItem(item: RawCandidate): Record<string, unknown> | undefined {
  return isRecord(item.rawJson.reliability)
    ? item.rawJson.reliability
    : undefined;
}

function momentumForItem(item: RawCandidate): Record<string, unknown> | undefined {
  return isRecord(item.rawJson.momentum)
    ? item.rawJson.momentum
    : undefined;
}

function engagementForItem(item: RawCandidate): Record<string, unknown> | undefined {
  return isRecord(item.engagementJson) ? item.engagementJson : undefined;
}

function simplifyItem(item: RawCandidate): Record<string, unknown> {
  return {
    title: item.title,
    url: item.url,
    content: item.content.slice(0, maxAnalysisContentCharacters),
    score: item.score,
    sourceType: item.sourceType,
    platform: item.platform,
    authorityLevel: item.authorityLevel,
    publishedAt: item.publishedAt,
    engagement: engagementForItem(item),
    reliability: reliabilityForItem(item),
    momentum: momentumForItem(item),
    signalScores: scoreCandidateSignals(item),
  };
}

async function withProviderTimeout<T>(
  operation: Promise<T>,
  providerLabel: string,
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(
      () => reject(new Error(`${providerLabel} 请求超时`)),
      analysisRequestTimeoutMs,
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

export function createOpenAICompatibleClient(
  config: OpenAICompatibleClientConfig,
): OpenRouterChatClient {
  return new OpenAI({
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    timeout: analysisRequestTimeoutMs,
    maxRetries: 0,
    defaultHeaders: config.defaultHeaders ?? {},
  }) as unknown as OpenRouterChatClient;
}

export function createOpenRouterClient(config: OpenRouterClientConfig): OpenRouterChatClient {
  const defaultHeaders: Record<string, string> = {
    ...(config.siteUrl ? { 'HTTP-Referer': config.siteUrl } : {}),
    ...(config.siteName ? { 'X-OpenRouter-Title': config.siteName } : {}),
  };

  return createOpenAICompatibleClient({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey: config.apiKey,
    defaultHeaders,
  });
}

function toStableProviderError(error: unknown, providerLabel: string): Error {
  const message = error instanceof Error ? error.message : String(error);

  if (isOpenRouterTimeoutMessage(message)) {
    return new Error(`${providerLabel} 请求超时`);
  }

  if (
    message.startsWith(`${providerLabel} 返回错误：`) ||
    message.startsWith(`${providerLabel} 请求超时`) ||
    message.startsWith(invalidAnalysisErrorMessage(providerLabel))
  ) {
    return new Error(message);
  }

  return new Error(`${providerLabel} 返回错误：${message}`);
}

function normalizedProvider(provider: AnalysisProvider): AnalysisProvider {
  return {
    ...provider,
    maxTokensParam: provider.maxTokensParam ?? 'max_completion_tokens',
    models: provider.models.filter(Boolean).slice(0, maxProviderModels),
  };
}

function tokenLimitPayload(provider: AnalysisProvider): Record<string, number> {
  return provider.maxTokensParam === 'max_tokens'
    ? { max_tokens: maxAnalysisOutputTokens }
    : { max_completion_tokens: maxAnalysisOutputTokens };
}

async function requestAnalysis(
  input: AnalysisInput,
  provider: AnalysisProvider,
  model: string,
  responseFormat: typeof strictAnalysisResponseFormat | typeof jsonObjectResponseFormat,
): Promise<StructuredAnalysis> {
  const completion = await withProviderTimeout(
    provider.client.chat.completions.create(
      {
        model,
        ...tokenLimitPayload(provider),
        temperature: 0,
        messages: [
          {
            role: 'system',
            content:
              '你是 AI 热点监控系统的分析器。只返回一个 JSON 对象，字段必须是：isRelevant(boolean), eventType(string), confidence("high"|"medium"|"low"), heatScore(number), spoofRisk("high"|"medium"|"low"), shouldNotify(boolean), summary(string), evidence(string[])。evidence 必须是字符串数组。请保守识别假冒或转述内容，只有高可信来源才建议通知。engagement 和 momentum 只代表传播热度与争议度，不代表事实可信度；高传播低可信的 X 内容应谨慎归为观察或传闻风险。',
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
        response_format: responseFormat,
      },
      { timeout: analysisRequestTimeoutMs, maxRetries: 0 },
    ),
    provider.label,
  ).catch((error: unknown) => {
    throw toStableProviderError(error, provider.label);
  });

  const errorMessage = getOpenRouterErrorMessage(completion);
  if (errorMessage) {
    if (isOpenRouterTimeoutMessage(errorMessage)) {
      throw new Error(`${provider.label} 请求超时`);
    }

    throw new Error(`${provider.label} 返回错误：${errorMessage}`);
  }

  const content = completion.choices?.[0]?.message.content;

  if (!content) {
    throw new Error(`${provider.label} 返回空内容`);
  }

  return parseStructuredAnalysis(content, provider.label);
}

async function requestAnalysisWithModel(
  input: AnalysisInput,
  provider: AnalysisProvider,
  model: string,
): Promise<StructuredAnalysis> {
  try {
    return await requestAnalysis(input, provider, model, strictAnalysisResponseFormat);
  } catch (error) {
    if (!isJsonSchemaUnsupportedError(error)) {
      throw error;
    }

    return requestAnalysis(input, provider, model, jsonObjectResponseFormat);
  }
}

export function createProviderChainAnalyzer(
  providers: AnalysisProvider[],
): {
  analyze(input: AnalysisInput): Promise<AnalysisResult>;
} {
  const normalizedProviders = providers
    .map(normalizedProvider)
    .filter((provider) => provider.models.length > 0);

  return {
    async analyze(input) {
      let lastError: unknown;
      let parsed: StructuredAnalysis | undefined;
      let usedProvider: AnalysisProvider | undefined;
      let usedModel = '';

      for (const provider of normalizedProviders) {
        for (const model of provider.models) {
          try {
            parsed = await requestAnalysisWithModel(input, provider, model);
            usedProvider = provider;
            usedModel = model;
            break;
          } catch (error) {
            lastError = error;
          }
        }

        if (parsed) {
          break;
        }
      }

      if (!parsed) {
        if (lastError) {
          throw lastError instanceof Error ? lastError : new Error(String(lastError));
        }

        throw new Error('模型分析供应商未配置');
      }

      const heatScore = normalizeHeatScore(parsed.heatScore);

      return {
        ...parsed,
        heatScore,
        analysisProvider: usedProvider?.id,
        analysisModel: usedModel || undefined,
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

export function createOpenRouterAnalyzer(
  client: OpenRouterChatClient,
  options: OpenRouterAnalyzerOptions = {},
): {
  analyze(input: AnalysisInput): Promise<AnalysisResult>;
} {
  const models = options.models && options.models.length > 0
    ? options.models
    : ['openai/gpt-5-mini'];

  return createProviderChainAnalyzer([
    {
      id: 'openrouter',
      label: 'OpenRouter',
      client,
      models,
    },
  ]);
}
