// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from '../../src/client/components/SettingsPanel';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

describe('SettingsPanel', () => {
  it('submits topic and keyword values', () => {
    const onCreateTopic = vi.fn();
    const onCreateKeyword = vi.fn();

    render(
      <SettingsPanel
        topics={[{ id: 'topic_1', name: 'AI 编程' }]}
        onCreateTopic={onCreateTopic}
        onCreateKeyword={onCreateKeyword}
      />,
    );

    fireEvent.change(screen.getByLabelText('主题名称'), { target: { value: 'AI 大模型' } });
    fireEvent.click(screen.getByText('新增主题'));
    expect(onCreateTopic).toHaveBeenCalledWith('AI 大模型');

    fireEvent.change(screen.getByLabelText('种子关键词'), { target: { value: 'Claude Code' } });
    fireEvent.click(screen.getByText('新增关键词'));
    expect(onCreateKeyword).toHaveBeenCalledWith('topic_1', 'Claude Code');
  });

  it('does not submit empty values', () => {
    const onCreateTopic = vi.fn();
    const onCreateKeyword = vi.fn();

    render(
      <SettingsPanel
        topics={[{ id: 'topic_1', name: 'AI 编程' }]}
        onCreateTopic={onCreateTopic}
        onCreateKeyword={onCreateKeyword}
      />,
    );

    fireEvent.change(screen.getByLabelText('主题名称'), { target: { value: '   ' } });
    fireEvent.click(screen.getByText('新增主题'));
    fireEvent.change(screen.getByLabelText('种子关键词'), { target: { value: '   ' } });
    fireEvent.click(screen.getByText('新增关键词'));

    expect(onCreateTopic).not.toHaveBeenCalled();
    expect(onCreateKeyword).not.toHaveBeenCalled();
  });

  it('submits trimmed values', () => {
    const onCreateTopic = vi.fn();
    const onCreateKeyword = vi.fn();

    render(
      <SettingsPanel
        topics={[{ id: 'topic_1', name: 'AI 编程' }]}
        onCreateTopic={onCreateTopic}
        onCreateKeyword={onCreateKeyword}
      />,
    );

    fireEvent.change(screen.getByLabelText('主题名称'), { target: { value: '  AI 大模型  ' } });
    fireEvent.click(screen.getByText('新增主题'));
    expect(onCreateTopic).toHaveBeenCalledWith('AI 大模型');

    fireEvent.change(screen.getByLabelText('种子关键词'), { target: { value: '  Claude Code  ' } });
    fireEvent.click(screen.getByText('新增关键词'));
    expect(onCreateKeyword).toHaveBeenCalledWith('topic_1', 'Claude Code');
  });

  it('disables keyword creation when there is no topic', () => {
    render(
      <SettingsPanel topics={[]} onCreateTopic={() => undefined} onCreateKeyword={() => undefined} />,
    );

    expect(screen.getByRole('button', { name: '新增关键词' })).toBeDisabled();
  });

  it('falls back to the first topic when topics change and the selected topic disappears', () => {
    const onCreateKeyword = vi.fn();
    const { rerender } = render(
      <SettingsPanel
        topics={[
          { id: 'topic_1', name: 'AI 编程' },
          { id: 'topic_2', name: '开源工具' },
        ]}
        onCreateTopic={() => undefined}
        onCreateKeyword={onCreateKeyword}
      />,
    );

    fireEvent.change(screen.getByLabelText('选择主题'), { target: { value: 'topic_2' } });
    rerender(
      <SettingsPanel
        topics={[{ id: 'topic_3', name: '新主题' }]}
        onCreateTopic={() => undefined}
        onCreateKeyword={onCreateKeyword}
      />,
    );

    fireEvent.change(screen.getByLabelText('种子关键词'), { target: { value: 'Agent' } });
    fireEvent.click(screen.getByText('新增关键词'));

    expect(onCreateKeyword).toHaveBeenCalledWith('topic_3', 'Agent');
  });

  it('prevents duplicate topic submissions while creation is pending', async () => {
    const topicRequest = deferred<void>();
    const onCreateTopic = vi.fn(() => topicRequest.promise);

    render(
      <SettingsPanel
        topics={[{ id: 'topic_1', name: 'AI 编程' }]}
        onCreateTopic={onCreateTopic}
        onCreateKeyword={() => undefined}
      />,
    );

    fireEvent.change(screen.getByLabelText('主题名称'), { target: { value: 'AI 大模型' } });
    const topicButton = screen.getByRole('button', { name: '新增主题' });
    fireEvent.click(topicButton);
    fireEvent.click(topicButton);

    expect(onCreateTopic).toHaveBeenCalledTimes(1);
    expect(topicButton).toBeDisabled();

    await act(async () => {
      topicRequest.resolve();
    });

    await waitFor(() => expect(topicButton).toBeEnabled());
  });

  it('prevents duplicate keyword submissions while creation is pending', async () => {
    const keywordRequest = deferred<void>();
    const onCreateKeyword = vi.fn(() => keywordRequest.promise);

    render(
      <SettingsPanel
        topics={[{ id: 'topic_1', name: 'AI 编程' }]}
        onCreateTopic={() => undefined}
        onCreateKeyword={onCreateKeyword}
      />,
    );

    fireEvent.change(screen.getByLabelText('种子关键词'), { target: { value: 'Claude Code' } });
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
