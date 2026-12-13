/**
 * The open `GET /api/events` streams, and the session check they must keep passing.
 *
 * buildApp creates one registry per app. The events route adds every stream it
 * opens; whatever changes the secrets (passcode set, change or remove,
 * signout-all, a backup restore) calls `revalidate()` afterwards, which ends
 * every stream the current secrets no longer allow.
 */

import type { DatabaseSync } from '../db/db.ts';
import type { Clock } from '../scheduler/clock.ts';
import * as secretsRepo from '../repo/secrets.ts';
import * as settingsRepo from '../repo/settings.ts';
import { validateSession } from './routes/auth.ts';

export interface EventStream {
  /** The session cookie the stream was opened with, as the session check verified it; null without a passcode. */
  readonly session: string | null;
  /** Stops the ping and the bus subscription, writes `finalFrame` if given, then ends the response. */
  end(finalFrame?: string): void;
}

export interface EventStreamRegistry {
  /**
   * Whether a stream opened with `session` may be open under the current
   * secrets: the session still passes the session check, or, for a stream
   * without one, no passcode is set.
   */
  allows(session: string | null): boolean;
  add(stream: EventStream): void;
  remove(stream: EventStream): void;
  /** Ends every stream that `allows` now refuses, writing nothing to it first. */
  revalidate(): void;
  /** Ends every stream with a final `shutdown` frame (the app is closing). */
  endAll(): void;
  /** The number of open streams. */
  readonly size: number;
}

export const SHUTDOWN_FRAME = 'event: shutdown\ndata: {}\n\n';

export function createEventStreamRegistry({ db, clock }: { db: DatabaseSync; clock: Clock }): EventStreamRegistry {
  const open = new Set<EventStream>();

  function allows(session: string | null): boolean {
    if (session === null) return secretsRepo.get(db, 'passcode_hash') === null;
    return validateSession(db, session, clock.now(), settingsRepo.get(db).security.sessionDays);
  }

  return {
    allows,
    add: (stream) => void open.add(stream),
    remove: (stream) => void open.delete(stream),
    revalidate() {
      for (const stream of [...open]) {
        if (allows(stream.session)) continue;
        open.delete(stream);
        stream.end();
      }
    },
    endAll() {
      for (const stream of [...open]) {
        open.delete(stream);
        stream.end(SHUTDOWN_FRAME);
      }
    },
    get size() {
      return open.size;
    },
  };
}
