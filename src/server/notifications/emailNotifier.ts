import nodemailer from 'nodemailer';
import { createHash } from 'node:crypto';
import type { HotEvent, RawCandidate } from '../../shared/types.js';
import {
  cleanReadableText,
  type ArticleContentFetcher,
} from './articleContentFetcher.js';
import {
  createPassthroughEmailTranslator,
  type EmailTranslationInput,
  type EmailTranslator,
} from './emailTranslation.js';
import {
  defaultMaxInlineContentCharacters,
  renderEventEmail,
  type EmailEventBrief,
  type EmailSourceArticle,
} from './eventEmailTemplate.js';
import type { AppDatabase } from '../storage/database.js';
import { createEventsRepository } from '../storage/eventsRepository.js';
import { createNotificationsRepository } from '../storage/notificationsRepository.js';
import { createRawItemsRepository } from '../storage/rawItemsRepository.js';

export { renderEventEmail } from './eventEmailTemplate.js';
export type { EmailAttachment, RenderedEventEmail } from './eventEmailTemplate.js';

export interface TransporterLike {
  sendMail(input: Record<string, unknown>): Promise<unknown>;
  verify?: () => Promise<unknown>;
}

export interface SmtpTransporterConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export interface EmailNotifierDependencies {
  db: AppDatabase;
  transporter: TransporterLike;
  mailFrom: string;
  mailTo: string;
  appBaseUrl: string;
  translator?: EmailTranslator;
  contentFetcher?: ArticleContentFetcher;
  maxInlineContentCharacters?: number;
  sendMailTimeoutMs?: number;
}

const defaultSendMailTimeoutMs = 30_000;

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function normalizeContent(value: string): string {
  return value.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function textLikelyNeedsTranslation(value: string): boolean {
  return /[A-Za-z]{3,}/.test(value) && !/[\u4e00-\u9fff]/.test(value);
}

function contentFingerprint(title: string, content: string): string {
  return createHash('sha256')
    .update(`${title.trim().toLowerCase()}\n${content.trim().toLowerCase()}`)
    .digest('hex');
}

export function createSmtpTransporter(
  config: SmtpTransporterConfig,
): TransporterLike {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
  });
}

function uniqueRawItemIds(event: HotEvent): string[] {
  return Array.from(
    new Set(
      event.evidence
        .map((evidence) => evidence.rawItemId)
        .filter((id): id is string => Boolean(id)),
    ),
  );
}

function addCandidateUrl(
  urls: string[],
  seen: Set<string>,
  value: string,
  baseUrl: string,
): void {
  try {
    const url = new URL(value, baseUrl).toString();
    if (isSafeHttpUrl(url) && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  } catch {
    // Ignore malformed URLs found inside third-party snippets.
  }
}

function sourceContentUrls(candidate: RawCandidate): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  addCandidateUrl(urls, seen, candidate.url, candidate.url);

  for (const match of candidate.content.matchAll(/\bhref=["']([^"']+)["']/gi)) {
    addCandidateUrl(urls, seen, match[1] ?? '', candidate.url);
  }

  for (const match of candidate.content.matchAll(/\[[^\]]+\]\((https?:\/\/[^)]+)\)/gi)) {
    addCandidateUrl(urls, seen, match[1] ?? '', candidate.url);
  }

  for (const match of candidate.content.matchAll(/https?:\/\/[^\s<>"')]+/gi)) {
    addCandidateUrl(urls, seen, match[0], candidate.url);
  }

  return urls;
}

async function resolveSourceContent(
  candidate: RawCandidate,
  contentFetcher: ArticleContentFetcher | undefined,
): Promise<string> {
  let bestContent = normalizeContent(cleanReadableText(candidate.content));
  if (!contentFetcher) {
    return bestContent;
  }

  for (const url of sourceContentUrls(candidate)) {
    try {
      const fetchedContent = normalizeContent(
        cleanReadableText((await contentFetcher.fetch(url)) ?? ''),
      );
      if (fetchedContent.length > bestContent.length) {
        bestContent = fetchedContent;
      }
    } catch {
      // Keep the best content collected so far.
    }
  }

  return bestContent;
}

function translationInputForCandidate(
  candidate: RawCandidate,
  content: string,
): EmailTranslationInput | undefined {
  if (!candidate.id || !candidate.contentFingerprint) {
    return undefined;
  }

  return {
    rawItemId: candidate.id,
    contentFingerprint: contentFingerprint(candidate.title, content),
    title: candidate.title,
    content,
    url: candidate.url,
    platform: candidate.platform,
    authorityLevel: candidate.authorityLevel,
  };
}

async function articleForCandidate(
  candidate: RawCandidate,
  translator: EmailTranslator,
  contentFetcher: ArticleContentFetcher | undefined,
): Promise<EmailSourceArticle | undefined> {
  if (!candidate.id) {
    return undefined;
  }

  const originalContent = await resolveSourceContent(candidate, contentFetcher);
  const input = translationInputForCandidate(candidate, originalContent);

  if (!input) {
    return {
      rawItemId: candidate.id,
      url: candidate.url,
      originalTitle: candidate.title,
      title: candidate.title,
      originalContent,
      content: originalContent,
      platform: candidate.platform ?? 'unknown',
      sourceType: candidate.sourceType,
      authorityLevel: candidate.authorityLevel ?? 'community',
      publishedAt: candidate.publishedAt,
      collectedAt: candidate.collectedAt,
      translationStatus: 'original',
    };
  }

  try {
    const translated = await translator.translate(input);
    const translatedContent = normalizeContent(cleanReadableText(translated.content));

    return {
      rawItemId: candidate.id,
      url: candidate.url,
      originalTitle: candidate.title,
      title: cleanReadableText(translated.title) || candidate.title,
      originalContent,
      content: translatedContent || originalContent,
      platform: candidate.platform ?? 'unknown',
      sourceType: candidate.sourceType,
      authorityLevel: candidate.authorityLevel ?? 'community',
      publishedAt: candidate.publishedAt,
      collectedAt: candidate.collectedAt,
      translationStatus: translated.model === 'passthrough' ? 'original' : 'translated',
    };
  } catch (error) {
    return {
      rawItemId: candidate.id,
      url: candidate.url,
      originalTitle: candidate.title,
      title: candidate.title,
      originalContent,
      content: originalContent,
      platform: candidate.platform ?? 'unknown',
      sourceType: candidate.sourceType,
      authorityLevel: candidate.authorityLevel ?? 'community',
      publishedAt: candidate.publishedAt,
      collectedAt: candidate.collectedAt,
      translationStatus: 'failed',
      translationErrorMessage: toErrorMessage(error),
    };
  }
}

async function buildEmailArticles(
  event: HotEvent,
  rawItems: ReturnType<typeof createRawItemsRepository>,
  translator: EmailTranslator,
  contentFetcher: ArticleContentFetcher | undefined,
): Promise<EmailSourceArticle[]> {
  const rawItemIds = uniqueRawItemIds(event);
  if (rawItemIds.length === 0) {
    return [];
  }

  const candidatesById = new Map(
    rawItems.findCandidatesByIds(rawItemIds).map((candidate) => [candidate.id, candidate]),
  );
  const articles: EmailSourceArticle[] = [];

  for (const rawItemId of rawItemIds) {
    const candidate = candidatesById.get(rawItemId);
    if (!candidate) {
      continue;
    }

    const article = await articleForCandidate(candidate, translator, contentFetcher);
    if (article) {
      articles.push(article);
    }
  }

  return articles;
}

async function buildEventBrief(
  event: HotEvent,
  articles: EmailSourceArticle[],
  translator: EmailTranslator,
): Promise<EmailEventBrief> {
  const fallback = {
    title: event.title,
    summary: event.summary,
  };
  const anchorArticle = articles[0];

  if (
    !anchorArticle ||
    (!textLikelyNeedsTranslation(event.title) &&
      !textLikelyNeedsTranslation(event.summary))
  ) {
    return fallback;
  }

  try {
    const translated = await translator.translate({
      rawItemId: anchorArticle.rawItemId,
      contentFingerprint: contentFingerprint(event.title, event.summary),
      title: event.title,
      content: event.summary,
      url: anchorArticle.url,
    });

    return {
      title: cleanReadableText(translated.title) || event.title,
      summary: normalizeContent(cleanReadableText(translated.content)) || event.summary,
    };
  } catch {
    return fallback;
  }
}

async function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
  });

  try {
    return await Promise.race([operation, timeoutPromise]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

export function createEmailNotifier({
  db,
  transporter,
  mailFrom,
  mailTo,
  appBaseUrl,
  translator = createPassthroughEmailTranslator(),
  contentFetcher,
  maxInlineContentCharacters = defaultMaxInlineContentCharacters,
  sendMailTimeoutMs = defaultSendMailTimeoutMs,
}: EmailNotifierDependencies) {
  const events = createEventsRepository(db);
  const notifications = createNotificationsRepository(db);
  const rawItems = createRawItemsRepository(db);

  return {
    async notifyImmediateEvents(): Promise<number> {
      let sent = 0;
      const immediateEvents = events
        .list({ limit: 100 })
        .filter((event) => event.notificationLevel === 'immediate');

      for (const event of immediateEvents) {
        if (notifications.hasSentForEvent(event.id)) {
          continue;
        }

        const articles = await buildEmailArticles(
          event,
          rawItems,
          translator,
          contentFetcher,
        );
        const brief = await buildEventBrief(event, articles, translator);
        const email = renderEventEmail(event, appBaseUrl, {
          articles,
          brief,
          maxInlineContentCharacters,
        });

        try {
          await withTimeout(
            transporter.sendMail({
              from: mailFrom,
              to: mailTo,
              subject: email.subject,
              text: email.text,
              html: email.html,
              ...(email.attachments?.length ? { attachments: email.attachments } : {}),
            }),
            sendMailTimeoutMs,
            '邮件发送超时',
          );
          notifications.createSent({
            eventId: event.id,
            channel: 'email',
            recipient: mailTo,
            subject: email.subject,
          });
          sent += 1;
        } catch (error) {
          notifications.createFailed({
            eventId: event.id,
            channel: 'email',
            recipient: mailTo,
            subject: email.subject,
            errorMessage: toErrorMessage(error),
          });
        }
      }

      return sent;
    },
  };
}
