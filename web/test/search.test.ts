/**
 * Search: filter tasks by title, notes, sector name, field text values
 */

import { describe, it, expect } from 'vitest';
import type { Task, Sector, FieldDef } from '@slipstream/shared';
import { filterTasks } from '../src/search/filter.ts';
import { task } from './fixtures/boards.ts';

describe('search › filterTasks', () => {
  it('matches title, notes, sector, select labels case-insensitively', () => {
    const sectors: Sector[] = [
      {
        id: 's1',
        name: 'Development',
        color: 'teal',
        icon: 'code',
        position: 0,
        owner: 'usr',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
      },
      {
        id: 's2',
        name: 'Design',
        color: 'magenta',
        icon: null,
        position: 1,
        owner: 'usr',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
      },
    ];

    const fields: FieldDef[] = [
      {
        id: 'f1',
        key: 'status',
        label: 'Status',
        type: 'select',
        config: {
          options: [
            { id: 'opt1', label: 'In Review', color: 'blue' },
            { id: 'opt2', label: 'Ready', color: 'green' },
          ],
        },
        builtin: false,
        enabled: true,
        position: 0,
        owner: 'usr',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
      },
      {
        id: 'f2',
        key: 'tags',
        label: 'Tags',
        type: 'multiselect',
        config: {
          options: [
            { id: 'tag1', label: 'Frontend', color: 'purple' },
            { id: 'tag2', label: 'Backend', color: 'orange' },
          ],
        },
        builtin: false,
        enabled: true,
        position: 1,
        owner: 'usr',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
      },
      {
        id: 'f3',
        key: 'notes_field',
        label: 'Extra Notes',
        type: 'longtext',
        config: {},
        builtin: false,
        enabled: true,
        position: 2,
        owner: 'usr',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
      },
    ];

    const tasks: Task[] = [
      {
        id: 't1',
        boardId: 'b1',
        title: 'Fix search bug',
        sectorId: 's1',
        link: null,
        notes: 'The search is not matching correctly',
        eta: null,
        etaMode: 'eta',
        timerDurationMs: null,
        dueSoonWindowMs: null,
        notifyAtEta: null,
        priority: 1,
        status: 'todo',
        pinned: false,
        holdUntil: null,
        manualRank: 'a0',
        ackLevel: 0,
        ackAt: null,
        landedAt: null,
        archivedAt: null,
        trashedAt: null,
        values: { f1: 'opt1' },
        checklist: [],
        repeat: null,
        repeatParentId: null,
        timeTracked: { runningSince: null, accumulatedMs: 0 },
        owner: 'usr',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
      },
      {
        id: 't2',
        boardId: 'b1',
        title: 'Update design system',
        sectorId: 's2',
        link: null,
        notes: null,
        eta: null,
        etaMode: 'eta',
        timerDurationMs: null,
        dueSoonWindowMs: null,
        notifyAtEta: null,
        priority: 1,
        status: 'todo',
        pinned: false,
        holdUntil: null,
        manualRank: 'a1',
        ackLevel: 0,
        ackAt: null,
        landedAt: null,
        archivedAt: null,
        trashedAt: null,
        values: { f2: ['tag1', 'tag2'] },
        checklist: [],
        repeat: null,
        repeatParentId: null,
        timeTracked: { runningSince: null, accumulatedMs: 0 },
        owner: 'usr',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
      },
      {
        id: 't3',
        boardId: 'b1',
        title: 'Write tests',
        sectorId: null,
        link: null,
        notes: 'Need comprehensive test coverage',
        eta: null,
        etaMode: 'eta',
        timerDurationMs: null,
        dueSoonWindowMs: null,
        notifyAtEta: null,
        priority: 1,
        status: 'todo',
        pinned: false,
        holdUntil: null,
        manualRank: 'a2',
        ackLevel: 0,
        ackAt: null,
        landedAt: null,
        archivedAt: null,
        trashedAt: null,
        values: { f3: 'Write comprehensive backend tests' },
        checklist: [],
        repeat: null,
        repeatParentId: null,
        timeTracked: { runningSince: null, accumulatedMs: 0 },
        owner: 'usr',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
      },
    ];

    const ctx = { sectors, fields };

    // Match by title (case-insensitive)
    expect(filterTasks(tasks, 'SEARCH', ctx)).toEqual([tasks[0]]);
    expect(filterTasks(tasks, 'design', ctx)).toEqual([tasks[1]]);

    // Match by notes
    expect(filterTasks(tasks, 'matching', ctx)).toEqual([tasks[0]]);
    expect(filterTasks(tasks, 'coverage', ctx)).toEqual([tasks[2]]);

    // Match by sector name
    expect(filterTasks(tasks, 'development', ctx)).toEqual([tasks[0]]);
    expect(filterTasks(tasks, 'DESIGN', ctx)).toEqual([tasks[1]]);

    // Match by select option label
    expect(filterTasks(tasks, 'review', ctx)).toEqual([tasks[0]]);
    expect(filterTasks(tasks, 'IN REVIEW', ctx)).toEqual([tasks[0]]);

    // Match by multiselect option labels
    expect(filterTasks(tasks, 'frontend', ctx)).toEqual([tasks[1]]);
    // 'BACKEND' matches both t2 (multiselect) and t3 (text field)
    const backendMatches = filterTasks(tasks, 'BACKEND', ctx);
    expect(backendMatches).toHaveLength(2);
    expect(backendMatches.map((t) => t.id).sort()).toEqual(['t2', 't3']);

    // Match by text field value
    expect(filterTasks(tasks, 'comprehensive', ctx)).toEqual([tasks[2]]);
    expect(filterTasks(tasks, 'BACKEND tests', ctx)).toEqual([tasks[2]]);

    // Multiple matches
    const designMatches = filterTasks(tasks, 'design', ctx);
    expect(designMatches).toHaveLength(1);
    expect(designMatches[0].id).toBe('t2');

    // No matches
    expect(filterTasks(tasks, 'nonexistent', ctx)).toEqual([]);

    // Empty query returns all
    expect(filterTasks(tasks, '', ctx)).toEqual(tasks);
    expect(filterTasks(tasks, '   ', ctx)).toEqual(tasks);
  });
});

describe('search › filterTasks › values that are not text', () => {
  const field = (id: string, type: FieldDef['type']): FieldDef => ({
    id, key: id, label: id, type, config: {}, builtin: false, enabled: true, position: 0,
    owner: 'usr', createdAt: '', updatedAt: '', version: 1,
  });
  const fields = [field('due', 'date'), field('when', 'datetime'), field('size', 'number'), field('site', 'url'), field('code', 'text')];
  const tasks = [
    task('dated', { title: 'Dated', values: { due: '2026-12-14', when: '2026-12-14T09:30:00.000Z', size: 12 } }),
    task('linked', { title: 'Linked', values: { site: 'https://status.example.org', code: 'INC-12' } }),
  ];
  const ctx = { sectors: [], fields };

  it('matches text, long text and URL values, never dates, times or numbers', () => {
    expect(filterTasks(tasks, '2026', ctx)).toEqual([]);
    expect(filterTasks(tasks, '09:30', ctx)).toEqual([]);
    expect(filterTasks(tasks, '12', ctx).map((t) => t.id)).toEqual(['linked']);
    expect(filterTasks(tasks, 'STATUS.example', ctx).map((t) => t.id)).toEqual(['linked']);
  });
});
