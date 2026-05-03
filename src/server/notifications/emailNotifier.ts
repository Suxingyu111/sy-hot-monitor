import nodemailer from 'nodemailer';
import type { HotEvent } from '../../shared/types.js';
import type { AppDatabase } from '../storage/database.js';
import { createEventsRepository } from '../storage/eventsRepository.js';
import { createNotificationsRepository } from '../storage/notificationsRepository.js';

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

export interface RenderedEventEmail {
  subject: string;
  text: string;
  html: string;
}

export interface EmailNotifierDependencies {
  db: AppDatabase;
  transporter: TransporterLike;
  mailFrom: string;
  mailTo: string;
  appBaseUrl: string;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createDetailUrl(appBaseUrl: string, eventId: string): string {
  const baseUrl = appBaseUrl.replace(/\/+$/, '');
  return `${baseUrl}/events/${eventId}`;
}

function toSafeHttpHref(url: string): string | undefined {
  try {
    const parsedUrl = new URL(url);

    if (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') {
      return parsedUrl.toString();
    }
  } catch {
    return undefined;
  }

  return undefined;
}

function renderEvidenceHtml(event: HotEvent): string {
  return event.evidence
    .map((evidence) => {
      const safeHref = toSafeHttpHref(evidence.url);
      const title = escapeHtml(evidence.title);
      const url = escapeHtml(evidence.url);
      const titleHtml = safeHref
        ? `<a href="${escapeHtml(safeHref)}">${title}</a>`
        : `<span>${title}</span>`;

      return `<li>
        ${titleHtml}
        <p>${escapeHtml(evidence.reason)}</p>
        ${safeHref ? '' : `<p>${url}</p>`}
      </li>`;
    })
    .join('');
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

export function renderEventEmail(
  event: HotEvent,
  appBaseUrl: string,
): RenderedEventEmail {
  const detailUrl = createDetailUrl(appBaseUrl, event.id);
  const subject = `AI Hot Monitor：${event.title}`;
  const evidenceText = event.evidence
    .map(
      (evidence, index) =>
        `${index + 1}. ${evidence.title}\n   ${evidence.url}\n   ${evidence.reason}`,
    )
    .join('\n');
  const evidenceHtml = renderEvidenceHtml(event);

  return {
    subject,
    text: [
      event.title,
      '',
      event.summary,
      '',
      `热度：${event.heatScore}`,
      `可信度：${event.confidence}`,
      `仿冒风险：${event.spoofRisk}`,
      '',
      `详情：${detailUrl}`,
      '',
      '证据：',
      evidenceText || '暂无证据',
    ].join('\n'),
    html: `<!doctype html>
<html lang="zh-CN">
  <body>
    <h1>${escapeHtml(event.title)}</h1>
    <p>${escapeHtml(event.summary)}</p>
    <ul>
      <li>热度：${event.heatScore}</li>
      <li>可信度：${escapeHtml(event.confidence)}</li>
      <li>仿冒风险：${escapeHtml(event.spoofRisk)}</li>
    </ul>
    <p><a href="${escapeHtml(detailUrl)}">查看事件详情</a></p>
    <h2>证据</h2>
    <ul>${evidenceHtml || '<li>暂无证据</li>'}</ul>
  </body>
</html>`,
  };
}

export function createEmailNotifier({
  db,
  transporter,
  mailFrom,
  mailTo,
  appBaseUrl,
}: EmailNotifierDependencies) {
  const events = createEventsRepository(db);
  const notifications = createNotificationsRepository(db);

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

        const email = renderEventEmail(event, appBaseUrl);

        try {
          await transporter.sendMail({
            from: mailFrom,
            to: mailTo,
            subject: email.subject,
            text: email.text,
            html: email.html,
          });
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
