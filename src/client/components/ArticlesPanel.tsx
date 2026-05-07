import {
  ArchiveX,
  Bookmark,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock3,
  Copy,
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
  copyArticleSummary,
  engagementLabel,
  enrichmentMissingLabel,
} from '../signalFormat';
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
  onSetAction?: (input: {
    targetType: 'raw_item';
    targetId: string;
    action: 'read' | 'saved' | 'ignored';
    enabled: boolean;
  }) => void | Promise<void>;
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

function articleDestinationUrl(article: SearchArticle): string {
  return article.enrichment?.canonicalUrl ?? article.enrichment?.resolvedUrl ?? article.url;
}

function articleDecisionSummary(article: SearchArticle): string {
  const summary = article.summary.trim();
  if (summary && summary !== '暂无摘要') {
    return summary;
  }

  return article.enrichment?.fullTextPreview ?? article.summary;
}

export function ArticlesPanel({
  articles,
  filters = defaultArticleFilters,
  keywords = [],
  query,
  onSearch,
  onSetAction,
}: ArticlesPanelProps) {
  const [searchValue, setSearchValue] = useState(filters.q ?? query);
  const [sourceGroup, setSourceGroup] = useState(filters.sourceGroup?.toString() ?? '');
  const [keywordValue, setKeywordValue] = useState(filters.keywordValue ?? '');
  const [sort, setSort] = useState(filters.sort ?? '');
  const [searching, setSearching] = useState(false);
  const [expandedArticleIds, setExpandedArticleIds] = useState<Set<string>>(() => new Set());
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

  function toggleExpandedArticle(id: string) {
    setExpandedArticleIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function handleSetAction(
    article: SearchArticle,
    action: 'read' | 'saved' | 'ignored',
  ) {
    const enabled = !(article.actionState?.[action] ?? false);
    await onSetAction?.({
      targetType: 'raw_item',
      targetId: article.id,
      action,
      enabled,
    });
  }

  async function handleCopyArticle(article: SearchArticle) {
    try {
      await navigator.clipboard?.writeText(copyArticleSummary(article));
    } catch {
      // Clipboard access can be denied outside secure contexts or without permission.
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
            const destinationUrl = articleDestinationUrl(article);
            const isSafeUrl = isSafeArticleUrl(destinationUrl);
            const expanded = expandedArticleIds.has(article.id);
            const engagementText = engagementLabel(article.engagementSummary);
            const missingText = enrichmentMissingLabel(article.enrichment);
            const enrichmentPublishedAt = article.enrichment?.publishedAt;
            const publishedAtSource = article.enrichment?.publishedAtSource;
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
                      <span className="article-card__source">
                        {article.sourceName ?? platformDefinition.label}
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
                        <a href={destinationUrl} rel="noopener noreferrer" target="_blank">
                          {article.title}
                        </a>
                      ) : (
                        article.title
                      )}
                    </h3>
                  </div>
                  <div className="article-card__actions" aria-label="文章动作">
                    <button
                      aria-label={`标记已读文章：${article.title}`}
                      aria-pressed={article.actionState?.read ?? false}
                      className={`icon-action-button${article.actionState?.read ? ' icon-action-button--active' : ''}`}
                      onClick={() => void handleSetAction(article, 'read')}
                      title="已读"
                      type="button"
                    >
                      <CheckCheck aria-hidden="true" size={16} />
                    </button>
                    <button
                      aria-label={`收藏文章：${article.title}`}
                      aria-pressed={article.actionState?.saved ?? false}
                      className={`icon-action-button${article.actionState?.saved ? ' icon-action-button--active' : ''}`}
                      onClick={() => void handleSetAction(article, 'saved')}
                      title="收藏"
                      type="button"
                    >
                      <Bookmark aria-hidden="true" size={16} />
                    </button>
                    <button
                      aria-label={`忽略文章：${article.title}`}
                      aria-pressed={article.actionState?.ignored ?? false}
                      className={`icon-action-button icon-action-button--danger${article.actionState?.ignored ? ' icon-action-button--active' : ''}`}
                      onClick={() => void handleSetAction(article, 'ignored')}
                      title="忽略"
                      type="button"
                    >
                      <ArchiveX aria-hidden="true" size={16} />
                    </button>
                    <button
                      aria-label={`复制摘要：${article.title}`}
                      className="icon-action-button"
                      onClick={() => void handleCopyArticle(article)}
                      title="复制摘要"
                      type="button"
                    >
                      <Copy aria-hidden="true" size={16} />
                    </button>
                  </div>
                </div>

                <p>{articleDecisionSummary(article)}</p>

                <div className="article-card__meta">
                  {article.publishedAt ? (
                    <span>
                      <Clock3 aria-hidden="true" size={14} />
                      发布 {article.publishedAt}
                    </span>
                  ) : null}
                  <span>
                    <Clock3 aria-hidden="true" size={14} />
                    抓取 {article.collectedAt}
                  </span>
                  <span>
                    <Gauge aria-hidden="true" size={14} />
                    传播分 {article.score.toFixed(2)}
                  </span>
                  {engagementText ? (
                    <span>
                      <Gauge aria-hidden="true" size={14} />
                      {engagementText}
                    </span>
                  ) : null}
                  <button
                    aria-expanded={expanded}
                    className="article-card__open"
                    onClick={() => toggleExpandedArticle(article.id)}
                    type="button"
                  >
                    {expanded ? (
                      <ChevronUp aria-hidden="true" size={14} />
                    ) : (
                      <ChevronDown aria-hidden="true" size={14} />
                    )}
                    {expanded ? '折叠详情' : '展开详情'}
                  </button>
                  {isSafeUrl ? (
                    <a
                      className="article-card__open"
                      href={destinationUrl}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      打开原文
                      <ExternalLink aria-hidden="true" size={14} />
                    </a>
                  ) : null}
                </div>

                {expanded ? (
                  <div className="article-card__details">
                    {article.enrichment?.author ? (
                      <span>
                        <strong>作者</strong>
                        <span>{article.enrichment.author}</span>
                      </span>
                    ) : null}
                    {article.enrichment?.siteName ? (
                      <span>
                        <strong>站点</strong>
                        <span>{article.enrichment.siteName}</span>
                      </span>
                    ) : null}
                    {enrichmentPublishedAt ? (
                      <span>
                        <strong>来源发布时间</strong>
                        <span>{enrichmentPublishedAt}</span>
                      </span>
                    ) : null}
                    {publishedAtSource ? (
                      <span>
                        <strong>发布时间来源</strong>
                        <span>{publishedAtSource}</span>
                      </span>
                    ) : null}
                    {article.enrichment?.fetchedAt ? (
                      <span>
                        <strong>补采时间</strong>
                        <span>{article.enrichment.fetchedAt}</span>
                      </span>
                    ) : null}
                    {article.enrichment?.fullTextPreview ? (
                      <p className="article-card__fulltext">
                        {article.enrichment.fullTextPreview}
                      </p>
                    ) : null}
                    {missingText ? (
                      <p className="article-card__missing">{missingText}</p>
                    ) : null}
                  </div>
                ) : null}
              </CardSpotlight>
            );
          })}
        </div>
      )}
    </section>
  );
}
