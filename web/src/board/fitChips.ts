/**
 * Strip chips that don't fit give way to one "+N" chip, rather than clip
 * mid-word. The board's width rules (TaskStrip's @container queries) hide
 * chips first, by count; then `fitChips` measures what is left. The link
 * chip goes first, the state and checklist chips last, and otherwise the
 * trailing chips go before the leading ones.
 */

import type { FaceChip } from './face.ts';

export interface ChipBox {
  kind: FaceChip['kind'];
  width: number;
}

/** Lower goes first. */
const KEEP: Record<FaceChip['kind'], number> = { link: 0, select: 1, progress: 1, checklist: 2, repeat: 3, state: 3 };

/**
 * Which chips (indices into `chips`) to cut so the row fits `available`, and
 * the count the "+N" chip shows (0: no chip). `plusWidth(n)` is the width of
 * the "+n" chip; `hidden` chips were hidden already and count toward N.
 */
export function chipsToCut(
  chips: readonly ChipBox[],
  available: number,
  gap: number,
  plusWidth: (n: number) => number,
  hidden = 0
): { cut: number[]; more: number } {
  const shown = new Set(chips.map((_, i) => i));
  const cut: number[] = [];
  const order = chips
    .map((chip, i) => ({ i, keep: KEEP[chip.kind] ?? 1 }))
    .sort((a, b) => a.keep - b.keep || b.i - a.i)
    .map((c) => c.i);

  const width = () => {
    const more = hidden + cut.length;
    let w = 0;
    for (const i of shown) w += chips[i].width;
    const parts = shown.size + (more ? 1 : 0);
    return w + (more ? plusWidth(more) : 0) + gap * Math.max(0, parts - 1);
  };

  for (const i of order) {
    if (width() <= available) break;
    shown.delete(i);
    cut.push(i);
  }
  return { cut: cut.sort((a, b) => a - b), more: hidden + cut.length };
}

/**
 * The "+N" chip's hidden text: " more", and what it stands for, so the strip's
 * description reads "+2 more: certs, infra" where the tooltip names the same.
 */
export function moreText(names: readonly string[]): string {
  return names.length ? ` more: ${names.join(', ')}` : ' more';
}

/**
 * Svelte action on a strip's `.t-fields`: cut what doesn't fit and fill in
 * the "+N" chip (`.fc-more`). Each chip carries its kind in `data-chip`. It
 * runs again when the row or a chip changes size (text size, fonts) and when
 * the chips change (`update`).
 */
export function fitChips(node: HTMLElement, _chips?: unknown) {
  const run = () => {
    const plus = node.querySelector<HTMLElement>(':scope > .fc-more');
    const count = plus?.querySelector<HTMLElement>('.n');
    const said = plus?.querySelector<HTMLElement>('.vh');
    if (!plus || !count) return;
    const chips = Array.from(node.querySelectorAll<HTMLElement>(':scope > .fc:not(.fc-more)'));
    for (const chip of chips) chip.classList.remove('is-cut');
    plus.hidden = true;

    const live = chips.filter((chip) => getComputedStyle(chip).display !== 'none');
    const gap = parseFloat(getComputedStyle(node).columnGap) || 0;
    const plusWidth = (n: number) => {
      count.textContent = `+${n}`;
      plus.hidden = false;
      const w = plus.offsetWidth;
      plus.hidden = true;
      return w;
    };
    const boxes = live.map((chip) => ({ kind: (chip.dataset.chip ?? 'select') as FaceChip['kind'], width: chip.offsetWidth }));
    const { cut, more } = chipsToCut(boxes, node.clientWidth, gap, plusWidth, chips.length - live.length);
    for (const i of cut) live[i].classList.add('is-cut');
    if (more) {
      count.textContent = `+${more}`;
      // The tooltip names what it stands for, and so does the text a screen reader hears
      const away = chips.filter((chip) => !live.includes(chip) || chip.classList.contains('is-cut'));
      const names = away.map((chip) => (chip.dataset.chip === 'link' ? 'Link' : (chip.textContent?.trim() ?? '')));
      plus.title = names.join(', ');
      if (said) said.textContent = moreText(names);
      plus.hidden = false;
    }
  };

  const ro = new ResizeObserver(() => run());
  const observe = () => {
    ro.disconnect();
    ro.observe(node);
    for (const chip of Array.from(node.querySelectorAll(':scope > .fc:not(.fc-more)'))) ro.observe(chip);
  };
  observe();
  run();
  return {
    update() {
      observe();
      run();
    },
    destroy: () => ro.disconnect(),
  };
}
