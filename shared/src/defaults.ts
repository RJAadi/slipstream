import type { Settings, FieldDef } from './types.ts';

export const DEFAULT_SETTINGS: Settings = {
  theme: {
    preset: 'communication',
    mode: 'auto',
    highContrast: false,
    customKey: null,
  },
  display: {
    density: 'normal',
    motion: 'system',
    textScale: 1.0,
    clock: {
      hour12: false,
      show: 'local',
    },
    weekStart: 1,
    timeZone: null,
  },
  behaviour: {
    longPressMs: 500,
    defaultBoardId: null,
    confirmTrash: true,
  },
  attention: {
    dueSoonWindowMs: 15 * 60 * 1000, // 15 min
    alarmLeadMs: 5 * 60 * 1000, // 5 min
    notifyAtEta: true,
    priorityLeadsMs: [
      0, // Low
      2 * 3600 * 1000, // Normal: 2 h
      8 * 3600 * 1000, // High: 8 h
      24 * 3600 * 1000, // Urgent: 24 h
    ],
    alarmRepeatMs: null,
    chime: true,
    volume: 0.7,
  },
  quietHours: {
    enabled: false,
    start: '22:00',
    end: '08:00',
    allowUrgent: true,
  },
  cleanup: {
    landedLingerMs: 2 * 3600 * 1000, // 2 h
    archiveToTrashMs: 90 * 24 * 3600 * 1000, // 90 d
    trashDeleteMs: 30 * 24 * 3600 * 1000, // 30 d
    notificationRetentionMs: 30 * 24 * 3600 * 1000, // 30 d
    dailyAt: '03:00',
  },
  backup: {
    schedule: 'off',
    at: '03:00',
    retention: 14,
    includeSecrets: false,
  },
  security: {
    sessionDays: 30,
  },
  onboarding: {
    demoLoaded: false,
  },
};

export const BUILTIN_FIELDS: Omit<FieldDef, 'owner' | 'createdAt' | 'updatedAt' | 'version'>[] = [
  {
    id: 'builtin:priority',
    key: 'priority',
    label: 'Priority',
    type: 'priority',
    config: {},
    builtin: true,
    enabled: true,
    position: 0,
  },
  {
    id: 'builtin:alarms',
    key: 'alarms',
    label: 'Alarms',
    type: 'alarms',
    config: {},
    builtin: true,
    enabled: true,
    position: 1,
  },
  {
    id: 'builtin:notes',
    key: 'notes',
    label: 'Notes',
    type: 'notes',
    config: {},
    builtin: true,
    enabled: true,
    position: 2,
  },
  {
    id: 'builtin:checklist',
    key: 'checklist',
    label: 'Checklist',
    type: 'checklist',
    config: {},
    builtin: true,
    enabled: true,
    position: 3,
  },
  {
    id: 'builtin:repeat',
    key: 'repeat',
    label: 'Repeat',
    type: 'repeat',
    config: {},
    builtin: true,
    enabled: true,
    position: 4,
  },
  {
    id: 'builtin:time_tracked',
    key: 'time_tracked',
    label: 'Time tracked',
    type: 'time_tracked',
    config: {},
    builtin: true,
    enabled: true,
    position: 5,
  },
  {
    id: 'builtin:progress',
    key: 'progress',
    label: 'Progress',
    type: 'progress',
    config: {},
    builtin: true,
    enabled: true,
    position: 6,
  },
];
