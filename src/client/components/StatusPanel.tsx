import {
  Clock3,
  DatabaseZap,
  ListFilter,
  MailCheck,
  Radar,
  RadioTower,
  RotateCw,
  ShieldX,
  TriangleAlert,
} from 'lucide-react';
import type { ScanRun } from '../api';
import {
  boundedScanCount,
  scanPhaseLabel,
  scanProgressPercent,
} from '../scanProgress';
import type { SourceConfig } from '../../shared/types';
import { HoverBorderGradient } from './ui/aceternity';

interface StatusPanelProps {
  activeScanRun?: ScanRun;
  eventCount: number;
  onScan: () => void;
  sources: SourceConfig[];
  scanning?: boolean;
  lastUpdatedLabel?: string;
}

export function StatusPanel({
  activeScanRun,
  eventCount,
  onScan,
  sources,
  scanning = false,
  lastUpdatedLabel = '尚未同步',
}: StatusPanelProps) {
  const enabledSourceCount = sources.filter((source) => source.enabled).length;
  const errorSourceCount = sources.filter((source) => source.errorCount > 0).length;
  const progressPercent = scanProgressPercent(activeScanRun);
  const scanButtonLabel = activeScanRun ? `扫描中 ${progressPercent}%` : '立即扫描';
  const latestSourceSuccess =
    sources
      .map((source) => source.lastSuccessAt)
      .filter((lastSuccessAt): lastSuccessAt is string => Boolean(lastSuccessAt))
      .sort()
      .at(-1) ?? '尚未成功扫描';

  return (
    <aside className="status-panel" aria-label="雷达扫描状态">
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

      {activeScanRun ? (
        <section className="status-scan-progress" aria-label="当前扫描进度详情">
          <div className="status-scan-progress__head">
            <span>扫描阶段</span>
            <strong>{scanPhaseLabel(activeScanRun)}</strong>
          </div>
          <div
            aria-label="侧栏扫描进度"
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={progressPercent}
            className="scan-progress"
            role="progressbar"
          >
            <span style={{ width: `${progressPercent}%` }} />
          </div>
          <dl className="status-scan-progress__grid">
            <div>
              <dt>信息源</dt>
              <dd>
                {boundedScanCount(activeScanRun.completedSources)} / {boundedScanCount(activeScanRun.totalSources)}
              </dd>
            </div>
            <div>
              <dt>关键词</dt>
              <dd>
                {boundedScanCount(activeScanRun.completedKeywords)} / {boundedScanCount(activeScanRun.totalKeywords)}
              </dd>
            </div>
            <div>
              <dt>采集任务</dt>
              <dd>
                {boundedScanCount(activeScanRun.completedCollectTasks)} / {boundedScanCount(activeScanRun.totalCollectTasks)}
              </dd>
            </div>
            <div>
              <dt>当前信息源</dt>
              <dd>{activeScanRun.currentSourceName?.trim() || '等待调度'}</dd>
            </div>
            <div>
              <dt>当前关键词</dt>
              <dd>{activeScanRun.currentKeyword?.trim() || '来源扫描'}</dd>
            </div>
          </dl>
        </section>
      ) : null}

      <section className="source-health-summary" aria-label="来源健康概览">
        <div className="source-health-summary__item">
          <RadioTower aria-hidden="true" size={17} />
          <div>
            <span className="status-metric__label">启用来源</span>
            <strong>{enabledSourceCount} / {sources.length}</strong>
          </div>
        </div>
        <div className="source-health-summary__item source-health-summary__item--warning">
          <TriangleAlert aria-hidden="true" size={17} />
          <div>
            <span className="status-metric__label">异常来源</span>
            <strong>{errorSourceCount}</strong>
          </div>
        </div>
        <div className="source-health-summary__item">
          <Clock3 aria-hidden="true" size={17} />
          <div>
            <span className="status-metric__label">最近来源成功</span>
            <strong>{latestSourceSuccess}</strong>
          </div>
        </div>
      </section>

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
        disabled={scanning || Boolean(activeScanRun)}
        duration={1.8}
        onClick={onScan}
        type="button"
      >
        <RotateCw
          aria-hidden="true"
          className={scanning || activeScanRun ? 'icon-spin' : undefined}
          size={18}
        />
        {scanButtonLabel}
      </HoverBorderGradient>
    </aside>
  );
}
