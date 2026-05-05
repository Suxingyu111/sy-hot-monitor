import {
  Activity,
  KeyRound,
  Plus,
  RadioTower,
  SlidersHorizontal,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SourceQueryOptions } from '../api';
import type { Keyword, SourceConfig } from '../../shared/types';
import { SignalSelect, type SignalSelectOption } from './ui/SignalSelect';

interface SettingsPanelProps {
  keywords: Keyword[];
  sources: SourceConfig[];
  onCreateKeyword: (value: string) => void | Promise<void>;
  onToggleKeyword: (id: string, enabled: boolean) => void | Promise<void>;
  onToggleSource?: (id: string, enabled: boolean) => void | Promise<void>;
  sourceFilters?: SourceQueryOptions;
  onApplySourceFilters?: (filters: SourceQueryOptions) => void | Promise<void>;
}

type SourceSort = NonNullable<SourceQueryOptions['sort']>;

const sourceHealthOptions: SignalSelectOption[] = [
  { value: '', label: '全部健康状态', tone: 'muted' },
  { value: 'error', label: '异常来源', tone: 'red', hint: '优先修复' },
  { value: 'healthy', label: '健康来源', tone: 'green', hint: '稳定产出' },
  { value: 'never_success', label: '尚未成功', tone: 'amber', hint: '需要首次验证' },
];

const sourcePlatformOptions: SignalSelectOption[] = [
  { value: '', label: '全部平台', tone: 'muted' },
  { value: 'rss', label: 'RSS', tone: 'cyan' },
  { value: 'hacker_news', label: 'Hacker News', tone: 'amber' },
  { value: 'search_rss', label: '搜索 RSS', tone: 'cyan' },
  { value: 'searxng', label: 'SearXNG', tone: 'green' },
  { value: 'duckduckgo_lite', label: 'DuckDuckGo Lite', tone: 'amber' },
  { value: 'sogou_weixin', label: '搜狗微信', tone: 'green' },
  { value: 'x', label: 'X/Twitter', tone: 'hot' },
  { value: 'bilibili', label: 'Bilibili', tone: 'hot' },
  { value: 'weibo_hot', label: '微博热搜', tone: 'red' },
];

const sourceSortOptions: SignalSelectOption[] = [
  { value: 'created', label: '创建时间', tone: 'muted' },
  { value: 'name', label: '名称', tone: 'cyan' },
  { value: 'platform', label: '平台', tone: 'violet' },
  { value: 'lastSuccess', label: '最近成功', tone: 'green' },
  { value: 'errorCount', label: '错误次数', tone: 'red' },
  { value: 'enabled', label: '启用状态', tone: 'amber' },
];

function keywordModeLabel(matchMode: Keyword['matchMode']) {
  return matchMode === 'semantic' ? '语义匹配' : '精准匹配';
}

function sourceHealthSignal(source: SourceConfig) {
  if (!source.enabled) {
    return { label: '停用', tone: 'paused' };
  }

  if (source.errorCount > 0) {
    return { label: '异常', tone: 'error' };
  }

  if (!source.lastSuccessAt) {
    return { label: '待验证', tone: 'pending' };
  }

  return { label: '健康', tone: 'healthy' };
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
  const [sourceSort, setSourceSort] = useState<SourceSort>(sourceFilters.sort ?? 'created');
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

  const activeKeywordCount = keywords.filter((item) => item.enabled).length;
  const enabledSourceCount = sources.filter((source) => source.enabled).length;
  const errorSourceCount = sources.filter((source) => source.errorCount > 0).length;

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
          <div className="switchboard-header">
            <div>
              <span className="switchboard-header__kicker">KEYWORD SIGNALS</span>
              <strong>关键词监听</strong>
            </div>
            <span className="switchboard-count">{activeKeywordCount} / {keywords.length} 开启</span>
          </div>
          {keywords.length > 0 ? (
            <ul className="keyword-list">
              {keywords.map((item) => (
                <li
                  className={`keyword-list__item${item.enabled ? ' keyword-list__item--active' : ' keyword-list__item--paused'}`}
                  key={item.id}
                >
                  <div className="keyword-list__copy">
                    <span className="keyword-list__value">{item.value}</span>
                    <span className="keyword-list__meta">
                      <span>{keywordModeLabel(item.matchMode)}</span>
                      <span>{item.enabled ? '正在监听' : '暂停监听'}</span>
                    </span>
                  </div>
                  <div className="keyword-list__control">
                    <span className={`keyword-state${item.enabled ? ' keyword-state--on' : ''}`}>
                      {item.enabled ? 'ON' : 'OFF'}
                    </span>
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
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="keyword-empty">暂无关键字</p>
          )}
        </div>

        <div className="control-block source-switchboard" aria-label="来源健康状态">
          <div className="source-section-header">
            <div className="control-block__header">
              <RadioTower aria-hidden="true" size={18} />
              <span>来源健康</span>
            </div>
            <div className="source-section-stats" aria-label="来源概览">
              <span>启用 {enabledSourceCount} / {sources.length}</span>
              <span className={errorSourceCount > 0 ? 'source-section-stats__warning' : undefined}>
                异常 {errorSourceCount}
              </span>
            </div>
          </div>
          <form className="filter-toolbar filter-toolbar--inline" onSubmit={handleSourceFilterSubmit}>
            <SignalSelect
              id="source-filter-health"
              label="来源健康筛选"
              onChange={setSourceHealth}
              options={sourceHealthOptions}
              value={sourceHealth}
            />
            <SignalSelect
              id="source-filter-platform"
              label="来源平台"
              onChange={setSourcePlatform}
              options={sourcePlatformOptions}
              value={sourcePlatform}
            />
            <SignalSelect
              id="source-filter-sort"
              label="来源排序"
              onChange={(nextValue) => setSourceSort(nextValue as SourceSort)}
              options={sourceSortOptions}
              value={sourceSort}
            />
            <button className="console-button filter-toolbar__button" type="submit">
              <SlidersHorizontal aria-hidden="true" size={16} />
              应用来源筛选
            </button>
          </form>
          {sources.length > 0 ? (
            <ul className="source-list">
              {sources.map((source) => {
                const healthSignal = sourceHealthSignal(source);

                return (
                  <li
                    className={`source-list__item source-list__item--${healthSignal.tone}`}
                    key={source.id}
                  >
                    <div className="source-list__topline">
                      <div className="source-list__identity">
                        <strong>{source.name}</strong>
                        <span className={`source-health-badge source-health-badge--${healthSignal.tone}`}>
                          <Activity aria-hidden="true" size={13} />
                          {healthSignal.label}
                        </span>
                      </div>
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
                      <span>{source.authorityLevel}</span>
                      <span>{source.type}</span>
                      <span>{sourceStatusText(source)}</span>
                    </div>
                    {source.errorCount > 0 ? (
                      <p className="source-error">
                        <TriangleAlert aria-hidden="true" size={15} />
                        {source.lastErrorMessage || `${source.errorCount} 次来源错误`}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="keyword-empty">暂无来源</p>
          )}
        </div>
      </div>
    </section>
  );
}
