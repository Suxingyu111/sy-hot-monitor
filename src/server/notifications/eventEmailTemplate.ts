import type { HotEvent } from '../../shared/types.js';

export interface EmailAttachment {
  filename: string;
  content: string;
  contentType: string;
}

export interface RenderedEventEmail {
  subject: string;
  text: string;
  html: string;
  attachments?: EmailAttachment[];
}

export interface EmailSourceArticle {
  rawItemId: string;
  url: string;
  originalTitle: string;
  title: string;
  originalContent: string;
  content: string;
  platform: string;
  sourceType: string;
  authorityLevel: string;
  publishedAt?: string;
  collectedAt: string;
  translationStatus: 'translated' | 'failed' | 'original';
  translationErrorMessage?: string;
}

export interface EmailEventBrief {
  title: string;
  summary: string;
}

export interface RenderEventEmailOptions {
  articles?: EmailSourceArticle[];
  brief?: EmailEventBrief;
  maxInlineContentCharacters?: number;
}

export const defaultMaxInlineContentCharacters = Number.MAX_SAFE_INTEGER;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toDisplayDate(value: string | undefined): string {
  if (!value) {
    return '未知';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
    timeZone: 'Asia/Shanghai',
  }).format(parsed);
}

function confidenceLabel(value: string): string {
  if (value === 'high') return '高';
  if (value === 'medium') return '中';
  return '低';
}

function riskLabel(value: string): string {
  if (value === 'low') return '低';
  if (value === 'medium') return '中';
  return '高';
}

function authorityLabel(value: string): string {
  if (value === 'official') return '官方';
  if (value === 'trusted') return '可信';
  return '社区';
}

function platformLabel(value: string): string {
  const labels: Record<string, string> = {
    rss: 'RSS',
    github: 'GitHub',
    hacker_news: 'Hacker News',
    tavily: 'Tavily',
    x: 'X',
    search_rss: '搜索 RSS',
    searxng: 'SearXNG',
    duckduckgo_lite: 'DuckDuckGo Lite',
    sogou_weixin: '搜狗微信',
    bilibili: 'Bilibili',
    weibo_hot: '微博热搜',
  };

  return labels[value] ?? value;
}

function sourceTypeLabel(value: string): string {
  if (value === 'official') return '权威源';
  if (value === 'search') return '搜索源';
  return '社区源';
}

function normalizeContent(value: string): string {
  return value.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function htmlParagraphs(value: string, style: string): string {
  const normalized = normalizeContent(value);
  if (!normalized) {
    return `<p style="${style}">暂无正文内容</p>`;
  }

  return normalized
    .split(/\n{2,}/)
    .map(
      (paragraph) =>
        `<p style="${style}">${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`,
    )
    .join('');
}

function truncateForInline(value: string, maxCharacters: number): {
  content: string;
  truncated: boolean;
} {
  const normalized = normalizeContent(value);
  if (normalized.length <= maxCharacters) {
    return { content: normalized, truncated: false };
  }

  return {
    content: `${normalized.slice(0, maxCharacters).trim()}...`,
    truncated: true,
  };
}

function sanitizeAttachmentFilename(value: string): string {
  const filename = value
    .replace(/[\\/:*?"<>|\r\n]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

  return filename || 'source-content';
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
      const title = escapeHtml(evidence.title);

      return `<li style="margin:0 0 12px 0;padding:0;color:#243047;">
        <div style="font-weight:700;font-size:14px;line-height:1.5;color:#111827;">${title}</div>
        <p style="margin:4px 0 0 0;font-size:13px;line-height:1.6;color:#526070;">${escapeHtml(evidence.reason)}</p>
      </li>`;
    })
    .join('');
}

function attachmentForArticle(article: EmailSourceArticle): EmailAttachment {
  const filename = `${sanitizeAttachmentFilename(article.title)}.txt`;
  const content = [
    article.title,
    article.url,
    '',
    article.content,
    '',
    '--- 原始标题 ---',
    article.originalTitle,
    '',
    '--- 原始采集内容 ---',
    article.originalContent,
  ].join('\n');

  return {
    filename,
    content,
    contentType: 'text/plain; charset=utf-8',
  };
}

function renderArticleHtml(
  article: EmailSourceArticle,
  index: number,
  maxInlineContentCharacters: number,
): { html: string; text: string; attachment?: EmailAttachment } {
  const inline = truncateForInline(article.content, maxInlineContentCharacters);
  const attachment = inline.truncated ? attachmentForArticle(article) : undefined;
  const safeArticleHref = toSafeHttpHref(article.url);
  const contentLabel =
    article.translationStatus === 'failed'
      ? '翻译失败，以下展示原始采集内容'
      : article.translationStatus === 'original'
        ? '原始采集内容'
        : '中文译文';
  const bodyStyle =
    'margin:0 0 12px 0;font-size:15px;line-height:1.78;color:#253041;';
  const warningHtml =
    article.translationStatus === 'failed'
      ? `<div style="margin:14px 0;padding:10px 12px;border-radius:8px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:13px;line-height:1.5;">${escapeHtml(contentLabel)}：${escapeHtml(article.translationErrorMessage ?? '未知错误')}</div>`
      : '';
  const attachmentHtml = inline.truncated
    ? '<div style="margin:14px 0;padding:10px 12px;border-radius:8px;background:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:13px;line-height:1.5;">正文较长，完整中文译文已作为附件随邮件发送。</div>'
    : '';

  return {
    html: `<section style="margin:0 0 22px 0;padding:18px;border:1px solid #dfe6ee;border-radius:10px;background:#ffffff;">
      <div style="margin:0 0 10px 0;font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;">来源 ${index + 1}</div>
      <h3 style="margin:0 0 10px 0;font-size:20px;line-height:1.35;color:#111827;">${escapeHtml(article.title)}</h3>
      ${
        article.title !== article.originalTitle
          ? `<p style="margin:0 0 12px 0;font-size:13px;line-height:1.5;color:#64748b;">原文标题：${escapeHtml(article.originalTitle)}</p>`
          : ''
      }
      <div style="margin:0 0 14px 0;font-size:12px;line-height:1.7;color:#475569;">
        <span style="display:inline-block;margin:0 6px 6px 0;padding:3px 8px;border-radius:999px;background:#ecfdf5;color:#047857;font-weight:700;">${escapeHtml(authorityLabel(article.authorityLevel))}</span>
        <span style="display:inline-block;margin:0 6px 6px 0;padding:3px 8px;border-radius:999px;background:#eef2ff;color:#3730a3;font-weight:700;">${escapeHtml(platformLabel(article.platform))}</span>
        <span style="display:inline-block;margin:0 6px 6px 0;padding:3px 8px;border-radius:999px;background:#f1f5f9;color:#334155;font-weight:700;">${escapeHtml(sourceTypeLabel(article.sourceType))}</span>
        <span style="display:inline-block;margin:0 6px 6px 0;color:#64748b;">发布：${escapeHtml(toDisplayDate(article.publishedAt))}</span>
        <span style="display:inline-block;margin:0 6px 6px 0;color:#64748b;">采集：${escapeHtml(toDisplayDate(article.collectedAt))}</span>
      </div>
      <div style="margin:0 0 16px 0;">${
        safeArticleHref
          ? `<a href="${escapeHtml(safeArticleHref)}" style="display:inline-block;padding:9px 13px;border-radius:8px;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:800;font-size:13px;">打开原文</a>`
          : ''
      }</div>
      ${warningHtml}
      ${attachmentHtml}
      <div style="margin:0;padding:0;">${htmlParagraphs(inline.content, bodyStyle)}</div>
    </section>`,
    text: [
      `来源 ${index + 1}：${article.title}`,
      article.title !== article.originalTitle ? `原文标题：${article.originalTitle}` : '',
      `来源：${authorityLabel(article.authorityLevel)}｜${platformLabel(article.platform)}｜${sourceTypeLabel(article.sourceType)}`,
      `链接：${article.url}`,
      article.translationStatus === 'failed'
        ? `翻译失败，以下展示原始采集内容：${article.translationErrorMessage ?? '未知错误'}`
        : '',
      inline.truncated ? '正文较长，完整中文译文已作为附件随邮件发送。' : '',
      '',
      inline.content,
    ]
      .filter(Boolean)
      .join('\n'),
    attachment,
  };
}

function renderArticlesHtml(
  articles: EmailSourceArticle[],
  maxInlineContentCharacters: number,
): { html: string; text: string; attachments: EmailAttachment[] } {
  if (articles.length === 0) {
    return {
      html:
        '<p style="margin:0;font-size:14px;line-height:1.7;color:#526070;">暂无可嵌入的原始文章或帖子内容。</p>',
      text: '暂无可嵌入的原始文章或帖子内容。',
      attachments: [],
    };
  }

  const rendered = articles.map((article, index) =>
    renderArticleHtml(article, index, maxInlineContentCharacters),
  );

  return {
    html: rendered.map((item) => item.html).join(''),
    text: rendered.map((item) => item.text).join('\n\n'),
    attachments: rendered
      .map((item) => item.attachment)
      .filter((attachment): attachment is EmailAttachment => Boolean(attachment)),
  };
}

function renderQuickReadText(
  event: HotEvent,
  articles: EmailSourceArticle[],
  brief: EmailEventBrief,
): string[] {
  return [
    brief.summary,
    `热度 ${event.heatScore}/100，可信度${confidenceLabel(event.confidence)}，仿冒风险${riskLabel(event.spoofRisk)}。`,
    `已收录 ${articles.length} 篇文章或帖子，证据 ${event.evidence.length} 条。`,
  ];
}

function renderQuickReadHtml(
  event: HotEvent,
  articles: EmailSourceArticle[],
  brief: EmailEventBrief,
): string {
  return renderQuickReadText(event, articles, brief)
    .map(
      (item) =>
        `<li style="margin:0 0 8px 0;font-size:14px;line-height:1.65;color:#334155;">${escapeHtml(item)}</li>`,
    )
    .join('');
}

export function renderEventEmail(
  event: HotEvent,
  _appBaseUrl: string,
  options: RenderEventEmailOptions = {},
): RenderedEventEmail {
  const articles = options.articles ?? [];
  const brief = options.brief ?? {
    title: event.title,
    summary: event.summary,
  };
  const maxInlineContentCharacters =
    options.maxInlineContentCharacters ?? defaultMaxInlineContentCharacters;
  const displayTitle = articles[0]?.title ?? brief.title;
  const subject = `AI Hot Monitor：${displayTitle}`;
  const evidenceText = event.evidence
    .map(
      (evidence, index) =>
        `${index + 1}. ${evidence.title}\n   ${evidence.url}\n   ${evidence.reason}`,
    )
    .join('\n');
  const evidenceHtml = renderEvidenceHtml(event);
  const articleContent = renderArticlesHtml(articles, maxInlineContentCharacters);
  const quickRead = renderQuickReadText(event, articles, brief);

  return {
    subject,
    text: [
      'AI 情报简报',
      displayTitle,
      '',
      '30 秒速读',
      ...quickRead.map((item) => `- ${item}`),
      '',
      '事件概览',
      brief.summary,
      '',
      `热度：${event.heatScore}`,
      `可信度：${confidenceLabel(event.confidence)}`,
      `仿冒风险：${riskLabel(event.spoofRisk)}`,
      '',
      '中文全文：',
      articleContent.text,
      '',
      '证据：',
      evidenceText || '暂无证据',
    ].join('\n'),
    html: `<!doctype html>
<html lang="zh-CN">
  <body style="margin:0;padding:0;background:#f5f7fb;color:#1f2937;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,'Noto Sans SC','Microsoft YaHei',sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;color:#f5f7fb;">${escapeHtml(brief.summary)}</div>
    <main style="max-width:720px;margin:0 auto;padding:28px 14px;">
      <section style="border:1px solid #dfe6ee;border-radius:12px;background:#ffffff;overflow:hidden;">
        <div style="padding:22px 24px;background:#111827;color:#ffffff;">
          <div style="margin:0 0 10px 0;font-size:13px;font-weight:700;color:#93c5fd;">AI 情报简报</div>
          <h1 style="margin:0;font-size:26px;line-height:1.35;font-weight:800;color:#ffffff;">${escapeHtml(displayTitle)}</h1>
          ${
            displayTitle !== event.title
              ? `<p style="margin:10px 0 0 0;font-size:13px;line-height:1.5;color:#cbd5e1;">原始事件标题：${escapeHtml(event.title)}</p>`
              : ''
          }
        </div>
        <div style="padding:22px 24px;">
          <div style="margin:0 0 18px 0;">
            <span style="display:inline-block;margin:0 8px 8px 0;padding:7px 10px;border-radius:999px;background:#eff6ff;color:#1d4ed8;font-size:13px;font-weight:800;">热度 ${event.heatScore}/100</span>
            <span style="display:inline-block;margin:0 8px 8px 0;padding:7px 10px;border-radius:999px;background:#ecfdf5;color:#047857;font-size:13px;font-weight:800;">可信度 ${escapeHtml(confidenceLabel(event.confidence))}</span>
            <span style="display:inline-block;margin:0 8px 8px 0;padding:7px 10px;border-radius:999px;background:#fff7ed;color:#c2410c;font-size:13px;font-weight:800;">仿冒风险 ${escapeHtml(riskLabel(event.spoofRisk))}</span>
          </div>
          <section style="margin:0 0 22px 0;padding:16px 18px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;">
            <h2 style="margin:0 0 10px 0;font-size:17px;line-height:1.4;color:#111827;">30 秒速读</h2>
            <ul style="margin:0;padding:0 0 0 18px;">${renderQuickReadHtml(event, articles, brief)}</ul>
          </section>
          <section style="margin:0 0 22px 0;">
            <h2 style="margin:0 0 10px 0;font-size:18px;line-height:1.4;color:#111827;">事件概览</h2>
            <p style="margin:0;font-size:15px;line-height:1.75;color:#334155;">${escapeHtml(brief.summary)}</p>
          </section>
          <section style="margin:0 0 22px 0;">
            <h2 style="margin:0 0 14px 0;font-size:18px;line-height:1.4;color:#111827;">中文全文</h2>
            ${articleContent.html}
          </section>
          <section style="margin:0 0 22px 0;padding:16px 18px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;">
            <h2 style="margin:0 0 12px 0;font-size:18px;line-height:1.4;color:#111827;">证据链</h2>
            <ul style="margin:0;padding:0 0 0 18px;">${evidenceHtml || '<li style="font-size:14px;color:#526070;">暂无证据</li>'}</ul>
          </section>
        </div>
      </section>
    </main>
  </body>
</html>`,
    attachments: articleContent.attachments.length > 0
      ? articleContent.attachments
      : undefined,
  };
}
