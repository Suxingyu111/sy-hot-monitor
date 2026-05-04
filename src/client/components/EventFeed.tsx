import {
  Activity,
  Flame,
  Link2,
  RadioTower,
  ScanLine,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import type { HotEvent, NotificationLevel } from '../../shared/types';

interface EventFeedProps {
  events: HotEvent[];
  loading: boolean;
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

export function EventFeed({ events, loading }: EventFeedProps) {
  if (loading) {
    return (
      <section className="feed-panel feed-panel--loading" aria-label="热点信息流">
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
        <div className="empty-state__marker" aria-hidden="true">
          <RadioTower size={28} />
        </div>
        <div>
          <h2>等待第一次扫描</h2>
          <p>添加并开启搜索关键字后，系统会展示可信热点、来源证据和邮件通知状态。</p>
        </div>
      </section>
    );
  }

  return (
    <section className="feed-panel event-feed" aria-label="热点信息流">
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
