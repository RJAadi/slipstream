/** The repeat editor's rule, tidied for saving. */

import type { RepeatRule } from '@slipstream/shared';

/** The time "At a set time" starts at, and so what it saves until it is changed. */
export const REPEAT_TIME = '09:00';

/** The longest interval the editor (and the server) takes. */
export const REPEAT_INTERVAL_MAX = 99;

/**
 * The rule to save from the editor's draft: a whole interval of 1 to 99,
 * weekdays only for weekly rules (sorted, once each), a month day only for
 * monthly ones, and a time only with "At a set time" (the shown default when
 * none was picked, or when what was typed isn't a time of day).
 */
export function cleanRule(r: RepeatRule, withTime: boolean): RepeatRule {
  const interval = Math.min(REPEAT_INTERVAL_MAX, Math.max(1, Math.floor(r.interval) || 1));
  const out: RepeatRule = { freq: r.freq, interval, anchor: r.anchor };
  if (r.freq === 'week' && r.weekdays?.length) out.weekdays = [...new Set(r.weekdays)].sort();
  if (r.freq === 'month' && r.monthDay !== undefined) out.monthDay = r.monthDay;
  if (withTime) out.time = r.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? r.time : REPEAT_TIME;
  return out;
}
