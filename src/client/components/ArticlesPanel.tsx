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
import { fetchArticleDetail, type ArticleQueryOptions, type FacetResponse } from '../api';
import type { Keyword, SearchArticle, SearchArticleDetail } from '../../shared/types';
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
  facets?: FacetResponse;
  totalCount?: number;
  allTotalCount?: number;
  hiddenByKeywordCount?: number;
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
  { value: 'relevance', label: '相关性最高', tone: 'green', hint: '标题与正文命中优先' },
  { value: 'authority', label: '权威优先', tone: 'violet', hint: '来源权威度优先' },
  { value: 'freshness', label: '新鲜度优先', tone: 'amber', hint: '更适合抢先分享' },
  { value: 'platform', label: '平台名称', tone: 'cyan' },
];

const articleScopeOptions: SignalSelectOption[] = [
  { value: 'all', label: '标题和正文', tone: 'muted' },
  { value: 'title', label: '仅标题', tone: 'green', hint: '减少正文噪声' },
];

const freshnessOptions: SignalSelectOption[] = [
  { value: '', label: '全部新鲜度', tone: 'muted' },
  { value: 'fresh', label: '新鲜', tone: 'green' },
  { value: 'late', label: '延迟', tone: 'amber' },
  { value: 'stale', label: '过期', tone: 'red' },
  { value: 'unknown', label: '未知', tone: 'muted' },
];

const actionOptions: SignalSelectOption[] = [
  { value: '', label: '全部状态', tone: 'muted' },
  { value: 'saved', label: '已收藏', tone: 'green' },
  { value: 'read', label: '已读', tone: 'cyan' },
  { value: 'ignored', label: '已忽略', tone: 'red' },
];

const defaultArticleFilters: ArticleQueryOptions = {};

function keywordOptions(keywords: Keyword[]): SignalSelectOption[] {
  const values = Array.from(
    new Set(
      keywords
        .filter((item) => item.enabled)
        .map((item) => item.value.trim())
        .filter(Boolean),
    ),
  );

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

function articleScopeLabel(scope: ArticleQueryOptions['scope']): string {
  return scope === 'title' ? '仅标题' : '标题和正文';
}

function articleFreshnessLabel(value: string): string {
  if (value === 'fresh') return '新鲜';
  if (value === 'late') return '延迟';
  if (value === 'stale') return '过期';
  return '未知';
}

function articleActionLabel(value: string): string {
  if (value === 'saved') return '已收藏';
  if (value === 'read') return '已读';
  return '已忽略';
}

function articleSortLabel(sortValue: ArticleQueryOptions['sort']): string {
  const option = articleSortOptions.find((item) => item.value === (sortValue ?? 'collected'));
  return option?.label ?? '最新采集';
}

function articleResultSummary(
  articles: SearchArticle[],
  filters: ArticleQueryOptions,
  totalCount: number,
  hiddenByKeywordCount = 0,
): string {
  const start = articles.length > 0 ? (filters.offset ?? 0) + 1 : 0;
  const end = articles.length > 0 ? start + articles.length - 1 : 0;
  const parts = [`显示 ${start}-${end} / ${totalCount} 篇文章`];

  if (hiddenByKeywordCount > 0) {
    parts.push(
      filters.keywordVisibility === 'all'
        ? `包含 ${hiddenByKeywordCount} 篇已关闭关键词历史`
        : `另有 ${hiddenByKeywordCount} 篇已关闭关键词历史`,
    );
  }

  if (filters.q?.trim()) {
    parts.push(`搜索 “${filters.q.trim()}”`);
  }

  if (filters.scope === 'title') {
    parts.push('仅标题');
  }

  parts.push(`按${articleSortLabel(filters.sort)}排序`);
  return parts.join('，');
}

export function ArticlesPanel({
  articles,
  allTotalCount,
  filters = defaultArticleFilters,
  hiddenByKeywordCount = 0,
  keywords = [],
  query,
  onSearch,
  onSetAction,
  totalCount,
}: ArticlesPanelProps) {
  const [searchValue, setSearchValue] = useState(filters.q ?? query);
  const [scope, setScope] = useState(filters.scope ?? 'all');
  const [sourceGroup, setSourceGroup] = useState(filters.sourceGroup?.toString() ?? '');
  const [keywordValue, setKeywordValue] = useState(filters.keywordValue ?? '');
  const [freshnessStatus, setFreshnessStatus] = useState(filters.freshnessStatus?.toString() ?? '');
  const [action, setAction] = useState(filters.action?.toString() ?? '');
  const [sort, setSort] = useState(filters.sort ?? '');
  const [includeDisabledKeywords, setIncludeDisabledKeywords] = useState(
    filters.keywordVisibility === 'all',
  );
  const [searching, setSearching] = useState(false);
  const [expandedArticleIds, setExpandedArticleIds] = useState<Set<string>>(() => new Set());
  const [articleDetails, setArticleDetails] = useState<Record<string, SearchArticleDetail>>({});
  const [detailLoadingIds, setDetailLoadingIds] = useState<Set<string>>(() => new Set());
  const [detailErrors, setDetailErrors] = useState<Record<string, string | undefined>>({});
  const searchInFlightRef = useRef(false);

  useEffect(() => {
    setSearchValue(filters.q ?? query);
    setScope(filters.scope ?? 'all');
    setSourceGroup(filters.sourceGroup?.toString() ?? '');
    setKeywordValue(filters.keywordValue ?? '');
    setFreshnessStatus(filters.freshnessStatus?.toString() ?? '');
    setAction(filters.action?.toString() ?? '');
    setSort(filters.sort ?? '');
    setIncludeDisabledKeywords(filters.keywordVisibility === 'all');
  }, [filters, query]);

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (searchInFlightRef.current) return;

    searchInFlightRef.current = true;
    setSearching(true);
    try {
      await onSearch({
        q: searchValue.trim() || undefined,
        scope: scope === 'title' ? 'title' : undefined,
        sourceGroup: sourceGroup ? sourceGroup as ArticleQueryOptions['sourceGroup'] : undefined,
        keywordValue: keywordValue || undefined,
        freshnessStatus: freshnessStatus ? freshnessStatus as ArticleQueryOptions['freshnessStatus'] : undefined,
        action: action ? action as ArticleQueryOptions['action'] : undefined,
        keywordVisibility: includeDisabledKeywords ? 'all' : undefined,
        sort: sort ? sort as ArticleQueryOptions['sort'] : undefined,
        direction: sort ? 'desc' : undefined,
      });
    } finally {
      searchInFlightRef.current = false;
      setSearching(false);
    }
  }

  async function toggleExpandedArticle(article: SearchArticle) {
    const willExpand = !expandedArticleIds.has(article.id);
    setExpandedArticleIds((current) => {
      const next = new Set(current);
      if (next.has(article.id)) {
        next.delete(article.id);
      } else {
        next.add(article.id);
      }
      return next;
    });

    if (!willExpand || articleDetails[article.id]) {
      return;
    }

    setDetailLoadingIds((current) => new Set(current).add(article.id));
    setDetailErrors((current) => ({ ...current, [article.id]: undefined }));

    try {
      const detail = await fetchArticleDetail(article.id);
      setArticleDetails((current) => ({ ...current, [article.id]: detail }));
    } catch {
      setDetailErrors((current) => ({ ...current, [article.id]: '正文加载失败' }));
    } finally {
      setDetailLoadingIds((current) => {
        const next = new Set(current);
        next.delete(article.id);
        return next;
      });
    }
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

  function syncSearchControls(nextFilters: ArticleQueryOptions) {
    setSearchValue(nextFilters.q ?? '');
    setScope(nextFilters.scope ?? 'all');
    setSourceGroup(nextFilters.sourceGroup?.toString() ?? '');
    setKeywordValue(nextFilters.keywordValue ?? '');
    setFreshnessStatus(nextFilters.freshnessStatus?.toString() ?? '');
    setAction(nextFilters.action?.toString() ?? '');
    setSort(nextFilters.sort ?? '');
    setIncludeDisabledKeywords(nextFilters.keywordVisibility === 'all');
  }

  function applyArticleFilterPatch(nextFilters: ArticleQueryOptions) {
    syncSearchControls(nextFilters);
    void onSearch(nextFilters);
  }

  function removeArticleFilter(key: keyof ArticleQueryOptions) {
    const nextFilters: ArticleQueryOptions = { ...filters };
    delete nextFilters[key];
    applyArticleFilterPatch(nextFilters);
  }

  function clearArticleFilters() {
    applyArticleFilterPatch({ sort: 'collected', direction: 'desc' });
  }

  const activeFilterChips: Array<{ key: keyof ArticleQueryOptions; label: string }> = [];
  if (filters.q?.trim()) {
    activeFilterChips.push({ key: 'q', label: `搜索 ${filters.q.trim()}` });
  }
  if (filters.scope === 'title') {
    activeFilterChips.push({ key: 'scope', label: `范围 ${articleScopeLabel(filters.scope)}` });
  }
  if (typeof filters.sourceGroup === 'string') {
    activeFilterChips.push({
      key: 'sourceGroup',
      label: `平台 ${sourcePlatformGroupDefinition(filters.sourceGroup).label}`,
    });
  }
  if (filters.keywordValue?.trim()) {
    activeFilterChips.push({ key: 'keywordValue', label: `关键字 ${filters.keywordValue.trim()}` });
  }
  if (typeof filters.freshnessStatus === 'string') {
    activeFilterChips.push({
      key: 'freshnessStatus',
      label: `新鲜度 ${articleFreshnessLabel(filters.freshnessStatus)}`,
    });
  }
  if (typeof filters.action === 'string') {
    activeFilterChips.push({
      key: 'action',
      label: `状态 ${articleActionLabel(filters.action)}`,
    });
  }
  if (filters.keywordVisibility === 'all') {
    activeFilterChips.push({ key: 'keywordVisibility', label: '包含已关闭关键词' });
  }

  const resolvedTotalCount = totalCount ?? articles.length;
  const resolvedHiddenByKeywordCount =
    hiddenByKeywordCount || Math.max(0, (allTotalCount ?? resolvedTotalCount) - resolvedTotalCount);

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
            id="article-filter-scope"
            label="搜索范围"
            onChange={(nextScope) => setScope(nextScope === 'title' ? 'title' : 'all')}
            options={articleScopeOptions}
            value={scope}
          />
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
            id="article-filter-freshness"
            label="文章新鲜度"
            onChange={setFreshnessStatus}
            options={freshnessOptions}
            value={freshnessStatus}
          />
          <SignalSelect
            id="article-filter-action"
            label="文章状态"
            onChange={setAction}
            options={actionOptions}
            value={action}
          />
          <SignalSelect
            id="article-filter-sort"
            label="文章排序"
            onChange={setSort}
            options={articleSortOptions}
            value={sort}
          />
          <label className="filter-toggle">
            <input
              checked={includeDisabledKeywords}
              onChange={(event) => setIncludeDisabledKeywords(event.target.checked)}
              type="checkbox"
            />
            <span>包含已关闭关键词文章</span>
          </label>
          <button className="console-button" disabled={searching} type="submit">
            <Search aria-hidden="true" size={17} />
            应用文章筛选
          </button>
        </div>
      </form>

      <div className="result-toolbar" aria-label="文章结果概览">
        <p className="result-summary" role="status">
          {articleResultSummary(articles, filters, resolvedTotalCount, resolvedHiddenByKeywordCount)}
        </p>
        {activeFilterChips.length > 0 ? (
          <div className="active-filter-chips" aria-label="当前文章筛选">
            {activeFilterChips.map((chip) => (
              <button
                className="filter-chip"
                key={`${chip.key}-${chip.label}`}
                onClick={() => removeArticleFilter(chip.key)}
                type="button"
              >
                移除筛选：{chip.label}
              </button>
            ))}
            <button className="filter-chip filter-chip--clear" onClick={clearArticleFilters} type="button">
              清空文章筛选
            </button>
          </div>
        ) : null}
      </div>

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
            const articleDetail = articleDetails[article.id];
            const loadingDetail = detailLoadingIds.has(article.id);
            const detailError = detailErrors[article.id];
            const engagementText = engagementLabel(article.engagementSummary);
            const missingText = enrichmentMissingLabel(article.enrichment);
            const enrichmentPublishedAt = article.enrichment?.publishedAt;
            const publishedAtSource = article.enrichment?.publishedAtSource;
            const fullText =
              articleDetail?.enrichment?.fullText ??
              articleDetail?.enrichment?.fullTextPreview ??
              article.enrichment?.fullTextPreview;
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
                    onClick={() => void toggleExpandedArticle(article)}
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
                    {loadingDetail ? (
                      <p className="article-card__missing">正在加载正文</p>
                    ) : null}
                    {detailError ? (
                      <p className="article-card__missing">{detailError}</p>
                    ) : null}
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
                    {fullText ? (
                      <p className="article-card__fulltext">
                        {fullText}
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
