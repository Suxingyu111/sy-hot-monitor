import { load, type CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';
import type { RawCandidate } from '../../shared/types.js';
import type { SourceCollectResult, SourceCollector } from './sourceCollector.js';
import {
  absoluteUrl,
  cleanText,
  configuredMaxResults,
  dedupeKey,
  errorMessage,
  hasKeywordSignal,
  isRecord,
  numberValue,
  queryTemplates,
  renderQuery,
  stringValue,
} from './webCollectorUtils.js';
import {
  configuredRealtimeWindowHours,
  isFreshPublishedAt,
  parsePublishedAt,
} from './freshness.js';

interface WeiboHotDeps {
  requestJson?: (url: string) => Promise<unknown>;
  fetchText?: (url: string) => Promise<string>;
  fetchImpl?: typeof fetch;
}

interface WeiboHotItem {
  word?: unknown;
  note?: unknown;
  name?: unknown;
  raw_hot?: unknown;
  num?: unknown;
  realpos?: unknown;
  rank?: unknown;
  category?: unknown;
  onboard_time?: unknown;
  mid?: unknown;
  url?: unknown;
  icon_desc?: unknown;
}

interface WeiboHotResponse {
  ok?: unknown;
  data?: unknown;
}

async function defaultRequestJson(url: string, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  let response: Response;

  try {
    response = await fetchImpl(url, {
      headers: {
        Accept: 'application/json',
        Referer: 'https://weibo.com/',
        'User-Agent': 'Mozilla/5.0 sy-hot-monitor/0.1',
      },
    });
  } catch (error) {
    throw new Error(`微博热搜请求失败: ${errorMessage(error)}`);
  }

  if (!response.ok) {
    throw new Error(`微博热搜请求失败: ${response.status} ${response.statusText}`.trim());
  }

  try {
    return await response.json();
  } catch (error) {
    throw new Error(`微博热搜响应 JSON 解析失败: ${errorMessage(error)}`);
  }
}

async function defaultFetchText(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  let response: Response;

  try {
    response = await fetchImpl(url, {
      headers: {
        Accept: 'text/html',
        Referer: 'https://s.weibo.com/',
        'User-Agent': 'Mozilla/5.0 sy-hot-monitor/0.1',
      },
    });
  } catch (error) {
    throw new Error(`微博搜索请求失败: ${errorMessage(error)}`);
  }

  if (!response.ok) {
    throw new Error(`微博搜索请求失败: ${response.status} ${response.statusText}`.trim());
  }

  return response.text();
}

function asResponse(value: unknown): WeiboHotResponse {
  return isRecord(value) ? (value as WeiboHotResponse) : {};
}

function responseItems(response: WeiboHotResponse): WeiboHotItem[] {
  if (response.ok !== 1 && response.ok !== true) {
    throw new Error('微博热搜接口返回异常');
  }

  const data = isRecord(response.data) ? response.data : {};
  if (Array.isArray(data.band_list)) {
    return data.band_list as WeiboHotItem[];
  }

  if (Array.isArray(data.realtime)) {
    return data.realtime as WeiboHotItem[];
  }

  return [];
}

function titleFromItem(item: WeiboHotItem): string | undefined {
  return stringValue(item.word) ?? stringValue(item.note) ?? stringValue(item.name);
}

function hotScore(item: WeiboHotItem): number {
  return numberValue(item.raw_hot) ?? numberValue(item.num) ?? 0;
}

function itemRank(item: WeiboHotItem): number | undefined {
  return numberValue(item.realpos) ?? numberValue(item.rank);
}

function itemUrl(item: WeiboHotItem, title: string): string {
  const directUrl = stringValue(item.url);
  if (directUrl) {
    try {
      return new URL(directUrl, 'https://weibo.com/').toString();
    } catch {
      return directUrl;
    }
  }

  return `https://s.weibo.com/weibo?q=${encodeURIComponent(title)}`;
}

function publishedAt(item: WeiboHotItem): string | undefined {
  const timestamp = numberValue(item.onboard_time);
  return timestamp === undefined ? undefined : new Date(timestamp * 1000).toISOString();
}

function modeConfig(value: unknown): 'hot' | 'search' | 'search_with_hot_seeds' {
  return value === 'search' || value === 'search_with_hot_seeds' ? value : 'hot';
}

function formatTimescopeDate(date: Date): string {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
    String(date.getUTCHours()).padStart(2, '0'),
  ].join('-');
}

function searchUrl(query: string, now: Date, recentHours: number): string {
  const end = now;
  const start = new Date(now.getTime() - recentHours * 60 * 60 * 1000);
  const url = new URL('https://s.weibo.com/weibo');
  url.searchParams.set('q', query);
  url.searchParams.set('timescope', `custom:${formatTimescopeDate(start)}:${formatTimescopeDate(end)}`);
  url.searchParams.set('Refer', 'weibo_weibo');
  return url.toString();
}

function textCount(value: string): number {
  const match = /(\d+(?:\.\d+)?)(万)?/.exec(value);
  if (!match) {
    return 0;
  }

  const base = Number(match[1]);
  if (!Number.isFinite(base)) {
    return 0;
  }

  return Math.round(base * (match[2] ? 10_000 : 1));
}

function actionCount($: CheerioAPI, element: AnyNode, action: string): number {
  const text = cleanText($(element).find(`[action-type="${action}"]`).first().text());
  return textCount(text);
}

const aiSignalTerms = [
  'ai',
  '大模型',
  '模型',
  'llm',
  'gpt',
  'openai',
  'claude',
  'gemini',
  'deepseek',
  '智能体',
  'agent',
  'aigc',
  '机器学习',
  '开源模型',
];

const noiseTerms = [
  '抽奖',
  '转发抽',
  '招聘',
  '课程',
  '培训',
  '优惠',
  '带货',
  '代写',
  '兼职',
];

function hasAiSignal(value: string): boolean {
  const normalized = value.toLowerCase();
  return aiSignalTerms.some((term) => normalized.includes(term));
}

function isNoise(value: string): boolean {
  return noiseTerms.some((term) => value.includes(term));
}

function postUrl($: CheerioAPI, element: AnyNode): string | undefined {
  const href = $(element).find('.from a[href]').last().attr('href');
  return href ? absoluteUrl(href, 'https://weibo.com/') : undefined;
}

function postPublishedAt($: CheerioAPI, element: AnyNode, now: Date): string | undefined {
  return parsePublishedAt(cleanText($(element).find('.from').text()), now);
}

export function createWeiboHotCollector(deps: WeiboHotDeps = {}): SourceCollector {
  const requestJson =
    deps.requestJson ?? ((url: string) => defaultRequestJson(url, deps.fetchImpl));
  const fetchText = deps.fetchText ?? ((url: string) => defaultFetchText(url, deps.fetchImpl));

  return {
    platform: 'weibo_hot',
    async collect(input): Promise<SourceCollectResult> {
      const keyword = input.keyword?.value.trim();
      const config = input.source.configJson;
      const maxResults = configuredMaxResults(config, 50);
      const recentHours = configuredRealtimeWindowHours(config, input.recentHours);
      const mode = modeConfig(config.mode);
      const seen = new Set<string>();
      const items: RawCandidate[] = [];

      if (mode === 'hot' || mode === 'search_with_hot_seeds') {
        const response = asResponse(await requestJson(input.source.url));
        for (const item of responseItems(response)) {
          if (items.length >= maxResults) {
            break;
          }

          const title = titleFromItem(item);
          if (!title) {
            continue;
          }

          const content = stringValue(item.note) ?? title;
          const category = stringValue(item.category);
          if (!hasKeywordSignal([title, content, category], keyword)) {
            continue;
          }

          const normalizedPublishedAt = publishedAt(item);
          if (
            normalizedPublishedAt &&
            !isFreshPublishedAt(normalizedPublishedAt, input.now, recentHours)
          ) {
            continue;
          }

          const url = itemUrl(item, title);
          const key = dedupeKey(url);
          if (seen.has(key)) {
            continue;
          }
          seen.add(key);

          const score = hotScore(item);
          const rank = itemRank(item);
          items.push({
            sourceId: input.source.id,
            sourceType: input.source.type,
            platform: 'weibo_hot',
            authorityLevel: input.source.authorityLevel,
            externalId: title,
            engagementJson: {
              rawHot: score,
              ...(rank === undefined ? {} : { rank }),
              ...(category ? { category } : {}),
            },
            url,
            title,
            content,
            publishedAt: normalizedPublishedAt,
            collectedAt: input.now.toISOString(),
            score,
            rawJson: {
              ...(isRecord(item) ? item : {}),
              provider: 'weibo_hot',
              keywordId: input.keyword?.id,
              keywordValue: keyword,
            },
          });
        }
      }

      if ((mode === 'search' || mode === 'search_with_hot_seeds') && keyword) {
        const queries = queryTemplates(config).map((template) =>
          renderQuery(template, keyword, recentHours),
        );

        for (const query of queries) {
          if (items.length >= maxResults) {
            break;
          }

          const html = await fetchText(searchUrl(query, input.now, recentHours));
          const $ = load(html);

          $('.card-wrap').each((_, element) => {
            if (items.length >= maxResults) {
              return false;
            }

            const title = cleanText($(element).find('.txt').first().text());
            if (!title || isNoise(title)) {
              return;
            }

            const content = title;
            if (!hasKeywordSignal([title, content], keyword) && !hasAiSignal(title)) {
              return;
            }

            const normalizedPublishedAt = postPublishedAt($, element, input.now);
            if (!isFreshPublishedAt(normalizedPublishedAt, input.now, recentHours)) {
              return;
            }

            const mid = stringValue($(element).attr('mid'));
            const url = postUrl($, element) ?? `https://s.weibo.com/weibo?q=${encodeURIComponent(title)}`;
            const key = mid ?? dedupeKey(url);
            if (seen.has(key)) {
              return;
            }
            seen.add(key);

            const reposts = actionCount($, element, 'feed_list_forward');
            const comments = actionCount($, element, 'feed_list_comment');
            const likes = actionCount($, element, 'feed_list_like');
            const score = reposts * 3 + comments * 2 + likes;

            items.push({
              sourceId: input.source.id,
              sourceType: input.source.type,
              platform: 'weibo_hot',
              authorityLevel: input.source.authorityLevel,
              externalId: mid ?? url,
              engagementJson: {
                reposts,
                comments,
                likes,
              },
              url,
              title,
              content,
              publishedAt: normalizedPublishedAt,
              collectedAt: input.now.toISOString(),
              score,
              rawJson: {
                provider: 'weibo_search',
                query,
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
