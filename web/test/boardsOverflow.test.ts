/**
 * Main boards past the window's columns scroll sideways (finding 5): the
 * side with boards out of view gets a cue, which names the nearest one and
 * counts the rest, so a fourth board is never silently off-screen.
 */
import { describe, expect, it } from 'vitest';
import { edgeLabel, inView, offBoards, revealDelta } from '../src/board/overflow.ts';

const view = { left: 0, right: 1440 };
// Three 458 px columns with 16 px gaps and 16 px side padding, then a fourth
const cols = (shift = 0) =>
  ['Operations', 'Home', 'Learning', 'Side projects'].map((name, i) => {
    const left = 16 + i * 474 - shift;
    return { name, left, right: left + 458 };
  });

describe('main boards overflow', () => {
  it('has no cue while every board is in view', () => {
    expect(offBoards(cols().slice(0, 3), view)).toEqual({ before: null, after: null });
  });

  it('names the next board to the right when a fourth one is off-screen', () => {
    expect(offBoards(cols(), view)).toEqual({ before: null, after: { name: 'Side projects', count: 1 } });
  });

  it('flips to the left once scrolled to the end', () => {
    expect(offBoards(cols(474), view)).toEqual({ before: { name: 'Operations', count: 1 }, after: null });
  });

  it('counts a board that is mostly out of view as off, and names the nearest', () => {
    const five = [...cols(), { name: 'Garden', left: 1912, right: 2370 }];
    expect(offBoards(five, view).after).toEqual({ name: 'Side projects', count: 2 });
    // Side projects 300 px in: still more than half hidden
    const peek = cols(158);
    expect(offBoards(peek, view)).toEqual({ before: null, after: { name: 'Side projects', count: 1 } });
  });

  it('says which board the cue shows, and how many more there are, on its side', () => {
    expect(edgeLabel({ name: 'Learning', count: 1 }, 'after')).toBe('Show Learning');
    expect(edgeLabel({ name: 'Learning', count: 3 }, 'after')).toBe('Show Learning (2 more after it)');
    // The left cue's other boards lie before the one it names
    expect(edgeLabel({ name: 'Home', count: 1 }, 'before')).toBe('Show Home');
    expect(edgeLabel({ name: 'Home', count: 2 }, 'before')).toBe('Show Home (1 more before it)');
  });
});

describe('boards in view', () => {
  it('lists every board as in view while they fit', () => {
    expect(inView(cols().slice(0, 3), view)).toEqual([true, true, true]);
  });

  it('leaves out a fourth board past the edge', () => {
    expect(inView(cols(), view)).toEqual([true, true, true, false]);
  });

  it('follows the scroll', () => {
    expect(inView(cols(474), view)).toEqual([false, true, true, true]);
  });

  it('counts a midpoint exactly on either edge as in view', () => {
    expect(inView([{ left: -229, right: 229 }, { left: 1211, right: 1669 }, { left: 1212, right: 1670 }], view)).toEqual([true, true, false]);
  });

  it('puts every board in exactly one of before, in view and after', () => {
    for (let s = 0; s <= 474; s++) {
      const b = cols(s);
      const off = offBoards(b, view);
      const seen = inView(b, view).filter(Boolean).length;
      expect((off.before?.count ?? 0) + seen + (off.after?.count ?? 0)).toBe(4);
    }
  });
});

describe('revealing a board', () => {
  const v = { left: 0, right: 1080 };

  it('does not move a board already in view', () => {
    expect(revealDelta({ left: 16, right: 532 }, v, 16)).toBe(0);
  });

  it('brings a board on the right in to the right edge', () => {
    expect(revealDelta({ left: 1080, right: 1596 }, v, 16)).toBe(532);
  });

  it('brings a board on the left in to the left edge', () => {
    expect(revealDelta({ left: -516, right: 0 }, v, 16)).toBe(-532);
  });

  it('moves a half-shown board the rest of the way', () => {
    expect(revealDelta({ left: 800, right: 1316 }, v, 16)).toBe(252);
  });

  it('aligns the left edge of a board wider than the space', () => {
    expect(revealDelta({ left: 100, right: 1200 }, v, 16)).toBe(84);
  });
});
