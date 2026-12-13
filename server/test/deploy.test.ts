import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const dockerfile = readFileSync(new URL('../../deploy/Dockerfile', import.meta.url), 'utf8');

describe('deploy/Dockerfile', () => {
  it('health-checks the port the server listens on, PORT included', () => {
    const check = dockerfile.slice(dockerfile.indexOf('HEALTHCHECK')).split('\n').slice(0, 2).join('\n');
    // Shell form, so the container's PORT expands; 4780 when it isn't set
    expect(check).toMatch(/CMD wget -qO- "http:\/\/127\.0\.0\.1:\$\{PORT:-4780\}\/api\/health" \|\| exit 1/);
    expect(check).not.toMatch(/:4780\//);
  });
});
