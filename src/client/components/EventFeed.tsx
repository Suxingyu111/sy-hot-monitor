import {
  ArchiveX,
  Bookmark,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock3,
  ExternalLink,
  Flame,
  Gauge,
  Link2,
  RadioTower,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { fetchArticleDetail, type EventQueryOptions, type FacetResponse } from '../api';
import type {
  EventEvidence,
  HotEvent,
  Keyword,
  SearchArticleDetail,
  SourcePlatformGroup,
  UserActionKind,
} from '../../shared/types';
import {
  filterableSourcePlatformGroupDefinitions,
  sourceDisplayGroupFor,
  sourcePlatformGroupDefinition,
  type SourcePlatformGroupDefinition,
} from '../../shared/sourceDisplay';
import { SourcePlatformLogo } from './SourcePlatformLogo';
import { CardSpotlight } from './ui/aceternity';
import { SignalSelect, type SignalSelectOption } from './ui/SignalSelect';
import { engagementLabel, enrichmentMissingLabel } from '../signalFormat';

interface EventFeedProps {
  events: HotEvent[];
  loading: boolean;
  filters?: EventQueryOptions;
  facets?: FacetResponse;
  totalCount?: number;
  allTotalCount?: number;
  hiddenByKeywordCount?: number;
  keywords?: Keyword[];
  onApplyFilters?: (filters: EventQueryOptions) => void | Promise<void>;
  onSetAction?: (input: {
    targetType: 'event';
    targetId: string;
    action: 'read' | 'saved' | 'ignored';
    enabled: boolean;
  }) => void | Promise<void>;
}

type EventSort = NonNullable<EventQueryOptions['sort']>;

const eventSortOptions: SignalSelectOption[] = [
  { value: 'newest', label: '最新发现', tone: 'cyan', hint: '按首次捕获时间' },
  { value: 'updated', label: '最近更新', tone: 'green', hint: '追踪刚变化的信号' },
  { value: 'heat', label: '热度最高', tone: 'hot', hint: '优先看爆发热点' },
  { value: 'confidence', label: '可信优先', tone: 'green', hint: '减少误报干扰' },
  { value: 'risk', label: '低风险优先', tone: 'amber', hint: '避开假冒高风险' },
  { value: 'notification', label: '通知优先', tone: 'violet', hint: '适合马上分享' },
  { value: 'evidence', label: '来源最多', tone: 'cyan', hint: '来源链更完整' },
];

const confidenceOptions: SignalSelectOption[] = [
  { value: '', label: '全部可信度', tone: 'muted' },
  { value: 'high', label: '高可信', tone: 'green', hint: '优先分享' },
  { value: 'medium', label: '中可信', tone: 'amber', hint: '需要快速判断' },
  { value: 'low', label: '低可信', tone: 'red', hint: '谨慎核验' },
];

const platformOptions: SignalSelectOption[] = [
  { value: '', label: '全部平台', tone: 'muted' },
  ...filterableSourcePlatformGroupDefinitions.map((definition: SourcePlatformGroupDefinition) => ({
    iconUrl: definition.logoUrl,
    value: definition.id,
    label: definition.label,
    tone: definition.tone,
  })),
];

const defaultEventFilters: EventQueryOptions = {};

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

function eventKeywordValues(event: HotEvent): string[] {
  const analysisKeywords = Array.isArray(event.analysisJson.keywords)
    ? event.analysisJson.keywords.filter((value): value is string => typeof value === 'string')
    : [];

  return Array.from(new Set([
    ...event.evidence.map((evidence) => evidence.keywordValue).filter((value): value is string => Boolean(value)),
    ...analysisKeywords,
  ]));
}

function eventPlatformGroups(event: HotEvent): SourcePlatformGroup[] {
  return Array.from(new Set(
    event.evidence.map((evidence) => sourceDisplayGroupFor({
      name: evidence.sourceName ?? evidence.title,
      platform: evidence.sourcePlatform,
      url: evidence.url,
    })),
  ));
}

function isTrustedEvidence(evidence: HotEvent['evidence'][number]): boolean {
  return (
    evidence.authorityLevel === 'official' ||
    evidence.authorityLevel === 'trusted' ||
    evidence.sourceType === 'official'
  );
}

function trustedEvidenceCount(event: HotEvent): number {
  return event.evidence.filter(isTrustedEvidence).length;
}

function evidencePlatformCount(event: HotEvent): number {
  return eventPlatformGroups(event).length;
}

function getRiskLabel(risk: HotEvent['spoofRisk']) {
  if (risk === 'high') return '高风险';
  if (risk === 'medium') return '需核验';
  return '低风险';
}

function getConfidenceLabel(confidenceValue: HotEvent['confidence']) {
  if (confidenceValue === 'high') return '高可信';
  if (confidenceValue === 'medium') return '中可信';
  return '低可信';
}

function eventSortLabel(sortValue: EventQueryOptions['sort']): string {
  const option = eventSortOptions.find((item) => item.value === (sortValue ?? 'newest'));
  return option?.label ?? '最新发现';
}

function eventSourceGroupLabel(group: EventQueryOptions['sourceGroup']): string {
  if (typeof group !== 'string') return '';
  return sourcePlatformGroupDefinition(group as SourcePlatformGroup).label;
}

function eventResultSummary(
  events: HotEvent[],
  filters: EventQueryOptions,
  totalCount: number,
  hiddenByKeywordCount = 0,
): string {
  const start = events.length > 0 ? (filters.offset ?? 0) + 1 : 0;
  const end = events.length > 0 ? start + events.length - 1 : 0;
  const parts = [`显示 ${start}-${end} / ${totalCount} 个热点`];

  if (hiddenByKeywordCount > 0) {
    parts.push(
      filters.keywordVisibility === 'all'
        ? `包含 ${hiddenByKeywordCount} 个已关闭关键词历史`
        : `另有 ${hiddenByKeywordCount} 个已关闭关键词历史`,
    );
  }

  if (filters.q?.trim()) {
    parts.push(`搜索 “${filters.q.trim()}”`);
  }

  parts.push(`按${eventSortLabel(filters.sort)}排序`);
  return parts.join('，');
}

function getHeatBand(heatScore: number) {
  if (heatScore >= 85) return 'critical';
  if (heatScore >= 65) return 'hot';
  if (heatScore >= 40) return 'watching';
  return 'calm';
}

function isSafeSourceUrl(url: string) {
  try {
    const sourceUrl = new URL(url);
    return sourceUrl.protocol === 'http:' || sourceUrl.protocol === 'https:';
  } catch {
    return false;
  }
}

function evidenceDestinationUrl(evidence: EventEvidence): string {
  return evidence.enrichment?.canonicalUrl ?? evidence.enrichment?.resolvedUrl ?? evidence.url;
}

function sourceArticleSummary(evidence: EventEvidence): string | undefined {
  const excerpt = evidence.enrichment?.excerpt?.trim();
  if (excerpt) return excerpt;

  const preview = evidence.enrichment?.fullTextPreview?.trim();
  return preview || undefined;
}

function sourceDisplayName(
  evidence: EventEvidence,
  platformDefinition: SourcePlatformGroupDefinition,
): string {
  return evidence.sourceName ?? evidence.enrichment?.siteName ?? platformDefinition.label;
}

export function EventFeed({
  events,
  allTotalCount,
  filters = defaultEventFilters,
  hiddenByKeywordCount = 0,
  keywords = [],
  loading,
  onApplyFilters = () => undefined,
  onSetAction,
  totalCount,
}: EventFeedProps) {
  const [query, setQuery] = useState(filters.q ?? '');
  const [confidence, setConfidence] = useState(filters.confidence?.toString() ?? '');
  const [sourceGroup, setSourceGroup] = useState(filters.sourceGroup?.toString() ?? '');
  const [keywordValue, setKeywordValue] = useState(filters.keywordValue ?? '');
  const [sort, setSort] = useState<EventSort>(filters.sort ?? 'newest');
  const [includeDisabledKeywords, setIncludeDisabledKeywords] = useState(
    filters.keywordVisibility === 'all',
  );
  const [trustedOnly, setTrustedOnly] = useState(false);
  const [expandedEvidenceIds, setExpandedEvidenceIds] = useState<Set<string>>(() => new Set());
  const [articleDetails, setArticleDetails] = useState<Record<string, SearchArticleDetail>>({});
  const [detailLoadingIds, setDetailLoadingIds] = useState<Set<string>>(() => new Set());
  const [detailErrors, setDetailErrors] = useState<Record<string, string | undefined>>({});

  useEffect(() => {
    setQuery(filters.q ?? '');
    setConfidence(filters.confidence?.toString() ?? '');
    setSourceGroup(filters.sourceGroup?.toString() ?? '');
    setKeywordValue(filters.keywordValue ?? '');
    setSort(filters.sort ?? 'newest');
    setIncludeDisabledKeywords(filters.keywordVisibility === 'all');
  }, [filters]);

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onApplyFilters({
      q: query.trim() || undefined,
      confidence: confidence ? confidence as EventQueryOptions['confidence'] : undefined,
      sourceGroup: sourceGroup ? sourceGroup as EventQueryOptions['sourceGroup'] : undefined,
      keywordValue: keywordValue || undefined,
      keywordVisibility: includeDisabledKeywords ? 'all' : undefined,
      sort,
      direction: 'desc',
    });
  }

  function syncFilterControls(nextFilters: EventQueryOptions) {
    setQuery(nextFilters.q ?? '');
    setConfidence(nextFilters.confidence?.toString() ?? '');
    setSourceGroup(nextFilters.sourceGroup?.toString() ?? '');
    setKeywordValue(nextFilters.keywordValue ?? '');
    setSort(nextFilters.sort ?? 'newest');
    setIncludeDisabledKeywords(nextFilters.keywordVisibility === 'all');
  }

  function applyEventFilterPatch(nextFilters: EventQueryOptions) {
    syncFilterControls(nextFilters);
    void onApplyFilters(nextFilters);
  }

  function removeEventFilter(key: keyof EventQueryOptions) {
    const nextFilters: EventQueryOptions = { ...filters };
    delete nextFilters[key];
    applyEventFilterPatch(nextFilters);
  }

  function clearEventFilters() {
    applyEventFilterPatch({ sort: 'newest', direction: 'desc' });
  }

  function applyQuickFilter(nextFilters: EventQueryOptions) {
    const mergedFilters: EventQueryOptions = {
      sort,
      direction: 'desc',
      keywordVisibility: includeDisabledKeywords ? 'all' : undefined,
      ...nextFilters,
    };
    applyEventFilterPatch(mergedFilters);
  }

  async function handleSetAction(event: HotEvent, action: UserActionKind) {
    if (!onSetAction) return;

    try {
      const enabled = !(event.actionState?.[action] ?? false);
      await onSetAction({
        targetType: 'event',
        targetId: event.id,
        action,
        enabled,
      });
    } catch {
      // App-level handlers surface errors themselves; this keeps standalone usage quiet.
    }
  }

  async function handleToggleEvidenceDetail(evidence: EventEvidence) {
    const willExpand = !expandedEvidenceIds.has(evidence.id);
    setExpandedEvidenceIds((current) => {
      const next = new Set(current);
      if (next.has(evidence.id)) {
        next.delete(evidence.id);
      } else {
        next.add(evidence.id);
      }
      return next;
    });

    if (!willExpand || !evidence.rawItemId || articleDetails[evidence.rawItemId]) {
      return;
    }

    setDetailLoadingIds((current) => new Set(current).add(evidence.id));
    setDetailErrors((current) => ({ ...current, [evidence.id]: undefined }));

    try {
      const detail = await fetchArticleDetail(evidence.rawItemId);
      setArticleDetails((current) => ({ ...current, [evidence.rawItemId as string]: detail }));
    } catch {
      setDetailErrors((current) => ({ ...current, [evidence.id]: '正文加载失败' }));
    } finally {
      setDetailLoadingIds((current) => {
        const next = new Set(current);
        next.delete(evidence.id);
        return next;
      });
    }
  }

  const activeFilterChips: Array<{ key: keyof EventQueryOptions; label: string }> = [];
  if (filters.q?.trim()) {
    activeFilterChips.push({ key: 'q', label: `搜索 ${filters.q.trim()}` });
  }
  if (typeof filters.confidence === 'string') {
    activeFilterChips.push({
      key: 'confidence',
      label: `可信度 ${getConfidenceLabel(filters.confidence)}`,
    });
  }
  if (typeof filters.sourceGroup === 'string') {
    activeFilterChips.push({
      key: 'sourceGroup',
      label: `平台 ${eventSourceGroupLabel(filters.sourceGroup)}`,
    });
  }
  if (filters.keywordValue?.trim()) {
    activeFilterChips.push({ key: 'keywordValue', label: `关键字 ${filters.keywordValue.trim()}` });
  }
  if (filters.keywordVisibility === 'all') {
    activeFilterChips.push({ key: 'keywordVisibility', label: '包含已关闭关键词' });
  }
  if (typeof filters.action === 'string') {
    const actionLabel = filters.action === 'saved' ? '已收藏' : filters.action === 'read' ? '已读' : '已忽略';
    activeFilterChips.push({ key: 'action', label: `状态 ${actionLabel}` });
  }

  const resolvedTotalCount = totalCount ?? events.length;
  const resolvedHiddenByKeywordCount =
    hiddenByKeywordCount || Math.max(0, (allTotalCount ?? resolvedTotalCount) - resolvedTotalCount);
  const resultControls = (
    <div className="result-toolbar" aria-label="热点结果概览">
      <p className="result-summary" role="status">
        {eventResultSummary(events, filters, resolvedTotalCount, resolvedHiddenByKeywordCount)}
      </p>
      {activeFilterChips.length > 0 ? (
        <div className="active-filter-chips" aria-label="当前热点筛选">
          {activeFilterChips.map((chip) => (
            <button
              className="filter-chip"
              key={`${chip.key}-${chip.label}`}
              onClick={() => removeEventFilter(chip.key)}
              type="button"
            >
              移除筛选：{chip.label}
            </button>
          ))}
          <button className="filter-chip filter-chip--clear" onClick={clearEventFilters} type="button">
            清空热点筛选
          </button>
        </div>
      ) : null}
    </div>
  );

  const filterControls = (
    <form className="filter-toolbar" onSubmit={handleFilterSubmit}>
      <div className="quick-filter-row" aria-label="快捷热点筛选">
        <button type="button" onClick={() => applyQuickFilter({ sort: 'newest' })}>
          最新
        </button>
        <button type="button" onClick={() => applyQuickFilter({ sort: 'heat' })}>
          最热
        </button>
        <button type="button" onClick={() => applyQuickFilter({ confidence: 'high', sort: 'confidence' })}>
          高可信
        </button>
        <button type="button" onClick={() => applyQuickFilter({ sort: 'notification' })}>
          可通知
        </button>
      </div>
      <label className="filter-field" htmlFor="event-filter-query">
        <span>筛选热点</span>
        <input
          className="deck-input"
          id="event-filter-query"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="标题、摘要、证据"
          type="search"
          value={query}
        />
      </label>
      <SignalSelect
        id="event-filter-sort"
        label="热点排序"
        onChange={(nextValue) => setSort(nextValue as EventSort)}
        options={eventSortOptions}
        value={sort}
      />
      <SignalSelect
        id="event-filter-confidence"
        label="热点可信度"
        onChange={setConfidence}
        options={confidenceOptions}
        value={confidence}
      />
      <SignalSelect
        id="event-filter-platform"
        label="热点平台"
        onChange={setSourceGroup}
        options={platformOptions}
        value={sourceGroup}
      />
      <SignalSelect
        id="event-filter-keyword"
        label="热点关键字"
        onChange={setKeywordValue}
        options={keywordOptions(keywords)}
        value={keywordValue}
      />
      <label className="filter-toggle">
        <input
          checked={includeDisabledKeywords}
          onChange={(event) => setIncludeDisabledKeywords(event.target.checked)}
          type="checkbox"
        />
        <span>包含已关闭关键词热点</span>
      </label>
      <button className="console-button filter-toolbar__button" type="submit">
        <SlidersHorizontal aria-hidden="true" size={16} />
        应用热点筛选
      </button>
    </form>
  );

  if (loading) {
    return (
      <section className="feed-panel feed-panel--loading" aria-label="热点信息流">
        {filterControls}
        {resultControls}
        <div className="radar-loader" role="status" aria-live="polite">
          <ScanLine aria-hidden="true" size={22} />
          <span>正在同步雷达信号</span>
        </div>
      </section>
    );
  }

  if (events.length === 0) {
    return (
      <section className="feed-panel empty-state" aria-label="热点信息流">
        {filterControls}
        {resultControls}
        <div className="empty-state__content">
          <div className="empty-state__marker" aria-hidden="true">
            <RadioTower size={28} />
          </div>
          <div>
            <h2>等待第一次扫描</h2>
            <p>添加并开启搜索关键字后，系统会展示可信热点、来源证据和邮件通知状态。</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="feed-panel event-feed" aria-label="热点信息流">
      {filterControls}
      {resultControls}
      <div className="reason-toolbar" aria-label="来源展示选项">
        <button type="button" onClick={() => setTrustedOnly((value) => !value)}>
          {trustedOnly ? '显示全部来源' : '只看官方/可信来源'}
        </button>
      </div>
      {events.map((event) => {
        const visibleEvidence = trustedOnly
          ? event.evidence.filter(isTrustedEvidence)
          : event.evidence;
        const displayedEvidence = visibleEvidence;
        const actionState = event.actionState;

        return (
          <CardSpotlight
            className={`event-card event-card--${getHeatBand(event.heatScore)}`}
            color="rgba(93, 228, 255, 0.14)"
            key={event.id}
          >
            <div className="event-card__signal" aria-hidden="true" />
            <div className="event-card__body">
              <div className="event-card__topline">
                <div className="event-card__badges">
                  {eventPlatformGroups(event).map((platformGroup) => {
                    const platformDefinition = sourcePlatformGroupDefinition(platformGroup);

                    return (
                      <span
                        aria-label={`平台：${platformDefinition.label}`}
                        className={`source-platform-badge source-platform-badge--${platformDefinition.tone}`}
                        key={platformGroup}
                        title={platformDefinition.label}
                      >
                        <SourcePlatformLogo group={platformGroup} />
                      </span>
                    );
                  })}
                  {eventKeywordValues(event).map((value) => (
                    <span className="article-card__keyword" key={value}>
                      <Tag aria-hidden="true" size={14} />
                      {value}
                    </span>
                  ))}
                </div>

                {onSetAction ? (
                  <div className="event-card__actions" aria-label="热点动作">
                    <button
                      aria-label={`标记已读热点：${event.title}`}
                      aria-pressed={actionState?.read ?? false}
                      className={`icon-action-button${actionState?.read ? ' icon-action-button--active' : ''}`}
                      onClick={() => void handleSetAction(event, 'read')}
                      title="已读"
                      type="button"
                    >
                      <CheckCheck aria-hidden="true" size={16} />
                    </button>
                    <button
                      aria-label={`收藏热点：${event.title}`}
                      aria-pressed={actionState?.saved ?? false}
                      className={`icon-action-button${actionState?.saved ? ' icon-action-button--active' : ''}`}
                      onClick={() => void handleSetAction(event, 'saved')}
                      title="收藏"
                      type="button"
                    >
                      <Bookmark aria-hidden="true" size={16} />
                    </button>
                    <button
                      aria-label={`忽略热点：${event.title}`}
                      aria-pressed={actionState?.ignored ?? false}
                      className={`icon-action-button icon-action-button--danger${actionState?.ignored ? ' icon-action-button--active' : ''}`}
                      onClick={() => void handleSetAction(event, 'ignored')}
                      title="忽略"
                      type="button"
                    >
                      <ArchiveX aria-hidden="true" size={16} />
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="event-card__headline">
                <h2>{event.title}</h2>
                <span className="heat-meter" aria-label={`热度 ${event.heatScore}`}>
                  <Flame aria-hidden="true" size={18} />
                  {event.heatScore}
                </span>
              </div>

              <p className="event-summary">{event.summary}</p>

              <div className="signal-grid" aria-label="信任信号">
                <span className="signal-pill signal-pill--verified">
                  <ShieldCheck aria-hidden="true" size={16} />
                  可信度：{getConfidenceLabel(event.confidence)}
                </span>
                <span className="signal-pill signal-pill--heat">
                  <Flame aria-hidden="true" size={16} />
                  热度：{event.heatScore}
                </span>
                <span className="signal-pill signal-pill--risk">
                  <TriangleAlert aria-hidden="true" size={16} />
                  假冒风险：{getRiskLabel(event.spoofRisk)}
                </span>
                <span className="signal-pill signal-pill--evidence">
                  <Link2 aria-hidden="true" size={16} />
                  来源：{event.evidence.length}
                </span>
                <span className="signal-pill signal-pill--evidence">
                  <Link2 aria-hidden="true" size={16} />
                  平台：{evidencePlatformCount(event)}
                </span>
                <span className="signal-pill signal-pill--verified">
                  <ShieldCheck aria-hidden="true" size={16} />
                  官方/可信：{trustedEvidenceCount(event)}
                </span>
              </div>

              {event.evidence.length > 0 ? (
                <div className="source-article-list" aria-label="来源文章">
                  {displayedEvidence.length > 0 ? displayedEvidence.map((evidence) => {
                    const destinationUrl = evidenceDestinationUrl(evidence);
                    const isSafeUrl = isSafeSourceUrl(destinationUrl);
                    const expanded = expandedEvidenceIds.has(evidence.id);
                    const loadingDetail = detailLoadingIds.has(evidence.id);
                    const detailError = detailErrors[evidence.id];
                    const articleDetail = evidence.rawItemId
                      ? articleDetails[evidence.rawItemId]
                      : undefined;
                    const platformGroup = sourceDisplayGroupFor({
                      name: evidence.sourceName ?? evidence.title,
                      platform: evidence.sourcePlatform,
                      url: evidence.url,
                    });
                    const platformDefinition = sourcePlatformGroupDefinition(platformGroup);
                    const sourceName = sourceDisplayName(evidence, platformDefinition);
                    const engagement = engagementLabel(evidence.engagementSummary);
                    const missingReason = enrichmentMissingLabel(evidence.enrichment);
                    const summary = sourceArticleSummary(evidence);
                    const fullText =
                      articleDetail?.enrichment?.fullText ??
                      evidence.enrichment?.fullTextPreview;
                    const detailMissingReason =
                      enrichmentMissingLabel(articleDetail?.enrichment) ?? missingReason;

                    return (
                      <article className="source-article-row" key={evidence.id}>
                        <div className="source-article-row__main">
                          <div className="source-article-row__source">
                            <span
                              aria-label={`平台：${platformDefinition.label}`}
                              className={`source-platform-badge source-platform-badge--${platformDefinition.tone}`}
                              title={platformDefinition.label}
                            >
                              <SourcePlatformLogo group={platformGroup} size="sm" />
                            </span>
                            <span>{sourceName}</span>
                            {evidence.keywordValue ? (
                              <span className="article-card__keyword">
                                <Tag aria-hidden="true" size={13} />
                                {evidence.keywordValue}
                              </span>
                            ) : null}
                          </div>
                          <h3 className="source-article-row__title">{evidence.title}</h3>
                          {summary ? (
                            <p className="source-article-row__summary" data-testid="source-article-summary">
                              {summary}
                            </p>
                          ) : null}
                          <div className="source-article-row__meta" aria-label="扫描信息">
                            {evidence.publishedAt ? (
                              <span>
                                <Clock3 aria-hidden="true" size={13} />
                                发布 {evidence.publishedAt}
                              </span>
                            ) : null}
                            {evidence.collectedAt ? (
                              <span>
                                <Clock3 aria-hidden="true" size={13} />
                                抓取 {evidence.collectedAt}
                              </span>
                            ) : null}
                            {typeof evidence.score === 'number' ? (
                              <span>
                                <Gauge aria-hidden="true" size={13} />
                                传播分 {evidence.score.toFixed(2)}
                              </span>
                            ) : null}
                            {engagement ? (
                              <span>
                                <Gauge aria-hidden="true" size={13} />
                                {engagement}
                              </span>
                            ) : null}
                            {evidence.enrichment?.author ? (
                              <span>作者 {evidence.enrichment.author}</span>
                            ) : null}
                            {evidence.enrichment?.siteName ? (
                              <span>站点 {evidence.enrichment.siteName}</span>
                            ) : null}
                            {missingReason ? (
                              <span>{missingReason}</span>
                            ) : null}
                          </div>
                        </div>
                        <div className="source-article-row__actions">
                          <button
                            aria-expanded={expanded}
                            className="article-card__open"
                            onClick={() => void handleToggleEvidenceDetail(evidence)}
                            type="button"
                          >
                            {expanded ? (
                              <ChevronUp aria-hidden="true" size={14} />
                            ) : (
                              <ChevronDown aria-hidden="true" size={14} />
                            )}
                            {expanded ? '收起详情' : '展开详情'}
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
                          <div className="source-article-detail">
                            {loadingDetail ? (
                              <p className="source-article-detail__status">正在加载正文</p>
                            ) : null}
                            {detailError ? (
                              <p className="source-article-detail__missing">{detailError}</p>
                            ) : null}
                            {!loadingDetail && !detailError ? (
                              <>
                                {evidence.reason ? (
                                  <p className="source-article-detail__reason">
                                    <strong>AI 理由</strong>
                                    <span>{evidence.reason}</span>
                                  </p>
                                ) : null}
                                {fullText ? (
                                  <p className="source-article-detail__fulltext">{fullText}</p>
                                ) : (
                                  <p className="source-article-detail__missing">
                                    {detailMissingReason ?? '暂无正文全文'}
                                  </p>
                                )}
                              </>
                            ) : null}
                          </div>
                        ) : null}
                      </article>
                    );
                  }) : (
                    <span className="evidence-rail__empty">暂无官方/可信来源</span>
                  )}
                </div>
              ) : null}
            </div>
          </CardSpotlight>
        );
      })}
    </section>
  );
}
