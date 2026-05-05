import { KeyRound, Plus, RadioTower, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import type { Keyword, SourceConfig } from '../../shared/types';

interface SettingsPanelProps {
  keywords: Keyword[];
  sources: SourceConfig[];
  onCreateKeyword: (value: string) => void | Promise<void>;
  onToggleKeyword: (id: string, enabled: boolean) => void | Promise<void>;
  onToggleSource?: (id: string, enabled: boolean) => void | Promise<void>;
}

export function SettingsPanel({
  keywords,
  sources,
  onCreateKeyword,
  onToggleKeyword,
  onToggleSource = () => undefined,
}: SettingsPanelProps) {
  const [keyword, setKeyword] = useState('');
  const [creatingKeyword, setCreatingKeyword] = useState(false);
  const [updatingSourceIds, setUpdatingSourceIds] = useState<Set<string>>(
    () => new Set(),
  );
  const keywordSubmitInFlightRef = useRef(false);

  async function handleCreateKeyword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextKeyword = keyword.trim();
    if (!nextKeyword || keywordSubmitInFlightRef.current) return;

    keywordSubmitInFlightRef.current = true;
    setCreatingKeyword(true);
    try {
      await onCreateKeyword(nextKeyword);
      setKeyword('');
    } finally {
      keywordSubmitInFlightRef.current = false;
      setCreatingKeyword(false);
    }
  }

  async function handleToggleKeyword(id: string, enabled: boolean) {
    await onToggleKeyword(id, enabled);
  }

  async function handleToggleSource(id: string, enabled: boolean) {
    setUpdatingSourceIds((current) => new Set(current).add(id));
    try {
      await onToggleSource(id, enabled);
    } finally {
      setUpdatingSourceIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }

  function sourceStatusText(source: SourceConfig): string {
    if (!source.enabled) {
      return '已停用';
    }

    return source.lastSuccessAt
      ? `最近成功 ${source.lastSuccessAt}`
      : '尚未成功扫描';
  }

  return (
    <section className="panel settings-console" aria-label="关键字搜索设置">
      <div className="panel-heading">
        <span className="panel-heading__kicker">
          <SlidersHorizontal aria-hidden="true" size={16} />
          CONFIG CHANNEL
        </span>
        <h2>设置</h2>
      </div>

      <div className="settings-grid">
        <form className="control-block" onSubmit={handleCreateKeyword}>
          <div className="control-block__header">
            <KeyRound aria-hidden="true" size={18} />
            <span>搜索关键字</span>
          </div>
          <label className="field-label" htmlFor="keyword-value">
            搜索关键字
          </label>
          <div className="control-row">
            <input
              className="deck-input"
              id="keyword-value"
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="例如：Claude Code"
              type="text"
              value={keyword}
            />
            <button className="console-button" disabled={creatingKeyword} type="submit">
              <Plus aria-hidden="true" size={17} />
              新增关键词
            </button>
          </div>
        </form>

        <div className="control-block keyword-switchboard" aria-label="关键字搜索开关">
          {keywords.length > 0 ? (
            <ul className="keyword-list">
              {keywords.map((item) => (
                <li className="keyword-list__item" key={item.id}>
                  <span className="keyword-list__value">{item.value}</span>
                  <button
                    aria-checked={item.enabled}
                    aria-label={`${item.enabled ? '关闭' : '开启'} ${item.value} 搜索`}
                    className={`keyword-switch${item.enabled ? ' keyword-switch--on' : ''}`}
                    onClick={() => void handleToggleKeyword(item.id, !item.enabled)}
                    role="switch"
                    type="button"
                  >
                    <span aria-hidden="true" className="keyword-switch__thumb" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="keyword-empty">暂无关键字</p>
          )}
        </div>

        <div className="control-block source-switchboard" aria-label="来源健康状态">
          <div className="control-block__header">
            <RadioTower aria-hidden="true" size={18} />
            <span>来源健康</span>
          </div>
          {sources.length > 0 ? (
            <ul className="source-list">
              {sources.map((source) => (
                <li className="source-list__item" key={source.id}>
                  <div className="source-list__topline">
                    <strong>{source.name}</strong>
                    <div className="source-list__actions">
                      <span className="source-platform">{source.platform}</span>
                      <button
                        aria-checked={source.enabled}
                        aria-label={`${source.enabled ? '关闭' : '开启'} ${source.name} 来源`}
                        className={`keyword-switch source-switch${source.enabled ? ' keyword-switch--on' : ''}`}
                        disabled={updatingSourceIds.has(source.id)}
                        onClick={() => void handleToggleSource(source.id, !source.enabled)}
                        role="switch"
                        type="button"
                      >
                        <span aria-hidden="true" className="keyword-switch__thumb" />
                      </button>
                    </div>
                  </div>
                  <div className="source-list__meta">
                    <span>{source.scanIntervalMinutes} 分钟</span>
                    <span>{sourceStatusText(source)}</span>
                  </div>
                  {source.errorCount > 0 ? (
                    <p className="source-error">
                      <TriangleAlert aria-hidden="true" size={15} />
                      {source.lastErrorMessage || `${source.errorCount} 次来源错误`}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="keyword-empty">暂无来源</p>
          )}
        </div>
      </div>
    </section>
  );
}
