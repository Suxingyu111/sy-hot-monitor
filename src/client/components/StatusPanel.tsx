import { Clock3, DatabaseZap, ListFilter, MailCheck, Radar, RotateCw, ShieldX } from 'lucide-react';
import { HoverBorderGradient } from './ui/aceternity';

interface StatusPanelProps {
  eventCount: number;
  onScan: () => void;
  scanning?: boolean;
  lastUpdatedLabel?: string;
}

export function StatusPanel({
  eventCount,
  onScan,
  scanning = false,
  lastUpdatedLabel = '尚未同步',
}: StatusPanelProps) {
  return (
    <aside className="status-panel" aria-label="扫描状态">
      <div className="status-panel__header">
        <span className="status-panel__kicker">
          <Radar aria-hidden="true" size={16} />
          SIGNAL OPS
        </span>
        <p>雷达值班台</p>
      </div>

      <div className="status-metric">
        <DatabaseZap aria-hidden="true" size={20} />
        <div>
          <span className="status-metric__label">活跃热点</span>
          <strong>{eventCount}</strong>
        </div>
      </div>

      <div className="status-metric">
        <Clock3 aria-hidden="true" size={20} />
        <div>
          <span className="status-metric__label">最近同步</span>
          <strong>{lastUpdatedLabel}</strong>
        </div>
      </div>

      <section className="policy-panel" aria-label="基本通知策略状态">
        <span className="policy-panel__title">基本通知策略</span>
        <ul className="policy-list">
          <li className="policy-signal policy-signal--mail">
            <MailCheck aria-hidden="true" size={17} />
            <div>
              <strong>高可信事件</strong>
              <span>邮件通知</span>
            </div>
          </li>
          <li className="policy-signal policy-signal--digest">
            <ListFilter aria-hidden="true" size={17} />
            <div>
              <strong>中等信号</strong>
              <span>信息流/文章</span>
            </div>
          </li>
          <li className="policy-signal policy-signal--silent">
            <ShieldX aria-hidden="true" size={17} />
            <div>
              <strong>假冒高风险</strong>
              <span>静默过滤</span>
            </div>
          </li>
        </ul>
      </section>

      <HoverBorderGradient
        className="scan-button__content"
        containerClassName="scan-button"
        disabled={scanning}
        duration={1.8}
        onClick={onScan}
        type="button"
      >
        <RotateCw aria-hidden="true" className={scanning ? 'icon-spin' : undefined} size={18} />
        {scanning ? '扫描中' : '立即扫描'}
      </HoverBorderGradient>
    </aside>
  );
}
