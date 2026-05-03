import type { AppDatabase } from '../storage/database.js';
import { createEventsRepository } from '../storage/eventsRepository.js';

export interface LatestReport {
  id: 'report_latest';
  title: string;
  body: string;
}

export function createReportService(db: AppDatabase) {
  const events = createEventsRepository(db);

  return {
    generateLatestReport(): LatestReport {
      const date = new Date().toISOString().slice(0, 10);
      const latestEvents = events.list({ limit: 10 });

      return {
        id: 'report_latest',
        title: `AI 热点汇总｜${date}`,
        body:
          latestEvents.length === 0
            ? '当前没有可汇总的热点事件。'
            : latestEvents
                .map(
                  (event, index) =>
                    `${index + 1}. ${event.title}\n` +
                    `可信度：${event.confidence}｜热度：${event.heatScore}｜通知等级：${event.notificationLevel}\n` +
                    `摘要：${event.summary}`,
                )
                .join('\n\n'),
      };
    },
  };
}
