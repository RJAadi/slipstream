import { describe, expect, it } from 'vitest';
import {
  EXPLODE_MS,
  cardFrame,
  cardTop,
  coverTime,
  insetClip,
  planExplode,
  type Box,
} from '../src/card/explode.ts';

function box(left: number, top: number, width: number, height: number): Box {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

const VW = 1440;
const VH = 900;
const strip = box(26, 280, 440, 80);
const card = box(250, 43, 940, 815);

describe('explode', () => {
  it('computes segment start/end rects and clip insets', () => {
    const sources = new Map([
      ['title', { rect: box(86, 292, 200, 22), radius: '0px' }],
      ['eta', { rect: box(380, 292, 78, 56), radius: '14px' }],
    ]);
    const targets = [
      { k: 'title', rect: box(270, 121, 446, 116), radius: '20px' },
      { k: 'eta', rect: box(724, 121, 219, 116), radius: '20px' },
      { k: 'notes', rect: box(270, 551, 673, 127), radius: '20px' },
    ];

    const plan = planExplode({ strip, stripRadius: '16px', card, sources, targets, viewport: { width: VW, height: VH } });

    // The shell morphs from the strip's rect and radius to the card's, as viewport insets
    expect(plan.shell).toEqual({
      from: 'inset(280px 974px 540px 26px round 16px)',
      to: 'inset(43px 250px 42px 250px round 28px)',
    });

    // A shared segment starts on its strip spot and ends on its tile, revealed by a clip
    const [title, eta] = plan.travel;
    expect(title).toMatchObject({
      k: 'title',
      from: sources.get('title')!.rect,
      to: targets[0].rect,
      dx: 86 - 270,
      dy: 292 - 121,
      clipFrom: 'inset(0px 246px 94px 0px round 0px)',
      clipTo: 'inset(0px 0px 0px 0px round 20px)',
      delay: 0,
    });
    // Segments stagger by 16 ms in card order
    expect(eta).toMatchObject({
      k: 'eta',
      dx: 380 - 724,
      dy: 292 - 121,
      clipFrom: 'inset(0px 141px 60px 0px round 14px)',
      delay: 16,
    });

    // A tile with no strip counterpart fades in once the shell covers it, never before 110 ms
    expect(plan.fades).toHaveLength(1);
    expect(plan.fades[0].k).toBe('notes');
    expect(plan.fades[0].delay).toBeGreaterThanOrEqual(110);
    expect(plan.fades[0].delay).toBeLessThanOrEqual(EXPLODE_MS);
  });

  it('never clips a segment that is larger than its tile', () => {
    const plan = planExplode({
      strip,
      stripRadius: '16px',
      card,
      sources: new Map([['eta', { rect: box(0, 0, 300, 200), radius: '14px' }]]),
      targets: [{ k: 'eta', rect: box(10, 10, 100, 100), radius: '20px' }],
      viewport: { width: VW, height: VH },
    });
    expect(plan.travel[0].clipFrom).toBe('inset(0px 0px 0px 0px round 14px)');
  });

  it('staggers uncovered tiles by 14 ms each', () => {
    const plan = planExplode({
      strip,
      stripRadius: '16px',
      card,
      sources: new Map(),
      targets: [
        { k: 'a', rect: box(270, 121, 200, 100), radius: '20px' },
        { k: 'b', rect: box(270, 121, 200, 100), radius: '20px' },
      ],
      viewport: { width: VW, height: VH },
    });
    expect(plan.fades[1].delay - plan.fades[0].delay).toBeCloseTo(14, 6);
  });

  it('formats viewport insets for clip-path', () => {
    expect(insetClip(box(10, 20, 100, 50), 1000, 800, '28px')).toBe('inset(20px 890px 730px 10px round 28px)');
  });

  it('finds when the emphasized morph first covers a box', () => {
    // Already inside the strip: covered from the start
    expect(coverTime(strip, card, box(30, 290, 10, 10), 0)).toBe(0);
    // The card's far corner is reached only at the very end
    expect(coverTime(strip, card, box(1100, 800, 80, 50), 0)).toBeGreaterThan(300);
    // Further boxes are covered later
    const near = coverTime(strip, card, box(270, 200, 100, 100), 0);
    const far = coverTime(strip, card, box(270, 600, 100, 100), 0);
    expect(far).toBeGreaterThan(near);
  });

  it('centres the card and caps its width', () => {
    expect(cardFrame(1440, 900)).toEqual({ width: 940, left: 250, maxHeight: 860 });
    expect(cardFrame(800, 600)).toEqual({ width: 752, left: 24, maxHeight: 560 });
    expect(cardTop(900, 815)).toBe(43);
    expect(cardTop(900, 880)).toBe(20);
  });
});
