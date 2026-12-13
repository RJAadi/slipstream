/**
 * Search: what a query finds a task by (the shared matcher the strips, the
 * results panel and the server's `q` use).
 */

import { describe, it, expect } from 'vitest';
import { filterTasks } from '@slipstream/shared';
import { field, sector, task } from './fixtures/boards.ts';

describe('search › filterTasks', () => {
  const ctx = {
    sectors: [sector('dev', 'Development'), sector('ux', 'Design')],
    fields: [
      field('stage', 'select', [['rev', 'In Review'], ['ok', 'Ready']]),
      field('tags', 'multiselect', [['fe', 'Frontend'], ['be', 'Backend']]),
      field('more', 'longtext'),
    ],
  };
  const tasks = [
    task('bug', { title: 'Fix search bug', sectorId: 'dev', notes: 'The search is not matching correctly', values: { stage: 'rev' } }),
    task('ds', { title: 'Update design system', sectorId: 'ux', values: { tags: ['fe', 'be'] } }),
    task('tests', { title: 'Write tests', notes: 'Need comprehensive test coverage', values: { more: 'Write comprehensive backend tests' } }),
  ];
  const ids = (q: string) => filterTasks(tasks, q, ctx).map((t) => t.id);

  it('matches the title and the notes, case-insensitively', () => {
    expect(ids('SEARCH')).toEqual(['bug']);
    expect(ids('matching')).toEqual(['bug']);
    expect(ids('coverage')).toEqual(['tests']);
  });

  it('matches the sector name', () => {
    expect(ids('development')).toEqual(['bug']);
    // "Design" is ds's sector and in its title: one match all the same
    expect(ids('DESIGN')).toEqual(['ds']);
  });

  it('matches select and multiselect option labels, not the options a task doesn’t have', () => {
    expect(ids('in review')).toEqual(['bug']);
    expect(ids('ready')).toEqual([]);
    expect(ids('frontend')).toEqual(['ds']);
  });

  it('matches text values; a word can be found in two tasks by different fields', () => {
    expect(ids('comprehensive')).toEqual(['tests']);
    expect(ids('BACKEND tests')).toEqual(['tests']);
    expect(ids('backend')).toEqual(['ds', 'tests']);
  });

  it('finds nothing for a word no task has, and every task, in order, for a blank query', () => {
    expect(ids('nonexistent')).toEqual([]);
    expect(filterTasks(tasks, '', ctx)).toEqual(tasks);
    expect(filterTasks(tasks, '   ', ctx)).toEqual(tasks);
  });
});

describe('search › filterTasks › values that are not text', () => {
  const ctx = {
    sectors: [],
    fields: [field('due', 'date'), field('when', 'datetime'), field('size', 'number'), field('site', 'url'), field('code', 'text')],
  };
  const tasks = [
    task('dated', { title: 'Dated', values: { due: '2026-12-14', when: '2026-12-14T09:30:00.000Z', size: 12 } }),
    task('linked', { title: 'Linked', values: { site: 'https://status.example.org', code: 'INC-12' } }),
  ];

  it('matches text, long text and URL values, never dates, times or numbers', () => {
    expect(filterTasks(tasks, '2026', ctx)).toEqual([]);
    expect(filterTasks(tasks, '09:30', ctx)).toEqual([]);
    expect(filterTasks(tasks, '12', ctx).map((t) => t.id)).toEqual(['linked']);
    expect(filterTasks(tasks, 'STATUS.example', ctx).map((t) => t.id)).toEqual(['linked']);
  });
});
