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

  it('stores source platform config cursor and health fields', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-04T00:00:00.000Z'));

    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const sources = createSourcesRepository(db);

    const source = sources.create({
      name: 'OpenAI Blog',
      type: 'official',
      platform: 'rss',
      url: 'https://openai.com/blog/rss.xml',
      authorityLevel: 'official',
      scanIntervalMinutes: 15,
      configJson: { feedUrl: 'https://openai.com/blog/rss.xml' },
      enabled: true,
    });

    expect(source).toMatchObject({
      name: 'OpenAI Blog',
      type: 'official',
      platform: 'rss',
      scanIntervalMinutes: 60,
      configJson: { feedUrl: 'https://openai.com/blog/rss.xml' },
      cursorJson: {},
      lastScannedAt: undefined,
      lastSuccessAt: undefined,
      errorCount: 0,
      lastErrorMessage: '',
    });

    const success = sources.markSuccess(source.id, {
      cursorJson: { seen: ['item-1'] },
      scannedAt: '2026-05-04T00:02:00.000Z',
    });

    expect(success).toMatchObject({
      cursorJson: { seen: ['item-1'] },
      lastScannedAt: '2026-05-04T00:02:00.000Z',
      lastSuccessAt: '2026-05-04T00:02:00.000Z',
      errorCount: 0,
      lastErrorMessage: '',
    });

    const failure = sources.markFailure(source.id, {
      scannedAt: '2026-05-04T00:03:00.000Z',
      errorMessage: 'network down',
    });

    expect(failure).toMatchObject({
      lastScannedAt: '2026-05-04T00:03:00.000Z',
      lastSuccessAt: '2026-05-04T00:02:00.000Z',
      errorCount: 1,
      lastErrorMessage: 'network down',
    });

    db.close();
  });

  it('filters due sources by per-source interval and supports forced source scans', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);
    const sources = createSourcesRepository(db);

    const due = sources.create({
      name: 'HN',
      type: 'community',
      platform: 'hacker_news',
      url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
      authorityLevel: 'community',
      scanIntervalMinutes: 10,
      enabled: true,
    });
    const fresh = sources.create({
      name: 'Search RSS',
      type: 'search',
      platform: 'search_rss',
      url: 'https://www.bing.com/news/search',
      authorityLevel: 'trusted',
      scanIntervalMinutes: 60,
      enabled: true,
    });
    sources.markSuccess(fresh.id, {
      scannedAt: '2026-05-04T00:30:00.000Z',
      cursorJson: {},
    });

    expect(sources.listDue('2026-05-04T00:39:00.000Z')).toEqual([due]);
    expect(sources.listDue('2026-05-04T01:30:00.000Z')).toEqual([due, fresh]);
    expect(sources.listDue('2026-05-04T00:39:00.000Z', { forceSourceId: fresh.id })).toEqual([
      fresh,
    ]);
    expect(sources.listDue('2026-05-04T00:39:00.000Z', { forceAllSources: true })).toEqual([
      due,
      fresh,
    ]);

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
      value: '开源发布',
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
      expect.objectContaining({ value: '开源发布' }),
    ]);
    expect(keywords.listEnabledByTopic(enabledTopic.id)).toEqual([
      enabledKeyword,
    ]);

    db.close();
  });
});
