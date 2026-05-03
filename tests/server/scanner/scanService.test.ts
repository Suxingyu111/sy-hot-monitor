import { describe, expect, it, vi } from 'vitest';
import { createScanService } from '../../../src/server/scanner/scanService';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import { createKeywordsRepository } from '../../../src/server/storage/keywordsRepository';
import { createTopicsRepository } from '../../../src/server/storage/topicsRepository';

describe('scan service', () => {
  it('collects candidates, analyzes groups, and stores events', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const topic = createTopicsRepository(db).create({
        name: 'AI 编程',
        description: 'coding tools',
        scanIntervalMinutes: 120,
        enabled: true,
      });
      createKeywordsRepository(db).create({
        topicId: topic.id,
        value: 'Cursor',
        matchMode: 'semantic',
        enabled: true,
      });

      const collector = {
        collect: vi.fn().mockResolvedValue([
          {
            topicId: topic.id,
            sourceType: 'search',
            url: 'https://example.com/cursor',
            title: 'Cursor ships new agent mode',
            content: 'Release details',
            collectedAt: '2026-05-03T00:00:00.000Z',
            score: 0.9,
            rawJson: {},
          },
        ]),
      };
      const analyzer = {
        analyze: vi.fn().mockResolvedValue({
          isRelevant: true,
          eventType: 'product_update',
          confidence: 'high',
          heatScore: 90,
          spoofRisk: 'low',
          shouldNotify: true,
          notificationLevel: 'immediate',
          summary: 'Cursor 发布新 Agent 能力。',
          evidence: ['搜索结果显示发布信息'],
        }),
      };
      const notifier = {
        notifyImmediateEvents: vi.fn().mockResolvedValue(1),
      };

      const service = createScanService({ db, collector, analyzer, notifier });
      const result = await service.runOnce();

      expect(result.status).toBe('success');
      expect(result.candidateCount).toBe(1);
      expect(result.eventCount).toBe(1);
      expect(result.notificationCount).toBe(1);
    } finally {
      db.close();
    }
  });
});
