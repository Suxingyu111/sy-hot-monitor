import { Clock3, DatabaseZap, Radar, RotateCw } from 'lucide-react';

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

      <button className="scan-button" disabled={scanning} onClick={onScan} type="button">
        <RotateCw aria-hidden="true" className={scanning ? 'icon-spin' : undefined} size={18} />
        {scanning ? '扫描中' : '立即扫描'}
      </button>
    </aside>
  );
}
