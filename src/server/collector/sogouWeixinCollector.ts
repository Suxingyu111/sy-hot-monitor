import { load } from 'cheerio';
import type { RawCandidate } from '../../shared/types.js';
import { positiveInteger } from './sourceConfig.js';
import type { SourceCollectResult, SourceCollector } from './sourceCollector.js';
import {
  absoluteUrl,
  cleanText,
  configuredMaxResults,
  configuredPages,
  dedupeKey,
  errorMessage,
  hasKeywordSignal,
  queryTemplates,
  renderQuery,
} from './webCollectorUtils.js';
import {
  configuredRealtimeWindowHours,
  isFreshPublishedAt,
  parsePublishedAt,
} from './freshness.js';

interface SogouWeixinDeps {
  fetchText?: (url: string) => Promise<string>;
  fetchImpl?: typeof fetch;
}

async function defaultFetchText(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  let response: Response;

  try {
    response = await fetchImpl(url, {
      headers: {
        Accept: 'text/html',
        Referer: 'https://weixin.sogou.com/',
        'User-Agent': 'Mozilla/5.0 sy-hot-monitor/0.1',
      },
    });
  } catch (error) {
    throw new Error(`搜狗微信请求失败: ${errorMessage(error)}`);
  }

  if (!response.ok) {
    throw new Error(`搜狗微信请求失败: ${response.status} ${response.statusText}`.trim());
  }

  return response.text();
}

function searchUrl(keyword: string, page: number): string {
  return `https://weixin.sogou.com/weixin?type=2&query=${encodeURIComponent(keyword)}&page=${page}`;
}

function publishedAtFromText(value: string): string | undefined {
  return parsePublishedAt(value);
}

function assertNotBlocked(html: string): void {
  if (
    html.includes('请输入验证码') ||
    html.includes('访问过于频繁') ||
    html.includes('用户您好') ||
    html.includes('antispider')
  ) {
    throw new Error('搜狗微信触发验证码或访问频率限制');
  }
}

export function createSogouWeixinCollector(deps: SogouWeixinDeps = {}): SourceCollector {
  const fetchText = deps.fetchText ?? ((url: string) => defaultFetchText(url, deps.fetchImpl));

  return {
    platform: 'sogou_weixin',
    async collect(input): Promise<SourceCollectResult> {
      const keyword = input.keyword?.value.trim();
      if (!keyword) {
        return { items: [], nextCursor: input.source.cursorJson };
      }

      const config = input.source.configJson;
      const recentHours = configuredRealtimeWindowHours(config, input.recentHours);
      const pages = configuredPages(config);
      const maxResults = configuredMaxResults(config);
      const queries = queryTemplates(config).map((template) =>
        renderQuery(template, keyword, recentHours),
      );
      const seen = new Set<string>();
      const items: RawCandidate[] = [];

      for (const query of queries) {
        for (let page = 1; page <= pages && items.length < maxResults; page += 1) {
          const html = await fetchText(searchUrl(query, page));
          assertNotBlocked(html);

          const $ = load(html);
          $('ul.news-list li, .news-list li').each((_, element) => {
            if (items.length >= maxResults) {
              return false;
            }

            const link = $(element).find('h3 a').first();
            const title = cleanText(link.text());
            const href = link.attr('href');
            const url = href ? absoluteUrl(href, 'https://weixin.sogou.com/') : undefined;
            if (!title || !url) {
              return;
            }

            const content = cleanText($(element).find('.txt-info').first().text());
            if (!hasKeywordSignal([title, content, url], keyword)) {
              return;
            }

            const key = dedupeKey(url);
            if (seen.has(key)) {
              return;
            }
            seen.add(key);

            const account = cleanText(
              $(element).find('.account, a[uigs^="account_name"]').first().text(),
            );
            const dateText = cleanText($(element).find('.s2, .s-p').last().text());
            const normalizedPublishedAt = publishedAtFromText(dateText);
            if (!isFreshPublishedAt(normalizedPublishedAt, input.now, recentHours)) {
              return;
            }
            const score = positiveInteger($(element).attr('data-rank'), 0);

            items.push({
              sourceId: input.source.id,
              sourceType: input.source.type,
              platform: 'sogou_weixin',
              authorityLevel: input.source.authorityLevel,
              externalId: url,
              url,
              title,
              content,
              publishedAt: normalizedPublishedAt,
              collectedAt: input.now.toISOString(),
              score,
              rawJson: {
                provider: 'sogou_weixin',
                account,
                dateText,
                query,
                page,
                keywordId: input.keyword?.id,
                keywordValue: keyword,
              },
            });
          });
        }
      }

      return {
        items,
        nextCursor: { lastQueryAt: input.now.toISOString() },
      };
    },
  };
}
