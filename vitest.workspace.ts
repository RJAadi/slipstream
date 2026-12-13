import { defineWorkspace } from 'vitest/config';

export default defineWorkspace([
  {
    test: {
      name: 'shared',
      include: ['shared/test/**/*.test.ts'],
      environment: 'node',
    },
  },
  'server/vitest.config.ts',
  {
    test: {
      name: 'web',
      include: ['web/test/**/*.test.ts'],
      environment: 'jsdom',
    },
  },
]);
