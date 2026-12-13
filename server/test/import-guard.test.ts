import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

describe('import guard', () => {
  it('› no test imports main.ts (would boot production app)', () => {
    const testDir = join(__dirname);
    const testFiles = readdirSync(testDir).filter((f) => f.endsWith('.test.ts'));

    const violations: string[] = [];

    for (const file of testFiles) {
      const content = require('node:fs').readFileSync(join(testDir, file), 'utf-8');
      if (/from ['"]\.\.\/src\/main(\.ts)?['"]/.test(content)) {
        violations.push(file);
      }
    }

    expect(violations).toEqual([]);
  });

  it('› npm test creates no ./data directory', () => {
    const dataDir = join(__dirname, '..', '..', 'data');
    let exists = false;
    try {
      readdirSync(dataDir);
      exists = true;
    } catch {
      exists = false;
    }

    expect(exists).toBe(false);
  });
});
