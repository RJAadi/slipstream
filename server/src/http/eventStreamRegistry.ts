/**
 * Event stream registry for tracking and invalidating SSE connections
 */

import type { ServerResponse } from 'node:http';
import { createHmac } from 'node:crypto';
import type { DatabaseSync } from '../db/db.ts';
import type { Clock } from '../scheduler/clock.ts';
import * as secretsRepo from '../repo/secrets.ts';
import * as settingsRepo from '../repo/settings.ts';
import { readSession } from '../security/session.ts';

export interface ValidatedSession {
  epoch: number;
  iat: number;
}

interface StreamState {
  raw: ServerResponse;
  unsubscribe: () => void;
  pingInterval: NodeJS.Timeout;
  session: ValidatedSession | null; // null if no session when connected
}

export class EventStreamRegistry {
  private readonly openStreams = new Set<StreamState>();

  constructor(
    private readonly db: DatabaseSync,
    private readonly clock: Clock
  ) {}

  /**
   * Register a new stream
   */
  add(
    raw: ServerResponse,
    unsubscribe: () => void,
    pingInterval: NodeJS.Timeout,
    session: ValidatedSession | null
  ): void {
    const streamState: StreamState = { raw, unsubscribe, pingInterval, session };
    this.openStreams.add(streamState);

    // Remove from registry when client disconnects
    raw.on('close', () => {
      this.openStreams.delete(streamState);
    });
  }

  /**
   * End all streams on app shutdown
   */
  endAllOnShutdown(): void {
    for (const stream of this.openStreams) {
      // Write shutdown event
      stream.raw.write('event: shutdown\ndata: {}\n\n');

      // Clean up
      clearInterval(stream.pingInterval);
      stream.unsubscribe();

      // End the stream
      stream.raw.end();
    }
    this.openStreams.clear();
  }

  /**
   * Revalidate all open streams against current secrets.
   * End any stream whose session is no longer valid.
   */
  revalidateStreams(): void {
    const passcodeHash = secretsRepo.get(this.db, 'passcode_hash');
    const hasPasscode = !!passcodeHash;

    if (!hasPasscode) {
      // No passcode: all streams are valid
      return;
    }

    // Get current secrets and settings
    const secret = secretsRepo.get(this.db, 'server_secret');
    if (!secret) return;

    const epochStr = secretsRepo.get(this.db, 'session_epoch') || '0';
    const currentEpoch = parseInt(epochStr, 10);
    const settings = settingsRepo.get(this.db);
    const sessionDays = settings.security.sessionDays;
    const now = this.clock.now();

    for (const stream of this.openStreams) {
      let shouldEnd = false;

      if (stream.session === null) {
        // Stream was opened without a session, but now a passcode is set
        shouldEnd = true;
      } else {
        // Reconstruct the cookie format and validate it
        const { iat, epoch } = stream.session;
        const payload = JSON.stringify({ iat, epoch });
        const payloadB64 = Buffer.from(payload).toString('base64url');

        const hmac = createHmac('sha256', secret).update(payloadB64).digest('base64url');
        const cookieValue = `${payloadB64}.${hmac}`;

        // Revalidate against current state
        const isValid = readSession(cookieValue, secret, currentEpoch, now, sessionDays);
        shouldEnd = !isValid;
      }

      if (shouldEnd) {
        // Clean up without writing any data (nothing leaks after sign-out)
        clearInterval(stream.pingInterval);
        stream.unsubscribe();
        stream.raw.end();
        this.openStreams.delete(stream);
      }
    }
  }

  /**
   * Get count of open streams (for testing)
   */
  get size(): number {
    return this.openStreams.size;
  }
}
