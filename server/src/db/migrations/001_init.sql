-- Schema version tracking
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

-- Board entity
CREATE TABLE board (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  code TEXT,
  position REAL NOT NULL,
  placement TEXT NOT NULL CHECK (placement IN ('main', 'standby')),
  sort_mode TEXT NOT NULL CHECK (sort_mode IN ('eta', 'priority', 'blend', 'manual')),
  face_fields TEXT NOT NULL, -- JSON array
  card_fields TEXT NOT NULL, -- JSON array
  overdue_first INTEGER NOT NULL, -- boolean
  landed_linger_ms INTEGER,
  due_soon_window_ms INTEGER,
  notify_at_eta INTEGER -- boolean
);

-- Sector entity
CREATE TABLE sector (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  icon TEXT,
  position REAL NOT NULL
);

-- Field definition entity
CREATE TABLE field (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  type TEXT NOT NULL,
  config TEXT NOT NULL, -- JSON object
  builtin INTEGER NOT NULL, -- boolean
  enabled INTEGER NOT NULL, -- boolean
  position REAL NOT NULL
);

-- Task entity
CREATE TABLE task (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL,
  board_id TEXT NOT NULL,
  title TEXT NOT NULL,
  sector_id TEXT,
  link TEXT,
  notes TEXT,
  eta TEXT,
  eta_mode TEXT NOT NULL CHECK (eta_mode IN ('eta', 'timer')),
  timer_duration_ms INTEGER,
  due_soon_window_ms INTEGER,
  notify_at_eta INTEGER, -- boolean
  priority INTEGER NOT NULL CHECK (priority IN (0, 1, 2, 3)),
  status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'landed')),
  pinned INTEGER NOT NULL, -- boolean
  hold_until TEXT,
  manual_rank TEXT NOT NULL,
  ack_level INTEGER NOT NULL CHECK (ack_level IN (0, 1, 2, 3)),
  ack_at TEXT,
  landed_at TEXT,
  archived_at TEXT,
  trashed_at TEXT,
  "values" TEXT NOT NULL, -- JSON object
  checklist TEXT NOT NULL, -- JSON array
  repeat TEXT, -- JSON object or null
  repeat_parent_id TEXT,
  time_tracked TEXT NOT NULL, -- JSON object
  FOREIGN KEY (board_id) REFERENCES board(id) ON DELETE RESTRICT,
  FOREIGN KEY (sector_id) REFERENCES sector(id) ON DELETE SET NULL
);

CREATE INDEX idx_task_board_id ON task(board_id);
CREATE INDEX idx_task_trashed_at ON task(trashed_at);
CREATE INDEX idx_task_archived_at ON task(archived_at);

-- Alarm entity
CREATE TABLE alarm (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL,
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('before_eta', 'at')),
  offset_ms INTEGER,
  at TEXT,
  fired_at TEXT,
  acknowledged_at TEXT,
  repeat_every_ms INTEGER,
  FOREIGN KEY (task_id) REFERENCES task(id) ON DELETE CASCADE
);

CREATE INDEX idx_alarm_task_id ON alarm(task_id);

-- Notification entity
CREATE TABLE notification (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL,
  task_id TEXT,
  alarm_id TEXT,
  level INTEGER NOT NULL CHECK (level IN (0, 1, 2, 3)),
  message TEXT NOT NULL,
  late INTEGER NOT NULL, -- boolean
  acknowledged_at TEXT,
  deliveries TEXT NOT NULL, -- JSON object
  dedupe_key TEXT UNIQUE,
  FOREIGN KEY (task_id) REFERENCES task(id) ON DELETE SET NULL
);

CREATE INDEX idx_notification_created_at ON notification(created_at);

-- Template entity
CREATE TABLE template (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  board_id TEXT,
  title_pattern TEXT,
  defaults TEXT NOT NULL -- JSON object
);

-- Channel entity
CREATE TABLE channel (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type = 'ntfy'),
  enabled INTEGER NOT NULL, -- boolean
  config TEXT NOT NULL -- JSON object
);

-- Settings (single row with key='settings')
CREATE TABLE setting (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL -- JSON object
);

-- Secrets
CREATE TABLE secret (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
