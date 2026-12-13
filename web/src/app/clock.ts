/**
 * What the header clock shows (Settings → Appearance → Clock): local time
 * with seconds, UTC, or both, in 12 or 24 hours. Local is the display zone
 * from Settings, else the browser's.
 */

import type { Settings } from '@slipstream/shared';
import { clockOpts } from '../board/when.ts';

export interface ClockPart {
  zone: 'local' | 'utc';
  time: string;
  label: string;
}

const formats = new Map<string, Intl.DateTimeFormat>();

function format(tz: string, hour12: boolean, seconds: boolean): Intl.DateTimeFormat {
  const key = `${tz}|${hour12}|${seconds}`;
  let f = formats.get(key);
  if (!f) {
    f = hour12
      ? new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', ...(seconds && { second: '2-digit' }), hour12: true })
      : new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', ...(seconds && { second: '2-digit' }), hourCycle: 'h23' });
    formats.set(key, f);
  }
  return f;
}

export function clockParts(now: number, settings: Settings): ClockPart[] {
  const { tz, hour12 } = clockOpts(settings);
  const show = settings.display.clock.show;
  const parts: ClockPart[] = [];
  if (show !== 'utc') parts.push({ zone: 'local', time: format(tz, hour12, true).format(now), label: 'local' });
  if (show !== 'local') parts.push({ zone: 'utc', time: format('UTC', hour12, false).format(now), label: 'UTC' });
  return parts;
}
