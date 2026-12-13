/**
 * SSE events route
 */

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { ServerEvent } from '../../../../shared/src/types.ts';
import type { ServerResponse } from 'node:http';
import type { AppDeps } from '../app.ts';

interface StreamState {
  raw: ServerResponse;
  unsubscribe: () => void;
  pingInterval: NodeJS.Timeout;
}

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { bus } = deps;
  const openStreams = new Set<StreamState>();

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

    // Track this stream
    const streamState: StreamState = { raw, unsubscribe, pingInterval };
    openStreams.add(streamState);

    // Clean up on close
    raw.on('close', () => {
      clearInterval(pingInterval);
      unsubscribe();
      openStreams.delete(streamState);
    });
  });
}
