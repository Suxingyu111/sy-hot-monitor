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

interface EventFeedProps {
  events: HotEvent[];
  loading: boolean;
  filters?: EventQueryOptions;
  onApplyFilters?: (filters: EventQueryOptions) => void | Promise<void>;
}

function getNotificationLabel(level: NotificationLevel) {
  return level === 'immediate' ? '邮件通知' : '信息流';
}

function getRiskLabel(risk: HotEvent['spoofRisk']) {
  if (risk === 'high') return '高风险';
  if (risk === 'medium') return '需核验';
  return '低风险';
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
  const [sort, setSort] = useState<EventQueryOptions['sort']>(filters.sort ?? 'newest');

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

  const filterControls = (
    <form className="filter-toolbar" onSubmit={handleFilterSubmit}>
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
      <label className="filter-field" htmlFor="event-filter-sort">
        <span>热点排序</span>
        <select
          className="deck-select"
          id="event-filter-sort"
          onChange={(event) => setSort(event.target.value as EventQueryOptions['sort'])}
          value={sort}
        >
          <option value="newest">最新发现</option>
          <option value="updated">最近更新</option>
          <option value="heat">热度最高</option>
          <option value="confidence">可信优先</option>
          <option value="risk">低风险优先</option>
          <option value="notification">通知优先</option>
          <option value="evidence">证据最多</option>
        </select>
      </label>
      <label className="filter-field" htmlFor="event-filter-confidence">
        <span>热点可信度</span>
        <select
          className="deck-select"
          id="event-filter-confidence"
          onChange={(event) => setConfidence(event.target.value)}
          value={confidence}
        >
          <option value="">全部可信度</option>
          <option value="high">高可信</option>
          <option value="medium">中可信</option>
          <option value="low">低可信</option>
        </select>
      </label>
      <label className="filter-field" htmlFor="event-filter-platform">
        <span>热点平台</span>
        <select
          className="deck-select"
          id="event-filter-platform"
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
        <article className="event-card" key={event.id}>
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
        </article>
      ))}
    </section>
  );
}
