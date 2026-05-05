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

interface ArticlesPanelProps {
  articles: SearchArticle[];
  query: string;
  filters?: ArticleQueryOptions;
  onSearch: (filters: ArticleQueryOptions) => void | Promise<void>;
}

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
            placeholder="标题、正文、链接或关键词"
            type="search"
            value={searchValue}
          />
          <button className="console-button" disabled={searching} type="submit">
            <Search aria-hidden="true" size={17} />
            搜索
          </button>
        </div>
        <div className="filter-toolbar filter-toolbar--inline">
          <label className="filter-field" htmlFor="article-filter-platform">
            <span>文章平台</span>
            <select
              className="deck-select"
              id="article-filter-platform"
              onChange={(event) => setPlatform(event.target.value)}
              value={platform}
            >
              <option value="">全部平台</option>
              <option value="rss">RSS</option>
              <option value="github">GitHub</option>
              <option value="hacker_news">Hacker News</option>
              <option value="tavily">Tavily</option>
              <option value="search_rss">搜索 RSS</option>
              <option value="x">X/Twitter</option>
              <option value="bilibili">Bilibili</option>
              <option value="weibo_hot">微博热搜</option>
            </select>
          </label>
          <label className="filter-field" htmlFor="article-filter-sort">
            <span>文章排序</span>
            <select
              className="deck-select"
              id="article-filter-sort"
              onChange={(event) => setSort(event.target.value)}
              value={sort}
            >
              <option value="">默认排序</option>
              <option value="collected">最新采集</option>
              <option value="published">最新发布</option>
              <option value="score">分数最高</option>
              <option value="authority">权威优先</option>
              <option value="freshness">新鲜度优先</option>
              <option value="platform">平台名称</option>
            </select>
          </label>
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
              <article className="article-card" key={article.id}>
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
                    {article.score.toFixed(2)}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
