import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/server/app';
import { createReportService } from '../../../src/server/reports/reportService';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import {
  createEventsRepository,
  type CreateEventInput,
} from '../../../src/server/storage/eventsRepository';

function createEventInput(
  overrides: Partial<CreateEventInput> = {},
): CreateEventInput {
  return {
    topicId: undefined,
    title: 'OpenAI 发布新模型',
    summary: '官方来源确认的新模型更新。',
    eventType: 'model_release',
    confidence: 'high',
    heatScore: 92,
    spoofRisk: 'low',
    notificationLevel: 'immediate',
    status: 'active',
    evidence: [
      {
        rawItemId: undefined,
        url: 'https://openai.com/news/example',
        title: 'OpenAI News',
        reason: '官方来源',
      },
    ],
    analysisJson: { shouldNotify: true },
    ...overrides,
  };
}

describe('report service', () => {
  it('generates a latest report from hot events', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createEventsRepository(db).createEvent(createEventInput());

      const report = createReportService(db).generateLatestReport();

      expect(report.title).toContain('AI 热点汇总');
      expect(report.body).toContain('OpenAI 发布新模型');
    } finally {
      db.close();
    }
  });

  it('returns a Chinese empty report when there are no events', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const report = createReportService(db).generateLatestReport();

      expect(report.title).toContain('AI 热点汇总');
      expect(report.body).toBe('当前没有可汇总的热点事件。');
    } finally {
      db.close();
    }
  });

  it('serves the latest report from the reports API', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      createEventsRepository(db).createEvent(createEventInput());

      const response = await request(createApp({ db })).get(
        '/api/reports/latest',
      );

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id: 'report_latest',
      });
      expect(response.body.title).toContain('AI 热点汇总');
      expect(response.body.body).toContain('OpenAI 发布新模型');
    } finally {
      db.close();
    }
  });
});
