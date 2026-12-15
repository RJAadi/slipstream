import { describe, expect, it } from 'vitest';
import type { FieldDef, Task } from '@slipstream/shared';
import { chipSegment, faceChips } from '../src/board/face.ts';
import { cardTiles } from '../src/card/tiles.ts';
import {
  CLOSE_FADE_MS,
  EXPLODE_MS,
  cardFrame,
  cardTop,
  coverTime,
  emphasizedAt,
  insetClip,
  planExplode,
  shownClip,
  shownPart,
  travelFrames,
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

  it('walks the emphasized curve by time', () => {
    expect(emphasizedAt(0)).toBe(0);
    expect(emphasizedAt(1)).toBe(1);
    // cubic-bezier(0.2, 0, 0, 1) has done most of its move by half time, and about 97 % of it by 72.5 %
    expect(emphasizedAt(0.5)).toBeGreaterThan(0.85);
    expect(emphasizedAt(1 - CLOSE_FADE_MS / EXPLODE_MS)).toBeCloseTo(0.97, 2);
    expect(emphasizedAt(0.3)).toBeLessThan(emphasizedAt(0.31));
  });

  describe('what of a tile shows at rest', () => {
    // A card scrolled down at 1440×700: its scrollport, the scrolled head's band and the footer's
    const view = { top: 20, bottom: 680 };
    const head = box(250, 20, 930, 70);
    const foot = box(250, 615, 930, 65);
    const bands = [head, foot];

    it('is all of a tile clear of the bands', () => {
      expect(shownPart(box(270, 100, 400, 200), view, bands)).toEqual({ top: 0, bottom: 0 });
      expect(shownPart(box(270, 100, 400, 200), view, [])).toEqual({ top: 0, bottom: 0 });
    });

    it('is nothing for a tile wholly under the head band, or scrolled out of view', () => {
      // Scrolled up past the card's top: the 60 px left in the scrollport sit under the head
      expect(shownPart(box(270, -35, 436, 115), view, bands)).toBeNull();
      expect(shownPart(box(270, -300, 436, 115), view, bands)).toBeNull();
      expect(shownPart(box(270, 640, 436, 100), view, bands)).toBeNull();
      expect(shownPart(box(270, 800, 436, 100), view, bands)).toBeNull();
    });

    it('trims a tile partly under a band from that side', () => {
      expect(shownPart(box(270, 60, 436, 200), view, bands)).toEqual({ top: 30, bottom: 0 });
      expect(shownPart(box(270, 523, 666, 120), view, bands)).toEqual({ top: 0, bottom: 28 });
    });

    it('lets a transparent head (not scrolled) count as no band', () => {
      expect(shownPart(box(270, 60, 436, 200), view, [foot])).toEqual({ top: 0, bottom: 0 });
    });

    it('trims a tall tile from both sides, and clamps to the scrollport where there is no band', () => {
      expect(shownPart(box(270, 40, 436, 700), view, bands)).toEqual({ top: 50, bottom: 125 });
      expect(shownPart(box(270, 0, 436, 700), view, [])).toEqual({ top: 20, bottom: 20 });
    });

    it('counts a sliver of half a pixel or less as nothing, and a band a sub-pixel off the edge as on it', () => {
      expect(shownPart(box(270, -35, 436, 125.4), view, bands)).toBeNull();
      expect(shownPart(box(270, -35, 436, 126), view, bands)).toEqual({ top: 125, bottom: 0 });
      expect(shownPart(box(270, 60, 436, 200), view, [box(250, 20.4, 930, 69.6)])).toEqual({ top: 30, bottom: 0 });
    });

    it('ignores a band beside the tile', () => {
      expect(shownPart(box(270, 60, 436, 200), view, [box(800, 20, 100, 70)])).toEqual({ top: 0, bottom: 0 });
    });

    it('clips to the shown part with square corners where it was cut', () => {
      expect(shownClip({ top: 30, bottom: 0 }, '20px')).toBe('inset(30px 0px 0px 0px round 0px 0px 20px 20px)');
      expect(shownClip({ top: 0, bottom: 28 }, '20px')).toBe('inset(0px 0px 28px 0px round 20px 20px 0px 0px)');
    });

    it('moves the cuts against the tile, so they stay at the bands', () => {
      // 10 px down: the head's cut is 10 px less into the tile, the footer's 10 px more; never below 0
      expect(shownClip({ top: 30, bottom: 28 }, '20px', 10)).toBe('inset(20px 0px 38px 0px round 0px 0px 0px 0px)');
      expect(shownClip({ top: 30, bottom: 0 }, '20px', -5)).toBe('inset(35px 0px 0px 0px round 0px 0px 20px 20px)');
      expect(shownClip({ top: 4, bottom: 0 }, '20px', 10)).toBe('inset(0px 0px 0px 0px round 0px 0px 20px 20px)');
    });
  });

  describe('a tile\'s travel keyframes', () => {
    const t = { dx: -400, dy: 300, clipFrom: 'inset(0px 200px 60px 0px round 8px)', clipTo: 'inset(0px 0px 0px 0px round 20px)' };

    it('are the plain move when all of the tile shows', () => {
      const plain = [
        { transform: 'translate(-400px, 300px)', clipPath: t.clipFrom },
        { transform: 'translate(0px, 0px)', clipPath: t.clipTo },
      ];
      expect(travelFrames(t)).toEqual(plain);
      expect(travelFrames(t, { top: 0, bottom: 0 }, '20px')).toEqual(plain);
    });

    it('hold the cut at the band for the close\'s first 110 ms, on the same path', () => {
      const shown = { top: 30, bottom: 0 };
      const frames = travelFrames(t, shown, '20px');
      const p = emphasizedAt(1 - CLOSE_FADE_MS / EXPLODE_MS);
      expect(frames).toHaveLength(3);
      expect(frames[1].offset).toBeCloseTo(p, 9);
      // On the straight line from the strip spot to the tile, as far along as the plain move is at p
      const [x, y] = /translate\((.+)px, (.+)px\)/.exec(String(frames[1].transform))!.slice(1).map(Number);
      expect(x).toBeCloseTo(-400 * (1 - p), 6);
      expect(y).toBeCloseTo(300 * (1 - p), 6);
      // At rest the cut is the shown part's; at p it has moved up by the tile's way down, so it stays at the band
      expect(frames[2]).toEqual({ transform: 'translate(0px, 0px)', clipPath: shownClip(shown, '20px') });
      expect(frames[1].clipPath).toBe(shownClip(shown, '20px', y));
    });
  });

  it('centres the card and caps its width', () => {
    expect(cardFrame(1440, 900)).toEqual({ width: 940, left: 250, maxHeight: 860 });
    expect(cardFrame(800, 600)).toEqual({ width: 752, left: 24, maxHeight: 560 });
    expect(cardTop(900, 815)).toBe(43);
    expect(cardTop(900, 880)).toBe(20);
  });

  it("pairs the strip's Status chip with the State tile, and its In progress chip with Time tracked, as the reference does", () => {
    const def = (id: string, key: string, type: FieldDef['type'], builtin: boolean, config: FieldDef['config'] = {}): FieldDef => ({
      id, key, label: key, type, config, builtin, enabled: true, position: 0, owner: 'local', createdAt: '', updatedAt: '', version: 1,
    });
    const status = def('f-status', 'Status', 'select', false, {
      options: Array.from({ length: 11 }, (_, i) => ({ id: `o${i}`, label: `Option ${i}`, color: 'teal' as const })),
    });
    const fields = new Map(
      [def('01PRI', 'priority', 'priority', true), def('01TIM', 'time_tracked', 'time_tracked', true), def('01CHK', 'checklist', 'checklist', true), status].map(
        (f) => [f.id, f]
      )
    );
    const task = {
      id: 't1', boardId: 'b1', title: 'T', sectorId: null, link: null, notes: null, eta: null, etaMode: 'eta', timerDurationMs: null,
      dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'in_progress', pinned: false, holdUntil: null, manualRank: 'a0',
      ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null, trashedAt: null, values: { 'f-status': 'o3' },
      checklist: [{ id: 'c', text: 'x', done: false }], repeat: null, repeatParentId: null,
      timeTracked: { runningSince: '2026-12-13T09:00:00.000Z', accumulatedMs: 0 }, owner: 'local', createdAt: '', updatedAt: '', version: 1,
    } as Task;

    // The strip's segments, keyed as TaskStrip keys them, and the card's tiles, keyed as TileFrame keys them
    const segment = (i: number) => ({ rect: box(86 + i * 90, 320, 80, 24), radius: '8px' });
    const keys = faceChips(task, ['f-status', 'builtin:checklist'], fields).map(chipSegment);
    const sources = new Map(keys.flatMap((k, i) => (k ? [[k, segment(i)] as const] : [])));
    const targets = cardTiles(task, { cardFields: ['f-status', '01TIM', '01CHK'] }, fields, 0).map((t, i) => ({
      k: t.k,
      rect: box(270 + (i % 4) * 230, 121 + Math.floor(i / 4) * 140, 219, 130),
      radius: '20px',
    }));
    const plan = planExplode({ strip, stripRadius: '16px', card, sources, targets, viewport: { width: VW, height: VH } });

    const pairs = new Map(plan.travel.map((t) => [t.k, t]));
    expect(pairs.get('field:f-status')?.from).toEqual(segment(keys.indexOf('field:f-status')).rect);
    expect(pairs.get('field:f-status')?.to).toEqual(targets.find((t) => t.k === 'field:f-status')!.rect);
    expect(pairs.get('time_tracked')?.from).toEqual(segment(keys.indexOf('time_tracked')).rect);
    expect(pairs.has('checklist')).toBe(true);
    // The State tile carries the Status key, and no tile inside the card repeats it
    expect(targets.filter((t) => t.k === 'field:f-status')).toHaveLength(1);
    expect(plan.fades.map((f) => f.k)).not.toContain('field:f-status');
  });

  it('keys the In progress chip to Time tracked only while the timer runs (the reference keys it when tracking)', () => {
    const fields = new Map<string, FieldDef>();
    const base = { status: 'in_progress', landedAt: null, repeat: null, values: {} } as unknown as Task;
    const running = faceChips({ ...base, timeTracked: { runningSince: '2026-12-13T09:00:00.000Z', accumulatedMs: 0 } }, [], fields);
    const idle = faceChips({ ...base, timeTracked: { runningSince: null, accumulatedMs: 0 } }, [], fields);
    expect(running.map(chipSegment)).toEqual(['time_tracked']);
    expect(idle.map(chipSegment)).toEqual([null]);
  });
});
