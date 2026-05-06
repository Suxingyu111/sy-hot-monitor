import { Activity, CircleAlert, Database, MailCheck, ScanLine } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { ScanRunQueryOptions } from '../api';
import {
  boundedScanCount,
  scanCurrentTargetLabel,
  scanPhaseLabel,
  scanProgressPercent,
} from '../scanProgress';
import { SignalSelect, type SignalSelectOption } from './ui/SignalSelect';

export interface ScanRunItem {
  id: string;
  status: string;
  phase?: string;
  candidateCount: number;
  eventCount: number;
  notificationCount?: number;
  totalSources?: number;
  completedSources?: number;
  totalKeywords?: number;
  completedKeywords?: number;
  totalCollectTasks?: number;
  completedCollectTasks?: number;
  currentSourceName?: string;
  currentKeyword?: string;
  startedAt?: string;
  errorMessage?: string;
}

interface ScanRunsPanelProps {
  runs: ScanRunItem[];
  filters?: ScanRunQueryOptions;
  onApplyFilters?: (filters: ScanRunQueryOptions) => void | Promise<void>;
}

type ScanRunSort = NonNullable<ScanRunQueryOptions['sort']>;

const maxVisibleErrorLength = 160;

const scanStatusOptions: SignalSelectOption[] = [
  { value: '', label: '全部状态', tone: 'muted' },
  { value: 'success', label: '成功', tone: 'green', hint: '已产出结果' },
  { value: 'failed', label: '失败', tone: 'red', hint: '需要排查来源' },
  { value: 'running', label: '运行中', tone: 'cyan', hint: '正在扫描' },
];

const scanSortOptions: SignalSelectOption[] = [
  { value: 'started', label: '最新扫描', tone: 'cyan' },
  { value: 'finished', label: '最近完成', tone: 'green' },
  { value: 'candidateCount', label: '候选最多', tone: 'amber' },
  { value: 'eventCount', label: '事件最多', tone: 'hot' },
  { value: 'notificationCount', label: '通知最多', tone: 'violet' },
  { value: 'status', label: '状态', tone: 'muted' },
];

function formatErrorMessage(errorMessage: string): string {
  if (errorMessage.length <= maxVisibleErrorLength) {
    return errorMessage;
  }

  return `${errorMessage.slice(0, maxVisibleErrorLength)}...`;
}

function shouldShowProgress(run: ScanRunItem): boolean {
  return (
    run.status === 'running' ||
    run.totalCollectTasks !== undefined ||
    run.totalSources !== undefined ||
    run.totalKeywords !== undefined
  );
}

export function ScanRunsPanel({
  filters = {},
  onApplyFilters = () => undefined,
  runs,
}: ScanRunsPanelProps) {
  const [status, setStatus] = useState(filters.status?.toString() ?? '');
  const [sort, setSort] = useState<ScanRunSort>(filters.sort ?? 'started');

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
        <SignalSelect
          id="scan-filter-status"
          label="扫描状态"
          onChange={setStatus}
          options={scanStatusOptions}
          value={status}
        />
        <SignalSelect
          id="scan-filter-sort"
          label="扫描排序"
          onChange={(nextValue) => setSort(nextValue as ScanRunSort)}
          options={scanSortOptions}
          value={sort}
        />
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

              {shouldShowProgress(run) ? (
                <div className="ops-log__progress">
                  <div className="ops-log__progress-head">
                    <span>采集进度：{scanProgressPercent(run)}%</span>
                    <span>阶段：{scanPhaseLabel(run)}</span>
                  </div>
                  <div
                    aria-label="扫描进度"
                    aria-valuemax={100}
                    aria-valuemin={0}
                    aria-valuenow={scanProgressPercent(run)}
                    className="scan-progress"
                    role="progressbar"
                  >
                    <span style={{ width: `${scanProgressPercent(run)}%` }} />
                  </div>
                  <div className="ops-log__progress-detail">
                    <span>
                      来源：{boundedScanCount(run.completedSources)}/{boundedScanCount(run.totalSources)}
                    </span>
                    <span>
                      关键词：{boundedScanCount(run.completedKeywords)}/{boundedScanCount(run.totalKeywords)}
                    </span>
                    {scanCurrentTargetLabel(run) ? (
                      <span>当前：{scanCurrentTargetLabel(run)}</span>
                    ) : null}
                  </div>
                </div>
              ) : null}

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
