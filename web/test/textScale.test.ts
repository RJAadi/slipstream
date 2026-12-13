/**
 * Settings → Appearance → Text size scales every text size in the app
 * through `--text-scale` (applyTheme sets it on the root). A size written
 * in plain px would stay put, so none is.
 */
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob('../src/**/*.{svelte,css}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('text scale', () => {
  it('every font size and line height goes through --text-scale', () => {
    const plain: string[] = [];
    for (const [file, text] of Object.entries(sources)) {
      text.split('\n').forEach((line, i) => {
        if (/^\s*font:\s*\d{3}\s+\d/.test(line) || /^\s*font-size:\s*\d/.test(line) || /^\s*line-height:\s*\d+(\.\d+)?px/.test(line) || /^\s*font:.*\/\s*\d+(\.\d+)?px/.test(line))
          plain.push(`${file}:${i + 1} ${line.trim()}`);
      });
    }
    expect(Object.keys(sources).length).toBeGreaterThan(40);
    expect(plain).toEqual([]);
  });
});
