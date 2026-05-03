import { KeyRound, Layers3, Plus, SlidersHorizontal } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';

interface SettingsTopic {
  id: string;
  name: string;
}

interface SettingsPanelProps {
  topics: SettingsTopic[];
  onCreateTopic: (name: string) => void | Promise<void>;
  onCreateKeyword: (topicId: string, value: string) => void | Promise<void>;
}

export function SettingsPanel({ topics, onCreateTopic, onCreateKeyword }: SettingsPanelProps) {
  const [topicName, setTopicName] = useState('');
  const [keyword, setKeyword] = useState('');
  const [selectedTopicId, setSelectedTopicId] = useState(topics[0]?.id ?? '');
  const [creatingTopic, setCreatingTopic] = useState(false);
  const [creatingKeyword, setCreatingKeyword] = useState(false);
  const topicSubmitInFlightRef = useRef(false);
  const keywordSubmitInFlightRef = useRef(false);
  const activeTopicId = topics.some((topic) => topic.id === selectedTopicId)
    ? selectedTopicId
    : topics[0]?.id ?? '';

  async function handleCreateTopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextTopicName = topicName.trim();
    if (!nextTopicName || topicSubmitInFlightRef.current) return;

    topicSubmitInFlightRef.current = true;
    setCreatingTopic(true);
    try {
      await onCreateTopic(nextTopicName);
      setTopicName('');
    } finally {
      topicSubmitInFlightRef.current = false;
      setCreatingTopic(false);
    }
  }

  async function handleCreateKeyword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextKeyword = keyword.trim();
    if (!activeTopicId || !nextKeyword || keywordSubmitInFlightRef.current) return;

    keywordSubmitInFlightRef.current = true;
    setCreatingKeyword(true);
    try {
      await onCreateKeyword(activeTopicId, nextKeyword);
      setKeyword('');
    } finally {
      keywordSubmitInFlightRef.current = false;
      setCreatingKeyword(false);
    }
  }

  return (
    <section className="panel settings-console" aria-label="主题和关键词设置">
      <div className="panel-heading">
        <span className="panel-heading__kicker">
          <SlidersHorizontal aria-hidden="true" size={16} />
          CONFIG CHANNEL
        </span>
        <h2>设置</h2>
      </div>

      <div className="settings-grid">
        <form className="control-block" onSubmit={handleCreateTopic}>
          <div className="control-block__header">
            <Layers3 aria-hidden="true" size={18} />
            <span>主题控制</span>
          </div>
          <label className="field-label" htmlFor="topic-name">
            主题名称
          </label>
          <div className="control-row">
            <input
              className="deck-input"
              id="topic-name"
              onChange={(event) => setTopicName(event.target.value)}
              placeholder="例如：AI 大模型"
              type="text"
              value={topicName}
            />
            <button className="console-button" disabled={creatingTopic} type="submit">
              <Plus aria-hidden="true" size={17} />
              新增主题
            </button>
          </div>
        </form>

        <form className="control-block" onSubmit={handleCreateKeyword}>
          <div className="control-block__header">
            <KeyRound aria-hidden="true" size={18} />
            <span>种子信号</span>
          </div>
          <label className="field-label" htmlFor="keyword-value">
            种子关键词
          </label>
          <div className="control-stack">
            <select
              aria-label="选择主题"
              className="deck-input deck-select"
              disabled={topics.length === 0}
              onChange={(event) => setSelectedTopicId(event.target.value)}
              value={activeTopicId}
            >
              {topics.length > 0 ? (
                topics.map((topic) => (
                  <option key={topic.id} value={topic.id}>
                    {topic.name}
                  </option>
                ))
              ) : (
                <option value="">暂无主题</option>
              )}
            </select>
            <div className="control-row">
              <input
                className="deck-input"
                id="keyword-value"
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="例如：Claude Code"
                type="text"
                value={keyword}
              />
              <button className="console-button" disabled={!activeTopicId || creatingKeyword} type="submit">
                <Plus aria-hidden="true" size={17} />
                新增关键词
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}
