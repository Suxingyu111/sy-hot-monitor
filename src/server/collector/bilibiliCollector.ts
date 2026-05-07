import { createHash } from 'node:crypto';
import type { RawCandidate } from '../../shared/types.js';
import { positiveInteger } from './sourceConfig.js';
import type { SourceCollectResult, SourceCollector } from './sourceCollector.js';
import {
  configuredMaxResults,
  configuredPages,
  dedupeKey,
  errorMessage,
  hasKeywordSignal,
  isRecord,
  numberValue,
  queryTemplates,
  renderQuery,
  stringValue,
  stripHtml,
} from './webCollectorUtils.js';
import {
  configuredRealtimeWindowHours,
  isFreshPublishedAt,
} from './freshness.js';

type SignParams = (params: Record<string, string>) => Promise<Record<string, string>>;
type RequestJson = (url: string) => Promise<unknown>;

interface BilibiliCollectorDeps {
  signParams?: SignParams;
  requestJson?: RequestJson;
  resetSession?: () => void | Promise<void>;
  fetchImpl?: typeof fetch;
}

interface BilibiliResponse {
  code?: unknown;
  message?: unknown;
  data?: unknown;
}

interface BilibiliVideoResult {
  bvid?: unknown;
  aid?: unknown;
  title?: unknown;
  description?: unknown;
  arcurl?: unknown;
  author?: unknown;
  play?: unknown;
  video_review?: unknown;
  favorites?: unknown;
  review?: unknown;
  pubdate?: unknown;
  senddate?: unknown;
  tag?: unknown;
  type?: unknown;
}

const SEARCH_ENDPOINT = 'https://api.bilibili.com/x/web-interface/wbi/search/type';
const FALLBACK_SEARCH_ENDPOINT = 'https://api.bilibili.com/x/web-interface/search/all/v2';
const NAV_ENDPOINT = 'https://api.bilibili.com/x/web-interface/nav';
const FINGER_ENDPOINT = 'https://api.bilibili.com/x/frontend/finger/spi';
const BILIBILI_REFERER = 'https://www.bilibili.com/';
const USER_AGENT = 'Mozilla/5.0 sy-hot-monitor/0.1';
const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

function md5(value: string): string {
  return createHash('md5').update(value).digest('hex');
}

function keyFromUrl(value: string): string | undefined {
  const fileName = value.split('/').pop()?.split('.')[0];
  return fileName || undefined;
}

function mixinKey(imgKey: string, subKey: string): string {
  const raw = `${imgKey}${subKey}`;
  return MIXIN_KEY_ENC_TAB.map((index) => raw[index] ?? '').join('').slice(0, 32);
}

function encodeWbi(params: Record<string, string>, key: string): Record<string, string> {
  const withTimestamp: Record<string, string> = {
    ...params,
    wts: params.wts ?? String(Math.floor(Date.now() / 1000)),
  };
  const query = Object.keys(withTimestamp)
    .sort()
    .map((name) => {
      const value = withTimestamp[name].replace(/[!'()*]/g, '');
      return `${encodeURIComponent(name)}=${encodeURIComponent(value)}`;
    })
    .join('&');

  return {
    ...withTimestamp,
    w_rid: md5(`${query}${key}`),
  };
}

function appendCookie(cookie: string, name: string, value: string | undefined): string {
  if (!value || cookie.includes(`${name}=`)) {
    return cookie;
  }

  return [cookie, `${name}=${value}`].filter(Boolean).join('; ');
}

async function fetchJson(
  url: string,
  fetchImpl: typeof fetch,
  cookie: string,
): Promise<unknown> {
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/json',
      Referer: BILIBILI_REFERER,
      'User-Agent': USER_AGENT,
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });

  if (!response.ok) {
    throw new Error(`Bilibili request failed: ${response.status} ${response.statusText}`.trim());
  }

  return response.json();
}

function createDefaultBilibiliSession(fetchImpl: typeof fetch = fetch): {
  sign: SignParams;
  requestJson: RequestJson;
  reset: () => void;
} {
  let cookie = '';
  let cachedMixinKey: string | undefined;

  async function ensureCookie(): Promise<string> {
    if (cookie.includes('buvid3=')) {
      return cookie;
    }

    const response = await fetchImpl(BILIBILI_REFERER, {
      method: 'HEAD',
      headers: { 'User-Agent': USER_AGENT },
    });
    const setCookie = response.headers.get('set-cookie') ?? '';
    const buvidMatch = /buvid3=([^;]+)/.exec(setCookie);
    const nutMatch = /b_nut=([^;]+)/.exec(setCookie);
    cookie = appendCookie(cookie, 'buvid3', buvidMatch?.[1]);
    cookie = appendCookie(cookie, 'b_nut', nutMatch?.[1]);

    if (!cookie.includes('buvid3=')) {
      const fingerResponse = await fetchImpl(FINGER_ENDPOINT, {
        headers: {
          Accept: 'application/json',
          Referer: BILIBILI_REFERER,
          'User-Agent': USER_AGENT,
        },
      });
      const fingerJson = await fingerResponse.json();
      const data = isRecord(fingerJson) && isRecord(fingerJson.data) ? fingerJson.data : {};
      cookie = appendCookie(cookie, 'buvid3', stringValue(data.b_3));
      cookie = appendCookie(cookie, 'buvid4', stringValue(data.b_4));
    }

    return cookie;
  }

  async function ensureMixinKey(): Promise<string> {
    if (cachedMixinKey) {
      return cachedMixinKey;
    }

    const currentCookie = await ensureCookie();
    const navJson = await fetchJson(NAV_ENDPOINT, fetchImpl, currentCookie);
    const data = isRecord(navJson) && isRecord(navJson.data) ? navJson.data : {};
    const wbiImg = isRecord(data.wbi_img) ? data.wbi_img : {};
    const imgKey = keyFromUrl(stringValue(wbiImg.img_url) ?? '');
    const subKey = keyFromUrl(stringValue(wbiImg.sub_url) ?? '');

    if (!imgKey || !subKey) {
      throw new Error('Bilibili WBI key 获取失败');
    }

    cachedMixinKey = mixinKey(imgKey, subKey);
    return cachedMixinKey;
  }

  return {
    async sign(params) {
      return encodeWbi(params, await ensureMixinKey());
    },
    async requestJson(url) {
      return fetchJson(url, fetchImpl, await ensureCookie());
    },
    reset() {
      cookie = '';
      cachedMixinKey = undefined;
    },
  };
}

function urlWithParams(params: Record<string, string>): string {
  const url = new URL(SEARCH_ENDPOINT);
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value);
  }
  return url.toString();
}

function fallbackUrl(keyword: string, page: number): string {
  const url = new URL(FALLBACK_SEARCH_ENDPOINT);
  url.searchParams.set('keyword', keyword);
  url.searchParams.set('page', String(page));
  return url.toString();
}

function asResponse(value: unknown): BilibiliResponse {
  return isRecord(value) ? (value as BilibiliResponse) : {};
}

function resultsFromResponse(response: BilibiliResponse): BilibiliVideoResult[] {
  if (numberValue(response.code) !== 0) {
    throw new Error(
      `Bilibili search failed: ${String(response.code ?? 'unknown')} ${stringValue(response.message) ?? ''}`.trim(),
    );
  }

  const data = isRecord(response.data) ? response.data : {};
  if (stringValue(data.v_voucher)) {
    throw new Error('Bilibili 返回风控 voucher，当前无 key 采集需要稍后重试或补充 buvid cookie');
  }

  return Array.isArray(data.result) ? (data.result as BilibiliVideoResult[]) : [];
}

function resultsFromFallbackResponse(response: BilibiliResponse): BilibiliVideoResult[] {
  if (numberValue(response.code) !== 0) {
    throw new Error(
      `Bilibili fallback search failed: ${String(response.code ?? 'unknown')} ${stringValue(response.message) ?? ''}`.trim(),
    );
  }

  const data = isRecord(response.data) ? response.data : {};
  if (stringValue(data.v_voucher)) {
    throw new Error('Bilibili 返回风控 voucher，当前无 key 采集需要稍后重试或补充 buvid cookie');
  }

  const sections = Array.isArray(data.result) ? data.result : [];
  const videos: BilibiliVideoResult[] = [];

  for (const section of sections) {
    if (!isRecord(section) || stringValue(section.result_type) !== 'video') {
      continue;
    }

    if (Array.isArray(section.data)) {
      videos.push(...(section.data as BilibiliVideoResult[]));
    }
  }

  return videos;
}

function isVoucherError(error: unknown): boolean {
  return error instanceof Error && error.message.includes('Bilibili 返回风控 voucher');
}

function normalizeBilibiliUrl(result: BilibiliVideoResult): string | undefined {
  const bvid = stringValue(result.bvid);
  if (bvid) {
    return `https://www.bilibili.com/video/${encodeURIComponent(bvid)}`;
  }

  const arcurl = stringValue(result.arcurl);
  return arcurl?.replace(/^http:/, 'https:');
}

function externalId(result: BilibiliVideoResult): string | undefined {
  return stringValue(result.bvid) ?? String(numberValue(result.aid) ?? '');
}

function publishedAt(result: BilibiliVideoResult): string | undefined {
  const timestamp = numberValue(result.pubdate) ?? numberValue(result.senddate);
  return timestamp === undefined ? undefined : new Date(timestamp * 1000).toISOString();
}

function engagement(result: BilibiliVideoResult): Record<string, unknown> {
  const engagementJson: Record<string, unknown> = {};
  const plays = numberValue(result.play);
  const danmaku = numberValue(result.video_review);
  const favorites = numberValue(result.favorites);
  const reviews = numberValue(result.review);
  const author = stringValue(result.author);

  if (plays !== undefined) engagementJson.plays = plays;
  if (danmaku !== undefined) engagementJson.danmaku = danmaku;
  if (favorites !== undefined) engagementJson.favorites = favorites;
  if (reviews !== undefined) engagementJson.reviews = reviews;
  if (author) engagementJson.author = author;

  return engagementJson;
}

function scoreFromEngagement(engagementJson: Record<string, unknown>): number {
  const plays = numberValue(engagementJson.plays) ?? 0;
  const danmaku = numberValue(engagementJson.danmaku) ?? 0;
  const favorites = numberValue(engagementJson.favorites) ?? 0;
  const reviews = numberValue(engagementJson.reviews) ?? 0;
  return plays + danmaku * 5 + favorites * 8 + reviews * 5;
}

export function createBilibiliCollector(deps: BilibiliCollectorDeps = {}): SourceCollector {
  const defaultSession = deps.signParams && deps.requestJson
    ? undefined
    : createDefaultBilibiliSession(deps.fetchImpl);
  const signParams = deps.signParams ?? defaultSession!.sign;
  const requestJson = deps.requestJson ?? defaultSession!.requestJson;
  const resetSession = deps.resetSession ?? defaultSession?.reset;

  return {
    platform: 'bilibili',
    async collect(input): Promise<SourceCollectResult> {
      const keyword = input.keyword?.value.trim();
      if (!keyword) {
        return { items: [], nextCursor: input.source.cursorJson };
      }

      const config = input.source.configJson;
      const recentHours = configuredRealtimeWindowHours(config, input.recentHours);
      const pages = configuredPages(config);
      const maxResults = configuredMaxResults(config);
      const order = stringValue(config.order) ?? 'totalrank';
      const searchType = stringValue(config.searchType) ?? 'video';
      const duration = String(positiveInteger(config.duration, 0));
      const tids = String(positiveInteger(config.tids, 0));
      const queries = queryTemplates(config).map((template) =>
        renderQuery(template, keyword, recentHours),
      );
      const seen = new Set<string>();
      const items: RawCandidate[] = [];

      for (const query of queries) {
        for (let page = 1; page <= pages && items.length < maxResults; page += 1) {
          const params = {
            search_type: searchType,
            keyword: query,
            order,
            duration,
            tids,
            page: String(page),
          };
          let signed = await signParams(params);
          let response = asResponse(await requestJson(urlWithParams(signed)));
          let results: BilibiliVideoResult[];

          try {
            results = resultsFromResponse(response);
          } catch (error) {
            if (!isVoucherError(error)) {
              throw error;
            }

            if (resetSession) {
              await resetSession();
              signed = await signParams(params);
              response = asResponse(await requestJson(urlWithParams(signed)));

              try {
                results = resultsFromResponse(response);
              } catch (retryError) {
                if (!isVoucherError(retryError)) {
                  throw retryError;
                }

                try {
                  results = resultsFromFallbackResponse(
                    asResponse(await requestJson(fallbackUrl(query, page))),
                  );
                } catch {
                  throw retryError;
                }
              }
            } else {
              try {
                results = resultsFromFallbackResponse(
                  asResponse(await requestJson(fallbackUrl(query, page))),
                );
              } catch {
                throw error;
              }
            }
          }

          for (const result of results) {
            if (items.length >= maxResults) {
              break;
            }

            const title = stripHtml(stringValue(result.title) ?? '');
            const url = normalizeBilibiliUrl(result);
            const id = externalId(result);
            if (!title || !url || !id) {
              continue;
            }

            const content = stripHtml(stringValue(result.description) ?? '');
            const tags = stringValue(result.tag);
            if (!hasKeywordSignal([title, content, url], keyword)) {
              continue;
            }

            const normalizedPublishedAt = publishedAt(result);
            if (!isFreshPublishedAt(normalizedPublishedAt, input.now, recentHours)) {
              continue;
            }

            const key = dedupeKey(url);
            if (seen.has(key)) {
              continue;
            }
            seen.add(key);

            const engagementJson = engagement(result);
            items.push({
              sourceId: input.source.id,
              sourceType: input.source.type,
              platform: 'bilibili',
              authorityLevel: input.source.authorityLevel,
              externalId: id,
              engagementJson,
              url,
              title,
              content,
              publishedAt: normalizedPublishedAt,
              collectedAt: input.now.toISOString(),
              score: scoreFromEngagement(engagementJson),
              rawJson: {
                ...(isRecord(result) ? result : {}),
                provider: 'bilibili',
                query,
                keywordId: input.keyword?.id,
                keywordValue: keyword,
              },
            });
          }
        }
      }

      return {
        items,
        nextCursor: { lastQueryAt: input.now.toISOString() },
      };
    },
  };
}
