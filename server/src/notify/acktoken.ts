/**
 * Signed acknowledge tokens for the ntfy "Acknowledge" action.
 *
 * A token is `<notificationId>.<signature>`, where the signature is
 * HMAC-SHA256 over a purpose-prefixed id, base64url-encoded. The prefix keeps
 * these signatures distinct from anything else signed with the server secret.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

const PURPOSE = 'ack:';
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function signature(notificationId: string, secret: string): string {
  return createHmac('sha256', secret).update(PURPOSE + notificationId).digest('base64url');
}

export function signAck(notificationId: string, secret: string): string {
  return `${notificationId}.${signature(notificationId, secret)}`;
}

/** Returns the notification id when the token is genuine, otherwise null. */
export function verifyAck(token: string, secret: string): string | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;

  const id = token.slice(0, dot);
  if (!ID_PATTERN.test(id)) return null;

  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(signature(id, secret));
  if (given.length !== expected.length) return null;

  return timingSafeEqual(given, expected) ? id : null;
}
