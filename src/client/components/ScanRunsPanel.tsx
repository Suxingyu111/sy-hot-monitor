import { Activity, CircleAlert, Database, MailCheck, ScanLine } from 'lucide-react';

export interface ScanRunItem {
  id: string;
  status: string;
  candidateCount: number;
  eventCount: number;
  notificationCount?: number;
  startedAt?: string;
  errorMessage?: string;
}

interface ScanRunsPanelProps {
  runs: ScanRunItem[];
}

const maxVisibleErrorLength = 160;

function formatErrorMessage(errorMessage: string): string {
  if (errorMessage.length <= maxVisibleErrorLength) {
    return errorMessage;
  }

  return `${errorMessage.slice(0, maxVisibleErrorLength)}...`;
}

export function ScanRunsPanel({ runs }: ScanRunsPanelProps) {
  return (
    <section className="panel scan-runs-panel" aria-label="扫描记录">
      <div className="panel-heading">
        <span className="panel-heading__kicker">
          <ScanLine aria-hidden="true" size={16} />
          OPS LOG
        </span>
        <h2>扫描记录</h2>
      </div>

      {runs.length === 0 ? (
        <div className="ops-empty" role="status">
          暂无扫描记录
        </div>
      ) : (
        <ol className="ops-log">
          {runs.map((run) => (
            <li className="ops-log__row" key={run.id}>
              <div className="ops-log__meta">
                <span className="ops-log__status">
                  <Activity aria-hidden="true" size={15} />
                  状态：{run.status}
                </span>
                {run.startedAt ? <time dateTime={run.startedAt}>{run.startedAt}</time> : null}
              </div>

              <div className="ops-log__metrics" aria-label="扫描计数">
                <span>
                  <Database aria-hidden="true" size={15} />
                  候选：{run.candidateCount}
                </span>
                <span>
                  <ScanLine aria-hidden="true" size={15} />
                  事件：{run.eventCount}
                </span>
                <span>
                  <MailCheck aria-hidden="true" size={15} />
                  通知：{run.notificationCount ?? 0}
                </span>
              </div>

              {run.errorMessage ? (
                <p className="ops-log__error" title={run.errorMessage}>
                  <CircleAlert aria-hidden="true" size={15} />
                  错误：{formatErrorMessage(run.errorMessage)}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
