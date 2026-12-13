import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mainFile = join(serverDir, 'src', 'main.ts');

/** Every .ts file under `dir`, recursively. */
function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return tsFiles(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

/** The relative specifiers of every static, re-export, side-effect and dynamic import in `source`. */
function relativeImports(source: string): string[] {
  const patterns = [/\bfrom\s+['"]([^'"]+)['"]/g, /\bimport\s+['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"]([^'"]+)['"]/g];
  return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((m) => m[1])).filter((s) => s.startsWith('.'));
}

describe('import guard', () => {
  it('› no test, and nothing a test can import, imports src/main.ts (it boots the production app)', () => {
    const files = [...tsFiles(join(serverDir, 'test')), ...tsFiles(join(serverDir, 'src'))].filter((f) => f !== mainFile);
    expect(files.length).toBeGreaterThan(20);

    const violations = files.filter((file) =>
      relativeImports(readFileSync(file, 'utf8')).some((specifier) => {
        const target = resolve(dirname(file), specifier);
        return target === mainFile || target === mainFile.replace(/\.ts$/, '') || target === mainFile.replace(/\.ts$/, '.js');
      })
    );

    expect(violations.map((f) => relative(serverDir, f))).toEqual([]);
  });
});
