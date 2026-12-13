import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const install = readFileSync(new URL('../../docs/install.md', import.meta.url), 'utf8');

describe('docs/install.md', () => {
  it('› behind an ingress, says a hop count is only safe once a NetworkPolicy keeps other pods off', () => {
    const ingress = install.slice(install.indexOf('### 4. Optional: an ingress'), install.indexOf('## Health check'));
    const trust = ingress.split('\n\n').find((p) => p.startsWith('`PUBLIC_URL` is used in ntfy links'));
    expect(trust).toBeDefined();
    // The bypass (a pod reaching the Service directly) and what rules it out with a hop count
    expect(trust).toMatch(/past the ingress, is trusted as a proxy/);
    expect(trust).toMatch(/NetworkPolicy that admits only the ingress controller's namespace/);
  });
});
