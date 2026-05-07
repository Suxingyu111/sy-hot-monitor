import type { EngagementSummary, HotEvent } from '../../shared/types.js';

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
  sourceName?: string;
  externalId?: string;
  evidenceReason?: string;
  score?: number;
  keywordValue?: string;
  engagementSummary?: EngagementSummary;
  engagementMetrics?: Record<string, number | string | boolean>;
  publishedAtPrecision?: string;
  freshnessStatus?: string;
  excerpt?: string;
  author?: string;
  siteName?: string;
  language?: string;
  canonicalUrl?: string;
  resolvedUrl?: string;
  enrichmentStatus?: string;
  enrichmentErrorMessage?: string;
  enrichmentMissingReasons?: string[];
  enrichmentFetchedAt?: string;
  contentSource?: 'enrichment_full_text' | 'fetched_page' | 'collected_content';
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

function platformLabel(value: string | undefined): string {
  const labels: Record<string, string> = {
    rss: 'RSS',
    hacker_news: 'Hacker News',
    x: 'X',
    search_rss: '搜索 RSS',
    searxng: 'SearXNG',
    duckduckgo_lite: 'DuckDuckGo Lite',
    sogou_weixin: '搜狗微信',
    bilibili: 'Bilibili',
    weibo_hot: '微博热搜',
  };

  return labels[value ?? ''] ?? value ?? '未知来源';
}

function sourceTypeLabel(value: string | undefined): string {
  if (value === 'official') return '权威源';
  if (value === 'search') return '搜索源';
  return '社区源';
}

function freshnessLabel(value: string | undefined): string {
  if (value === 'fresh') return '新鲜';
  if (value === 'late') return '延迟';
  if (value === 'stale') return '过期';
  return '未知';
}

function enrichmentStatusLabel(value: string | undefined): string {
  if (value === 'success') return '成功';
  if (value === 'failed') return '失败';
  if (value === 'skipped') return '跳过';
  if (value === 'pending') return '待处理';
  return '待补采';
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

function truncateText(value: string, maxCharacters: number): string {
  const normalized = normalizeContent(value).replace(/\s+/g, ' ');
  if (normalized.length <= maxCharacters) {
    return normalized;
  }

  return `${normalized.slice(0, maxCharacters).trim()}...`;
}

function sanitizeAttachmentFilename(value: string): string {
  const filename = value
    .replace(/[\\/:*?"<>|\r\n]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

  return filename || 'source-content';
}

function toSafeHttpHref(url: string | undefined): string | undefined {
  if (!url) {
    return undefined;
  }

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

function formatNumber(value: number): string {
  if (Number.isInteger(value)) {
    return value.toLocaleString('zh-CN');
  }

  return value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

function metricValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value);
  }

  return undefined;
}

function analysisObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function signalMetrics(event: HotEvent): Array<{ label: string; value: number }> {
  const scores = analysisObject(event.analysisJson.signalScores);
  const metrics = [
    ['新鲜度', scores.freshnessScore],
    ['相关性', scores.relevanceScore],
    ['可信度', scores.credibilityScore],
    ['传播势能', scores.momentumScore],
    ['覆盖度', scores.coverageScore],
    ['新颖度', scores.noveltyScore],
    ['风险分', scores.riskScore],
    ['证据强度', scores.evidenceStrengthScore],
  ] as const;

  return metrics.flatMap(([label, value]) => {
    const number = metricValue(value);
    return number === undefined ? [] : [{ label, value: number }];
  });
}

function evidenceGrade(event: HotEvent): string | undefined {
  const value = event.analysisJson.evidenceGrade;
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function preAnalysisHeatScore(event: HotEvent): number | undefined {
  return metricValue(event.analysisJson.preAnalysisHeatScore);
}

function renderBadge(label: string, background: string, color: string): string {
  return `<span style="display:inline-block;margin:0 6px 6px 0;padding:5px 9px;border-radius:999px;background:${background};color:${color};font-size:12px;font-weight:800;">${escapeHtml(label)}</span>`;
}

function renderSignalHtml(event: HotEvent): string {
  const metrics = signalMetrics(event);
  const grade = evidenceGrade(event);
  const preScore = preAnalysisHeatScore(event);
  const cards = [
    { label: '热度', value: `${event.heatScore}/100`, tone: '#eff6ff', color: '#1d4ed8' },
    {
      label: '可信度',
      value: confidenceLabel(event.confidence),
      tone: '#ecfdf5',
      color: '#047857',
    },
    {
      label: '仿冒风险',
      value: riskLabel(event.spoofRisk),
      tone: '#fff7ed',
      color: '#c2410c',
    },
    ...(grade
      ? [{ label: '证据等级', value: grade, tone: '#f8fafc', color: '#334155' }]
      : []),
    ...(preScore === undefined
      ? []
      : [{ label: '预分析热度', value: `${preScore}/100`, tone: '#fefce8', color: '#a16207' }]),
  ];

  const metricRows = metrics
    .map(
      (metric) =>
        `<span style="display:inline-block;margin:0 8px 8px 0;padding:7px 10px;border-radius:8px;background:#ffffff;border:1px solid #e2e8f0;color:#334155;font-size:13px;font-weight:700;">${escapeHtml(metric.label)} ${metric.value}</span>`,
    )
    .join('');

  return `<section style="margin:0 0 22px 0;padding:16px 18px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0;">
    <h2 style="margin:0 0 12px 0;font-size:17px;line-height:1.4;color:#111827;">信号强度</h2>
    <div style="margin:0 0 10px 0;">
      ${cards
        .map(
          (card) =>
            `<span style="display:inline-block;min-width:88px;margin:0 8px 8px 0;padding:10px 12px;border-radius:8px;background:${card.tone};color:${card.color};font-size:12px;line-height:1.35;font-weight:800;">${escapeHtml(card.label)} ${escapeHtml(card.value)}</span>`,
        )
        .join('')}
    </div>
    ${
      metricRows
        ? `<div style="margin:0;padding:0;">${metricRows}</div>`
        : '<p style="margin:0;font-size:13px;line-height:1.6;color:#64748b;">暂无细分信号分。</p>'
    }
  </section>`;
}

function countByLabel(values: string[]): Array<{ label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));
}

function articleByRawItemId(articles: EmailSourceArticle[]): Map<string, EmailSourceArticle> {
  return new Map(articles.map((article) => [article.rawItemId, article]));
}

function platformCounts(event: HotEvent, articles: EmailSourceArticle[]): Array<{ label: string; count: number }> {
  const articlesById = articleByRawItemId(articles);
  const values = event.evidence
    .map((evidence) => {
      const article = evidence.rawItemId ? articlesById.get(evidence.rawItemId) : undefined;
      return platformLabel(evidence.sourcePlatform ?? article?.platform);
    })
    .filter((value) => value !== '未知来源');

  if (values.length === 0) {
    return countByLabel(articles.map((article) => platformLabel(article.platform)));
  }

  return countByLabel(values);
}

function authorityCounts(articles: EmailSourceArticle[]): Array<{ label: string; count: number }> {
  return countByLabel(articles.map((article) => authorityLabel(article.authorityLevel)));
}

function extractedBodyCount(articles: EmailSourceArticle[]): number {
  return articles.filter((article) => article.contentSource === 'enrichment_full_text').length;
}

function renderSourceCoverageHtml(event: HotEvent, articles: EmailSourceArticle[]): string {
  const platforms = platformCounts(event, articles);
  const authorities = authorityCounts(articles);
  const extracted = extractedBodyCount(articles);
  const pending = Math.max(0, articles.length - extracted);
  const platformBadges = platforms
    .map((item) => renderBadge(`${item.label} ${item.count}`, '#eef2ff', '#3730a3'))
    .join('');
  const authorityBadges = authorities
    .map((item) => renderBadge(`${item.label} ${item.count}`, '#ecfdf5', '#047857'))
    .join('');

  return `<section style="margin:0 0 22px 0;padding:16px 18px;border-radius:8px;background:#ffffff;border:1px solid #e2e8f0;">
    <h2 style="margin:0 0 12px 0;font-size:17px;line-height:1.4;color:#111827;">来源覆盖</h2>
    <div style="margin:0 0 8px 0;">${platformBadges || renderBadge('暂无平台数据', '#f1f5f9', '#475569')}</div>
    <div style="margin:0 0 10px 0;">${authorityBadges || renderBadge('暂无权威等级', '#f1f5f9', '#475569')}</div>
    <p style="margin:0;font-size:13px;line-height:1.65;color:#475569;">
      证据 ${event.evidence.length} 条，文章/帖子 ${articles.length} 篇，正文抽取：成功 ${extracted} / 待补采 ${pending}
    </p>
    <p style="margin:6px 0 0 0;font-size:12px;line-height:1.6;color:#64748b;">
      首次发现：${escapeHtml(toDisplayDate(event.firstSeenAt))}，最近更新：${escapeHtml(toDisplayDate(event.lastSeenAt))}
    </p>
  </section>`;
}

function engagementMetrics(article: EmailSourceArticle): Record<string, number | string | boolean> {
  return article.engagementMetrics ?? article.engagementSummary?.metrics ?? {};
}

function renderEngagementText(article: EmailSourceArticle): string {
  const metrics = Object.entries(engagementMetrics(article)).filter(([, value]) => {
    return (
      typeof value === 'number' ||
      typeof value === 'string' ||
      typeof value === 'boolean'
    );
  });

  if (metrics.length === 0) {
    return '';
  }

  return metrics
    .slice(0, 8)
    .map(([key, value]) => `${key} ${typeof value === 'number' ? String(value) : String(value)}`)
    .join(' · ');
}

function articleSummary(article: EmailSourceArticle): string {
  const summary = article.excerpt?.trim() || truncateText(article.content, 220);
  return truncateText(summary, 260);
}

function contentSourceLabel(article: EmailSourceArticle): string {
  if (article.contentSource === 'enrichment_full_text') return '正文来源：页面全文抽取';
  if (article.contentSource === 'fetched_page') return '正文来源：原文页面抓取';
  return '正文来源：采集内容';
}

function attachmentForArticle(article: EmailSourceArticle): EmailAttachment {
  const filename = `${sanitizeAttachmentFilename(article.title)}.txt`;
  const content = [
    article.title,
    article.url,
    '',
    article.content,
    '',
    '--- 来源信息 ---',
    `平台：${platformLabel(article.platform)}`,
    `来源类型：${sourceTypeLabel(article.sourceType)}`,
    `权威等级：${authorityLabel(article.authorityLevel)}`,
    article.sourceName ? `来源名称：${article.sourceName}` : '',
    article.author ? `作者：${article.author}` : '',
    article.siteName ? `站点：${article.siteName}` : '',
    article.evidenceReason ? `采纳理由：${article.evidenceReason}` : '',
    '',
    '--- 原始标题 ---',
    article.originalTitle,
    '',
    '--- 原始采集内容 ---',
    article.originalContent,
  ]
    .filter((line) => line !== '')
    .join('\n');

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
  const safeCanonicalHref = toSafeHttpHref(article.canonicalUrl);
  const safeResolvedHref = toSafeHttpHref(article.resolvedUrl);
  const contentLabel =
    article.translationStatus === 'failed'
      ? '翻译失败，以下展示原始采集内容'
      : article.translationStatus === 'original'
        ? '原始采集内容'
        : '中文译文';
  const bodyStyle =
    'margin:0 0 12px 0;font-size:14px;line-height:1.72;color:#253041;';
  const summary = articleSummary(article);
  const engagement = renderEngagementText(article);
  const warningHtml =
    article.translationStatus === 'failed'
      ? `<div style="margin:12px 0;padding:10px 12px;border-radius:8px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:13px;line-height:1.5;">${escapeHtml(contentLabel)}：${escapeHtml(article.translationErrorMessage ?? '未知错误')}</div>`
      : '';
  const attachmentHtml = inline.truncated
    ? '<div style="margin:12px 0;padding:10px 12px;border-radius:8px;background:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:13px;line-height:1.5;">正文较长，完整中文译文已作为附件随邮件发送。</div>'
    : '';
  const metadataItems = [
    article.sourceName ? `来源：${article.sourceName}` : undefined,
    article.siteName ? `站点：${article.siteName}` : undefined,
    article.author ? `作者：${article.author}` : undefined,
    article.language ? `语言：${article.language}` : undefined,
    article.keywordValue ? `关键词：${article.keywordValue}` : undefined,
    article.score === undefined ? undefined : `评分：${formatNumber(article.score)}`,
    `发布：${toDisplayDate(article.publishedAt)}`,
    `采集：${toDisplayDate(article.collectedAt)}`,
    article.freshnessStatus ? `时效：${freshnessLabel(article.freshnessStatus)}` : undefined,
    `正文抽取：${enrichmentStatusLabel(article.enrichmentStatus)}`,
  ].filter((item): item is string => Boolean(item));

  return {
    html: `<section style="margin:0 0 18px 0;padding:16px;border:1px solid #dfe6ee;border-radius:8px;background:#ffffff;">
      <div style="margin:0 0 8px 0;font-size:12px;font-weight:800;color:#64748b;text-transform:uppercase;">来源 ${index + 1}</div>
      <h3 style="margin:0 0 7px 0;font-size:16px;line-height:1.38;color:#111827;">${escapeHtml(article.title)}</h3>
      ${
        article.title !== article.originalTitle
          ? `<p style="margin:0 0 8px 0;font-size:12px;line-height:1.5;color:#64748b;">原文标题：${escapeHtml(article.originalTitle)}</p>`
          : ''
      }
      <p style="margin:0 0 8px 0;font-size:13px;line-height:1.62;color:#475569;">摘要：${escapeHtml(summary)}</p>
      ${
        article.evidenceReason
          ? `<p style="margin:0 0 10px 0;font-size:13px;line-height:1.62;color:#334155;">采纳理由：${escapeHtml(article.evidenceReason)}</p>`
          : ''
      }
      <div style="margin:0 0 10px 0;font-size:12px;line-height:1.7;color:#475569;">
        ${renderBadge(authorityLabel(article.authorityLevel), '#ecfdf5', '#047857')}
        ${renderBadge(platformLabel(article.platform), '#eef2ff', '#3730a3')}
        ${renderBadge(sourceTypeLabel(article.sourceType), '#f1f5f9', '#334155')}
      </div>
      <p style="margin:0 0 8px 0;font-size:12px;line-height:1.65;color:#64748b;">${escapeHtml(metadataItems.join('｜'))}</p>
      ${
        engagement
          ? `<p style="margin:0 0 8px 0;font-size:12px;line-height:1.65;color:#475569;">互动：${escapeHtml(engagement)}</p>`
          : ''
      }
      <p style="margin:0 0 12px 0;font-size:12px;line-height:1.65;color:#64748b;">${escapeHtml(contentSourceLabel(article))}</p>
      <div style="margin:0 0 14px 0;">
        ${
          safeArticleHref
            ? `<a href="${escapeHtml(safeArticleHref)}" style="display:inline-block;margin:0 8px 8px 0;padding:8px 12px;border-radius:8px;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:800;font-size:13px;">打开原文</a>`
            : ''
        }
        ${
          safeCanonicalHref && safeCanonicalHref !== safeArticleHref
            ? `<a href="${escapeHtml(safeCanonicalHref)}" style="display:inline-block;margin:0 8px 8px 0;padding:8px 12px;border-radius:8px;background:#f1f5f9;color:#334155;text-decoration:none;font-weight:800;font-size:13px;">Canonical</a>`
            : ''
        }
        ${
          safeResolvedHref && safeResolvedHref !== safeArticleHref && safeResolvedHref !== safeCanonicalHref
            ? `<a href="${escapeHtml(safeResolvedHref)}" style="display:inline-block;margin:0 8px 8px 0;padding:8px 12px;border-radius:8px;background:#f1f5f9;color:#334155;text-decoration:none;font-weight:800;font-size:13px;">Resolved</a>`
            : ''
        }
      </div>
      ${warningHtml}
      ${attachmentHtml}
      <div style="margin:0;padding:0;">${htmlParagraphs(inline.content, bodyStyle)}</div>
    </section>`,
    text: [
      `来源 ${index + 1}：${article.title}`,
      article.title !== article.originalTitle ? `原文标题：${article.originalTitle}` : '',
      `来源：${authorityLabel(article.authorityLevel)}｜${platformLabel(article.platform)}｜${sourceTypeLabel(article.sourceType)}`,
      `摘要：${summary}`,
      article.evidenceReason ? `采纳理由：${article.evidenceReason}` : '',
      metadataItems.join('｜'),
      engagement ? `互动：${engagement}` : '',
      contentSourceLabel(article),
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

function renderEvidenceHtml(event: HotEvent): string {
  return event.evidence
    .map((evidence, index) => {
      const platform = evidence.sourcePlatform ? platformLabel(evidence.sourcePlatform) : '未知';
      const type = sourceTypeLabel(evidence.sourceType);
      const freshness = freshnessLabel(evidence.freshnessStatus);
      const score =
        evidence.score === undefined ? '未知' : formatNumber(evidence.score);

      return `<tr>
        <td style="padding:10px 8px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#334155;">${index + 1}</td>
        <td style="padding:10px 8px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#334155;">${escapeHtml(platform)}</td>
        <td style="padding:10px 8px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#334155;">${escapeHtml(type)}</td>
        <td style="padding:10px 8px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#334155;">${escapeHtml(freshness)}</td>
        <td style="padding:10px 8px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#334155;">${escapeHtml(score)}</td>
        <td style="padding:10px 8px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#111827;">
          <div style="font-weight:800;">${escapeHtml(evidence.title)}</div>
          <div style="margin-top:4px;color:#64748b;">${escapeHtml(evidence.reason)}</div>
        </td>
      </tr>`;
    })
    .join('');
}

function renderQuickReadText(
  event: HotEvent,
  articles: EmailSourceArticle[],
  brief: EmailEventBrief,
): string[] {
  const platforms = platformCounts(event, articles)
    .map((item) => `${item.label} ${item.count}`)
    .join('、');
  const extracted = extractedBodyCount(articles);

  return [
    brief.summary,
    `热度 ${event.heatScore}/100，可信度${confidenceLabel(event.confidence)}，仿冒风险${riskLabel(event.spoofRisk)}。`,
    `已收录 ${articles.length} 篇文章或帖子，证据 ${event.evidence.length} 条，全文抽取成功 ${extracted} 篇。`,
    platforms ? `来源覆盖：${platforms}。` : '暂无来源覆盖数据。',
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

function renderTextSignal(event: HotEvent): string[] {
  const lines = ['信号强度'];
  lines.push(`- 热度：${event.heatScore}/100`);
  lines.push(`- 可信度：${confidenceLabel(event.confidence)}`);
  lines.push(`- 仿冒风险：${riskLabel(event.spoofRisk)}`);

  const grade = evidenceGrade(event);
  if (grade) {
    lines.push(`- 证据等级：${grade}`);
  }

  const preScore = preAnalysisHeatScore(event);
  if (preScore !== undefined) {
    lines.push(`- 预分析热度：${preScore}/100`);
  }

  for (const metric of signalMetrics(event)) {
    lines.push(`- ${metric.label}：${metric.value}`);
  }

  return lines;
}

function renderTextCoverage(event: HotEvent, articles: EmailSourceArticle[]): string[] {
  const extracted = extractedBodyCount(articles);
  const pending = Math.max(0, articles.length - extracted);
  return [
    '来源覆盖',
    `- 平台：${platformCounts(event, articles)
      .map((item) => `${item.label} ${item.count}`)
      .join('、') || '暂无'}`,
    `- 权威等级：${authorityCounts(articles)
      .map((item) => `${item.label} ${item.count}`)
      .join('、') || '暂无'}`,
    `- 证据 ${event.evidence.length} 条，文章/帖子 ${articles.length} 篇，正文抽取：成功 ${extracted} / 待补采 ${pending}`,
  ];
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
  const displayTitle = brief.title || articles[0]?.title || event.title;
  const subjectTitle = truncateText(displayTitle, 54);
  const subject = `AI Hot Monitor：${subjectTitle}｜热度 ${event.heatScore}｜可信${confidenceLabel(event.confidence)}`;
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
      ...renderTextSignal(event),
      '',
      ...renderTextCoverage(event, articles),
      '',
      '事件概览',
      brief.summary,
      '',
      '中文全文：',
      articleContent.text,
      '',
      '证据链：',
      evidenceText || '暂无证据',
    ].join('\n'),
    html: `<!doctype html>
<html lang="zh-CN">
  <body style="margin:0;padding:0;background:#f3f5f8;color:#1f2937;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,'Noto Sans SC','Microsoft YaHei',sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;color:#f3f5f8;">${escapeHtml(truncateText(brief.summary, 120))}</div>
    <main style="max-width:720px;margin:0 auto;padding:28px 14px;">
      <section style="border:1px solid #dbe3ec;border-radius:8px;background:#ffffff;overflow:hidden;">
        <div style="padding:22px 24px;background:#101827;color:#ffffff;">
          <div style="margin:0 0 10px 0;font-size:12px;font-weight:800;color:#93c5fd;letter-spacing:0;">AI 情报简报</div>
          <h1 style="margin:0;font-size:24px;line-height:1.32;font-weight:800;color:#ffffff;letter-spacing:0;">${escapeHtml(displayTitle)}</h1>
          ${
            displayTitle !== event.title
              ? `<p style="margin:10px 0 0 0;font-size:13px;line-height:1.5;color:#cbd5e1;">原始事件标题：${escapeHtml(event.title)}</p>`
              : ''
          }
        </div>
        <div style="padding:22px 24px;">
          <div style="margin:0 0 16px 0;">
            ${renderBadge(`热度 ${event.heatScore}/100`, '#eff6ff', '#1d4ed8')}
            ${renderBadge(`可信度 ${confidenceLabel(event.confidence)}`, '#ecfdf5', '#047857')}
            ${renderBadge(`仿冒风险 ${riskLabel(event.spoofRisk)}`, '#fff7ed', '#c2410c')}
            ${renderBadge(event.notificationLevel === 'immediate' ? '立即通知' : event.notificationLevel, '#f8fafc', '#334155')}
          </div>
          <section style="margin:0 0 22px 0;padding:16px 18px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0;">
            <h2 style="margin:0 0 10px 0;font-size:17px;line-height:1.4;color:#111827;">30 秒速读</h2>
            <ul style="margin:0;padding:0 0 0 18px;">${renderQuickReadHtml(event, articles, brief)}</ul>
          </section>
          ${renderSignalHtml(event)}
          ${renderSourceCoverageHtml(event, articles)}
          <section style="margin:0 0 22px 0;">
            <h2 style="margin:0 0 10px 0;font-size:18px;line-height:1.4;color:#111827;">事件概览</h2>
            <p style="margin:0;font-size:15px;line-height:1.75;color:#334155;">${escapeHtml(brief.summary)}</p>
          </section>
          <section style="margin:0 0 22px 0;">
            <h2 style="margin:0 0 14px 0;font-size:18px;line-height:1.4;color:#111827;">中文全文</h2>
            ${articleContent.html}
          </section>
          <section style="margin:0 0 22px 0;padding:16px 18px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0;">
            <h2 style="margin:0 0 12px 0;font-size:18px;line-height:1.4;color:#111827;">证据链</h2>
            ${
              evidenceHtml
                ? `<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
                  <thead>
                    <tr>
                      <th align="left" style="padding:0 8px 8px 8px;font-size:11px;color:#64748b;">#</th>
                      <th align="left" style="padding:0 8px 8px 8px;font-size:11px;color:#64748b;">平台</th>
                      <th align="left" style="padding:0 8px 8px 8px;font-size:11px;color:#64748b;">类型</th>
                      <th align="left" style="padding:0 8px 8px 8px;font-size:11px;color:#64748b;">时效</th>
                      <th align="left" style="padding:0 8px 8px 8px;font-size:11px;color:#64748b;">分数</th>
                      <th align="left" style="padding:0 8px 8px 8px;font-size:11px;color:#64748b;">理由</th>
                    </tr>
                  </thead>
                  <tbody>${evidenceHtml}</tbody>
                </table>`
                : '<p style="margin:0;font-size:14px;color:#526070;">暂无证据</p>'
            }
          </section>
          <section style="margin:0;padding:14px 16px;border-radius:8px;background:#fff7ed;border:1px solid #fed7aa;">
            <h2 style="margin:0 0 8px 0;font-size:16px;line-height:1.4;color:#9a3412;">核验提示</h2>
            <p style="margin:0;font-size:13px;line-height:1.65;color:#7c2d12;">当前风险判断为${escapeHtml(riskLabel(event.spoofRisk))}。若主要信号来自社区源或搜索源，建议继续等待官方来源、原始链接和跨平台证据补齐后再做外部动作。</p>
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
