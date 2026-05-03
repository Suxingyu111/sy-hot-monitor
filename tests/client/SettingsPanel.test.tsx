// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from '../../src/client/components/SettingsPanel';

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
});
