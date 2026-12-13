/**
 * How a task's sector looks on its strip: a tonal colour set (app.css) and a Material Symbol.
 */

import type { FluentColorKey, Sector } from '@slipstream/shared';

/** Fluent shared colours that have a full tonal set (--sc, --sc-on, --sc-c, --sc-cc, --sc-ink). */
const TONAL_SETS = new Set<FluentColorKey>([
  'teal',
  'lavender',
  'magenta',
  'lightGreen',
  'berry',
  'lightTeal',
  'brown',
  'forest',
  'cyan',
  'grape',
  'green',
  'cornflower',
  'gold',
  'blue',
  'purple',
]);

export interface SectorLook {
  /** Value for the strip's data-sc attribute. */
  colorSet: string;
  icon: string;
  name: string;
}

/** A task without a sector reads as teal with a tag icon; an untinted colour falls back to greys. */
export function sectorLook(sector: Sector | undefined): SectorLook {
  if (!sector) return { colorSet: 'teal', icon: 'sell', name: 'No sector' };
  return {
    colorSet: TONAL_SETS.has(sector.color) ? sector.color : 'neutral',
    icon: sector.icon || 'sell',
    name: sector.name,
  };
}
