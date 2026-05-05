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
import type { SearchArticle } from '../../shared/types';

interface ArticlesPanelProps {
  articles: SearchArticle[];
  query: string;
  onSearch: (query: string) => void | Promise<void>;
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

export function ArticlesPanel({ articles, query, onSearch }: ArticlesPanelProps) {
  const [searchValue, setSearchValue] = useState(query);
  const [searching, setSearching] = useState(false);
  const searchInFlightRef = useRef(false);

  useEffect(() => {
    setSearchValue(query);
  }, [query]);

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (searchInFlightRef.current) return;

    searchInFlightRef.current = true;
    setSearching(true);
    try {
      await onSearch(searchValue.trim());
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
