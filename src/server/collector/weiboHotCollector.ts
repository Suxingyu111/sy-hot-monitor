import type { RawCandidate } from '../../shared/types.js';
import type { SourceCollectResult, SourceCollector } from './sourceCollector.js';
import {
  configuredMaxResults,
  dedupeKey,
  errorMessage,
  hasKeywordSignal,
  isRecord,
  numberValue,
  stringValue,
} from './webCollectorUtils.js';

interface WeiboHotDeps {
  requestJson?: (url: string) => Promise<unknown>;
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

export function createWeiboHotCollector(deps: WeiboHotDeps = {}): SourceCollector {
  const requestJson =
    deps.requestJson ?? ((url: string) => defaultRequestJson(url, deps.fetchImpl));

  return {
    platform: 'weibo_hot',
    async collect(input): Promise<SourceCollectResult> {
      const keyword = input.keyword?.value.trim();
      const maxResults = configuredMaxResults(input.source.configJson, 50);
      const response = asResponse(await requestJson(input.source.url));
      const seen = new Set<string>();
      const items: RawCandidate[] = [];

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
          publishedAt: publishedAt(item),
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

      return {
        items,
        nextCursor: { lastQueryAt: input.now.toISOString() },
      };
    },
  };
}
