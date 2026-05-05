import { KeyRound, Plus, RadioTower, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SourceQueryOptions } from '../api';
import type { Keyword, SourceConfig } from '../../shared/types';

interface SettingsPanelProps {
  keywords: Keyword[];
  sources: SourceConfig[];
  onCreateKeyword: (value: string) => void | Promise<void>;
  onToggleKeyword: (id: string, enabled: boolean) => void | Promise<void>;
  onToggleSource?: (id: string, enabled: boolean) => void | Promise<void>;
  sourceFilters?: SourceQueryOptions;
  onApplySourceFilters?: (filters: SourceQueryOptions) => void | Promise<void>;
}

export function SettingsPanel({
  keywords,
  sources,
  onCreateKeyword,
  onToggleKeyword,
  onToggleSource = () => undefined,
  sourceFilters = {},
  onApplySourceFilters = () => undefined,
}: SettingsPanelProps) {
  const [keyword, setKeyword] = useState('');
  const [creatingKeyword, setCreatingKeyword] = useState(false);
  const [updatingSourceIds, setUpdatingSourceIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [sourceHealth, setSourceHealth] = useState(sourceFilters.health ?? '');
  const [sourceSort, setSourceSort] = useState<SourceQueryOptions['sort']>(
    sourceFilters.sort ?? 'created',
  );
  const [sourcePlatform, setSourcePlatform] = useState(
    sourceFilters.platform?.toString() ?? '',
  );
  const keywordSubmitInFlightRef = useRef(false);

  useEffect(() => {
    setSourceHealth(sourceFilters.health ?? '');
    setSourceSort(sourceFilters.sort ?? 'created');
    setSourcePlatform(sourceFilters.platform?.toString() ?? '');
  }, [sourceFilters]);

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

  function handleSourceFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onApplySourceFilters({
      health: sourceHealth ? sourceHealth as SourceQueryOptions['health'] : undefined,
      platform: sourcePlatform ? sourcePlatform as SourceQueryOptions['platform'] : undefined,
      sort: sourceSort,
      direction: 'desc',
    });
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
          <form className="filter-toolbar filter-toolbar--inline" onSubmit={handleSourceFilterSubmit}>
            <label className="filter-field" htmlFor="source-filter-health">
              <span>来源健康筛选</span>
              <select
                className="deck-select"
                id="source-filter-health"
                onChange={(event) => setSourceHealth(event.target.value)}
                value={sourceHealth}
              >
                <option value="">全部健康状态</option>
                <option value="error">异常来源</option>
                <option value="healthy">健康来源</option>
                <option value="never_success">尚未成功</option>
              </select>
            </label>
            <label className="filter-field" htmlFor="source-filter-platform">
              <span>来源平台</span>
              <select
                className="deck-select"
                id="source-filter-platform"
                onChange={(event) => setSourcePlatform(event.target.value)}
                value={sourcePlatform}
              >
                <option value="">全部平台</option>
                <option value="rss">RSS</option>
                <option value="github">GitHub</option>
                <option value="hacker_news">Hacker News</option>
                <option value="tavily">Tavily</option>
                <option value="search_rss">搜索 RSS</option>
                <option value="x">X/Twitter</option>
                <option value="bilibili">Bilibili</option>
                <option value="weibo_hot">微博热搜</option>
              </select>
            </label>
            <label className="filter-field" htmlFor="source-filter-sort">
              <span>来源排序</span>
              <select
                className="deck-select"
                id="source-filter-sort"
                onChange={(event) => setSourceSort(event.target.value as SourceQueryOptions['sort'])}
                value={sourceSort}
              >
                <option value="created">创建时间</option>
                <option value="name">名称</option>
                <option value="platform">平台</option>
                <option value="lastSuccess">最近成功</option>
                <option value="errorCount">错误次数</option>
                <option value="enabled">启用状态</option>
              </select>
            </label>
            <button className="console-button filter-toolbar__button" type="submit">
              <SlidersHorizontal aria-hidden="true" size={16} />
              应用来源筛选
            </button>
          </form>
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
