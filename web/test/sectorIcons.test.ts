import { describe, it, expect } from 'vitest';
import sprite from '../src/assets/icons/material-symbols.svg?raw';
import { SECTOR_ICONS, iconName } from '../src/settings/sectorIcons.ts';

describe('the sector icons', () => {
  it('are all in the bundled sprite, once each', () => {
    for (const icon of SECTOR_ICONS) expect(sprite, icon).toContain(`id="i-${icon}"`);
    expect(new Set(SECTOR_ICONS).size).toBe(SECTOR_ICONS.length);
  });

  it('include every icon the first-run and demo sectors use', () => {
    const seeded = ['work', 'home', 'favorite', 'school', 'payments', 'dns', 'rate_review', 'bolt', 'groups', 'shopping_bag',
      'potted_plant', 'workspace_premium', 'menu_book', 'flight', 'lightbulb'];
    for (const icon of seeded) expect(SECTOR_ICONS as readonly string[]).toContain(icon);
  });

  it('read as words', () => {
    expect(iconName('shopping_bag')).toBe('Shopping bag');
    expect(iconName('dns')).toBe('Servers');
  });
});
