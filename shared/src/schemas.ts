import { z } from 'zod';
import { FLUENT_COLOR_KEYS } from './types.ts';

// Link validation: only http:, https:, and mailto: URLs are accepted
const linkSchema = z
  .string()
  .refine(
    (val) => {
      if (!val || val.trim() === '') return false;
      return val.startsWith('http://') || val.startsWith('https://') || val.startsWith('mailto:');
    },
    { message: 'Link must start with http://, https://, or mailto:' }
  )
  .nullable()
  .optional();

// RepeatRule schema
const RepeatRuleSchema = z.object({
  freq: z.enum(['day', 'week', 'month']),
  interval: z.number().int().positive(),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  monthDay: z.union([z.number().int().min(1).max(31), z.literal('last')]).optional(),
  anchor: z.enum(['eta', 'landed']),
  time: z.string().optional(),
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
  title: z.string().min(1).max(500),
  sectorId: z.string().nullable().optional(),
  link: linkSchema,
  notes: z.string().nullable().optional(),
  eta: z.string().nullable().optional(),
  etaMode: z.enum(['eta', 'timer']).optional(),
  timerDurationMs: z.number().nullable().optional(),
  dueSoonWindowMs: z.number().nullable().optional(),
  notifyAtEta: z.boolean().nullable().optional(),
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  status: z.enum(['todo', 'in_progress', 'landed']).optional(),
  pinned: z.boolean().optional(),
  holdUntil: z.string().nullable().optional(),
  manualRank: z.string().optional(),
  ackLevel: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  ackAt: z.string().nullable().optional(),
  landedAt: z.string().nullable().optional(),
  archivedAt: z.string().nullable().optional(),
  trashedAt: z.string().nullable().optional(),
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
      runningSince: z.string().nullable(),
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
  dueSoonWindowMs: z.number().nullable().optional(),
  notifyAtEta: z.boolean().nullable().optional(),
});

export const BoardPatch = BoardCreate.partial().extend({
  version: z.number().int(),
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
export const FieldCreate = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  type: z.enum([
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
  ]),
  config: FieldConfigSchema.optional(),
  enabled: z.boolean().optional(),
  position: z.number(),
});

export const FieldPatch = FieldCreate.partial().extend({
  version: z.number().int(),
});

// AlarmDraft schema (without taskId)
const AlarmDraftSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('before_eta'),
    offsetMs: z.number(),
    repeatEveryMs: z.number().nullable().optional(),
  }),
  z.object({
    kind: z.literal('at'),
    at: z.string(),
    repeatEveryMs: z.number().nullable().optional(),
  }),
]);

// Template defaults schema: partial TaskCreate fields (excluding title) + alarms
const TemplateDefaultsSchema = z.object({
  boardId: z.string().optional(),
  sectorId: z.string().nullable().optional(),
  link: linkSchema,
  notes: z.string().nullable().optional(),
  eta: z.string().nullable().optional(),
  etaMode: z.enum(['eta', 'timer']).optional(),
  timerDurationMs: z.number().nullable().optional(),
  dueSoonWindowMs: z.number().nullable().optional(),
  notifyAtEta: z.boolean().nullable().optional(),
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  status: z.enum(['todo', 'in_progress', 'landed']).optional(),
  pinned: z.boolean().optional(),
  holdUntil: z.string().nullable().optional(),
  manualRank: z.string().optional(),
  ackLevel: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  ackAt: z.string().nullable().optional(),
  landedAt: z.string().nullable().optional(),
  archivedAt: z.string().nullable().optional(),
  trashedAt: z.string().nullable().optional(),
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
      runningSince: z.string().nullable(),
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
      offsetMs: z.number(),
      repeatEveryMs: z.number().nullable().optional(),
    }),
    z.object({
      taskId: z.string(),
      kind: z.literal('at'),
      at: z.string(),
      repeatEveryMs: z.number().nullable().optional(),
    }),
  ]);

export const AlarmPatch = z
  .object({
    version: z.number().int(),
    kind: z.enum(['before_eta', 'at']).optional(),
    offsetMs: z.number().nullable().optional(),
    at: z.string().nullable().optional(),
    repeatEveryMs: z.number().nullable().optional(),
  });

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
        textScale: z.number().optional(),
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
        longPressMs: z.number().optional(),
        defaultBoardId: z.string().nullable().optional(),
        confirmTrash: z.boolean().optional(),
      })
      .optional(),
    attention: z
      .object({
        dueSoonWindowMs: z.number().optional(),
        alarmLeadMs: z.number().optional(),
        notifyAtEta: z.boolean().optional(),
        priorityLeadsMs: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
        alarmRepeatMs: z.number().nullable().optional(),
        chime: z.boolean().optional(),
        volume: z.number().optional(),
      })
      .optional(),
    quietHours: z
      .object({
        enabled: z.boolean().optional(),
        start: z.string().optional(),
        end: z.string().optional(),
        allowUrgent: z.boolean().optional(),
      })
      .optional(),
    cleanup: z
      .object({
        landedLingerMs: z.number().optional(),
        archiveToTrashMs: z.number().nullable().optional(),
        trashDeleteMs: z.number().optional(),
        notificationRetentionMs: z.number().optional(),
        dailyAt: z.string().optional(),
      })
      .optional(),
    backup: z
      .object({
        schedule: z.enum(['off', 'daily', 'weekly']).optional(),
        at: z.string().optional(),
        retention: z.number().optional(),
        includeSecrets: z.boolean().optional(),
      })
      .optional(),
    security: z
      .object({
        sessionDays: z.number().optional(),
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

// Export draft types
export type TaskDraft = z.infer<typeof TaskCreate>;
export type AlarmDraft = Omit<z.infer<typeof AlarmCreate>, 'taskId'>;
