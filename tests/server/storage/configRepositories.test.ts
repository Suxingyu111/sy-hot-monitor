import { describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createKeywordsRepository } from '../../../src/server/storage/keywordsRepository';
import { createSourcesRepository } from '../../../src/server/storage/sourcesRepository';
import { createTopicsRepository } from '../../../src/server/storage/topicsRepository';

describe('configuration repositories', () => {
  it('creates topics, keywords, and sources', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    const topics = createTopicsRepository(db);
    const keywords = createKeywordsRepository(db);
    const sources = createSourcesRepository(db);

    const topic = topics.create({
      name: 'AI 编程',
      description: 'AI coding tools',
      scanIntervalMinutes: 120,
      enabled: true,
    });

    const keyword = keywords.create({
      topicId: topic.id,
      value: 'Cursor',
      matchMode: 'semantic',
      enabled: true,
    });

    const source = sources.create({
      name: 'Hacker News',
      type: 'community',
      url: 'https://news.ycombinator.com',
      authorityLevel: 'community',
      enabled: true,
    });

    expect(topics.list()).toHaveLength(1);
    expect(keywords.listByTopic(topic.id)).toEqual([keyword]);
    expect(sources.listEnabled()).toEqual([source]);

    db.close();
  });
});
