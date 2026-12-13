import { defineWorkspace } from 'vitest/config';

export default defineWorkspace([
  {
    test: {
      name: 'shared',
      include: ['shared/test/**/*.test.ts'],
      environment: 'node',
    },
  },
  {
    test: {
      name: 'server',
      include: ['server/test/**/*.test.ts'],
      environment: 'node',
    },
  },
  {
    test: {
      name: 'web',
      include: ['web/test/**/*.test.ts'],
      environment: 'jsdom',
    },
  },
]);
