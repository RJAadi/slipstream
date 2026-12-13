/**
 * Which `Host` headers the server answers. A page on another site whose name
 * is made to resolve to this server (DNS rebinding) sends its own name as the
 * Host, so refusing unexpected names keeps it away from the API.
 */

import { isIP } from 'node:net';
import type { Config } from '../config.ts';

/** HOST values that listen on this machine only, as the exposed-without-passcode banner counts them. */
export function isLoopbackBind(host: string): boolean {
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The host name of a Host header, lower case, IPv6 in brackets, port dropped; null when it isn't one. */
function hostnameOf(header: string | undefined): string | null {
  if (!header || !/^[^\s/?#@\\]+$/.test(header)) return null;
  try {
    return new URL(`http://${header}`).hostname;
  } catch {
    return null;
  }
}

function publicHostname(publicUrl: string | null): string | null {
  if (!publicUrl) return null;
  try {
    return new URL(publicUrl).hostname || null;
  } catch {
    return null;
  }
}

const isAddress = (hostname: string) => isIP(hostname.replace(/^\[(.*)\]$/, '$1')) !== 0;

/**
 * The check for a Host header, or null when every Host is answered.
 * - Loopback bind: localhost, 127.0.0.1 and [::1] on any port, and the PUBLIC_URL host.
 * - Other binds: every Host, unless PUBLIC_URL is set; then its host, the
 *   loopback names and IP addresses (health checks and probes use those, and
 *   an address can't be rebound).
 */
export function hostCheck(config: Pick<Config, 'host' | 'publicUrl'>): ((header: string | undefined) => boolean) | null {
  const publicHost = publicHostname(config.publicUrl);
  const loopback = isLoopbackBind(config.host);
  if (!loopback && publicHost === null) return null;

  return (header) => {
    const hostname = hostnameOf(header);
    if (hostname === null) return false;
    if (LOOPBACK_NAMES.has(hostname) || hostname === publicHost) return true;
    return !loopback && isAddress(hostname);
  };
}
