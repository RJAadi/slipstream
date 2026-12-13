import { z } from 'zod';
import { FLUENT_COLOR_KEYS } from './types.ts';

// Link validation: only http:, https:, and mailto: URLs are accepted
const LINK_MESSAGE = 'Link must start with http://, https://, or mailto:';
const linkValue = z.string().refine(
  (val) => {
    if (!val || val.trim() === '') return false;
    return val.startsWith('http://') || val.startsWith('https://') || val.startsWith('mailto:');
  },
  { message: LINK_MESSAGE }
);
const linkSchema = linkValue.nullable().optional();

/** A url-type field's value: a link as `task.link` takes it, or null (cleared). */
const linkFieldValue = linkValue.nullable();

/**
 * One issue per value in `values` whose field is url-type (its id is in
 * `urlFieldIds`) but which isn't a link `task.link` would accept. Each issue's
 * path is `path` plus the field id. Values of other fields aren't looked at.
 */
export function urlValueIssues(
  values: Record<string, unknown> | undefined,
  urlFieldIds: ReadonlySet<string>,
  path: (string | number)[]
): z.ZodIssue[] {
  const issues: z.ZodIssue[] = [];
  for (const [id, value] of Object.entries(values ?? {})) {
    if (urlFieldIds.has(id) && !linkFieldValue.safeParse(value).success) {
      issues.push({ code: z.ZodIssueCode.custom, path: [...path, id], message: LINK_MESSAGE });
    }
  }
  return issues;
}

const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

/**
 * Whether `value` is an ISO-8601 date and time with its zone, as the API
 * stores times ("2026-12-14T09:00:00.000Z"), on a day the calendar has.
 */
export function isIsoTime(value: string): boolean {
  const m = ISO_TIME.exec(value);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (month < 1 || month > 12 || day < 1) return false;
  return day === new Date(Date.UTC(year, month - 1, day)).getUTCDate() && !Number.isNaN(Date.parse(value));
}

/** A time as the API takes it: ISO-8601 with its zone. */
const isoTime = z.string().refine(isIsoTime, 'an ISO-8601 time with its zone, such as 2026-12-14T09:00:00.000Z');

// Bounds of the values the UI offers (Settings, the card, quick add), and the docs state
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** The longest timer, 100 years; quick add reads a longer one as no timer. */
export const TIMER_MAX_MS = 100 * 365 * DAY_MS;

/** A time of day, 24-hour HH:MM. */
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a 24-hour time, HH:MM');
/** A due-soon window or an alarm lead: a minute to 1000 hours, what the duration fields take. */
const windowMs = z.number().min(MINUTE_MS).max(1000 * 60 * MINUTE_MS);
/** How often an alarm that isn't acknowledged goes off again: a minute to 1000 hours. */
const repeatEveryMs = z.number().min(MINUTE_MS).max(1000 * 60 * MINUTE_MS);
/** How long before the ETA an alarm goes off. */
const offsetMs = z.number().min(0);
const timerMs = z.number().positive().max(TIMER_MAX_MS);
/** How long cleanup keeps archived tasks, the trash and the notification log: 1 to 3650 days. */
const keepMs = z.number().min(DAY_MS).max(3650 * DAY_MS);
/** Text size: 90 % to 125 %, in whole percents, so no two sizes show as the same choice. */
const textScale = z
  .number()
  .min(0.9)
  .max(1.25)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-9, 'a whole percent');

/** The longest task title, in UTF-16 code units (string length). */
export const TASK_TITLE_MAX = 500;

// RepeatRule schema
const RepeatRuleSchema = z.object({
  freq: z.enum(['day', 'week', 'month']),
  interval: z.number().int().positive().max(99),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  monthDay: z.union([z.number().int().min(1).max(31), z.literal('last')]).optional(),
  anchor: z.enum(['eta', 'landed']),
  time: timeOfDay.optional(),
});

// FieldConfig schema
const FieldConfigSchema = z.object({
  unit: z.string().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  options: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        color: z.enum(FLUENT_COLOR_KEYS),
      })
    )
    .optional(),
  ratingMax: z.number().optional(),
  placeholder: z.string().optional(),
});

// Task schemas
export const TaskCreate = z.object({
  boardId: z.string(),
  title: z.string().min(1).max(TASK_TITLE_MAX),
  sectorId: z.string().nullable().optional(),
  link: linkSchema,
  notes: z.string().nullable().optional(),
  eta: isoTime.nullable().optional(),
  etaMode: z.enum(['eta', 'timer']).optional(),
  timerDurationMs: timerMs.nullable().optional(),
  dueSoonWindowMs: windowMs.nullable().optional(),
  notifyAtEta: z.boolean().nullable().optional(),
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  status: z.enum(['todo', 'in_progress', 'landed']).optional(),
  pinned: z.boolean().optional(),
  holdUntil: isoTime.nullable().optional(),
  manualRank: z.string().optional(),
  ackLevel: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  ackAt: isoTime.nullable().optional(),
  landedAt: isoTime.nullable().optional(),
  archivedAt: isoTime.nullable().optional(),
  trashedAt: isoTime.nullable().optional(),
  values: z.record(z.unknown()).optional(),
  checklist: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        done: z.boolean(),
      })
    )
    .optional(),
  repeat: RepeatRuleSchema.nullable().optional(),
  repeatParentId: z.string().nullable().optional(),
  timeTracked: z
    .object({
      runningSince: isoTime.nullable(),
      accumulatedMs: z.number(),
    })
    .optional(),
});

export const TaskPatch = TaskCreate.partial().extend({
  version: z.number().int(),
});

// Board schemas
export const BoardCreate = z.object({
  name: z.string().min(1),
  code: z.string().nullable().optional(),
  position: z.number(),
  placement: z.enum(['main', 'standby']).optional(),
  sortMode: z.enum(['eta', 'priority', 'blend', 'manual']).optional(),
  faceFields: z.array(z.string()).optional(),
  cardFields: z.array(z.string()).optional(),
  overdueFirst: z.boolean().optional(),
  landedLingerMs: z.number().nullable().optional(),
  dueSoonWindowMs: windowMs.nullable().optional(),
  notifyAtEta: z.boolean().nullable().optional(),
});

export const BoardPatch = BoardCreate.partial().extend({
  version: z.number().int(),
});

/**
 * A board's manual order: its open tasks' ids, top first. The board becomes
 * manual with the tasks ranked so; its other open tasks follow in rank order.
 */
export const BoardManualOrder = z.object({
  ids: z.array(z.string().min(1)),
});

// Sector schemas
export const SectorCreate = z.object({
  name: z.string().min(1),
  color: z.enum(FLUENT_COLOR_KEYS),
  icon: z.string().nullable().optional(),
  position: z.number(),
});

export const SectorPatch = SectorCreate.partial().extend({
  version: z.number().int(),
});

// Field schemas
const FieldTypeSchema = z.enum([
  'priority',
  'alarms',
  'notes',
  'checklist',
  'repeat',
  'time_tracked',
  'progress',
  'text',
  'longtext',
  'number',
  'select',
  'multiselect',
  'checkbox',
  'date',
  'datetime',
  'duration',
  'url',
  'rating',
]);

export const FieldCreate = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  type: FieldTypeSchema,
  config: FieldConfigSchema.optional(),
  enabled: z.boolean().optional(),
  position: z.number(),
});

export const FieldPatch = FieldCreate.partial().extend({
  version: z.number().int(),
});

/** A new alarm without its task: what POST /api/tasks/:id/alarms and template defaults take. */
export const AlarmDraftSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('before_eta'),
    offsetMs,
    repeatEveryMs: repeatEveryMs.nullable().optional(),
  }),
  z.object({
    kind: z.literal('at'),
    at: isoTime,
    repeatEveryMs: repeatEveryMs.nullable().optional(),
  }),
]);

// Template defaults schema: partial TaskCreate fields (excluding title) + alarms
const TemplateDefaultsSchema = z.object({
  boardId: z.string().optional(),
  sectorId: z.string().nullable().optional(),
  link: linkSchema,
  notes: z.string().nullable().optional(),
  eta: isoTime.nullable().optional(),
  etaMode: z.enum(['eta', 'timer']).optional(),
  timerDurationMs: timerMs.nullable().optional(),
  dueSoonWindowMs: windowMs.nullable().optional(),
  notifyAtEta: z.boolean().nullable().optional(),
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  status: z.enum(['todo', 'in_progress', 'landed']).optional(),
  pinned: z.boolean().optional(),
  holdUntil: isoTime.nullable().optional(),
  manualRank: z.string().optional(),
  ackLevel: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  ackAt: isoTime.nullable().optional(),
  landedAt: isoTime.nullable().optional(),
  archivedAt: isoTime.nullable().optional(),
  trashedAt: isoTime.nullable().optional(),
  values: z.record(z.unknown()).optional(),
  checklist: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        done: z.boolean(),
      })
    )
    .optional(),
  repeat: RepeatRuleSchema.nullable().optional(),
  repeatParentId: z.string().nullable().optional(),
  timeTracked: z
    .object({
      runningSince: isoTime.nullable(),
      accumulatedMs: z.number(),
    })
    .optional(),
  alarms: z.array(AlarmDraftSchema).optional(),
});

// Template schemas
export const TemplateCreate = z.object({
  name: z.string().min(1),
  boardId: z.string().nullable().optional(),
  titlePattern: z.string().nullable().optional(),
  defaults: TemplateDefaultsSchema.optional(),
});

export const TemplatePatch = TemplateCreate.partial().extend({
  version: z.number().int(),
});

// Alarm schemas
export const AlarmCreate = z
  .discriminatedUnion('kind', [
    z.object({
      taskId: z.string(),
      kind: z.literal('before_eta'),
      offsetMs,
      repeatEveryMs: repeatEveryMs.nullable().optional(),
    }),
    z.object({
      taskId: z.string(),
      kind: z.literal('at'),
      at: isoTime,
      repeatEveryMs: repeatEveryMs.nullable().optional(),
    }),
  ]);

/** POST /api/tasks/:id/hold: until when, in the future (the service checks that). */
export const TaskHold = z.object({ until: isoTime });

/** POST /api/tasks/:id/move: the board, and optionally the neighbours to go between. */
export const TaskMove = z.object({
  boardId: z.string().min(1),
  beforeId: z.string().min(1).optional(),
  afterId: z.string().min(1).optional(),
});

/** POST /api/tasks/:id/pin. */
export const TaskPin = z.object({ pinned: z.boolean() });

export const AlarmPatch = z
  .object({
    version: z.number().int(),
    kind: z.enum(['before_eta', 'at']).optional(),
    offsetMs: offsetMs.nullable().optional(),
    at: isoTime.nullable().optional(),
    repeatEveryMs: repeatEveryMs.nullable().optional(),
  });

/** How long a sign-in lasts (Settings → Security), in whole days. */
export const SESSION_DAYS = { min: 1, max: 365 } as const;

// Settings schema (deep partial)
export const SettingsPatch = z
  .object({
    theme: z
      .object({
        preset: z.enum(['communication', 'teal', 'sunset', 'berry', 'custom']).optional(),
        mode: z.enum(['light', 'dark', 'auto']).optional(),
        highContrast: z.boolean().optional(),
        customKey: z.string().nullable().optional(),
      })
      .optional(),
    display: z
      .object({
        density: z.enum(['compact', 'normal', 'comfortable']).optional(),
        motion: z.enum(['system', 'full', 'reduced', 'off']).optional(),
        textScale: textScale.optional(),
        clock: z
          .object({
            hour12: z.boolean().optional(),
            show: z.enum(['local', 'utc', 'both']).optional(),
          })
          .optional(),
        weekStart: z.union([z.literal(0), z.literal(1)]).optional(),
        timeZone: z.string().nullable().optional(),
      })
      .optional(),
    behaviour: z
      .object({
        longPressMs: z.number().int().min(300).max(1200).optional(),
        defaultBoardId: z.string().nullable().optional(),
        confirmTrash: z.boolean().optional(),
      })
      .optional(),
    attention: z
      .object({
        dueSoonWindowMs: windowMs.optional(),
        alarmLeadMs: windowMs.optional(),
        notifyAtEta: z.boolean().optional(),
        priorityLeadsMs: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
        alarmRepeatMs: repeatEveryMs.nullable().optional(),
        chime: z.boolean().optional(),
        volume: z.number().min(0).max(1).optional(),
      })
      .optional(),
    quietHours: z
      .object({
        enabled: z.boolean().optional(),
        start: timeOfDay.optional(),
        end: timeOfDay.optional(),
        allowUrgent: z.boolean().optional(),
      })
      .optional(),
    cleanup: z
      .object({
        landedLingerMs: z.number().optional(),
        archiveToTrashMs: keepMs.nullable().optional(),
        trashDeleteMs: keepMs.optional(),
        notificationRetentionMs: keepMs.optional(),
        dailyAt: timeOfDay.optional(),
      })
      .optional(),
    backup: z
      .object({
        schedule: z.enum(['off', 'daily', 'weekly']).optional(),
        at: timeOfDay.optional(),
        retention: z.number().int().min(1).max(365).optional(),
        includeSecrets: z.boolean().optional(),
      })
      .optional(),
    security: z
      .object({
        sessionDays: z.number().int().min(SESSION_DAYS.min).max(SESSION_DAYS.max).optional(),
      })
      .optional(),
    onboarding: z
      .object({
        demoLoaded: z.boolean().optional(),
      })
      .optional(),
  })
  .strict(); // Reject unknown keys at top level

// Channel config
export const NtfyConfigInput = z.object({
  server: z.string(),
  topic: z.string(),
  token: z.string().nullable().optional(),
  priorityMap: z.tuple([z.number(), z.number(), z.number(), z.number()]),
});

const isHttpUrl = (value: string) => {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

const NtfyPriority = z.number().int().min(1).max(5);

/** The ntfy config as it is stored: what PUT /api/channels/ntfy accepts. */
export const NtfyConfig = NtfyConfigInput.extend({
  server: z.string().trim().refine(isHttpUrl, 'server must be an http(s) URL'),
  topic: z
    .string()
    .trim()
    .regex(/^[-_A-Za-z0-9]{0,64}$/, 'topic may use letters, digits, - and _ (up to 64)'),
  priorityMap: z.tuple([NtfyPriority, NtfyPriority, NtfyPriority, NtfyPriority]),
});

/** An enabled channel needs a topic. */
export const ntfyTopicWhenEnabled = <T extends { enabled: boolean; config: { topic: string } }>(channel: T) =>
  !channel.enabled || channel.config.topic.length > 0;

// Export draft types
export type TaskDraft = z.infer<typeof TaskCreate>;
/** A new alarm without its task. (`Omit` over the AlarmCreate union would keep only the common keys.) */
export type AlarmDraft = z.infer<typeof AlarmDraftSchema>;

// ---- Backup file ------------------------------------------------------------
// A restored row must be one the API could have written. Text lengths, links,
// enums and the nested JSON (a repeat rule, template defaults, a channel's
// config) are checked as the write path checks them, ranges and ISO times
// included. A row's own time and number columns are checked for shape only (a
// string, a number), so a backup taken before the API bounded them still
// restores; the exceptions are a row's version, a whole number, and a
// template's position, a whole number from 0. Fields only the server writes
// are checked for shape too. The settings are checked as a PATCH checks them,
// so settings outside today's ranges make the whole file invalid.

const LevelSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);

const RowBase = z.object({
  id: z.string().min(1),
  owner: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
});

const BoardRow = RowBase.extend({
  name: z.string().min(1),
  code: z.string().nullable(),
  position: z.number(),
  placement: z.enum(['main', 'standby']),
  sortMode: z.enum(['eta', 'priority', 'blend', 'manual']),
  faceFields: z.array(z.string()),
  cardFields: z.array(z.string()),
  overdueFirst: z.boolean(),
  landedLingerMs: z.number().nullable(),
  dueSoonWindowMs: z.number().nullable(),
  notifyAtEta: z.boolean().nullable(),
});

const SectorRow = RowBase.extend({
  name: z.string().min(1),
  color: z.enum(FLUENT_COLOR_KEYS),
  icon: z.string().nullable(),
  position: z.number(),
});

const FieldRow = RowBase.extend({
  key: z.string().min(1),
  label: z.string().min(1),
  type: FieldTypeSchema,
  config: FieldConfigSchema,
  builtin: z.boolean(),
  enabled: z.boolean(),
  position: z.number(),
});

const TaskRow = RowBase.extend({
  boardId: z.string(),
  title: z.string().min(1).max(TASK_TITLE_MAX),
  sectorId: z.string().nullable(),
  link: linkValue.nullable(),
  notes: z.string().nullable(),
  eta: z.string().nullable(),
  etaMode: z.enum(['eta', 'timer']),
  timerDurationMs: z.number().nullable(),
  dueSoonWindowMs: z.number().nullable(),
  notifyAtEta: z.boolean().nullable(),
  priority: LevelSchema,
  status: z.enum(['todo', 'in_progress', 'landed']),
  pinned: z.boolean(),
  holdUntil: z.string().nullable(),
  manualRank: z.string(),
  ackLevel: LevelSchema,
  ackAt: z.string().nullable(),
  landedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
  trashedAt: z.string().nullable(),
  values: z.record(z.unknown()),
  checklist: z.array(z.object({ id: z.string(), text: z.string(), done: z.boolean() })),
  repeat: RepeatRuleSchema.nullable(),
  repeatParentId: z.string().nullable(),
  timeTracked: z.object({ runningSince: z.string().nullable(), accumulatedMs: z.number() }),
});

const AlarmRow = RowBase.extend({
  taskId: z.string(),
  kind: z.enum(['before_eta', 'at']),
  offsetMs: z.number().nullable(),
  at: z.string().nullable(),
  firedAt: z.string().nullable(),
  acknowledgedAt: z.string().nullable(),
  repeatEveryMs: z.number().nullable(),
});

const NotificationRow = RowBase.extend({
  taskId: z.string().nullable(),
  alarmId: z.string().nullable(),
  level: LevelSchema,
  message: z.string(),
  late: z.boolean(),
  acknowledgedAt: z.string().nullable(),
  deliveries: z.record(z.object({ ok: z.boolean(), at: z.string(), error: z.string().optional() })),
  // The scheduler's dedupe key; restoring it keeps fired notifications from firing again.
  dedupeKey: z.string().nullable().optional(),
});

const TemplateRow = RowBase.extend({
  name: z.string().min(1),
  boardId: z.string().nullable(),
  titlePattern: z.string().nullable(),
  defaults: TemplateDefaultsSchema,
  position: z.number().int().min(0),
});

// config.token is absent when the backup leaves secrets out; restore then keeps the current token.
const ChannelRow = RowBase.extend({
  type: z.literal('ntfy'),
  enabled: z.boolean(),
  config: NtfyConfig,
}).refine(ntfyTopicWhenEnabled, { message: 'topic is required when the channel is enabled', path: ['config', 'topic'] });

/** The `secret` table. Each one present replaces the stored value; absent ones keep it. */
const BackupSecrets = z.object({
  server_secret: z.string().min(16).optional(),
  passcode_hash: z
    .string()
    .regex(/^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/, 'not a passcode hash')
    .optional(),
  session_epoch: z.string().regex(/^\d+$/).optional(),
});

export const BackupFile = z.object({
  format: z.literal('slipstream-backup'),
  schemaVersion: z.number().int().positive(),
  exportedAt: z.string(),
  appVersion: z.string(),
  data: z
    .object({
      boards: z
        .array(BoardRow)
        .refine((boards) => boards.some((b) => b.placement === 'main'), 'a backup has at least one main board'),
      sectors: z.array(SectorRow),
      fields: z.array(FieldRow),
      tasks: z.array(TaskRow),
      alarms: z.array(AlarmRow),
      notifications: z.array(NotificationRow),
      templates: z.array(TemplateRow),
      channels: z.array(ChannelRow),
      // Stored settings, merged over the defaults on restore; unknown keys are dropped.
      settings: SettingsPatch.strip(),
      secrets: BackupSecrets.optional(),
    })
    // The values of the file's url-type fields are links, as the API writes them.
    .superRefine((data, ctx) => {
      const urlFieldIds = new Set(data.fields.filter((f) => f.type === 'url').map((f) => f.id));
      const issues = [
        ...data.tasks.flatMap((t, i) => urlValueIssues(t.values, urlFieldIds, ['tasks', i, 'values'])),
        ...data.templates.flatMap((t, i) =>
          urlValueIssues(t.defaults.values, urlFieldIds, ['templates', i, 'defaults', 'values'])
        ),
      ];
      for (const issue of issues) ctx.addIssue(issue);
    }),
});

export type BackupFile = z.infer<typeof BackupFile>;
