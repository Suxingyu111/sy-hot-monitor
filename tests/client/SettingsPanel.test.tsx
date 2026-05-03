// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from '../../src/client/components/SettingsPanel';
import type { Keyword } from '../../src/shared/types';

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

describe('SettingsPanel', () => {
  it('submits keyword values without a topic selector', () => {
    const onCreateKeyword = vi.fn();

    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={onCreateKeyword}
        onToggleKeyword={() => undefined}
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
      />,
    );

    fireEvent.change(screen.getByLabelText('搜索关键字'), { target: { value: '  Claude Code  ' } });
    fireEvent.click(screen.getByText('新增关键词'));
    expect(onCreateKeyword).toHaveBeenCalledWith('Claude Code');
  });

  it('keeps keyword creation available without topics', () => {
    render(
      <SettingsPanel keywords={[]} onCreateKeyword={() => undefined} onToggleKeyword={() => undefined} />,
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

  it('prevents duplicate keyword submissions while creation is pending', async () => {
    const keywordRequest = deferred<void>();
    const onCreateKeyword = vi.fn(() => keywordRequest.promise);

    render(
      <SettingsPanel
        keywords={[keyword]}
        onCreateKeyword={onCreateKeyword}
        onToggleKeyword={() => undefined}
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
});
