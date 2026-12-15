/**
 * A board's attention: the highest level among its active tasks, pulsing
 * while any task at that level pulses. The tucked standby header and the
 * board switcher's chips both show it.
 */
import { describe, expect, it } from 'vitest';
import type { Level, Task } from '@slipstream/shared';
import { ATTENTION_WORDS, boardAttention } from '../src/board/attention.ts';

const t = (id: string) => ({ id }) as Task;
const att = (m: Record<string, [Level, boolean]>) => (x: Task) => ({ level: m[x.id][0], pulsing: m[x.id][1] });

describe('board attention', () => {
  it('is quiet with no tasks', () => {
    expect(boardAttention([], att({}))).toEqual({ level: 0, pulsing: false });
  });

  it('takes the highest level, and pulses only for that level', () => {
    expect(boardAttention([t('a'), t('b')], att({ a: [1, true], b: [3, false] }))).toEqual({ level: 3, pulsing: false });
  });

  it('pulses when any task at the top level pulses', () => {
    expect(boardAttention([t('a'), t('b')], att({ a: [3, false], b: [3, true] }))).toEqual({ level: 3, pulsing: true });
  });

  it('has the words the tucked header reads out', () => {
    expect(ATTENTION_WORDS).toEqual(['', 'something is due soon', 'something needs attention', 'something is overdue']);
  });
});
