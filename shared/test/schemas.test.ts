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
