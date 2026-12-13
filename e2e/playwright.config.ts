/**
 * The end-to-end suite: Chromium at 1440×900 against the built app
 * (`npm run build`), one server per worker (fixtures.ts). The repo root's
 * playwright.config.ts re-exports this, so `npm run e2e` and
 * `npx playwright test` from the root both use it; every path here is
 * absolute for that reason.
 */

import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { ZONE } from './fixtures.ts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  testDir: here('.'),
  testMatch: '*.spec.ts',
  outputDir: here('../test-results'),
  timeout: 60_000,
  expect: { timeout: 5_000 },
  // Spec files spread over the workers; the tests in one file run in order, on its worker's server
  workers: 2,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  // The time and touch specs wait in real time by design; a "slow test file" note says nothing
  reportSlowTests: null,
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    timezoneId: ZONE,
    locale: 'en-GB',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium' }],
});
