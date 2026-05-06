PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  scan_interval_minutes INTEGER NOT NULL DEFAULT 120,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS keywords (
  id TEXT PRIMARY KEY,
  topic_id TEXT,
  value TEXT NOT NULL,
  match_mode TEXT NOT NULL DEFAULT 'semantic',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'rss',
  url TEXT NOT NULL DEFAULT '',
  authority_level TEXT NOT NULL DEFAULT 'community',
  scan_interval_minutes INTEGER NOT NULL DEFAULT 60,
  config_json TEXT NOT NULL DEFAULT '{}',
  cursor_json TEXT NOT NULL DEFAULT '{}',
  last_scanned_at TEXT,
  last_success_at TEXT,
  error_count INTEGER NOT NULL DEFAULT 0,
  last_error_message TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS raw_items (
  id TEXT PRIMARY KEY,
  source_id TEXT,
  topic_id TEXT,
  source_type TEXT NOT NULL DEFAULT 'search',
  platform TEXT NOT NULL DEFAULT 'search_rss',
  authority_level TEXT NOT NULL DEFAULT 'community',
  external_id TEXT,
  engagement_json TEXT NOT NULL DEFAULT '{}',
  dedupe_key TEXT NOT NULL,
  content_fingerprint TEXT NOT NULL,
  published_at_precision TEXT NOT NULL DEFAULT 'unknown',
  freshness_status TEXT NOT NULL DEFAULT 'unknown',
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  published_at TEXT,
  collected_at TEXT NOT NULL,
  score REAL NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE SET NULL,
  FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS raw_item_enrichments (
  id TEXT PRIMARY KEY,
  raw_item_id TEXT NOT NULL UNIQUE,
  canonical_url TEXT,
  resolved_url TEXT,
  extracted_title TEXT,
  excerpt TEXT,
  full_text TEXT,
  author TEXT,
  site_name TEXT,
  language TEXT,
  image_url TEXT,
  published_at TEXT,
  published_at_source TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL,
  error_message TEXT NOT NULL DEFAULT '',
  fetched_at TEXT,
  content_fingerprint TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (raw_item_id) REFERENCES raw_items(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS raw_item_enrichments_canonical_url_idx
ON raw_item_enrichments(canonical_url);

CREATE TABLE IF NOT EXISTS item_user_actions (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(target_type, target_id, action)
);

CREATE INDEX IF NOT EXISTS item_user_actions_target_idx
ON item_user_actions(target_type, target_id);

CREATE TABLE IF NOT EXISTS candidate_groups (
  group_key TEXT PRIMARY KEY,
  topic_id TEXT,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  priority_score REAL NOT NULL DEFAULT 0,
  pre_analysis_heat_score REAL NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  freshness_status_counts TEXT NOT NULL DEFAULT '{}',
  source_platforms TEXT NOT NULL DEFAULT '[]',
  source_types TEXT NOT NULL DEFAULT '[]',
  authority_levels TEXT NOT NULL DEFAULT '[]',
  keyword_values TEXT NOT NULL DEFAULT '[]',
  raw_item_ids TEXT NOT NULL DEFAULT '[]',
  analysis_attempts INTEGER NOT NULL DEFAULT 0,
  last_analysis_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS candidate_groups_pending_priority_idx
ON candidate_groups(status, priority_score DESC, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  topic_id TEXT,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  event_type TEXT NOT NULL,
  confidence TEXT NOT NULL,
  heat_score INTEGER NOT NULL,
  spoof_risk TEXT NOT NULL,
  notification_level TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  analysis_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS event_evidence (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  raw_item_id TEXT,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
  FOREIGN KEY (raw_item_id) REFERENCES raw_items(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS scan_runs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  phase TEXT NOT NULL DEFAULT 'queued',
  started_at TEXT NOT NULL,
  finished_at TEXT,
  candidate_count INTEGER NOT NULL DEFAULT 0,
  event_count INTEGER NOT NULL DEFAULT 0,
  notification_count INTEGER NOT NULL DEFAULT 0,
  total_sources INTEGER NOT NULL DEFAULT 0,
  completed_sources INTEGER NOT NULL DEFAULT 0,
  total_keywords INTEGER NOT NULL DEFAULT 0,
  completed_keywords INTEGER NOT NULL DEFAULT 0,
  total_collect_tasks INTEGER NOT NULL DEFAULT 0,
  completed_collect_tasks INTEGER NOT NULL DEFAULT 0,
  current_source_name TEXT NOT NULL DEFAULT '',
  current_keyword TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT NOT NULL DEFAULT '',
  sent_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS content_translations (
  id TEXT PRIMARY KEY,
  raw_item_id TEXT NOT NULL,
  content_fingerprint TEXT NOT NULL,
  target_language TEXT NOT NULL DEFAULT 'zh-CN',
  translated_title TEXT NOT NULL,
  translated_content TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(raw_item_id, content_fingerprint, target_language),
  FOREIGN KEY (raw_item_id) REFERENCES raw_items(id) ON DELETE CASCADE
);
