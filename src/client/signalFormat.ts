import type {
  ContentEnrichmentSummary,
  EngagementSummary,
  SearchArticle,
} from '../shared/types';

const metricLabels = new Map<string, string>([
  ['views', '浏览'],
  ['likes', '赞'],
  ['replies', '回复'],
  ['comments', '评论'],
  ['retweets', '转发'],
  ['reposts', '转发'],
  ['quotes', '引用'],
  ['bookmarks', '收藏'],
  ['favorites', '收藏'],
  ['plays', '播放'],
  ['danmaku', '弹幕'],
  ['score', '分数'],
]);

const missingReasonLabels = new Map<string, string>([
  ['not_provided', '来源未提供'],
  ['fetch_timeout', '补采超时'],
  ['fetch_failed', '补采失败'],
  ['metadata_missing', '页面未暴露发布时间或作者'],
  ['extract_failed', '正文提取失败'],
  ['blocked', '平台拦截或需要登录'],
  ['skipped', '已有足够数据，本次跳过补采'],
]);

export function compactNumber(value: number): string {
  const sign = value < 0 ? '-' : '';
  const absoluteValue = Math.abs(value);

  if (absoluteValue >= 1_000_000) {
    return `${sign}${(absoluteValue / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }

  if (absoluteValue >= 1_000) {
    return `${sign}${(absoluteValue / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }

  return `${value}`;
}

export function engagementLabel(summary: EngagementSummary | undefined): string | undefined {
  if (!summary) return undefined;

  const parts = Object.entries(summary.metrics)
    .filter(([, value]) => typeof value === 'number' || typeof value === 'string')
    .slice(0, 4)
    .map(([key, value]) => {
      const label = metricLabels.get(key) ?? key;
      return typeof value === 'number'
        ? `${label} ${compactNumber(value)}`
        : `${label} ${value}`;
    });

  return parts.length > 0 ? parts.join(' / ') : undefined;
}

export function enrichmentMissingLabel(
  enrichment: ContentEnrichmentSummary | undefined,
): string | undefined {
  if (!enrichment) return '尚未补采原文信息';
  if (!enrichment?.missingReasons.length) return undefined;

  return enrichment.missingReasons
    .map((reason) => missingReasonLabels.get(reason) ?? reason)
    .join('；');
}

export function copyArticleSummary(article: SearchArticle): string {
  return [
    article.title,
    article.summary,
    article.enrichment?.fullTextPreview,
    article.url,
  ].filter(Boolean).join('\n\n');
}
