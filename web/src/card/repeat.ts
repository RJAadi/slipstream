/** The repeat editor's rule, tidied for saving. */

import type { RepeatRule } from '@slipstream/shared';

/** The time "At a set time" starts at, and so what it saves until it is changed. */
export const REPEAT_TIME = '09:00';

/**
 * The rule to save from the editor's draft: a whole interval of at least 1,
 * weekdays only for weekly rules (sorted, once each), a month day only for
 * monthly ones, and a time only with "At a set time" (the shown default when
 * none was picked).
 */
export function cleanRule(r: RepeatRule, withTime: boolean): RepeatRule {
  const out: RepeatRule = { freq: r.freq, interval: Math.max(1, Math.floor(r.interval) || 1), anchor: r.anchor };
  if (r.freq === 'week' && r.weekdays?.length) out.weekdays = [...new Set(r.weekdays)].sort();
  if (r.freq === 'month' && r.monthDay !== undefined) out.monthDay = r.monthDay;
  if (withTime) out.time = r.time && /^\d{2}:\d{2}$/.test(r.time) ? r.time : REPEAT_TIME;
  return out;
}
