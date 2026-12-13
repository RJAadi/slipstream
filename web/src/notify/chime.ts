/**
 * The notification chime: two tones made with WebAudio (no audio files), at
 * Settings → attention volume.
 *
 * Autoplay policies keep an AudioContext made before the user has done
 * anything with the page silent, so it is made lazily: on the first press or
 * key (`armChime`), or when a chime is due after the page has had one. Until
 * then, or if it can't start, the chime is skipped without a word.
 */

type AudioContextClass = typeof AudioContext;

let audio: AudioContext | null = null;

function contextClass(): AudioContextClass | null {
  const w = globalThis as unknown as { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** The context, made now if it isn't yet (call only after a user gesture). */
function context(): AudioContext | null {
  if (audio) return audio;
  const Ctx = contextClass();
  if (!Ctx) return null;
  try {
    audio = new Ctx();
  } catch {
    audio = null;
  }
  return audio;
}

/**
 * Make (or wake) the audio context on the first press or key in the page.
 * Returns how to stop listening; it stops by itself once the context runs.
 */
export function armChime(target: EventTarget = window): () => void {
  const opts = { capture: true } as const;
  const stop = () => {
    target.removeEventListener('pointerdown', unlock, opts);
    target.removeEventListener('keydown', unlock, opts);
  };
  function unlock() {
    const ctx = context();
    if (!ctx) return stop();
    if (ctx.state === 'running') return stop();
    ctx.resume().then(
      () => {
        if (ctx.state === 'running') stop();
      },
      () => {}
    );
  }
  target.addEventListener('pointerdown', unlock, opts);
  target.addEventListener('keydown', unlock, opts);
  return stop;
}

/** Whether the page has had a user gesture (where the browser says). */
function hasBeenActive(): boolean {
  return (globalThis.navigator as Navigator & { userActivation?: { hasBeenActive: boolean } })?.userActivation?.hasBeenActive === true;
}

/** The high then the low tone: A5, then E5 a little after, each fading out. */
const TONES = [
  { hz: 880, at: 0, length: 0.45 },
  { hz: 659.25, at: 0.16, length: 0.7 },
] as const;

/** Two overlapping tones at full volume stay below clipping. */
const PEAK = 0.4;

/** Play the chime at `volume` (0–1). Skipped when audio isn't allowed yet or can't start. */
export function playChime(volume: number): void {
  const level = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 0));
  if (level === 0) return;
  const ctx = audio ?? (hasBeenActive() ? context() : null);
  if (!ctx) return;
  if (ctx.state === 'running') return sound(ctx, level);
  // Allowed but asleep (a tab in the background): wake it, or skip
  ctx.resume().then(
    () => {
      if (ctx.state === 'running') sound(ctx, level);
    },
    () => {}
  );
}

function sound(ctx: AudioContext, level: number) {
  try {
    const start = ctx.currentTime + 0.01;
    for (const tone of TONES) {
      const t = start + tone.at;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.hz, t);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(PEAK * level, t + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, t + tone.length);
      osc.connect(env);
      env.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + tone.length + 0.05);
    }
  } catch {
    // A context that can't make sound: no chime
  }
}
