/**
 * Session cookie management
 * Cookie format: base64url({iat,epoch}).hmac
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

const SESSION_COOKIE_NAME = 'slipstream_session';

/**
 * Issue a session cookie value
 * @param secret - HMAC secret (server_secret)
 * @param epoch - Session epoch (bumped on signout-all)
 * @param days - Session duration in days
 * @returns Cookie value: base64url({iat,epoch}).hmac
 */
export function issueSession(secret: string, epoch: number, days: number): string {
  const iat = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ iat, epoch });
  const payloadB64 = Buffer.from(payload).toString('base64url');

  const hmac = createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');

  return `${payloadB64}.${hmac}`;
}

/**
 * Read and validate a session cookie
 * @param cookie - Cookie value to validate
 * @param secret - HMAC secret (server_secret)
 * @param currentEpoch - Current session epoch
 * @returns true if valid, false otherwise
 */
export function readSession(cookie: string | undefined, secret: string, currentEpoch: number): boolean {
  if (!cookie) return false;

  const parts = cookie.split('.');
  if (parts.length !== 2) return false;

  const [payloadB64, providedHmac] = parts;

  // Verify HMAC
  const expectedHmac = createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');

  const expectedHmacBuf = Buffer.from(expectedHmac);
  const providedHmacBuf = Buffer.from(providedHmac);

  // Guard length mismatch for timing-safe compare
  if (expectedHmacBuf.length !== providedHmacBuf.length) {
    return false;
  }

  if (!timingSafeEqual(expectedHmacBuf, providedHmacBuf)) {
    return false;
  }

  // Parse payload
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString());
    const { iat, epoch } = payload;

    if (typeof iat !== 'number' || typeof epoch !== 'number') {
      return false;
    }

    // Check epoch matches
    if (epoch !== currentEpoch) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Get session cookie options for set-cookie
 */
export function getSessionCookieOptions(days: number) {
  return {
    httpOnly: true,
    sameSite: 'strict' as const,
    path: '/',
    maxAge: days * 86400, // seconds
  };
}

export { SESSION_COOKIE_NAME };
