import {
  Activity,
  Flame,
  Link2,
  RadioTower,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { EventQueryOptions } from '../api';
import type { HotEvent, NotificationLevel } from '../../shared/types';
import { CardSpotlight } from './ui/aceternity';
import { SignalSelect, type SignalSelectOption } from './ui/SignalSelect';

interface EventFeedProps {
  events: HotEvent[];
  loading: boolean;
  filters?: EventQueryOptions;
  onApplyFilters?: (filters: EventQueryOptions) => void | Promise<void>;
}

type EventSort = NonNullable<EventQueryOptions['sort']>;

const eventSortOptions: SignalSelectOption[] = [
  { value: 'newest', label: '最新发现', tone: 'cyan', hint: '按首次捕获时间' },
  { value: 'updated', label: '最近更新', tone: 'green', hint: '追踪刚变化的信号' },
  { value: 'heat', label: '热度最高', tone: 'hot', hint: '优先看爆发热点' },
  { value: 'confidence', label: '可信优先', tone: 'green', hint: '减少误报干扰' },
  { value: 'risk', label: '低风险优先', tone: 'amber', hint: '避开假冒高风险' },
  { value: 'notification', label: '通知优先', tone: 'violet', hint: '适合马上分享' },
  { value: 'evidence', label: '证据最多', tone: 'cyan', hint: '证据链更完整' },
];

const confidenceOptions: SignalSelectOption[] = [
  { value: '', label: '全部可信度', tone: 'muted' },
  { value: 'high', label: '高可信', tone: 'green', hint: '优先分享' },
  { value: 'medium', label: '中可信', tone: 'amber', hint: '需要快速判断' },
  { value: 'low', label: '低可信', tone: 'red', hint: '谨慎核验' },
];

const platformOptions: SignalSelectOption[] = [
  { value: '', label: '全部平台', tone: 'muted' },
  { value: 'rss', label: 'RSS', tone: 'cyan' },
  { value: 'hacker_news', label: 'Hacker News', tone: 'amber' },
  { value: 'search_rss', label: '搜索 RSS', tone: 'cyan' },
  { value: 'x', label: 'X/Twitter', tone: 'hot' },
  { value: 'bilibili', label: 'Bilibili', tone: 'hot' },
  { value: 'weibo_hot', label: '微博热搜', tone: 'red' },
];

function getNotificationLabel(level: NotificationLevel) {
  return level === 'immediate' ? '邮件通知' : '信息流';
}

function getRiskLabel(risk: HotEvent['spoofRisk']) {
  if (risk === 'high') return '高风险';
  if (risk === 'medium') return '需核验';
  return '低风险';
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

export function EventFeed({
  events,
  filters = {},
  loading,
  onApplyFilters = () => undefined,
}: EventFeedProps) {
  const [query, setQuery] = useState(filters.q ?? '');
  const [confidence, setConfidence] = useState(filters.confidence?.toString() ?? '');
  const [platform, setPlatform] = useState(filters.platform?.toString() ?? '');
  const [sort, setSort] = useState<EventSort>(filters.sort ?? 'newest');

  useEffect(() => {
    setQuery(filters.q ?? '');
    setConfidence(filters.confidence?.toString() ?? '');
    setPlatform(filters.platform?.toString() ?? '');
    setSort(filters.sort ?? 'newest');
  }, [filters]);

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onApplyFilters({
      q: query.trim() || undefined,
      confidence: confidence ? confidence as EventQueryOptions['confidence'] : undefined,
      platform: platform ? platform as EventQueryOptions['platform'] : undefined,
      sort,
      direction: 'desc',
    });
  }

  function applyQuickFilter(nextFilters: EventQueryOptions) {
    const mergedFilters: EventQueryOptions = {
      sort,
      direction: 'desc',
      ...nextFilters,
    };
    setQuery(mergedFilters.q ?? '');
    setConfidence(mergedFilters.confidence?.toString() ?? '');
    setPlatform(mergedFilters.platform?.toString() ?? '');
    setSort(mergedFilters.sort ?? 'newest');
    void onApplyFilters(mergedFilters);
  }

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
        onChange={setPlatform}
        options={platformOptions}
        value={platform}
      />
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
      {events.map((event) => (
        <CardSpotlight
          className={`event-card event-card--${getHeatBand(event.heatScore)}`}
          color="rgba(93, 228, 255, 0.14)"
          key={event.id}
        >
          <div className="event-card__signal" aria-hidden="true" />
          <div className="event-card__body">
            <div className="event-card__topline">
              <span className="signal-code">
                <RadioTower aria-hidden="true" size={15} />
                {event.eventType}
              </span>
              <span className="badge badge--notify">
                <Activity aria-hidden="true" size={15} />
                {getNotificationLabel(event.notificationLevel)}
              </span>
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
                可信度：{event.confidence}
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
                证据：{event.evidence.length}
              </span>
            </div>

            {event.evidence.length > 0 ? (
              <div className="evidence-rail" aria-label="来源证据">
                {event.evidence.slice(0, 3).map((evidence) => {
                  const isSafeUrl = isSafeSourceUrl(evidence.url);
                  const sourceContent = (
                    <>
                      <Link2 aria-hidden="true" size={15} />
                      <span className="source-link__text">
                        <span>{evidence.title}</span>
                        {evidence.reason ? (
                          <span className="source-link__reason">{evidence.reason}</span>
                        ) : null}
                      </span>
                    </>
                  );

                  return isSafeUrl ? (
                    <a
                      className="source-link"
                      href={evidence.url}
                      key={evidence.id}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      {sourceContent}
                    </a>
                  ) : (
                    <span
                      aria-disabled="true"
                      className="source-link source-link--disabled"
                      key={evidence.id}
                    >
                      {sourceContent}
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>
        </CardSpotlight>
      ))}
    </section>
  );
}
