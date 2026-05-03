export interface SchedulerHandle {
  stop(): void;
}

export function startScheduler(input: {
  intervalMinutes: number;
  runScan: () => Promise<unknown>;
}): SchedulerHandle {
  const intervalMs = input.intervalMinutes * 60 * 1000;
  let running = false;

  const timer = setInterval(() => {
    if (running) return;
    running = true;
    input
      .runScan()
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
