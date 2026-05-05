import {
  Clock3,
  ExternalLink,
  Gauge,
  Newspaper,
  RadioTower,
  Search,
  Tag,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ArticleQueryOptions } from '../api';
import type { SearchArticle } from '../../shared/types';
import { CardSpotlight } from './ui/aceternity';
import { SignalSelect, type SignalSelectOption } from './ui/SignalSelect';

interface ArticlesPanelProps {
  articles: SearchArticle[];
  query: string;
  filters?: ArticleQueryOptions;
  onSearch: (filters: ArticleQueryOptions) => void | Promise<void>;
}

const articlePlatformOptions: SignalSelectOption[] = [
  { value: '', label: '全部平台', tone: 'muted' },
  { value: 'rss', label: 'RSS', tone: 'cyan' },
  { value: 'hacker_news', label: 'Hacker News', tone: 'amber' },
  { value: 'search_rss', label: '搜索 RSS', tone: 'cyan' },
  { value: 'x', label: 'X/Twitter', tone: 'hot' },
  { value: 'bilibili', label: 'Bilibili', tone: 'hot' },
  { value: 'weibo_hot', label: '微博热搜', tone: 'red' },
];

const articleSortOptions: SignalSelectOption[] = [
  { value: '', label: '默认排序', tone: 'muted' },
  { value: 'collected', label: '最新采集', tone: 'cyan', hint: '最新进入缓存' },
  { value: 'published', label: '最新发布', tone: 'green', hint: '发布时间优先' },
  { value: 'score', label: '分数最高', tone: 'hot', hint: '传播分优先' },
  { value: 'authority', label: '权威优先', tone: 'violet', hint: '来源权威度优先' },
  { value: 'freshness', label: '新鲜度优先', tone: 'amber', hint: '更适合抢先分享' },
  { value: 'platform', label: '平台名称', tone: 'cyan' },
];

function isSafeArticleUrl(url: string) {
  try {
    const articleUrl = new URL(url);
    return articleUrl.protocol === 'http:' || articleUrl.protocol === 'https:';
  } catch {
    return false;
  }
}

function getArticleHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function ArticlesPanel({
  articles,
  filters = {},
  query,
  onSearch,
}: ArticlesPanelProps) {
  const [searchValue, setSearchValue] = useState(filters.q ?? query);
  const [platform, setPlatform] = useState(filters.platform?.toString() ?? '');
  const [sort, setSort] = useState(filters.sort ?? '');
  const [searching, setSearching] = useState(false);
  const searchInFlightRef = useRef(false);

  useEffect(() => {
    setSearchValue(filters.q ?? query);
    setPlatform(filters.platform?.toString() ?? '');
    setSort(filters.sort ?? '');
  }, [filters, query]);

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (searchInFlightRef.current) return;

    searchInFlightRef.current = true;
    setSearching(true);
    try {
      await onSearch({
        q: searchValue.trim() || undefined,
        platform: platform ? platform as ArticleQueryOptions['platform'] : undefined,
        sort: sort ? sort as ArticleQueryOptions['sort'] : undefined,
        direction: sort ? 'desc' : undefined,
      });
    } finally {
      searchInFlightRef.current = false;
      setSearching(false);
    }
  }

  return (
    <section className="panel articles-panel" aria-label="文章索引">
      <div className="panel-heading">
        <span className="panel-heading__kicker">
          <Newspaper aria-hidden="true" size={16} />
          ARTICLE INDEX
        </span>
        <h2>搜索文章</h2>
      </div>

      <form className="article-search" onSubmit={handleSearch}>
        <label className="field-label" htmlFor="article-search">
          搜索文章
        </label>
        <div className="control-row">
          <input
            className="deck-input"
            id="article-search"
            onChange={(event) => setSearchValue(event.target.value)}
            placeholder="搜索模型、产品、公司、观点或链接"
            type="search"
            value={searchValue}
          />
          <button className="console-button" disabled={searching} type="submit">
            <Search aria-hidden="true" size={17} />
            搜索
          </button>
        </div>
        <div className="filter-toolbar filter-toolbar--inline">
          <SignalSelect
            id="article-filter-platform"
            label="文章平台"
            onChange={setPlatform}
            options={articlePlatformOptions}
            value={platform}
          />
          <SignalSelect
            id="article-filter-sort"
            label="文章排序"
            onChange={setSort}
            options={articleSortOptions}
            value={sort}
          />
          <button className="console-button" disabled={searching} type="submit">
            <Search aria-hidden="true" size={17} />
            应用文章筛选
          </button>
        </div>
      </form>

      {articles.length === 0 ? (
        <div className="article-empty" role="status">
          {query ? '没有找到相关文章' : '暂无搜索文章'}
        </div>
      ) : (
        <div className="article-list">
          {articles.map((article) => {
            const isSafeUrl = isSafeArticleUrl(article.url);
            const host = getArticleHost(article.url);
            const sourceLabel =
              article.sourceName ?? article.sourceId ?? article.platform ?? '未关联来源';

            return (
              <CardSpotlight
                className="article-card"
                color="rgba(62, 229, 143, 0.12)"
                key={article.id}
                radius={360}
              >
                <div className="article-card__header">
                  <div>
                    <div className="article-card__source-stack">
                      <span className="article-card__source">
                        <RadioTower aria-hidden="true" size={15} />
                        扫描来源：{sourceLabel}
                      </span>
                      <span className="article-card__host">
                        <ExternalLink aria-hidden="true" size={15} />
                        网页来源：{host}
                      </span>
                    </div>
                    <h3>
                      {isSafeUrl ? (
                        <a href={article.url} rel="noopener noreferrer" target="_blank">
                          {article.title}
                        </a>
                      ) : (
                        article.title
                      )}
                    </h3>
                  </div>
                  {article.keywordValue ? (
                    <span className="article-card__keyword">
                      <Tag aria-hidden="true" size={14} />
                      {article.keywordValue}
                    </span>
                  ) : null}
                </div>

                <p>{article.summary}</p>

                <div className="article-card__meta">
                  <span>
                    <Clock3 aria-hidden="true" size={14} />
                    {article.publishedAt ?? article.collectedAt}
                  </span>
                  {article.platform ? (
                    <span className="source-platform">{article.platform}</span>
                  ) : null}
                  <span>
                    <Gauge aria-hidden="true" size={14} />
                    传播分 {article.score.toFixed(2)}
                  </span>
                  {isSafeUrl ? (
                    <a
                      className="article-card__open"
                      href={article.url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      打开原文
                      <ExternalLink aria-hidden="true" size={14} />
                    </a>
                  ) : null}
                </div>
              </CardSpotlight>
            );
          })}
        </div>
      )}
    </section>
  );
}
