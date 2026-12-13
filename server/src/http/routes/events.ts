/**
 * SSE events route
 */

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { ServerEvent } from '../../../../shared/src/types.ts';
import type { ServerResponse } from 'node:http';
import type { AppDeps } from '../app.ts';
import { extractEpoch, SESSION_COOKIE_NAME } from '../../security/session.ts';
import * as secretsRepo from '../../repo/secrets.ts';

interface StreamState {
  raw: ServerResponse;
  unsubscribe: () => void;
  pingInterval: NodeJS.Timeout;
  sessionEpoch: number | null; // null if no session when connected
}

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { bus, db } = deps;
  const openStreams = new Set<StreamState>();

  /**
   * End streams matching the given criteria
   * @param invalidEpochs - Set of epochs to invalidate, or null to invalidate all no-session streams
   */
  function endStreamsForEpochs(invalidEpochs: Set<number> | 'all-without-session'): void {
    for (const stream of openStreams) {
      let shouldEnd = false;

      if (invalidEpochs === 'all-without-session') {
        // End streams with no session (when passcode is set)
        shouldEnd = stream.sessionEpoch === null;
      } else {
        // End streams with matching epochs
        shouldEnd = stream.sessionEpoch !== null && invalidEpochs.has(stream.sessionEpoch);
      }

      if (shouldEnd) {
        // Clean up without writing any data (nothing leaks after sign-out)
        clearInterval(stream.pingInterval);
        stream.unsubscribe();
        // Destroy the socket to force close the connection
        if (stream.raw.socket) {
          stream.raw.socket.destroy();
        } else {
          stream.raw.end();
        }
        openStreams.delete(stream);
      }
    }
  }

  // Export for use by security routes
  (app as any).endStreamsForEpochs = endStreamsForEpochs;

  // Add preClose hook to end all streams on shutdown
  app.addHook('preClose', async () => {
    for (const stream of openStreams) {
      // Write shutdown event
      stream.raw.write('event: shutdown\ndata: {}\n\n');

      // Clean up
      clearInterval(stream.pingInterval);
      stream.unsubscribe();

      // End the stream
      stream.raw.end();
    }
    openStreams.clear();
  });

  app.get('/api/events', async (request: FastifyRequest, reply: FastifyReply) => {
    // Check if passcode is set
    const passcodeHash = secretsRepo.get(db, 'passcode_hash');
    const hasPasscode = !!passcodeHash;

    // Extract session epoch from cookie if present
    let sessionEpoch: number | null = null;
    if (hasPasscode) {
      const cookie = request.cookies[SESSION_COOKIE_NAME];
      sessionEpoch = extractEpoch(cookie);
    }

    // Hijack the reply to send SSE manually
    reply.hijack();
    const raw = reply.raw;

    // Write SSE headers
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    // Send initial comment to establish connection
    raw.write(': connected\n\n');

    // Subscribe to bus
    const unsubscribe = bus.subscribe((event: ServerEvent) => {
      raw.write(`data: ${JSON.stringify(event)}\n\n`);
    });

    // Ping every 25 seconds
    const pingInterval = setInterval(() => {
      raw.write(': ping\n\n');
    }, 25000);

    // Track this stream with its session epoch
    const streamState: StreamState = { raw, unsubscribe, pingInterval, sessionEpoch };
    openStreams.add(streamState);

    // Clean up on close
    raw.on('close', () => {
      clearInterval(pingInterval);
      unsubscribe();
      openStreams.delete(streamState);
    });
  });
}
