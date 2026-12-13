/**
 * Server configuration loaded from environment variables
 */

import { isIP } from 'node:net';
import { APP_VERSION } from './version.ts';

/**
 * Which proxies' X-Forwarded-* headers to believe (TRUST_PROXY):
 * - `false`: none; the client is the TCP peer;
 * - `true`: every hop; the client is the left-most X-Forwarded-For entry;
 * - `{ hops }`: that many hops, counted from the TCP peer;
 * - `{ addresses }`: the proxies at these addresses, CIDR ranges or the
 *   proxy-addr names `loopback`, `linklocal` and `uniquelocal`.
 */
export type TrustProxy = boolean | { hops: number } | { addresses: string[] };

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  publicUrl: string | null;
  passcode: string | null;
  tz: string | null;
  trustProxy: TrustProxy;
  /** The app version (version.ts): the build inlines it, so it holds without npm too. */
  version: string;
}

/** A setting the server can't start with. Its message is one line, meant for the log as it is. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const TRUST_OFF = new Set(['', 'false', 'off', '0']);
const ADDRESS_KEYWORDS = new Set(['loopback', 'linklocal', 'uniquelocal']);

/**
 * An address, a CIDR range (prefix 1 to 32, or 1 to 128 for IPv6) or a
 * keyword: what proxy-addr compiles without throwing.
 */
function isTrustedAddress(entry: string): boolean {
  if (ADDRESS_KEYWORDS.has(entry)) return true;
  const slash = entry.lastIndexOf('/');
  const address = slash === -1 ? entry : entry.slice(0, slash);
  const version = address.includes('%') ? 0 : isIP(address);
  if (version === 0) return false;
  if (slash === -1) return true;
  const prefix = entry.slice(slash + 1);
  return /^\d{1,3}$/.test(prefix) && Number(prefix) >= 1 && Number(prefix) <= (version === 4 ? 32 : 128);
}

function parseTrustProxy(raw: string | undefined): TrustProxy {
  const value = (raw ?? '').trim();
  const lower = value.toLowerCase();
  if (TRUST_OFF.has(lower)) return false;
  if (lower === 'true') return true;
  if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value))) {
    const hops = Number(value);
    return hops === 0 ? false : { hops };
  }

  const addresses = value.split(',').map((entry) => {
    const trimmed = entry.trim();
    return ADDRESS_KEYWORDS.has(trimmed.toLowerCase()) ? trimmed.toLowerCase() : trimmed;
  });
  if (addresses.every(isTrustedAddress)) return { addresses };

  throw new ConfigError(
    `Invalid TRUST_PROXY ${JSON.stringify(value)}: use false, true, a hop count such as 1, ` +
      'or a comma-separated list of IP addresses, CIDR ranges, loopback, linklocal or uniquelocal.'
  );
}

/**
 * PUBLIC_URL, trimmed: an http:// or https:// URL with a host, or null when
 * unset or blank. The value goes into ntfy links as it is, so no whitespace stays.
 */
function parsePublicUrl(value: string | undefined): string | null {
  const raw = (value ?? '').trim();
  if (!raw) return null;
  let hostname = '';
  if (/^https?:\/\//i.test(raw)) {
    try {
      hostname = new URL(raw).hostname;
    } catch {
      // not a URL
    }
  }
  if (!hostname) {
    throw new ConfigError(
      `Invalid PUBLIC_URL ${JSON.stringify(raw)}: use the http:// or https:// address the instance is reached at, such as https://slipstream.example.com.`
    );
  }
  return raw;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const portStr = env.PORT || '4780';
  const port = parseInt(portStr, 10);

  if (isNaN(port) || port < 1 || port > 65535) {
    throw new ConfigError(`Invalid PORT: ${portStr}. Must be a number between 1 and 65535.`);
  }

  return {
    port,
    host: env.HOST || '127.0.0.1',
    dataDir: env.DATA_DIR || './data',
    publicUrl: parsePublicUrl(env.PUBLIC_URL),
    passcode: env.SLIPSTREAM_PASSCODE || null,
    tz: env.TZ || null,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    version: APP_VERSION,
  };
}
