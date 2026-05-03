import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDatabase, migrateDatabase } from '../../../src/server/storage/database';
import { createKeywordsRepository } from '../../../src/server/storage/keywordsRepository';
import { createSourcesRepository } from '../../../src/server/storage/sourcesRepository';
import { createTopicsRepository } from '../../../src/server/storage/topicsRepository';

afterEach(() => {
  vi.useRealTimers();
});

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

  it('creates standalone keywords and updates enabled state', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-03T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    const keywords = createKeywordsRepository(db);

    const original = keywords.create({
      value: 'Claude Code',
      matchMode: 'semantic',
      enabled: true,
    });

    vi.setSystemTime(new Date('2026-05-03T00:01:00.000Z'));

    const updated = keywords.update(original.id, { enabled: false });

    if (!updated) {
      throw new Error('Expected keyword to be updated');
    }

    expect(original.topicId).toBeUndefined();
    expect(updated).toEqual({
      ...original,
      enabled: false,
      updatedAt: '2026-05-03T00:01:00.000Z',
    });
    expect(keywords.list()).toEqual([updated]);
    expect(keywords.listEnabled()).toEqual([]);

    db.close();
  });

  it('updates topic fields partially while preserving omitted fields', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-03T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const topics = createTopicsRepository(db);

    const original = topics.create({
      name: 'AI 编程',
      description: 'AI coding tools',
      scanIntervalMinutes: 120,
      enabled: true,
    });

    vi.setSystemTime(new Date('2026-05-03T00:01:00.000Z'));

    const updated = topics.update(original.id, {
      name: 'AI 工具',
      enabled: false,
    });

    if (!updated) {
      throw new Error('Expected topic to be updated');
    }

    expect(updated.updatedAt).not.toBe(original.updatedAt);
    expect(updated).toEqual({
      ...original,
      name: 'AI 工具',
      enabled: false,
      updatedAt: '2026-05-03T00:01:00.000Z',
    });
    expect(topics.list()).toEqual([updated]);

    db.close();
  });

  it('returns undefined when updating a missing topic', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const topics = createTopicsRepository(db);

    expect(topics.update('missing', { enabled: false })).toBeUndefined();
    expect(topics.list()).toEqual([]);

    db.close();
  });

  it('updates source fields partially while preserving omitted fields', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-03T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const sources = createSourcesRepository(db);

    const original = sources.create({
      name: 'Hacker News',
      type: 'community',
      url: 'https://news.ycombinator.com',
      authorityLevel: 'community',
      enabled: true,
    });

    vi.setSystemTime(new Date('2026-05-03T00:01:00.000Z'));

    const updated = sources.update(original.id, {
      url: 'https://news.ycombinator.com/newest',
      enabled: false,
    });

    if (!updated) {
      throw new Error('Expected source to be updated');
    }

    expect(updated.updatedAt).not.toBe(original.updatedAt);
    expect(updated).toEqual({
      ...original,
      url: 'https://news.ycombinator.com/newest',
      enabled: false,
      updatedAt: '2026-05-03T00:01:00.000Z',
    });
    expect(sources.list()).toEqual([updated]);

    db.close();
  });

  it('returns undefined when updating a missing source', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const sources = createSourcesRepository(db);

    expect(sources.update('missing', { enabled: false })).toBeUndefined();
    expect(sources.list()).toEqual([]);

    db.close();
  });

  it('filters disabled topics, sources, and keywords', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-03T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);

    const topics = createTopicsRepository(db);
    const keywords = createKeywordsRepository(db);
    const sources = createSourcesRepository(db);

    const enabledTopic = topics.create({
      name: 'AI 编程',
      description: 'AI coding tools',
      scanIntervalMinutes: 120,
      enabled: true,
    });
    topics.create({
      name: '机器人',
      description: 'Robotics news',
      scanIntervalMinutes: 60,
      enabled: false,
    });

    const enabledKeyword = keywords.create({
      topicId: enabledTopic.id,
      value: 'Cursor',
      matchMode: 'semantic',
      enabled: true,
    });
    keywords.create({
      topicId: enabledTopic.id,
      value: 'disabled keyword',
      matchMode: 'exact',
      enabled: false,
    });

    vi.setSystemTime(new Date('2026-05-03T00:01:00.000Z'));

    const otherTopic = topics.create({
      name: '开源',
      description: 'Open source news',
      scanIntervalMinutes: 180,
      enabled: true,
    });
    keywords.create({
      topicId: otherTopic.id,
      value: 'GitHub',
      matchMode: 'exact',
      enabled: true,
    });

    const enabledSource = sources.create({
      name: 'Hacker News',
      type: 'community',
      url: 'https://news.ycombinator.com',
      authorityLevel: 'community',
      enabled: true,
    });
    sources.create({
      name: 'Disabled Source',
      type: 'search',
      url: 'https://example.com/search',
      authorityLevel: 'trusted',
      enabled: false,
    });

    expect(topics.listEnabled()).toEqual([enabledTopic, otherTopic]);
    expect(sources.listEnabled()).toEqual([enabledSource]);
    expect(keywords.listEnabled()).toEqual([
      enabledKeyword,
      expect.objectContaining({ value: 'GitHub' }),
    ]);
    expect(keywords.listEnabledByTopic(enabledTopic.id)).toEqual([
      enabledKeyword,
    ]);

    db.close();
  });
});
