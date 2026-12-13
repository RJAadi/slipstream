/**
 * Strip chips that don't fit (finding 6): rather than clip mid-word, trailing
 * chips give way to one "+N" chip. The link chip goes first; the state and
 * checklist chips go last. Chips the board's width rules already hid count
 * toward N too.
 */
import { describe, expect, it } from 'vitest';
import { chipsToCut, moreText } from '../src/board/fitChips.ts';

const plus = () => 30;
const GAP = 5;

describe('fitting strip chips', () => {
  it('leaves a row that fits alone', () => {
    expect(chipsToCut([{ kind: 'checklist', width: 52 }, { kind: 'select', width: 72 }], 300, GAP, plus)).toEqual({ cut: [], more: 0 });
  });

  it('cuts trailing chips and counts them in one +N chip', () => {
    const row = [
      { kind: 'state', width: 101 },
      { kind: 'checklist', width: 52 },
      { kind: 'select', width: 72 },
      { kind: 'select', width: 50 },
      { kind: 'select', width: 50 },
    ] as const;
    expect(chipsToCut([...row], 300, GAP, plus)).toEqual({ cut: [3, 4], more: 2 });
  });

  it('cuts the link chip first, wherever it sits', () => {
    const row = [{ kind: 'link', width: 26 }, { kind: 'checklist', width: 52 }, { kind: 'select', width: 72 }] as const;
    expect(chipsToCut([...row], 150, GAP, plus)).toEqual({ cut: [0, 2], more: 2 });
  });

  it('keeps the state chip longest, then the checklist', () => {
    const row = [{ kind: 'state', width: 101 }, { kind: 'checklist', width: 52 }, { kind: 'progress', width: 60 }] as const;
    expect(chipsToCut([...row], 190, GAP, plus)).toEqual({ cut: [1, 2], more: 2 });
  });

  it('shows +N for chips the width rules hid, even when the rest fit', () => {
    expect(chipsToCut([{ kind: 'checklist', width: 52 }], 300, GAP, plus, 2)).toEqual({ cut: [], more: 2 });
  });

  it('sizes the +N chip for its own count', () => {
    const row = Array.from({ length: 12 }, () => ({ kind: 'select' as const, width: 40 }));
    const widths = (n: number) => (n > 9 ? 40 : 30);
    const { cut, more } = chipsToCut(row, 200, GAP, widths);
    expect(more).toBe(cut.length);
    const shown = 12 - cut.length;
    expect(shown * 40 + widths(more) + shown * GAP).toBeLessThanOrEqual(200);
  });

  it('tells a screen reader what the +N stands for, as the tooltip shows it', () => {
    // The chip reads "+2" on screen; its hidden text completes "+2 more: certs, infra" in the strip's description
    expect(moreText(['certs', 'infra'])).toBe(' more: certs, infra');
    expect(moreText(['Link'])).toBe(' more: Link');
    expect(moreText([])).toBe(' more');
  });
});
