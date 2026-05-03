export function App() {
  return (
    <main className="app-shell">
      <header>
        <p className="eyebrow">AI Hot Monitor</p>
        <h1>AI 热点信息流</h1>
      </header>
      <section className="empty-state">
        <h2>等待第一次扫描</h2>
        <p>配置主题和关键词后，系统会展示可信热点、来源证据和邮件通知状态。</p>
      </section>
    </main>
  );
}
