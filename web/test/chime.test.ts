import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** An AudioContext stand-in that records the tones asked of it. */
class FakeAudio {
  static made: FakeAudio[] = [];
  static startState: AudioContextState = 'running';
  static resumes = true;
  state: AudioContextState = FakeAudio.startState;
  currentTime = 10;
  destination = {};
  tones: { hz: number; peak: number; start: number }[] = [];

  constructor() {
    FakeAudio.made.push(this);
  }

  resume() {
    if (!FakeAudio.resumes) return Promise.reject(new Error('not allowed'));
    this.state = 'running';
    return Promise.resolve();
  }

  createOscillator() {
    const tone = { hz: 0, peak: 0, start: 0 };
    this.tones.push(tone);
    return {
      type: '',
      frequency: { setValueAtTime: (hz: number) => (tone.hz = hz) },
      connect: () => {},
      start: (t: number) => (tone.start = t),
      stop: () => {},
      tone,
    };
  }

  createGain() {
    const tones = this.tones;
    return {
      gain: {
        setValueAtTime: () => {},
        exponentialRampToValueAtTime: (v: number) => {
          const tone = tones.at(-1)!;
          tone.peak = Math.max(tone.peak, v);
        },
      },
      connect: () => {},
    };
  }
}

let chime: typeof import('../src/notify/chime.ts');
/** The page the gestures happen in: a fresh one per test, so no earlier test's listener answers. */
let page: EventTarget;

beforeEach(async () => {
  FakeAudio.made = [];
  FakeAudio.startState = 'running';
  FakeAudio.resumes = true;
  vi.stubGlobal('AudioContext', FakeAudio);
  vi.resetModules();
  chime = await import('../src/notify/chime.ts');
  page = new EventTarget();
});

afterEach(() => vi.unstubAllGlobals());

describe('the chime', () => {
  it('stays silent until the page has had a press or a key, and makes no context before', () => {
    chime.armChime(page);
    chime.playChime(0.7);
    expect(FakeAudio.made).toHaveLength(0);
  });

  it('plays two tones, high then low, at the volume, once a gesture made the context', () => {
    chime.armChime(page);
    page.dispatchEvent(new Event('pointerdown'));
    expect(FakeAudio.made).toHaveLength(1);

    chime.playChime(0.5);
    const [high, low] = FakeAudio.made[0].tones;
    expect([high.hz, low.hz]).toEqual([880, 659.25]);
    expect(low.start).toBeGreaterThan(high.start);
    expect(high.peak).toBeCloseTo(0.2);

    chime.playChime(1);
    expect(FakeAudio.made[0].tones.slice(2).map((t) => t.peak)).toEqual([0.4, 0.4]);
  });

  it('plays nothing at volume 0', () => {
    chime.armChime(page);
    page.dispatchEvent(new Event('keydown'));
    chime.playChime(0);
    expect(FakeAudio.made[0].tones).toHaveLength(0);
  });

  it('skips silently when the context can’t start', async () => {
    FakeAudio.startState = 'suspended';
    FakeAudio.resumes = false;
    chime.armChime(page);
    page.dispatchEvent(new Event('pointerdown'));
    chime.playChime(0.7);
    await Promise.resolve();
    await Promise.resolve();
    expect(FakeAudio.made[0].tones).toHaveLength(0);
  });

  it('wakes a context the browser suspended (a tab in the background) and plays once it runs, not before', async () => {
    chime.armChime(page);
    page.dispatchEvent(new Event('pointerdown'));
    const ctx = FakeAudio.made[0];
    ctx.state = 'suspended';
    const resume = vi.spyOn(ctx, 'resume');

    chime.playChime(0.5);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(ctx.tones).toHaveLength(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.state).toBe('running');
    expect(ctx.tones.map((t) => t.hz)).toEqual([880, 659.25]);
    expect(ctx.tones[0].peak).toBeCloseTo(0.2);
  });

  it('on a page that has had a gesture but no context yet, makes one, wakes it and plays', async () => {
    FakeAudio.startState = 'suspended';
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: true } });
    chime.playChime(0.7);
    expect(FakeAudio.made).toHaveLength(1);
    expect(FakeAudio.made[0].tones).toHaveLength(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(FakeAudio.made[0].tones).toHaveLength(2);
  });

  it('stays silent when the woken context still isn’t running', async () => {
    chime.armChime(page);
    page.dispatchEvent(new Event('pointerdown'));
    const ctx = FakeAudio.made[0];
    ctx.state = 'suspended';
    ctx.resume = () => Promise.resolve();
    chime.playChime(0.5);
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.tones).toHaveLength(0);
  });

  it('skips silently where there is no WebAudio', () => {
    vi.stubGlobal('AudioContext', undefined);
    chime.armChime(page);
    page.dispatchEvent(new Event('pointerdown'));
    expect(() => chime.playChime(0.7)).not.toThrow();
  });
});
