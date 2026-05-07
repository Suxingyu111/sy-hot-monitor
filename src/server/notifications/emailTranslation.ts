import type {
  SourceAuthorityLevel,
  SourcePlatform,
} from '../../shared/types.js';
import type { OpenRouterChatClient } from '../analysis/openRouterAnalyzer.js';
import { createContentTranslationsRepository } from '../storage/contentTranslationsRepository.js';
import type { AppDatabase } from '../storage/database.js';

export interface EmailTranslationInput {
  rawItemId: string;
  contentFingerprint: string;
  title: string;
  content: string;
  url: string;
  platform?: SourcePlatform;
  authorityLevel?: SourceAuthorityLevel;
}

export interface EmailTranslationResult {
  title: string;
  content: string;
  model: string;
}

export interface EmailTranslator {
  translate(input: EmailTranslationInput): Promise<EmailTranslationResult>;
}

export interface OpenRouterEmailTranslatorOptions {
  models?: string[];
  fallbackModels?: string[];
  providerLabel?: string;
  maxTokensParam?: 'max_completion_tokens' | 'max_tokens';
  useResponseHealing?: boolean;
}

const targetLanguage = 'zh-CN';
const maxRoutingModels = 5;
const maxTranslationChunkCharacters = 1200;
const maxTranslationOutputTokens = 600;
const minTranslationOutputTokens = 128;
const translationTimeoutMs = 45_000;
const responseHealingPlugin = [{ id: 'response-healing' }] as const;
const fallbackEmailTranslationModels = [
  'minimax/minimax-m2.5:free',
  'inclusionai/ling-2.6-1t:free',
  'nvidia/nemotron-3-super-120b-a12b:free',
  'nvidia/nemotron-3-nano-30b-a3b:free',
  'openrouter/free',
];

type TranslationRequestMode = 'structured' | 'plain';

const translationTitleKeys = [
  'title',
  'translatedTitle',
  'translated_title',
  'title_zh',
  'zhTitle',
  'headline',
  'translatedHeadline',
  '标题',
];
const translationContentKeys = [
  'content',
  'translatedContent',
  'translated_content',
  'translatedText',
  'translated_text',
  'content_zh',
  'zhContent',
  'body',
  'text',
  'translation',
  'translated',
  '正文',
  '内容',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractJsonContent(content: string): string {
  const trimmed = content.trim();
  const fencedJson = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fencedJson?.[1]) {
    return fencedJson[1];
  }

  const firstObjectStart = trimmed.indexOf('{');
  const lastObjectEnd = trimmed.lastIndexOf('}');
  if (firstObjectStart >= 0 && lastObjectEnd > firstObjectStart) {
    return trimmed.slice(firstObjectStart, lastObjectEnd + 1);
  }

  return trimmed;
}

function translationResponseFormat(includeTitle: boolean) {
  const properties = includeTitle
    ? {
        title: { type: 'string' },
        content: { type: 'string' },
      }
    : {
        content: { type: 'string' },
      };
  const required = includeTitle ? ['title', 'content'] : ['content'];

  return {
    type: 'json_schema',
    json_schema: {
      name: 'email_translation',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        properties,
        required,
      },
    },
  } as const;
}

function stringValueByKeys(
  value: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const item = value[key];
    if (typeof item === 'string' && item.trim()) {
      return item.trim();
    }
  }

  return undefined;
}

function normalizeParsedTranslation(
  parsed: unknown,
): { title?: string; content?: string } | undefined {
  if (typeof parsed === 'string') {
    return { content: parsed.trim() };
  }

  if (Array.isArray(parsed)) {
    const normalizedItems = parsed
      .map((item) => normalizeParsedTranslation(item))
      .filter((item): item is { title?: string; content?: string } => Boolean(item));
    const content = normalizedItems
      .map((item) => item.content)
      .filter((item): item is string => Boolean(item))
      .join('\n\n')
      .trim();
    const title = normalizedItems.find((item) => item.title)?.title;

    return content ? { title, content } : undefined;
  }

  if (!isRecord(parsed)) {
    return undefined;
  }

  const title = stringValueByKeys(parsed, translationTitleKeys);
  const content = stringValueByKeys(parsed, translationContentKeys);

  return content ? { title, content } : undefined;
}

function parsePlainTranslatedText(content: string): { title?: string; content?: string } {
  const cleaned = content
    .trim()
    .replace(/^```(?:text|markdown)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/^\s*(?:以下是(?:翻译|中文翻译)|翻译结果)\s*[:：]\s*/i, '')
    .trim();
  if (!cleaned) {
    return {};
  }

  const lines = cleaned.split(/\n+/);
  const titleParts: string[] = [];
  const contentParts: string[] = [];
  let current: 'title' | 'content' | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    const titleMatch = line.match(/^(?:标题|title)\s*[:：]\s*(.*)$/i);
    if (titleMatch) {
      current = 'title';
      if (titleMatch[1]?.trim()) {
        titleParts.push(titleMatch[1].trim());
      }
      continue;
    }

    const contentMatch = line.match(/^(?:正文|内容|content|body|translation|翻译)\s*[:：]\s*(.*)$/i);
    if (contentMatch) {
      current = 'content';
      if (contentMatch[1]?.trim()) {
        contentParts.push(contentMatch[1].trim());
      }
      continue;
    }

    if (current === 'title' && contentParts.length === 0) {
      titleParts.push(line);
      continue;
    }

    current = 'content';
    contentParts.push(line);
  }

  const title = titleParts.join(' ').trim() || undefined;
  const body = contentParts.join('\n').trim();
  const fallbackBody = body || (containsChineseText(cleaned) ? cleaned : undefined);

  return { title, content: fallbackBody };
}

function parseTranslatedJson(
  content: string,
  options: { requireTitle: boolean; providerLabel: string },
): { title?: string; content: string } {
  let parsed: unknown;

  try {
    parsed = JSON.parse(extractJsonContent(content));
  } catch {
    const plain = parsePlainTranslatedText(content);
    if (plain.content) {
      return plain as { title?: string; content: string };
    }

    throw new Error(`${options.providerLabel} 翻译返回结构不合法`);
  }

  const normalized = normalizeParsedTranslation(parsed);
  if (!normalized?.content) {
    const plain = parsePlainTranslatedText(content);
    if (plain.content) {
      return plain as { title?: string; content: string };
    }

    throw new Error(`${options.providerLabel} 翻译返回结构不合法`);
  }

  return {
    title: normalized.title,
    content: normalized.content,
  };
}

function chunkTextByParagraph(value: string, maxCharacters: number): string[] {
  const normalized = value.trim();
  if (!normalized) {
    return [''];
  }

  const chunks: string[] = [];
  let current = '';

  for (const paragraph of normalized.split(/\n{2,}/)) {
    const candidate = current ? `${current}\n\n${paragraph}` : paragraph;
    if (candidate.length <= maxCharacters) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = '';
    }

    if (paragraph.length <= maxCharacters) {
      current = paragraph;
      continue;
    }

    for (let index = 0; index < paragraph.length; index += maxCharacters) {
      chunks.push(paragraph.slice(index, index + maxCharacters));
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

async function withTranslationTimeout<T>(
  operation: Promise<T>,
  providerLabel: string,
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(
      () => reject(new Error(`${providerLabel} 翻译请求超时`)),
      translationTimeoutMs,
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

function stableTranslationError(error: unknown, providerLabel: string): Error {
  if (error instanceof Error && error.message.trim()) {
    if (error.message.includes('超时')) {
      return new Error(`${providerLabel} 翻译请求超时`);
    }

    if (error.message.startsWith(`${providerLabel} 翻译`)) {
      return new Error(error.message);
    }

    return new Error(`${providerLabel} 翻译失败：${error.message}`);
  }

  return new Error(`${providerLabel} 翻译失败：${String(error)}`);
}

function textLikelyNeedsTranslation(value: string): boolean {
  return /[A-Za-z]{3,}/.test(value) && !/[\u4e00-\u9fff]/.test(value);
}

function containsChineseText(value: string | undefined): boolean {
  return Boolean(value && /[\u4e00-\u9fff]/.test(value));
}

function assertTranslatedText(
  original: string,
  translated: string | undefined,
  label: string,
  providerLabel: string,
): void {
  if (textLikelyNeedsTranslation(original) && !containsChineseText(translated)) {
    throw new Error(`${providerLabel} 翻译返回未翻译${label}`);
  }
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

function isStructuredModeRetryableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const normalizedMessage = message.toLowerCase();

  return (
    message.includes('翻译返回空内容') ||
    message.includes('翻译返回结构不合法') ||
    normalizedMessage.includes('response_format') ||
    normalizedMessage.includes('json_object') ||
    normalizedMessage.includes('structured output')
  );
}

function outputTokensForChunk(chunk: string, includeTitle: boolean): number {
  const estimatedContentTokens = Math.ceil(chunk.length / 3);
  const titleAllowance = includeTitle ? 40 : 0;
  const requestedTokens = estimatedContentTokens + titleAllowance + 24;

  return Math.min(
    maxTranslationOutputTokens,
    Math.max(minTranslationOutputTokens, requestedTokens),
  );
}

function uniqueModels(models: string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();

  for (const model of models) {
    const normalizedModel = model.trim();
    if (!normalizedModel || seen.has(normalizedModel)) {
      continue;
    }

    seen.add(normalizedModel);
    unique.push(normalizedModel);
  }

  return unique;
}

function translationModels(options: OpenRouterEmailTranslatorOptions): string[] {
  const configuredModels =
    options.models && options.models.length > 0
      ? options.models
      : ['openai/gpt-5-mini'];
  const fallbackModels = options.fallbackModels ?? fallbackEmailTranslationModels;

  return uniqueModels([
    ...configuredModels,
    ...fallbackModels,
  ]).slice(0, maxRoutingModels);
}

function tokenLimitPayload(
  maxTokensParam: NonNullable<OpenRouterEmailTranslatorOptions['maxTokensParam']>,
  tokens: number,
): Record<string, number> {
  return maxTokensParam === 'max_tokens'
    ? { max_tokens: tokens }
    : { max_completion_tokens: tokens };
}

async function requestTranslationChunk(
  client: OpenRouterChatClient,
  model: string,
  options: Required<Pick<OpenRouterEmailTranslatorOptions, 'providerLabel' | 'maxTokensParam' | 'useResponseHealing'>>,
  input: EmailTranslationInput,
  chunk: string,
  includeTitle: boolean,
  mode: TranslationRequestMode,
): Promise<{ title?: string; content: string }> {
  const completion = await withTranslationTimeout(
    client.chat.completions.create(
      {
        model,
        ...tokenLimitPayload(
          options.maxTokensParam,
          outputTokensForChunk(chunk, includeTitle),
        ),
        temperature: 0,
        ...(mode === 'structured'
          ? {
              response_format: translationResponseFormat(includeTitle),
              ...(options.useResponseHealing ? { plugins: responseHealingPlugin } : {}),
            }
          : {}),
        messages: [
          {
            role: 'system',
            content:
              '你是 AI 热点监控邮件的翻译器。把输入翻译成简体中文，只返回符合 schema 的 JSON 对象。保留代码、命令、API 名称、模型名、版本号、URL、用户名和专有名词；不要扩写，不要加入原文没有的信息，尽量保留段落结构。',
          },
          {
            role: 'user',
            content: JSON.stringify({
              outputSchema: includeTitle
                ? { title: '简体中文标题', content: '简体中文正文' }
                : { content: '简体中文正文' },
              title: includeTitle ? input.title : undefined,
              content: chunk,
              url: input.url,
              platform: input.platform,
              authorityLevel: input.authorityLevel,
            }),
          },
        ],
      },
      { timeout: translationTimeoutMs, maxRetries: 0 },
    ),
    options.providerLabel,
  ).catch((error: unknown) => {
    throw stableTranslationError(error, options.providerLabel);
  });

  const errorMessage = getOpenRouterErrorMessage(completion);
  if (errorMessage) {
    throw new Error(`${options.providerLabel} 翻译失败：${errorMessage}`);
  }

  const translated = completion.choices?.[0]?.message.content;
  if (!translated) {
    throw new Error(`${options.providerLabel} 翻译返回空内容`);
  }

  const parsed = parseTranslatedJson(translated, {
    requireTitle: includeTitle,
    providerLabel: options.providerLabel,
  });
  if (includeTitle) {
    if (parsed.title) {
      assertTranslatedText(input.title, parsed.title, '标题', options.providerLabel);
    }
  }
  assertTranslatedText(chunk, parsed.content, '正文', options.providerLabel);

  return parsed;
}

async function requestTranslationChunkWithModeFallback(
  client: OpenRouterChatClient,
  model: string,
  options: Required<Pick<OpenRouterEmailTranslatorOptions, 'providerLabel' | 'maxTokensParam' | 'useResponseHealing'>>,
  input: EmailTranslationInput,
  chunk: string,
  includeTitle: boolean,
  preferredMode: TranslationRequestMode,
): Promise<{
  translated: { title?: string; content: string };
  mode: TranslationRequestMode;
}> {
  if (preferredMode === 'plain') {
    return {
      translated: await requestTranslationChunk(
        client,
        model,
        options,
        input,
        chunk,
        includeTitle,
        'plain',
      ),
      mode: 'plain',
    };
  }

  try {
    return {
      translated: await requestTranslationChunk(
        client,
        model,
        options,
        input,
        chunk,
        includeTitle,
        'structured',
      ),
      mode: 'structured',
    };
  } catch (error) {
    if (!isStructuredModeRetryableError(error)) {
      throw error;
    }

    return {
      translated: await requestTranslationChunk(
        client,
        model,
        options,
        input,
        chunk,
        includeTitle,
        'plain',
      ),
      mode: 'plain',
    };
  }
}

export function createPassthroughEmailTranslator(): EmailTranslator {
  return {
    async translate(input: EmailTranslationInput): Promise<EmailTranslationResult> {
      return {
        title: input.title,
        content: input.content,
        model: 'passthrough',
      };
    },
  };
}

export function createCachedEmailTranslator(
  db: AppDatabase,
  translator: EmailTranslator,
): EmailTranslator {
  const translations = createContentTranslationsRepository(db);

  return {
    async translate(input: EmailTranslationInput): Promise<EmailTranslationResult> {
      const cached = translations.get({
        rawItemId: input.rawItemId,
        contentFingerprint: input.contentFingerprint,
        targetLanguage,
      });

      if (cached) {
        return {
          title: cached.translatedTitle,
          content: cached.translatedContent,
          model: cached.model,
        };
      }

      const translated = await translator.translate(input);
      translations.save({
        rawItemId: input.rawItemId,
        contentFingerprint: input.contentFingerprint,
        targetLanguage,
        translatedTitle: translated.title,
        translatedContent: translated.content,
        model: translated.model,
      });

      return translated;
    },
  };
}

export function createOpenRouterEmailTranslator(
  client: OpenRouterChatClient,
  options: OpenRouterEmailTranslatorOptions = {},
): EmailTranslator {
  const models = translationModels(options);
  const requestOptions = {
    providerLabel: options.providerLabel ?? 'OpenRouter',
    maxTokensParam: options.maxTokensParam ?? 'max_completion_tokens',
    useResponseHealing:
      options.useResponseHealing ?? (options.providerLabel ?? 'OpenRouter') === 'OpenRouter',
  } satisfies Required<Pick<OpenRouterEmailTranslatorOptions, 'providerLabel' | 'maxTokensParam' | 'useResponseHealing'>>;

  return {
    async translate(input: EmailTranslationInput): Promise<EmailTranslationResult> {
      let lastError: unknown;

      for (const model of models) {
        try {
          const chunks = chunkTextByParagraph(
            input.content,
            maxTranslationChunkCharacters,
          );
          const translatedChunks: string[] = [];
          let translatedTitle = input.title;
          let requestMode: TranslationRequestMode = 'structured';

          for (const [index, chunk] of chunks.entries()) {
            const result = await requestTranslationChunkWithModeFallback(
              client,
              model,
              requestOptions,
              input,
              chunk,
              index === 0,
              requestMode,
            );
            const translated = result.translated;
            requestMode = result.mode;

            if (translated.title) {
              translatedTitle = translated.title;
            }
            translatedChunks.push(translated.content);
          }

          return {
            title: translatedTitle,
            content: translatedChunks.join('\n\n').trim(),
            model,
          };
        } catch (error) {
          lastError = error;
        }
      }

      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    },
  };
}
