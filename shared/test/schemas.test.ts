import { describe, test, expect } from 'vitest';
import {
  TaskCreate,
  TaskPatch,
  BoardCreate,
  BoardPatch,
  BoardManualOrder,
  SectorCreate,
  SectorPatch,
  FieldCreate,
  FieldPatch,
  TemplateCreate,
  TemplatePatch,
  AlarmCreate,
  AlarmPatch,
  SettingsPatch,
  NtfyConfigInput,
} from '../src/schemas.ts';

describe('TaskCreate', () => {
  test('› rejects non-http links: javascript:', () => {
    const result = TaskCreate.safeParse({
      title: 'Test',
      boardId: 'b1',
      link: 'javascript:alert(1)',
    });
    expect(result.success).toBe(false);
  });

  test('› rejects non-http links: data:', () => {
    const result = TaskCreate.safeParse({
      title: 'Test',
      boardId: 'b1',
      link: 'data:text/html,<script>alert(1)</script>',
    });
    expect(result.success).toBe(false);
  });

  test('accepts https://', () => {
    const result = TaskCreate.safeParse({
      title: 'Test',
      boardId: 'b1',
      link: 'https://example.com',
    });
    expect(result.success).toBe(true);
  });

  test('accepts http://', () => {
    const result = TaskCreate.safeParse({
      title: 'Test',
      boardId: 'b1',
      link: 'http://example.com',
    });
    expect(result.success).toBe(true);
  });

  test('accepts mailto:', () => {
    const result = TaskCreate.safeParse({
      title: 'Test',
      boardId: 'b1',
      link: 'mailto:test@example.com',
    });
    expect(result.success).toBe(true);
  });

  test('rejects whitespace-only link', () => {
    const result = TaskCreate.safeParse({
      title: 'Test',
      boardId: 'b1',
      link: '   ',
    });
    expect(result.success).toBe(false);
  });

  test('› title 1–500 chars', () => {
    // Valid: 1 char
    expect(TaskCreate.safeParse({ title: 'x', boardId: 'b1' }).success).toBe(true);

    // Valid: 500 chars
    expect(TaskCreate.safeParse({ title: 'x'.repeat(500), boardId: 'b1' }).success).toBe(true);

    // Invalid: empty
    expect(TaskCreate.safeParse({ title: '', boardId: 'b1' }).success).toBe(false);

    // Invalid: 501 chars
    expect(TaskCreate.safeParse({ title: 'x'.repeat(501), boardId: 'b1' }).success).toBe(false);
  });

  test('requires boardId', () => {
    const result = TaskCreate.safeParse({ title: 'Test' });
    expect(result.success).toBe(false);
  });

  test('accepts valid minimal task', () => {
    const result = TaskCreate.safeParse({
      title: 'Test task',
      boardId: 'b1',
    });
    expect(result.success).toBe(true);
  });
});

describe('TaskPatch', () => {
  test('is partial with required version', () => {
    const result = TaskPatch.safeParse({ version: 1 });
    expect(result.success).toBe(true);
  });

  test('requires version', () => {
    const result = TaskPatch.safeParse({ title: 'New title' });
    expect(result.success).toBe(false);
  });

  test('validates link if present', () => {
    expect(TaskPatch.safeParse({ version: 1, link: 'javascript:alert(1)' }).success).toBe(false);
    expect(TaskPatch.safeParse({ version: 1, link: 'https://example.com' }).success).toBe(true);
  });
});

describe('BoardCreate', () => {
  test('accepts valid board', () => {
    const result = BoardCreate.safeParse({
      name: 'Main',
      position: 0,
      placement: 'main',
    });
    expect(result.success).toBe(true);
  });

  test('requires name', () => {
    const result = BoardCreate.safeParse({
      position: 0,
      placement: 'main',
    });
    expect(result.success).toBe(false);
  });
});

describe('BoardPatch', () => {
  test('is partial with required version', () => {
    const result = BoardPatch.safeParse({ version: 1 });
    expect(result.success).toBe(true);
  });

  test('requires version', () => {
    const result = BoardPatch.safeParse({ name: 'New name' });
    expect(result.success).toBe(false);
  });
});

describe('BoardManualOrder', () => {
  test('takes the task ids in order', () => {
    expect(BoardManualOrder.parse({ ids: ['b', 'a'] })).toEqual({ ids: ['b', 'a'] });
    expect(BoardManualOrder.safeParse({ ids: [] }).success).toBe(true);
  });

  test('rejects anything but a list of ids', () => {
    for (const body of [{}, { ids: 'a' }, { ids: [1] }, { ids: [''] }]) {
      expect(BoardManualOrder.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});

describe('SectorCreate', () => {
  test('accepts valid sector', () => {
    const result = SectorCreate.safeParse({
      name: 'Sector 1',
      color: 'blue',
      position: 0,
    });
    expect(result.success).toBe(true);
  });
});

describe('SectorPatch', () => {
  test('is partial with required version', () => {
    const result = SectorPatch.safeParse({ version: 1 });
    expect(result.success).toBe(true);
  });
});

describe('FieldCreate', () => {
  test('accepts valid field', () => {
    const result = FieldCreate.safeParse({
      key: 'custom_field',
      label: 'Custom Field',
      type: 'text',
      position: 0,
    });
    expect(result.success).toBe(true);
  });
});

describe('FieldPatch', () => {
  test('is partial with required version', () => {
    const result = FieldPatch.safeParse({ version: 1 });
    expect(result.success).toBe(true);
  });
});

describe('TemplateCreate', () => {
  test('accepts valid template', () => {
    const result = TemplateCreate.safeParse({
      name: 'Template 1',
    });
    expect(result.success).toBe(true);
  });
});

describe('TemplatePatch', () => {
  test('is partial with required version', () => {
    const result = TemplatePatch.safeParse({ version: 1 });
    expect(result.success).toBe(true);
  });
});

describe('AlarmCreate', () => {
  test('before_eta requires offsetMs', () => {
    const result = AlarmCreate.safeParse({
      taskId: 't1',
      kind: 'before_eta',
    });
    expect(result.success).toBe(false);
  });

  test('before_eta accepts offsetMs', () => {
    const result = AlarmCreate.safeParse({
      taskId: 't1',
      kind: 'before_eta',
      offsetMs: 300000,
    });
    expect(result.success).toBe(true);
  });

  test('at requires at timestamp', () => {
    const result = AlarmCreate.safeParse({
      taskId: 't1',
      kind: 'at',
    });
    expect(result.success).toBe(false);
  });

  test('at accepts at timestamp', () => {
    const result = AlarmCreate.safeParse({
      taskId: 't1',
      kind: 'at',
      at: '2026-12-13T12:00:00Z',
    });
    expect(result.success).toBe(true);
  });

  test('accepts repeatEveryMs', () => {
    const result = AlarmCreate.safeParse({
      taskId: 't1',
      kind: 'at',
      at: '2026-12-13T12:00:00Z',
      repeatEveryMs: 3600000,
    });
    expect(result.success).toBe(true);
  });
});

describe('AlarmPatch', () => {
  test('is partial with required version', () => {
    const result = AlarmPatch.safeParse({ version: 1 });
    expect(result.success).toBe(true);
  });
});

describe('SettingsPatch', () => {
  test('is a deep partial', () => {
    const result = SettingsPatch.safeParse({
      theme: { mode: 'dark' },
    });
    expect(result.success).toBe(true);
  });

  test('rejects unknown keys at top level', () => {
    const result = SettingsPatch.safeParse({
      unknownKey: 'value',
    });
    expect(result.success).toBe(false);
  });

  test('accepts nested partial updates', () => {
    const result = SettingsPatch.safeParse({
      attention: { dueSoonWindowMs: 10 * 60 * 1000 },
      display: { motion: 'reduced' },
    });
    expect(result.success).toBe(true);
  });
});

describe('NtfyConfigInput', () => {
  test('accepts valid ntfy config', () => {
    const result = NtfyConfigInput.safeParse({
      server: 'https://ntfy.sh',
      topic: 'my-topic',
      token: null,
      priorityMap: [2, 3, 4, 5],
    });
    expect(result.success).toBe(true);
  });

  test('requires server', () => {
    const result = NtfyConfigInput.safeParse({
      topic: 'my-topic',
      priorityMap: [2, 3, 4, 5],
    });
    expect(result.success).toBe(false);
  });

  test('validates priorityMap is array of 4 numbers', () => {
    expect(
      NtfyConfigInput.safeParse({
        server: 'https://ntfy.sh',
        topic: 'my-topic',
        priorityMap: [2, 3, 4],
      }).success
    ).toBe(false);
  });
});

describe('values the UI never sends are refused', () => {
  const MIN = 60_000;
  const DAY = 24 * 60 * MIN;
  const task = (over: Record<string, unknown>) => TaskCreate.safeParse({ boardId: 'b1', title: 'T', ...over }).success;
  const settings = (patch: Record<string, unknown>) => SettingsPatch.safeParse(patch).success;
  const rule = (over: Record<string, unknown>) => task({ repeat: { freq: 'week', interval: 1, anchor: 'eta', ...over } });

  test('task times are ISO-8601 with a zone, on days that exist', () => {
    for (const key of ['eta', 'holdUntil', 'ackAt', 'landedAt', 'archivedAt', 'trashedAt']) {
      expect(task({ [key]: '2026-12-14T09:00:00.000Z' }), key).toBe(true);
      expect(task({ [key]: '2026-12-14T10:00:00+01:00' }), key).toBe(true);
      expect(task({ [key]: null }), key).toBe(true);
      for (const bad of ['garbage', '2026-12-14', '2026-12-14T09:00:00', '2026-02-31T09:00:00Z', '2026-12-14T24:00:00Z', '']) {
        expect(task({ [key]: bad }), `${key} ${bad}`).toBe(false);
      }
    }
    expect(task({ timeTracked: { runningSince: 'soon', accumulatedMs: 0 } })).toBe(false);
    expect(TaskPatch.safeParse({ version: 1, eta: 'tomorrow' }).success).toBe(false);
    expect(TemplateCreate.safeParse({ name: 'T', defaults: { eta: 'tomorrow' } }).success).toBe(false);
  });

  test('a timer is a positive duration of at most 100 years', () => {
    expect(task({ etaMode: 'timer', timerDurationMs: 45 * MIN })).toBe(true);
    expect(task({ etaMode: 'timer', timerDurationMs: 100 * 365 * DAY })).toBe(true);
    for (const bad of [0, -MIN, 100 * 365 * DAY + 1, 99999999 * DAY]) expect(task({ timerDurationMs: bad }), String(bad)).toBe(false);
  });

  test('a repeat time is HH:MM, and the interval 1 to 99', () => {
    expect(rule({ time: '09:00' })).toBe(true);
    expect(rule({ time: '23:59' })).toBe(true);
    for (const bad of ['ab:cd', '9:00', '24:00', '12:60', '']) expect(rule({ time: bad }), bad).toBe(false);
    expect(rule({ interval: 99 })).toBe(true);
    expect(rule({ interval: 100 })).toBe(false);
  });

  test('alarm times are ISO; offsets are not negative; repeats are at least a minute', () => {
    expect(AlarmPatch.safeParse({ version: 1, at: 'x' }).success).toBe(false);
    expect(AlarmPatch.safeParse({ version: 1, at: '2026-12-14T09:00:00Z' }).success).toBe(true);
    expect(AlarmPatch.safeParse({ version: 1, offsetMs: -MIN }).success).toBe(false);
    expect(AlarmPatch.safeParse({ version: 1, repeatEveryMs: 1 }).success).toBe(false);
    expect(AlarmCreate.safeParse({ taskId: 't', kind: 'before_eta', offsetMs: -1 }).success).toBe(false);
    expect(AlarmCreate.safeParse({ taskId: 't', kind: 'before_eta', offsetMs: 5 * MIN, repeatEveryMs: 1 }).success).toBe(false);
    expect(AlarmCreate.safeParse({ taskId: 't', kind: 'before_eta', offsetMs: 0, repeatEveryMs: 10 * MIN }).success).toBe(true);
  });

  test('the repeat of an alarm is at least a minute, or off', () => {
    expect(settings({ attention: { alarmRepeatMs: 10 * MIN } })).toBe(true);
    expect(settings({ attention: { alarmRepeatMs: null } })).toBe(true);
    for (const bad of [1, 59_999, 0, -MIN]) expect(settings({ attention: { alarmRepeatMs: bad } }), String(bad)).toBe(false);
  });

  test('the due-soon window and the alarm lead are a minute to 1000 hours', () => {
    for (const key of ['dueSoonWindowMs', 'alarmLeadMs']) {
      expect(settings({ attention: { [key]: MIN } }), key).toBe(true);
      expect(settings({ attention: { [key]: 1000 * 60 * MIN } }), key).toBe(true);
      expect(settings({ attention: { [key]: 0 } }), key).toBe(false);
      expect(settings({ attention: { [key]: 1000 * 60 * MIN + 1 } }), key).toBe(false);
    }
    expect(BoardCreate.safeParse({ name: 'B', position: 0, dueSoonWindowMs: 0 }).success).toBe(false);
    expect(BoardCreate.safeParse({ name: 'B', position: 0, dueSoonWindowMs: null }).success).toBe(true);
    expect(task({ dueSoonWindowMs: -1 })).toBe(false);
  });

  test('the text size is a whole percent from 90 % to 125 %', () => {
    for (const ok of [0.9, 1, 1.1, 1.25, 1.05]) expect(settings({ display: { textScale: ok } }), String(ok)).toBe(true);
    for (const bad of [0.5, 1.3, 1.0001, 0, -1]) expect(settings({ display: { textScale: bad } }), String(bad)).toBe(false);
  });

  test('times of day are HH:MM', () => {
    for (const patch of [
      (t: string) => ({ quietHours: { start: t } }),
      (t: string) => ({ quietHours: { end: t } }),
      (t: string) => ({ cleanup: { dailyAt: t } }),
      (t: string) => ({ backup: { at: t } }),
    ]) {
      expect(settings(patch('03:00'))).toBe(true);
      for (const bad of ['3:00', '25:00', '03:60', 'noon', '']) expect(settings(patch(bad)), bad).toBe(false);
    }
  });

  test('cleanup and backup keep 1 to 3650 days and 1 to 365 backups', () => {
    for (const key of ['trashDeleteMs', 'notificationRetentionMs', 'archiveToTrashMs']) {
      expect(settings({ cleanup: { [key]: DAY } }), key).toBe(true);
      expect(settings({ cleanup: { [key]: 3650 * DAY } }), key).toBe(true);
      expect(settings({ cleanup: { [key]: DAY - 1 } }), key).toBe(false);
      expect(settings({ cleanup: { [key]: 3651 * DAY } }), key).toBe(false);
    }
    expect(settings({ cleanup: { archiveToTrashMs: null } })).toBe(true);
    expect(settings({ backup: { retention: 1 } })).toBe(true);
    expect(settings({ backup: { retention: 365 } })).toBe(true);
    for (const bad of [0, 366, 2.5]) expect(settings({ backup: { retention: bad } }), String(bad)).toBe(false);
  });

  test('the long-press is 0.3 to 1.2 s, and the chime volume 0 to 1', () => {
    expect(settings({ behaviour: { longPressMs: 300 } })).toBe(true);
    expect(settings({ behaviour: { longPressMs: 1200 } })).toBe(true);
    for (const bad of [0, 299, 1201]) expect(settings({ behaviour: { longPressMs: bad } }), String(bad)).toBe(false);
    expect(settings({ attention: { volume: 0 } })).toBe(true);
    expect(settings({ attention: { volume: 1 } })).toBe(true);
    for (const bad of [-0.1, 1.5]) expect(settings({ attention: { volume: bad } }), String(bad)).toBe(false);
  });
});
