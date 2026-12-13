import { describe, it, expect } from 'vitest';
import sprite from '../src/assets/icons/material-symbols.svg?raw';
import { SECTIONS, sectionFor } from '../src/settings/sections.ts';

describe('Settings sections', () => {
  it('are the twelve the spec lists, in its order', () => {
    expect(SECTIONS.map((s) => s.label)).toEqual([
      'Boards', 'Sectors', 'Fields', 'Templates', 'Notifications', 'Appearance', 'Behaviour', 'Cleanup rules',
      'Backup & restore', 'Security', 'Archive & Trash', 'About',
    ]);
  });

  it('each has its own route id and an icon in the sprite', () => {
    expect(new Set(SECTIONS.map((s) => s.id)).size).toBe(12);
    for (const s of SECTIONS) expect(sprite, s.icon).toContain(`id="i-${s.icon}"`);
  });

  it('a route it doesn’t know opens Boards', () => {
    expect(sectionFor('fields').label).toBe('Fields');
    expect(sectionFor('nothing').id).toBe('boards');
  });
});
