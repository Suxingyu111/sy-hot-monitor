// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from '../../src/client/components/SettingsPanel';
import type { Keyword, SourceConfig } from '../../src/shared/types';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

const keyword: Keyword = {
  id: 'keyword_1',
  value: 'Claude Code',
  matchMode: 'semantic',
  enabled: true,
  createdAt: '2026-05-03T00:00:00.000Z',
  updatedAt: '2026-05-03T00:00:00.000Z',
};

const source: SourceConfig = {
  id: 'source_1',
  name: 'HN',
  type: 'community',
  platform: 'hacker_news',
  url: 'https://hacker-news.firebaseio.com/v0/newstories.json',
  authorityLevel: 'community',
  scanIntervalMinutes: 10,
  configJson: { list: 'newstories' },
  cursorJson: {},
  lastScannedAt: '2026-05-04T00:05:00.000Z',
  lastSuccessAt: '2026-05-04T00:00:00.000Z',
  errorCount: 0,
  lastErrorMessage: '',
  enabled: true,
  createdAt: '2026-05-03T00:00:00.000Z',
  updatedAt: '2026-05-03T00:00:00.000Z',
};

describe('SettingsPanel', () => {
  it('submits keyword values without a topic selector', () => {
    const onCreateKeyword = vi.fn();

    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={onCreateKeyword}
        onToggleKeyword={() => undefined}
        sources={[]}
      />,
    );

    expect(screen.queryByLabelText('主题名称')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('选择主题')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('搜索关键字'), { target: { value: 'OpenAI Codex' } });
    fireEvent.click(screen.getByText('新增关键词'));
    expect(onCreateKeyword).toHaveBeenCalledWith('OpenAI Codex');
  });

  it('does not submit empty values', () => {
    const onCreateKeyword = vi.fn();

    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={onCreateKeyword}
        onToggleKeyword={() => undefined}
        sources={[]}
      />,
    );

    fireEvent.change(screen.getByLabelText('搜索关键字'), { target: { value: '   ' } });
    fireEvent.click(screen.getByText('新增关键词'));

    expect(onCreateKeyword).not.toHaveBeenCalled();
  });

  it('submits trimmed values', () => {
    const onCreateKeyword = vi.fn();

    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={onCreateKeyword}
        onToggleKeyword={() => undefined}
        sources={[]}
      />,
    );

    fireEvent.change(screen.getByLabelText('搜索关键字'), { target: { value: '  Claude Code  ' } });
    fireEvent.click(screen.getByText('新增关键词'));
    expect(onCreateKeyword).toHaveBeenCalledWith('Claude Code');
  });

  it('keeps keyword creation available without topics', () => {
    render(
      <SettingsPanel
        keywords={[]}
        onCreateKeyword={() => undefined}
        onToggleKeyword={() => undefined}
        sources={[]}
      />,
    );

    expect(screen.getByRole('button', { name: '新增关键词' })).toBeEnabled();
  });

  it('toggles keyword search on and off', () => {
    const onToggleKeyword = vi.fn();

    render(
      <SettingsPanel
        keywords={[
          keyword,
          {
            ...keyword,
            id: 'keyword_2',
            value: 'OpenAI Codex',
            enabled: false,
          },
        ]}
        onCreateKeyword={() => undefined}
        onToggleKeyword={onToggleKeyword}
        sources={[]}
      />,
    );

    const enabledSwitch = screen.getByRole('switch', { name: '关闭 Claude Code 搜索' });
    const disabledSwitch = screen.getByRole('switch', { name: '开启 OpenAI Codex 搜索' });

    expect(enabledSwitch).toBeChecked();
    expect(disabledSwitch).not.toBeChecked();

    fireEvent.click(enabledSwitch);
    expect(onToggleKeyword).toHaveBeenCalledWith('keyword_1', false);

    fireEvent.click(disabledSwitch);
    expect(onToggleKeyword).toHaveBeenCalledWith('keyword_2', true);
  });

  it('toggles all keyword searches with one click', async () => {
    const onToggleAllKeywords = vi.fn();

    render(
      <SettingsPanel
        keywords={[
          keyword,
          {
            ...keyword,
            id: 'keyword_2',
            value: 'OpenAI Codex',
            enabled: false,
          },
        ]}
        onCreateKeyword={() => undefined}
        onToggleAllKeywords={onToggleAllKeywords}
        onToggleKeyword={() => undefined}
        sources={[]}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '全部开启关键词' }));
    });
    expect(onToggleAllKeywords).toHaveBeenCalledWith(true, ['keyword_2']);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '全部关闭关键词' }));
    });
    expect(onToggleAllKeywords).toHaveBeenCalledWith(false, ['keyword_1']);
  });

  it('prevents duplicate keyword submissions while creation is pending', async () => {
    const keywordRequest = deferred<void>();
    const onCreateKeyword = vi.fn(() => keywordRequest.promise);

    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={onCreateKeyword}
        onToggleKeyword={() => undefined}
        sources={[]}
      />,
    );

    fireEvent.change(screen.getByLabelText('搜索关键字'), { target: { value: 'Claude Code' } });
    const keywordButton = screen.getByRole('button', { name: '新增关键词' });
    fireEvent.click(keywordButton);
    fireEvent.click(keywordButton);

    expect(onCreateKeyword).toHaveBeenCalledTimes(1);
    expect(keywordButton).toBeDisabled();

    await act(async () => {
      keywordRequest.resolve();
    });

    await waitFor(() => expect(keywordButton).toBeEnabled());
  });

  it('renders compact source health rows below keyword settings', () => {
    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={() => undefined}
        onToggleKeyword={() => undefined}
        sources={[
          source,
          {
            ...source,
            id: 'source_2',
            name: 'Broken RSS',
            platform: 'rss',
            scanIntervalMinutes: 20,
            lastSuccessAt: undefined,
            errorCount: 2,
            lastErrorMessage: 'Fetch failed with a very long upstream timeout message',
          },
        ]}
      />,
    );

    expect(screen.getByRole('button', { name: '展开 Hacker News 来源策略' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '展开 RSS 来源策略' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '展开 Hacker News 来源策略' }));
    fireEvent.click(screen.getByRole('button', { name: '展开 RSS 来源策略' }));

    expect(screen.getByText('HN')).toBeInTheDocument();
    expect(screen.getByText('hacker_news')).toBeInTheDocument();
    expect(screen.getByText('10 分钟')).toBeInTheDocument();
    expect(screen.getAllByText('最近成功 2026-05-04T00:00:00.000Z').length).toBeGreaterThan(0);
    expect(screen.getAllByText('尚未成功扫描').length).toBeGreaterThan(0);
    expect(screen.getByText(/Fetch failed/)).toBeInTheDocument();
  });

  it('groups source strategies by platform and channel before showing details', () => {
    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={() => undefined}
        onToggleKeyword={() => undefined}
        sources={[
          {
            ...source,
            id: 'source_x_official',
            name: 'X/Twitter Official Accounts',
            platform: 'x',
          },
          {
            ...source,
            id: 'source_x_domain',
            name: 'X/Twitter Domain Evidence',
            platform: 'x',
          },
          {
            ...source,
            id: 'source_google_blog',
            name: 'Google DeepMind Blog RSS',
            platform: 'rss',
            type: 'official',
            authorityLevel: 'official',
            configJson: { feedUrl: 'https://deepmind.google/blog/rss.xml' },
          },
          {
            ...source,
            id: 'source_google_news',
            name: 'Google News RSS Search',
            platform: 'search_rss',
            type: 'search',
            authorityLevel: 'trusted',
            configJson: { provider: 'google_news' },
          },
          {
            ...source,
            id: 'source_bing_news',
            name: 'Bing News RSS Search',
            platform: 'search_rss',
            type: 'search',
            authorityLevel: 'trusted',
            configJson: { provider: 'bing_news' },
          },
        ]}
      />,
    );

    expect(screen.getByRole('button', { name: '展开 X/Twitter 来源策略' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '展开 Google 来源策略' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '展开 Bing 来源策略' })).toBeInTheDocument();
    expect(screen.getAllByText('2 个策略')).toHaveLength(2);
    expect(screen.queryByText('X/Twitter Official Accounts')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '展开 X/Twitter 来源策略' }));

    expect(screen.getByText('X/Twitter Official Accounts')).toBeInTheDocument();
    expect(screen.getByText('官方账号监听')).toBeInTheDocument();
    expect(screen.getByText('官方域名证据')).toBeInTheDocument();
  });

  it('marks disabled sources separately from sources that have not succeeded', () => {
    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={() => undefined}
        onToggleKeyword={() => undefined}
        onToggleSource={() => undefined}
        sources={[
          {
            ...source,
            id: 'source_2',
            name: 'Custom SearXNG Search',
            platform: 'searxng',
            enabled: false,
            lastScannedAt: undefined,
            lastSuccessAt: undefined,
          },
        ]}
      />,
    );

    expect(screen.getByText('已停用')).toBeInTheDocument();
    expect(screen.queryByText('尚未成功扫描')).not.toBeInTheDocument();
  });

  it('toggles source collection on and off', () => {
    const onToggleSource = vi.fn();

    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={() => undefined}
        onToggleKeyword={() => undefined}
        onToggleSource={onToggleSource}
        sources={[
          {
            ...source,
            id: 'source_2',
            name: 'Custom SearXNG Search',
            platform: 'searxng',
            enabled: false,
          },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '展开 SearXNG 来源策略' }));

    const sourceSwitch = screen.getByRole('switch', {
      name: '开启 Custom SearXNG Search 来源',
    });

    expect(sourceSwitch).not.toBeChecked();

    fireEvent.click(sourceSwitch);

    expect(onToggleSource).toHaveBeenCalledWith('source_2', true);
  });

  it('toggles all platform sources with one click', async () => {
    const onToggleAllSources = vi.fn();

    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={() => undefined}
        onToggleAllSources={onToggleAllSources}
        onToggleKeyword={() => undefined}
        onToggleSource={() => undefined}
        sources={[
          source,
          {
            ...source,
            id: 'source_2',
            name: 'Custom SearXNG Search',
            platform: 'searxng',
            enabled: false,
          },
        ]}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '全部开启平台' }));
    });
    expect(onToggleAllSources).toHaveBeenCalledWith(true, ['source_2']);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '全部关闭平台' }));
    });
    expect(onToggleAllSources).toHaveBeenCalledWith(false, ['source_1']);
  });
});
