import {
  Activity,
  ChevronDown,
  KeyRound,
  Plus,
  Power,
  PowerOff,
  RadioTower,
  SlidersHorizontal,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { SourceQueryOptions } from '../api';
import type { Keyword, SourceConfig } from '../../shared/types';
import {
  sourceDisplayGroupFor,
  sourceMethodLabel,
  sourcePlatformGroupLabel,
  sourceStrategyLabel,
  sourceTypeLabel,
} from '../../shared/sourceDisplay';
import { SignalSelect, type SignalSelectOption } from './ui/SignalSelect';

interface SettingsPanelProps {
  keywords: Keyword[];
  sources: SourceConfig[];
  onCreateKeyword: (value: string) => void | Promise<void>;
  onToggleKeyword: (id: string, enabled: boolean) => void | Promise<void>;
  onToggleAllKeywords?: (enabled: boolean, ids: string[]) => void | Promise<void>;
  onToggleSource?: (id: string, enabled: boolean) => void | Promise<void>;
  onToggleAllSources?: (enabled: boolean, ids: string[]) => void | Promise<void>;
  sourceFilters?: SourceQueryOptions;
  onApplySourceFilters?: (filters: SourceQueryOptions) => void | Promise<void>;
}

type SourceSort = NonNullable<SourceQueryOptions['sort']>;

interface SourceDisplayGroup {
  id: string;
  name: string;
  sources: SourceConfig[];
  tags: string[];
  enabledCount: number;
  errorCount: number;
  lastSuccessAt?: string;
  healthSignal: ReturnType<typeof sourceHealthSignal>;
}

const sourceHealthOptions: SignalSelectOption[] = [
  { value: '', label: '全部健康状态', tone: 'muted' },
  { value: 'error', label: '异常来源', tone: 'red', hint: '优先修复' },
  { value: 'healthy', label: '健康来源', tone: 'green', hint: '稳定产出' },
  { value: 'never_success', label: '尚未成功', tone: 'amber', hint: '需要首次验证' },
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

function latestIso(values: Array<string | undefined>): string | undefined {
  return values
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0];
}

function sourceGroupHealth(sources: SourceConfig[]): ReturnType<typeof sourceHealthSignal> {
  const enabledSources = sources.filter((source) => source.enabled);
  if (enabledSources.length === 0) return { label: '停用', tone: 'paused' };
  if (enabledSources.some((source) => source.errorCount > 0)) return { label: '异常', tone: 'error' };
  if (enabledSources.some((source) => !source.lastSuccessAt)) return { label: '待验证', tone: 'pending' };
  return { label: '健康', tone: 'healthy' };
}

function groupSourcesByDisplay(sources: SourceConfig[]): SourceDisplayGroup[] {
  const groups = new Map<string, { name: string; sources: SourceConfig[] }>();

  for (const source of sources) {
    const groupId = sourceDisplayGroupFor(source);
    const groupName = sourcePlatformGroupLabel(groupId);
    const existing = groups.get(groupId);
    if (existing) {
      existing.sources.push(source);
    } else {
      groups.set(groupId, { name: groupName, sources: [source] });
    }
  }

  return Array.from(groups.entries())
    .map(([id, group]) => {
      const tags = Array.from(
        new Set(group.sources.flatMap((source) => [sourceTypeLabel(source), sourceMethodLabel(source)])),
      ).slice(0, 4);

      return {
        id,
        name: group.name,
        sources: group.sources,
        tags,
        enabledCount: group.sources.filter((source) => source.enabled).length,
        errorCount: group.sources.reduce((total, source) => total + source.errorCount, 0),
        lastSuccessAt: latestIso(group.sources.map((source) => source.lastSuccessAt)),
        healthSignal: sourceGroupHealth(group.sources),
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'));
}

export function SettingsPanel({
  keywords,
  sources,
  onCreateKeyword,
  onToggleKeyword,
  onToggleAllKeywords,
  onToggleSource = () => undefined,
  onToggleAllSources,
  sourceFilters = {},
  onApplySourceFilters = () => undefined,
}: SettingsPanelProps) {
  const [keyword, setKeyword] = useState('');
  const [creatingKeyword, setCreatingKeyword] = useState(false);
  const [updatingKeywordIds, setUpdatingKeywordIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [bulkUpdatingKeywords, setBulkUpdatingKeywords] = useState(false);
  const [bulkUpdatingSources, setBulkUpdatingSources] = useState(false);
  const [updatingSourceIds, setUpdatingSourceIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [sourceHealth, setSourceHealth] = useState(sourceFilters.health ?? '');
  const [sourceSort, setSourceSort] = useState<SourceSort>(sourceFilters.sort ?? 'created');
  const [sourceGroupFilter, setSourceGroupFilter] = useState('');
  const [expandedSourceGroupIds, setExpandedSourceGroupIds] = useState<Set<string>>(
    () => new Set(),
  );
  const keywordSubmitInFlightRef = useRef(false);

  useEffect(() => {
    setSourceHealth(sourceFilters.health ?? '');
    setSourceSort(sourceFilters.sort ?? 'created');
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
    setUpdatingKeywordIds((current) => new Set(current).add(id));
    try {
      await onToggleKeyword(id, enabled);
    } finally {
      setUpdatingKeywordIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }

  async function handleToggleAllKeywords(enabled: boolean) {
    const ids = keywords
      .filter((item) => item.enabled !== enabled)
      .map((item) => item.id);
    if (ids.length === 0) return;

    setBulkUpdatingKeywords(true);
    setUpdatingKeywordIds((current) => {
      const next = new Set(current);
      ids.forEach((id) => next.add(id));
      return next;
    });
    try {
      if (onToggleAllKeywords) {
        await onToggleAllKeywords(enabled, ids);
      } else {
        await Promise.all(ids.map((id) => onToggleKeyword(id, enabled)));
      }
    } finally {
      setBulkUpdatingKeywords(false);
      setUpdatingKeywordIds((current) => {
        const next = new Set(current);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }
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

  async function handleToggleSourceGroup(group: SourceDisplayGroup) {
    const shouldEnable = group.enabledCount < group.sources.length;
    const sourcesToUpdate = group.sources.filter((source) => source.enabled !== shouldEnable);
    if (sourcesToUpdate.length === 0) return;

    setUpdatingSourceIds((current) => {
      const next = new Set(current);
      sourcesToUpdate.forEach((source) => next.add(source.id));
      return next;
    });
    try {
      await Promise.all(
        sourcesToUpdate.map((source) => onToggleSource(source.id, shouldEnable)),
      );
    } finally {
      setUpdatingSourceIds((current) => {
        const next = new Set(current);
        sourcesToUpdate.forEach((source) => next.delete(source.id));
        return next;
      });
    }
  }

  async function handleToggleAllSources(enabled: boolean) {
    const ids = sources
      .filter((source) => source.enabled !== enabled)
      .map((source) => source.id);
    if (ids.length === 0) return;

    setBulkUpdatingSources(true);
    setUpdatingSourceIds((current) => {
      const next = new Set(current);
      ids.forEach((id) => next.add(id));
      return next;
    });
    try {
      if (onToggleAllSources) {
        await onToggleAllSources(enabled, ids);
      } else {
        await Promise.all(ids.map((id) => onToggleSource(id, enabled)));
      }
    } finally {
      setBulkUpdatingSources(false);
      setUpdatingSourceIds((current) => {
        const next = new Set(current);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }
  }

  function toggleSourceGroupExpanded(id: string) {
    setExpandedSourceGroupIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function handleSourceFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onApplySourceFilters({
      health: sourceHealth ? sourceHealth as SourceQueryOptions['health'] : undefined,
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

  function sourceGroupStatusText(group: SourceDisplayGroup): string {
    if (group.enabledCount === 0) {
      return '已停用';
    }

    return group.lastSuccessAt
      ? `最近成功 ${group.lastSuccessAt}`
      : '尚未成功扫描';
  }

  const activeKeywordCount = keywords.filter((item) => item.enabled).length;
  const enabledSourceCount = sources.filter((source) => source.enabled).length;
  const errorSourceCount = sources.filter((source) => source.errorCount > 0).length;
  const canEnableKeywords = keywords.some((item) => !item.enabled);
  const canDisableKeywords = keywords.some((item) => item.enabled);
  const canEnableSources = sources.some((source) => !source.enabled);
  const canDisableSources = sources.some((source) => source.enabled);
  const sourceGroups = useMemo(() => groupSourcesByDisplay(sources), [sources]);
  const sourceGroupOptions = useMemo<SignalSelectOption[]>(
    () => [
      { value: '', label: '全部平台 / 渠道', tone: 'muted' },
      ...sourceGroups.map((group): SignalSelectOption => ({
        value: group.id,
        label: group.name,
        tone: group.healthSignal.tone === 'error'
          ? 'red'
          : group.healthSignal.tone === 'healthy'
            ? 'green'
            : group.healthSignal.tone === 'pending'
              ? 'amber'
              : 'muted',
      })),
    ],
    [sourceGroups],
  );
  const visibleSourceGroups = sourceGroupFilter
    ? sourceGroups.filter((group) => group.id === sourceGroupFilter)
    : sourceGroups;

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
            <div className="switchboard-actions">
              <span className="switchboard-count">{activeKeywordCount} / {keywords.length} 开启</span>
              <div className="bulk-action-group" aria-label="关键词批量操作">
                <button
                  aria-label="全部开启关键词"
                  className="bulk-action-button bulk-action-button--on"
                  disabled={!canEnableKeywords || bulkUpdatingKeywords}
                  onClick={() => void handleToggleAllKeywords(true)}
                  type="button"
                >
                  <Power aria-hidden="true" size={14} />
                  全部开启
                </button>
                <button
                  aria-label="全部关闭关键词"
                  className="bulk-action-button"
                  disabled={!canDisableKeywords || bulkUpdatingKeywords}
                  onClick={() => void handleToggleAllKeywords(false)}
                  type="button"
                >
                  <PowerOff aria-hidden="true" size={14} />
                  全部关闭
                </button>
              </div>
            </div>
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
                      disabled={updatingKeywordIds.has(item.id)}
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
            <div className="bulk-action-group" aria-label="平台批量操作">
              <button
                aria-label="全部开启平台"
                className="bulk-action-button bulk-action-button--on"
                disabled={!canEnableSources || bulkUpdatingSources}
                onClick={() => void handleToggleAllSources(true)}
                type="button"
              >
                <Power aria-hidden="true" size={14} />
                全部开启
              </button>
              <button
                aria-label="全部关闭平台"
                className="bulk-action-button"
                disabled={!canDisableSources || bulkUpdatingSources}
                onClick={() => void handleToggleAllSources(false)}
                type="button"
              >
                <PowerOff aria-hidden="true" size={14} />
                全部关闭
              </button>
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
              label="平台 / 渠道"
              onChange={setSourceGroupFilter}
              options={sourceGroupOptions}
              value={sourceGroupFilter}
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
          {sources.length > 0 && visibleSourceGroups.length > 0 ? (
            <ul className="source-group-list">
              {visibleSourceGroups.map((group) => {
                const expanded = expandedSourceGroupIds.has(group.id);
                const groupUpdating = group.sources.some((source) => updatingSourceIds.has(source.id));
                const allEnabled = group.enabledCount === group.sources.length;

                return (
                  <li
                    className={`source-group source-group--${group.healthSignal.tone}`}
                    key={group.id}
                  >
                    <div className="source-group__topline">
                      <button
                        aria-expanded={expanded}
                        aria-label={`${expanded ? '收起' : '展开'} ${group.name} 来源策略`}
                        className="source-group__expand"
                        onClick={() => toggleSourceGroupExpanded(group.id)}
                        type="button"
                      >
                        <ChevronDown aria-hidden="true" className="source-group__chevron" size={17} />
                        <span className="source-group__name">{group.name}</span>
                      </button>
                      <div className="source-list__actions">
                        <span className={`source-health-badge source-health-badge--${group.healthSignal.tone}`}>
                          <Activity aria-hidden="true" size={13} />
                          {group.healthSignal.label}
                        </span>
                        <button
                          aria-checked={allEnabled}
                          aria-label={`${allEnabled ? '关闭' : '开启'} ${group.name} 来源组`}
                          className={`keyword-switch source-switch${allEnabled ? ' keyword-switch--on' : ''}`}
                          disabled={groupUpdating}
                          onClick={() => void handleToggleSourceGroup(group)}
                          role="switch"
                          type="button"
                        >
                          <span aria-hidden="true" className="keyword-switch__thumb" />
                        </button>
                      </div>
                    </div>
                    <div className="source-group__meta">
                      <span>{group.sources.length} 个策略</span>
                      <span>{group.enabledCount} / {group.sources.length} 开启</span>
                      <span>{sourceGroupStatusText(group)}</span>
                      {group.errorCount > 0 ? <span>{group.errorCount} 次错误</span> : null}
                    </div>
                    <div className="source-group__tags" aria-label={`${group.name} 信息类型`}>
                      {group.tags.map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </div>
                    {expanded ? (
                      <ul className="source-strategy-list">
                        {group.sources.map((source) => {
                          const healthSignal = sourceHealthSignal(source);

                          return (
                            <li
                              className={`source-strategy source-strategy--${healthSignal.tone}`}
                              key={source.id}
                            >
                              <div className="source-list__topline">
                                <div className="source-list__identity">
                                  <strong>{source.name}</strong>
                                  <span className="source-strategy__alias">
                                    {sourceStrategyLabel(source)}
                                  </span>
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
                                <span>{sourceTypeLabel(source)}</span>
                                <span>{sourceMethodLabel(source)}</span>
                                <span>{source.authorityLevel}</span>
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
