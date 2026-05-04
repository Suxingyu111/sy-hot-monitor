export interface SchedulerHandle {
  stop(): void;
}

export interface ScanSkippedResult {
  status: 'skipped';
  reason: 'scan_in_progress';
}

const maxIntervalMinutes = 7 * 24 * 60;
const invalidIntervalMessage = '调度间隔必须是 1 到 10080 的整数分钟';

function validateIntervalMinutes(intervalMinutes: number): void {
  if (
    !Number.isFinite(intervalMinutes) ||
    !Number.isInteger(intervalMinutes) ||
    intervalMinutes < 1 ||
    intervalMinutes > maxIntervalMinutes
  ) {
    throw new Error(invalidIntervalMessage);
  }
}

export function createSerializedRunScan<Args extends unknown[], T>(
  runScan: (...args: Args) => Promise<T>,
): (...args: Args) => Promise<T | ScanSkippedResult> {
  let running = false;

  return async (...args: Args) => {
    if (running) {
      return { status: 'skipped', reason: 'scan_in_progress' };
    }

    running = true;

    try {
      return await runScan(...args);
    } finally {
      running = false;
    }
  };
}

export function startScheduler(input: {
  intervalMinutes: number;
  runScan: () => Promise<unknown>;
}): SchedulerHandle {
  validateIntervalMinutes(input.intervalMinutes);

  const intervalMs = input.intervalMinutes * 60 * 1000;
  let running = false;

  const timer = setInterval(() => {
    if (running) return;
    running = true;
    Promise.resolve()
      .then(input.runScan)
      .catch((error) => {
        console.error('scheduled scan failed', error);
      })
      .finally(() => {
        running = false;
      });
  }, intervalMs);

  return {
    stop() {
      clearInterval(timer);
    },
  };
}
