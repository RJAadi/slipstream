/**
 * Channel routes: the ntfy channel's configuration and a test send.
 *
 * The access token is write-only. Responses carry `token: "••••"` (or null)
 * and `hasToken`. On PUT, an absent token or the redaction marker keeps the
 * stored token, null or "" clears it, and any other string replaces it. The
 * token belongs to its server: a PUT to another server keeps it only when it
 * sends a new one.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.ts';
import type { Channel } from '../../../../shared/src/types.ts';
import { NtfyConfig, ntfyTopicWhenEnabled } from '../../../../shared/src/schemas.ts';
import * as channelsRepo from '../../repo/channels.ts';
import { redactChannel, sameNtfyServer, sendNtfy, REDACTED_TOKEN } from '../../notify/ntfy.ts';

const NtfyPut = z
  .object({
    enabled: z.boolean(),
    version: z.number().int().optional(),
    config: NtfyConfig,
  })
  .refine(ntfyTopicWhenEnabled, {
    message: 'topic is required when the channel is enabled',
    path: ['config', 'topic'],
  });

/** The token to store; `stored` is null when the PUT moves the channel to another server. */
function nextToken(input: string | null | undefined, stored: string | null): string | null {
  if (input === undefined || input === REDACTED_TOKEN) return stored;
  const token = input?.trim();
  return token ? token : null;
}

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock, config } = deps;
  const baseUrl = config.publicUrl ? config.publicUrl.replace(/\/+$/, '') : null;

  /** The ntfy channel row, created disabled with defaults on first use. */
  function ensureNtfy(): Channel {
    const existing = channelsRepo.findByType(db, 'ntfy');
    if (existing) return existing;
    const created = channelsRepo.insert(db, { enabled: false }, new Date(clock.now()).toISOString());
    bus.emit({ type: 'upsert', entity: 'channel', data: redactChannel(created) });
    return created;
  }

  app.get('/api/channels/ntfy', async () => {
    return redactChannel(ensureNtfy());
  });

  app.put('/api/channels/ntfy', async (request) => {
    const body = NtfyPut.parse(request.body);
    const current = ensureNtfy();
    const now = new Date(clock.now()).toISOString();

    const updated = channelsRepo.update(
      db,
      current.id,
      {
        enabled: body.enabled,
        config: {
          server: body.config.server,
          topic: body.config.topic,
          token: nextToken(
            body.config.token,
            sameNtfyServer(body.config.server, current.config.server) ? current.config.token : null
          ),
          priorityMap: body.config.priorityMap,
        },
      },
      body.version ?? current.version,
      now
    );

    const view = redactChannel(updated);
    bus.emit({ type: 'upsert', entity: 'channel', data: view });
    return view;
  });

  app.post('/api/channels/ntfy/test', async (_request, reply) => {
    const channel = ensureNtfy();
    if (!channel.config.topic) {
      return reply.status(400).send({ error: 'invalid', message: 'Set a topic before sending a test' });
    }
    return sendNtfy(channel.config, {
      title: 'Slipstream',
      body: 'Test notification from Slipstream',
      priority: channel.config.priorityMap[1],
      clickUrl: baseUrl ? `${baseUrl}/` : undefined,
    });
  });
}
