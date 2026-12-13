/**
 * Server configuration loaded from environment variables
 */

import { APP_VERSION } from './version.ts';

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  publicUrl: string | null;
  passcode: string | null;
  tz: string | null;
  /** The app version (version.ts): the build inlines it, so it holds without npm too. */
  version: string;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const portStr = env.PORT || '4780';
  const port = parseInt(portStr, 10);

  if (isNaN(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: ${portStr}. Must be a number between 1 and 65535.`);
  }

  return {
    port,
    host: env.HOST || '127.0.0.1',
    dataDir: env.DATA_DIR || './data',
    publicUrl: env.PUBLIC_URL || null,
    passcode: env.SLIPSTREAM_PASSCODE || null,
    tz: env.TZ || null,
    version: APP_VERSION,
  };
}
