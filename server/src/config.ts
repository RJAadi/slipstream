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
  trustProxy: string | number | boolean | null;
  /** The app version (version.ts): the build inlines it, so it holds without npm too. */
  version: string;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const portStr = env.PORT || '4780';
  const port = parseInt(portStr, 10);

  if (isNaN(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: ${portStr}. Must be a number between 1 and 65535.`);
  }

  // Parse TRUST_PROXY: accepts '1', 'true', a number, or CIDR list
  let trustProxy: string | number | boolean | null = null;
  if (env.TRUST_PROXY) {
    const val = env.TRUST_PROXY.trim();
    if (val === 'true' || val === '1') {
      trustProxy = true;
    } else if (!isNaN(Number(val))) {
      trustProxy = Number(val);
    } else {
      trustProxy = val; // CIDR list or other Fastify-accepted string
    }
  }

  return {
    port,
    host: env.HOST || '127.0.0.1',
    dataDir: env.DATA_DIR || './data',
    publicUrl: env.PUBLIC_URL || null,
    passcode: env.SLIPSTREAM_PASSCODE || null,
    tz: env.TZ || null,
    trustProxy,
    version: APP_VERSION,
  };
}
