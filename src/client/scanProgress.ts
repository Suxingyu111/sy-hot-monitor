import type { ScanRun } from './api';

export function boundedScanCount(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

export function scanProgressPercent(run: ScanRun | undefined): number {
  if (!run) {
    return 0;
  }

  const total = boundedScanCount(run.totalCollectTasks);
  if (total === 0) {
    return run.status === 'success' ? 100 : 0;
  }

  const completed = Math.min(total, boundedScanCount(run.completedCollectTasks));
  return Math.round((completed / total) * 100);
}

export function scanPhaseLabel(run: ScanRun | undefined): string {
  if (!run) return '待命';
  if (run.phase === 'queued') return '排队中';
  if (run.phase === 'collecting') return '采集中';
  if (run.phase === 'analyzing') return '分析中';
  if (run.phase === 'notifying') return '通知中';
  if (run.phase === 'finished') return '已完成';
  if (run.phase === 'failed') return '失败';
  return run.status;
}

export function scanCurrentTargetLabel(run: ScanRun | undefined): string | undefined {
  const sourceName = run?.currentSourceName?.trim();
  const keyword = run?.currentKeyword?.trim();

  if (sourceName && keyword) {
    return `${sourceName} / ${keyword}`;
  }

  return sourceName || keyword || undefined;
}

export function runningScanFallback(): ScanRun {
  return {
    id: 'scan_pending',
    status: 'running',
    phase: 'queued',
    candidateCount: 0,
    eventCount: 0,
    notificationCount: 0,
    totalSources: 0,
    completedSources: 0,
    totalKeywords: 0,
    completedKeywords: 0,
    totalCollectTasks: 0,
    completedCollectTasks: 0,
    errorMessage: '',
  };
}
