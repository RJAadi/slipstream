/**
 * SSE events route
 */

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { AppDeps } from '../app.ts';
import type { ServerEvent } from '../../../../shared/src/types.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  app.get('/api/events', async (request: FastifyRequest, reply: FastifyReply) => {
    const { bus } = deps;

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

    // Clean up on close
    raw.on('close', () => {
      clearInterval(pingInterval);
      unsubscribe();
    });
  });
}
