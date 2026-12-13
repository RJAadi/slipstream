// Core types
export type Id = string;
export type ISO = string;

// Priority levels: Low, Normal, High, Urgent
export type Priority = 0 | 1 | 2 | 3;

// Attention levels: none, due soon, alert, overdue
export type Level = 0 | 1 | 2 | 3;

// Sort modes
export type SortMode = 'eta' | 'priority' | 'blend' | 'manual';

// Entity types
export type EntityName =
  | 'board'
  | 'sector'
  | 'field'
  | 'task'
  | 'alarm'
  | 'template'
  | 'channel'
  | 'notification';

// Fluent 2 color keys (all 49 shared colors)
export const FLUENT_COLOR_KEYS = [
  'darkRed',
  'burgundy',
  'cranberry',
  'red',
  'darkOrange',
  'bronze',
  'pumpkin',
  'orange',
  'peach',
  'marigold',
  'yellow',
  'gold',
  'brass',
  'brown',
  'darkBrown',
  'lime',
  'forest',
  'seafoam',
  'lightGreen',
  'green',
  'darkGreen',
  'lightTeal',
  'teal',
  'darkTeal',
  'cyan',
  'steel',
  'lightBlue',
  'blue',
  'royalBlue',
  'darkBlue',
  'cornflower',
  'navy',
  'lavender',
  'purple',
  'darkPurple',
  'orchid',
  'grape',
  'berry',
  'lilac',
  'pink',
  'hotPink',
  'magenta',
  'plum',
  'beige',
  'mink',
  'silver',
  'platinum',
  'anchor',
  'charcoal',
] as const;

export type FluentColorKey = typeof FLUENT_COLOR_KEYS[number];

// Field types
export type FieldType =
  | 'priority'
  | 'alarms'
  | 'notes'
  | 'checklist'
  | 'repeat'
  | 'time_tracked'
  | 'progress'
  | 'text'
  | 'longtext'
  | 'number'
  | 'select'
  | 'multiselect'
  | 'checkbox'
  | 'date'
  | 'datetime'
  | 'duration'
  | 'url'
  | 'rating';

// Base entity with common fields
export interface Base {
  id: Id;
  owner: string;
  createdAt: ISO;
  updatedAt: ISO;
  version: number;
}

// Field configuration
export interface FieldConfig {
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: { id: Id; label: string; color: FluentColorKey }[];
  ratingMax?: number;
  placeholder?: string;
}

// Board entity
export interface Board extends Base {
  name: string;
  code: string | null;
  position: number;
  placement: 'main' | 'standby';
  sortMode: SortMode;
  faceFields: Id[];
  cardFields: Id[];
  overdueFirst: boolean;
  landedLingerMs: number | null;
  dueSoonWindowMs: number | null;
  notifyAtEta: boolean | null;
}

// Sector entity
export interface Sector extends Base {
  name: string;
  color: FluentColorKey;
  icon: string | null;
  position: number;
}

// Field definition entity
export interface FieldDef extends Base {
  key: string;
  label: string;
  type: FieldType;
  config: FieldConfig;
  builtin: boolean;
  enabled: boolean;
  position: number;
}

// Repeat rule
export interface RepeatRule {
  freq: 'day' | 'week' | 'month';
  interval: number;
  weekdays?: number[];
  monthDay?: number | 'last';
  anchor: 'eta' | 'landed';
  time?: string;
}

// Task entity
export interface Task extends Base {
  boardId: Id;
  title: string;
  sectorId: Id | null;
  link: string | null;
  notes: string | null;
  eta: ISO | null;
  etaMode: 'eta' | 'timer';
  timerDurationMs: number | null;
  dueSoonWindowMs: number | null;
  notifyAtEta: boolean | null;
  priority: Priority;
  status: 'todo' | 'in_progress' | 'landed';
  pinned: boolean;
  holdUntil: ISO | null;
  manualRank: string;
  ackLevel: Level;
  ackAt: ISO | null;
  landedAt: ISO | null;
  archivedAt: ISO | null;
  trashedAt: ISO | null;
  values: Record<Id, unknown>;
  checklist: { id: Id; text: string; done: boolean }[];
  repeat: RepeatRule | null;
  repeatParentId: Id | null;
  timeTracked: {
    runningSince: ISO | null;
    accumulatedMs: number;
  };
}

// Alarm entity
export interface Alarm extends Base {
  taskId: Id;
  kind: 'before_eta' | 'at';
  offsetMs: number | null;
  at: ISO | null;
  firedAt: ISO | null;
  acknowledgedAt: ISO | null;
  repeatEveryMs: number | null;
}

// Notification entity
export interface Notification extends Base {
  taskId: Id | null;
  alarmId: Id | null;
  level: Level;
  message: string;
  late: boolean;
  acknowledgedAt: ISO | null;
  deliveries: Record<string, { ok: boolean; at: ISO; error?: string }>;
}

// Template entity
// Import types only to avoid circular dependency
import type { TaskDraft as TaskDraftSchema, AlarmDraft as AlarmDraftSchema } from './schemas.ts';
export type TaskDraft = TaskDraftSchema;
export type AlarmDraft = AlarmDraftSchema;

export interface Template extends Base {
  name: string;
  boardId: Id | null;
  titlePattern: string | null;
  defaults: Partial<TaskDraft> & { alarms?: AlarmDraft[] };
  /** The manual order of the template list (POST /api/templates/reorder). */
  position: number;
}

// Channel entity
export interface Channel extends Base {
  type: 'ntfy';
  enabled: boolean;
  config: {
    server: string;
    topic: string;
    token: string | null;
    priorityMap: [number, number, number, number];
  };
}

// Server-sent events
export type ServerEvent =
  | { type: 'upsert'; entity: EntityName; data: unknown }
  | { type: 'delete'; entity: EntityName; id: Id }
  | { type: 'notification'; data: Notification; quiet: boolean }
  | { type: 'settings'; data: Settings }
  | { type: 'reset' };

// Bootstrap payload
export interface Bootstrap {
  serverTime: ISO;
  /**
   * The zone the server uses for wall-clock times while Settings → Time zone
   * is System: TZ, else the host's (read-only, set by the environment).
   */
  serverTimeZone: string;
  version: string;
  boards: Board[];
  sectors: Sector[];
  fields: FieldDef[];
  tasks: Task[];
  alarms: Alarm[];
  templates: Template[];
  channels: Channel[];
  settings: Settings;
  notifications: Notification[];
  auth: {
    required: boolean;
    exposedWithoutPasscode: boolean;
  };
}

// Settings
export interface Settings {
  theme: {
    preset: 'communication' | 'teal' | 'sunset' | 'berry' | 'custom';
    mode: 'light' | 'dark' | 'auto';
    highContrast: boolean;
    customKey: string | null;
  };
  display: {
    density: 'compact' | 'normal' | 'comfortable';
    motion: 'system' | 'full' | 'reduced' | 'off';
    textScale: number;
    clock: {
      hour12: boolean;
      show: 'local' | 'utc' | 'both';
    };
    weekStart: 0 | 1;
    timeZone: string | null;
  };
  behaviour: {
    longPressMs: number;
    defaultBoardId: Id | null;
    confirmTrash: boolean;
  };
  attention: {
    dueSoonWindowMs: number;
    alarmLeadMs: number;
    notifyAtEta: boolean;
    priorityLeadsMs: [number, number, number, number];
    alarmRepeatMs: number | null;
    chime: boolean;
    volume: number;
  };
  quietHours: {
    enabled: boolean;
    start: string;
    end: string;
    allowUrgent: boolean;
  };
  cleanup: {
    landedLingerMs: number;
    archiveToTrashMs: number | null;
    trashDeleteMs: number;
    notificationRetentionMs: number;
    dailyAt: string;
  };
  backup: {
    schedule: 'off' | 'daily' | 'weekly';
    at: string;
    retention: number;
    includeSecrets: boolean;
  };
  security: {
    sessionDays: number;
  };
  onboarding: {
    demoLoaded: boolean;
  };
}

// A backup file in $DATA_DIR/backups, as GET /api/backups lists it (newest first)
export interface BackupEntry {
  name: string;
  size: number;
  createdAt: ISO;
}

// Settings → About, as GET /api/about gives it
export interface About {
  version: string;
  /** The data directory, as an absolute path. */
  dataDir: string;
  /** The database's size: its pages times the page size. */
  dbSizeBytes: number;
  counts: {
    boards: number;
    tasks: { onBoards: number; archive: number; trash: number };
    backups: number;
  };
}

// What a cleanup run moved or deleted (or would, for a dry run)
export interface CleanupCounts {
  archivedToTrash: number;
  deleted: number;
  notificationsDeleted: number;
}

// Run report
export interface RunReport {
  fired: number;
  reNotified: number;
  woke: number;
  archived: number;
  cleanedUp: boolean;
  backedUp: boolean;
}
