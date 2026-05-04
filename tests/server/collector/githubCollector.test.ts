import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGitHubCollector } from '../../../src/server/collector/githubCollector';
import type { SourceConfig } from '../../../src/shared/types';

afterEach(() => {
  vi.unstubAllGlobals();
});

function githubSource(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_github',
    name: 'GitHub AI Repos',
    type: 'official',
    platform: 'github',
    url: 'https://github.com/owner/repo',
    authorityLevel: 'trusted',
    scanIntervalMinutes: 15,
    configJson: { repos: ['owner/repo'] },
    cursorJson: {},
    errorCount: 0,
    lastErrorMessage: '',
    enabled: true,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

async function collectWithDefaultRequester(token = 'ghp_secret'): Promise<unknown> {
  const collector = createGitHubCollector({ token });

  return collector.collect({
    source: githubSource(),
    now: new Date('2026-05-04T00:05:00.000Z'),
    recentHours: 2,
  });
}

describe('github collector', () => {
  it('collects release events from configured repositories', async () => {
    const requestJson = vi.fn().mockResolvedValue([
      {
        id: 'evt_1',
        type: 'ReleaseEvent',
        created_at: '2026-05-04T00:00:00.000Z',
        repo: { name: 'owner/repo' },
        payload: {
          release: {
            html_url: 'https://github.com/owner/repo/releases/tag/v1',
            tag_name: 'v1',
            name: 'v1 release',
            body: 'Adds agent mode',
            published_at: '2026-05-04T00:00:00.000Z',
            reactions: { total_count: 7 },
          },
        },
      },
    ]);
    const collector = createGitHubCollector({ requestJson });

    const result = await collector.collect({
      source: {
        id: 'source_github',
        name: 'GitHub AI Repos',
        type: 'official',
        platform: 'github',
        url: 'https://github.com/owner/repo',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 15,
        configJson: { repos: ['owner/repo'], eventTypes: ['ReleaseEvent'] },
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      keyword: { id: 'keyword_1', value: 'agent', matchMode: 'semantic', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(requestJson).toHaveBeenCalledWith('/repos/owner/repo/events');
    expect(result.items[0]).toMatchObject({
      sourceId: 'source_github',
      platform: 'github',
      sourceType: 'official',
      title: 'owner/repo v1 release',
      externalId: 'evt_1',
      engagementJson: { reactions: 7 },
    });
    expect(result.nextCursor).toEqual({ seen: ['evt_1'] });
  });

  it('returns existing cursor without requesting when no valid repos are configured', async () => {
    const requestJson = vi.fn();
    const collector = createGitHubCollector({ requestJson });

    const result = await collector.collect({
      source: {
        id: 'source_github',
        name: 'GitHub AI Repos',
        type: 'official',
        platform: 'github',
        url: 'https://github.com',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 15,
        configJson: { repos: ['owner', '../repo', 'owner/repo/extra'] },
        cursorJson: { seen: ['evt_seen'] },
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(requestJson).not.toHaveBeenCalled();
    expect(result).toEqual({ items: [], nextCursor: { seen: ['evt_seen'] } });
  });

  it('skips seen and keyword-filtered events without advancing cursor', async () => {
    const requestJson = vi.fn().mockResolvedValue([
      {
        id: 'evt_seen',
        type: 'WatchEvent',
        created_at: '2026-05-04T00:00:00.000Z',
        repo: { name: 'owner/repo' },
      },
      {
        id: 'evt_filtered',
        type: 'WatchEvent',
        created_at: '2026-05-04T00:01:00.000Z',
        repo: { name: 'owner/repo' },
      },
      {
        id: 'evt_match',
        type: 'PushEvent',
        created_at: '2026-05-04T00:02:00.000Z',
        repo: { name: 'owner/repo' },
        payload: { ref: 'refs/heads/agent-mode' },
      },
    ]);
    const collector = createGitHubCollector({ requestJson });

    const result = await collector.collect({
      source: {
        id: 'source_github',
        name: 'GitHub AI Repos',
        type: 'official',
        platform: 'github',
        url: 'https://github.com/owner/repo',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 15,
        configJson: { repos: ['owner/repo'] },
        cursorJson: { seen: ['evt_seen'] },
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      keyword: { id: 'keyword_1', value: 'agent', matchMode: 'exact', enabled: true, createdAt: '', updatedAt: '' },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      externalId: 'evt_match',
      title: 'owner/repo PushEvent',
      url: 'https://github.com/owner/repo',
    });
    expect(result.nextCursor).toEqual({ seen: ['evt_match', 'evt_seen'] });
  });

  it('maps watch events conservatively', async () => {
    const requestJson = vi.fn().mockResolvedValue([
      {
        id: 'evt_watch',
        type: 'WatchEvent',
        created_at: '2026-05-04T00:00:00.000Z',
        repo: { name: 'owner/r.epo' },
      },
    ]);
    const collector = createGitHubCollector({ requestJson });

    const result = await collector.collect({
      source: {
        id: 'source_github',
        name: 'GitHub AI Repos',
        type: 'community',
        platform: 'github',
        url: 'https://github.com/owner/r.epo',
        authorityLevel: 'community',
        scanIntervalMinutes: 15,
        configJson: { repos: ['owner/r.epo'], eventTypes: ['WatchEvent'] },
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(requestJson).toHaveBeenCalledWith('/repos/owner/r.epo/events');
    expect(result.items[0]).toMatchObject({
      sourceType: 'community',
      authorityLevel: 'community',
      externalId: 'evt_watch',
      title: 'owner/r.epo WatchEvent',
      content: 'GitHub WatchEvent on owner/r.epo',
      url: 'https://github.com/owner/r.epo',
    });
  });

  it('uses GitHub headers and optional token in the default requester', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([]),
    });
    vi.stubGlobal('fetch', fetchMock);
    const collector = createGitHubCollector({ token: 'ghp_test' });

    await collector.collect({
      source: {
        id: 'source_github',
        name: 'GitHub AI Repos',
        type: 'official',
        platform: 'github',
        url: 'https://github.com/owner/repo',
        authorityLevel: 'trusted',
        scanIntervalMinutes: 15,
        configJson: { repos: ['owner/repo'] },
        cursorJson: {},
        errorCount: 0,
        lastErrorMessage: '',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(fetchMock).toHaveBeenCalledWith('https://api.github.com/repos/owner/repo/events', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ghp_test',
        'X-GitHub-Api-Version': '2026-03-10',
      },
    });
  });

  it('throws a clear non-2xx error without exposing the token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      statusText: 'Forbidden ghp_secret',
    }));

    await expect(collectWithDefaultRequester()).rejects.toThrow(
      'GitHub request failed for /repos/owner/repo/events: 403 Forbidden [redacted]',
    );
    await expect(collectWithDefaultRequester()).rejects.not.toThrow('ghp_secret');
  });

  it('wraps response JSON failures without exposing the token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.reject(new Error('invalid json for ghp_secret')),
    }));

    await expect(collectWithDefaultRequester()).rejects.toThrow(
      'GitHub response JSON parse failed for /repos/owner/repo/events: invalid json for [redacted]',
    );
    await expect(collectWithDefaultRequester()).rejects.not.toThrow('ghp_secret');
  });

  it('wraps fetch failures without exposing headers or token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(
      new Error('network failed with Authorization: Bearer ghp_secret'),
    ));

    await expect(collectWithDefaultRequester()).rejects.toThrow(
      'GitHub request failed for /repos/owner/repo/events: network failed with Authorization: Bearer [redacted]',
    );
    await expect(collectWithDefaultRequester()).rejects.not.toThrow('ghp_secret');
  });

  it('skips malformed GitHub events and advances cursor only for valid emitted events', async () => {
    const requestJson = vi.fn().mockResolvedValue([
      null,
      'evt_string',
      { type: 'WatchEvent', repo: { name: 'owner/repo' } },
      { id: 'bad_no_type', repo: { name: 'owner/repo' } },
      { id: 'bad_no_repo', type: 'WatchEvent' },
      { id: 'bad_repo_name', type: 'WatchEvent', repo: {} },
      {
        id: 'bad_release_no_release',
        type: 'ReleaseEvent',
        repo: { name: 'owner/repo' },
        payload: {},
      },
      {
        id: 'bad_release_no_url',
        type: 'ReleaseEvent',
        repo: { name: 'owner/repo' },
        payload: { release: { tag_name: 'v1', name: 'v1 release' } },
      },
      {
        id: 'bad_release_no_name',
        type: 'ReleaseEvent',
        repo: { name: 'owner/repo' },
        payload: { release: { html_url: 'https://github.com/owner/repo/releases/tag/v1' } },
      },
      {
        id: 'evt_good',
        type: 'ReleaseEvent',
        created_at: '2026-05-04T00:00:00.000Z',
        repo: { name: 'owner/repo' },
        payload: {
          release: {
            html_url: 'https://github.com/owner/repo/releases/tag/v2',
            tag_name: 'v2',
            name: 'v2 release',
            body: 'Good release',
          },
        },
      },
    ]);
    const collector = createGitHubCollector({ requestJson });

    const result = await collector.collect({
      source: githubSource({ configJson: { repos: ['owner/repo'], eventTypes: ['ReleaseEvent'] } }),
      now: new Date('2026-05-04T00:05:00.000Z'),
      recentHours: 2,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      externalId: 'evt_good',
      title: 'owner/repo v2 release',
    });
    expect(result.nextCursor).toEqual({ seen: ['evt_good'] });
  });
});
