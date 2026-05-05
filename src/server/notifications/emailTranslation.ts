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
}

const targetLanguage = 'zh-CN';
const maxRoutingModels = 3;
const maxTranslationChunkCharacters = 3_500;
const maxTranslationOutputTokens = 5_000;
const translationTimeoutMs = 90_000;
const jsonObjectResponseFormat = { type: 'json_object' } as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractJsonContent(content: string): string {
  const trimmed = content.trim();
  const fencedJson = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fencedJson?.[1] ?? trimmed;
}

function parseTranslatedJson(
  content: string,
  options: { requireTitle: boolean },
): { title?: string; content: string } {
  let parsed: unknown;

  try {
    parsed = JSON.parse(extractJsonContent(content));
  } catch {
    throw new Error('OpenRouter 翻译返回结构不合法');
  }

  if (!isRecord(parsed) || typeof parsed.content !== 'string') {
    throw new Error('OpenRouter 翻译返回结构不合法');
  }

  if (options.requireTitle && typeof parsed.title !== 'string') {
    throw new Error('OpenRouter 翻译返回结构不合法');
  }

  return {
    title: typeof parsed.title === 'string' ? parsed.title : undefined,
    content: parsed.content,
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

async function withTranslationTimeout<T>(operation: Promise<T>): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(
      () => reject(new Error('OpenRouter 翻译请求超时')),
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

function stableTranslationError(error: unknown): Error {
  if (error instanceof Error && error.message.trim()) {
    if (error.message.includes('超时')) {
      return new Error('OpenRouter 翻译请求超时');
    }

    return new Error(`OpenRouter 翻译失败：${error.message}`);
  }

  return new Error(`OpenRouter 翻译失败：${String(error)}`);
}

async function requestTranslationChunk(
  client: OpenRouterChatClient,
  model: string,
  input: EmailTranslationInput,
  chunk: string,
  includeTitle: boolean,
): Promise<{ title?: string; content: string }> {
  const completion = await withTranslationTimeout(
    client.chat.completions.create(
      {
        model,
        max_tokens: maxTranslationOutputTokens,
        temperature: 0,
        response_format: jsonObjectResponseFormat,
        messages: [
          {
            role: 'system',
            content:
              '你是 AI 热点监控邮件的翻译器。把输入翻译成简体中文，只返回 JSON。保留代码、命令、API 名称、模型名、版本号、URL、用户名和专有名词；不要扩写，不要加入原文没有的信息，尽量保留段落结构。',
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
  ).catch((error: unknown) => {
    throw stableTranslationError(error);
  });

  const translated = completion.choices?.[0]?.message.content;
  if (!translated) {
    throw new Error('OpenRouter 翻译返回空内容');
  }

  return parseTranslatedJson(translated, { requireTitle: includeTitle });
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
  const models = (
    options.models && options.models.length > 0 ? options.models : ['openai/gpt-5-mini']
  ).slice(0, maxRoutingModels);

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

          for (const [index, chunk] of chunks.entries()) {
            const translated = await requestTranslationChunk(
              client,
              model,
              input,
              chunk,
              index === 0,
            );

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
