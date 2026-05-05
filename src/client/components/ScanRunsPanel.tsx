import { Activity, CircleAlert, Database, MailCheck, ScanLine } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { ScanRunQueryOptions } from '../api';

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
  filters?: ScanRunQueryOptions;
  onApplyFilters?: (filters: ScanRunQueryOptions) => void | Promise<void>;
}

const maxVisibleErrorLength = 160;

function formatErrorMessage(errorMessage: string): string {
  if (errorMessage.length <= maxVisibleErrorLength) {
    return errorMessage;
  }

  return `${errorMessage.slice(0, maxVisibleErrorLength)}...`;
}

export function ScanRunsPanel({
  filters = {},
  onApplyFilters = () => undefined,
  runs,
}: ScanRunsPanelProps) {
  const [status, setStatus] = useState(filters.status?.toString() ?? '');
  const [sort, setSort] = useState<ScanRunQueryOptions['sort']>(
    filters.sort ?? 'started',
  );

  useEffect(() => {
    setStatus(filters.status?.toString() ?? '');
    setSort(filters.sort ?? 'started');
  }, [filters]);

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onApplyFilters({
      status: status ? status as ScanRunQueryOptions['status'] : undefined,
      sort,
      direction: 'desc',
    });
  }

  return (
    <section className="panel scan-runs-panel" aria-label="扫描记录">
      <div className="panel-heading">
        <span className="panel-heading__kicker">
          <ScanLine aria-hidden="true" size={16} />
          OPS LOG
        </span>
        <h2>扫描记录</h2>
      </div>

      <form className="filter-toolbar" onSubmit={handleFilterSubmit}>
        <label className="filter-field" htmlFor="scan-filter-status">
          <span>扫描状态</span>
          <select
            className="deck-select"
            id="scan-filter-status"
            onChange={(event) => setStatus(event.target.value)}
            value={status}
          >
            <option value="">全部状态</option>
            <option value="success">成功</option>
            <option value="failed">失败</option>
            <option value="running">运行中</option>
          </select>
        </label>
        <label className="filter-field" htmlFor="scan-filter-sort">
          <span>扫描排序</span>
          <select
            className="deck-select"
            id="scan-filter-sort"
            onChange={(event) => setSort(event.target.value as ScanRunQueryOptions['sort'])}
            value={sort}
          >
            <option value="started">最新扫描</option>
            <option value="finished">最近完成</option>
            <option value="candidateCount">候选最多</option>
            <option value="eventCount">事件最多</option>
            <option value="notificationCount">通知最多</option>
            <option value="status">状态</option>
          </select>
        </label>
        <button className="console-button filter-toolbar__button" type="submit">
          <ScanLine aria-hidden="true" size={16} />
          应用扫描筛选
        </button>
      </form>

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
