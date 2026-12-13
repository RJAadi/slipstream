#!/usr/bin/env node
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

await build({
  entryPoints: ['server/src/main.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  outfile: 'server/dist/main.js',
  plugins: [
    {
      name: 'externalize-deps',
      setup(build) {
        // Mark all bare imports as external EXCEPT @slipstream/* packages
        build.onResolve({ filter: /^[^.\/]/ }, (args) => {
          // Bundle @slipstream/* workspace packages
          if (args.path.startsWith('@slipstream/')) {
            return undefined; // Let esbuild resolve and bundle it
          }
          // Externalize everything else (npm packages and node: builtins)
          return { path: args.path, external: true };
        });
      },
    },
  ],
});

// Copy migrations next to the bundle so they're found via import.meta.url
// When bundled, dirname(import.meta.url) = server/dist/, so copy to server/dist/migrations/
mkdirSync('server/dist/migrations', { recursive: true });
cpSync('server/src/db/migrations', 'server/dist/migrations', { recursive: true });
