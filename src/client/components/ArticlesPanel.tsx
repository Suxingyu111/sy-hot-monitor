import {
  Clock3,
  ExternalLink,
  Gauge,
  Newspaper,
  Search,
  Tag,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ArticleQueryOptions } from '../api';
import type { Keyword, SearchArticle } from '../../shared/types';
import {
  filterableSourcePlatformGroupDefinitions,
  sourceDisplayGroupFor,
  sourcePlatformGroupDefinition,
  type SourcePlatformGroupDefinition,
} from '../../shared/sourceDisplay';
import { SourcePlatformLogo } from './SourcePlatformLogo';
import { CardSpotlight } from './ui/aceternity';
import { SignalSelect, type SignalSelectOption } from './ui/SignalSelect';

interface ArticlesPanelProps {
  articles: SearchArticle[];
  query: string;
  filters?: ArticleQueryOptions;
  keywords?: Keyword[];
  onSearch: (filters: ArticleQueryOptions) => void | Promise<void>;
}

const articlePlatformOptions: SignalSelectOption[] = [
  { value: '', label: '全部平台', tone: 'muted' },
  ...filterableSourcePlatformGroupDefinitions.map((definition: SourcePlatformGroupDefinition) => ({
    iconUrl: definition.logoUrl,
    value: definition.id,
    label: definition.label,
    tone: definition.tone,
  })),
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

const defaultArticleFilters: ArticleQueryOptions = {};

function keywordOptions(keywords: Keyword[]): SignalSelectOption[] {
  const values = Array.from(new Set(keywords.map((item) => item.value.trim()).filter(Boolean)));

  return [
    { value: '', label: '全部关键字', tone: 'muted' },
    ...values.map((value): SignalSelectOption => ({
      value,
      label: value,
      tone: 'green',
    })),
  ];
}

function isSafeArticleUrl(url: string) {
  try {
    const articleUrl = new URL(url);
    return articleUrl.protocol === 'http:' || articleUrl.protocol === 'https:';
  } catch {
    return false;
  }
}

export function ArticlesPanel({
  articles,
  filters = defaultArticleFilters,
  keywords = [],
  query,
  onSearch,
}: ArticlesPanelProps) {
  const [searchValue, setSearchValue] = useState(filters.q ?? query);
  const [sourceGroup, setSourceGroup] = useState(filters.sourceGroup?.toString() ?? '');
  const [keywordValue, setKeywordValue] = useState(filters.keywordValue ?? '');
  const [sort, setSort] = useState(filters.sort ?? '');
  const [searching, setSearching] = useState(false);
  const searchInFlightRef = useRef(false);

  useEffect(() => {
    setSearchValue(filters.q ?? query);
    setSourceGroup(filters.sourceGroup?.toString() ?? '');
    setKeywordValue(filters.keywordValue ?? '');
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
        sourceGroup: sourceGroup ? sourceGroup as ArticleQueryOptions['sourceGroup'] : undefined,
        keywordValue: keywordValue || undefined,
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
            onChange={setSourceGroup}
            options={articlePlatformOptions}
            value={sourceGroup}
          />
          <SignalSelect
            id="article-filter-keyword"
            label="文章关键字"
            onChange={setKeywordValue}
            options={keywordOptions(keywords)}
            value={keywordValue}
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
            const platformGroup = sourceDisplayGroupFor({
              name: article.sourceName,
              platform: article.platform,
              url: article.url,
            });
            const platformDefinition = sourcePlatformGroupDefinition(platformGroup);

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
                      <span
                        aria-label={`平台：${platformDefinition.label}`}
                        className={`source-platform-badge source-platform-badge--${platformDefinition.tone}`}
                        title={platformDefinition.label}
                      >
                        <SourcePlatformLogo group={platformGroup} />
                      </span>
                      {article.keywordValue ? (
                        <span className="article-card__keyword">
                          <Tag aria-hidden="true" size={14} />
                          {article.keywordValue}
                        </span>
                      ) : null}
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
                </div>

                <p>{article.summary}</p>

                <div className="article-card__meta">
                  <span>
                    <Clock3 aria-hidden="true" size={14} />
                    {article.publishedAt ?? article.collectedAt}
                  </span>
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
