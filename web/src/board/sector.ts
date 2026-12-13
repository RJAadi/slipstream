/**
 * How a task's sector looks on its strip: a tonal colour set (theme/sectors.ts) and a Material Symbol.
 */

import { FLUENT_COLOR_KEYS, type Sector } from '@slipstream/shared';

const KNOWN = new Set<string>(FLUENT_COLOR_KEYS);

export interface SectorLook {
  /** Value for the strip's data-sc attribute. */
  colorSet: string;
  icon: string;
  name: string;
}

/** A task without a sector reads as teal with a tag icon; a colour key this build doesn't know falls back to greys. */
export function sectorLook(sector: Sector | undefined): SectorLook {
  if (!sector) return { colorSet: 'teal', icon: 'sell', name: 'No sector' };
  return {
    colorSet: KNOWN.has(sector.color) ? sector.color : 'neutral',
    icon: sector.icon || 'sell',
    name: sector.name,
  };
}
