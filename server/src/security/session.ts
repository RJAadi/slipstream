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
 * @param currentTime - Current time in ms (from clock)
 * @returns Cookie value: base64url({iat,epoch}).hmac
 */
export function issueSession(secret: string, epoch: number, days: number, currentTime: number): string {
  const iat = Math.floor(currentTime / 1000);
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
 * @param currentTime - Current time in ms (from clock)
 * @param sessionDays - Session duration in days
 * @returns true if valid, false otherwise
 */
export function readSession(
  cookie: string | undefined,
  secret: string,
  currentEpoch: number,
  currentTime: number,
  sessionDays: number
): boolean {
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

    const iatMs = iat * 1000;
    const expiresAt = iatMs + sessionDays * 86400 * 1000;

    // Reject expired sessions
    if (expiresAt <= currentTime) {
      return false;
    }

    // Reject future-dated sessions (more than 5 min in future)
    if (iatMs > currentTime + 5 * 60 * 1000) {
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

/**
 * Extract session epoch from cookie without full validation
 * @param cookie - Cookie value
 * @returns epoch number or null if invalid format
 */
export function extractEpoch(cookie: string | undefined): number | null {
  if (!cookie) return null;

  const parts = cookie.split('.');
  if (parts.length !== 2) return null;

  const [payloadB64] = parts;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString());
    const { epoch } = payload;

    if (typeof epoch !== 'number') {
      return null;
    }

    return epoch;
  } catch {
    return null;
  }
}

export { SESSION_COOKIE_NAME };
