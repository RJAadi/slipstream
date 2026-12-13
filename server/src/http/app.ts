/**
 * Fastify app builder
 */

import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import { ZodError } from 'zod';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from '../db/db.ts';
import type { EventBus } from '../events.ts';
import type { Config } from '../config.ts';
import type { Clock } from '../scheduler/clock.ts';
import { NotFoundError, VersionConflictError } from '../repo/rows.ts';
import * as secretsRepo from '../repo/secrets.ts';
import { readSession, SESSION_COOKIE_NAME } from '../security/session.ts';

// Route modules
import * as bootstrapRoute from './routes/bootstrap.ts';
import * as eventsRoute from './routes/events.ts';
import * as boardsRoute from './routes/boards.ts';
import * as sectorsRoute from './routes/sectors.ts';
import * as fieldsRoute from './routes/fields.ts';
import * as templatesRoute from './routes/templates.ts';
import * as tasksRoute from './routes/tasks.ts';
import * as alarmsRoute from './routes/alarms.ts';
import * as notificationsRoute from './routes/notifications.ts';
import * as channelsRoute from './routes/channels.ts';
import * as settingsRoute from './routes/settings.ts';
import * as demoRoute from './routes/demo.ts';
import * as authRoute from './routes/auth.ts';
import * as securityRoute from './routes/security.ts';

export interface AppDeps {
  db: DatabaseSync;
  bus: EventBus;
  config: Config;
  clock: Clock;
  scheduler?: { poke(): void };
  dispatcher?: unknown;
  webRoot?: string;
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: false,
    bodyLimit: 1024 * 1024, // 1 MB
  });

  // Cookie support
  app.register(fastifyCookie);

  // Override JSON parser to treat empty body as {}
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (body === '') {
      done(null, {});
    } else {
      try {
        const json = JSON.parse(body as string);
        done(null, json);
      } catch (err: any) {
        err.statusCode = 400;
        done(err);
      }
    }
  });

  // Add hooks after cookie plugin is ready
  app.after(() => {
    // Auth hook: check session for protected routes when passcode is set
    app.addHook('onRequest', async (request, reply) => {
    const { db } = deps;
    const passcodeHash = secretsRepo.get(db, 'passcode_hash');

    // If no passcode, skip auth
    if (!passcodeHash) return;

    // Exempt routes
    const exemptPaths = [
      '/api/health',
      '/api/auth/status',
      '/api/auth/login',
      '/api/auth/logout',
    ];

    // Exempt /api/ack/:token
    if (request.url.startsWith('/api/ack/')) return;

    // Exempt /api/auth/* routes
    if (request.url.startsWith('/api/auth/')) return;

    // Exempt static files (non-/api routes)
    if (!request.url.startsWith('/api')) return;

    // Exempt specific paths
    if (exemptPaths.includes(request.url)) return;

    // Check session cookie
    const cookie = request.cookies[SESSION_COOKIE_NAME];
    const secret = secretsRepo.get(db, 'server_secret');
    if (!secret) {
      return reply.status(500).send({ error: 'internal_error' });
    }

    const epochStr = secretsRepo.get(db, 'session_epoch') || '0';
    const epoch = parseInt(epochStr, 10);

    if (!cookie || !readSession(cookie, secret, epoch)) {
      return reply.status(401).send({ error: 'unauthorized' });
    }
  });

  // CSRF guard: mutations require application/json content-type
  app.addHook('onRequest', async (request, reply) => {
    const { db } = deps;
    const passcodeHash = secretsRepo.get(db, 'passcode_hash');

    // If no passcode, skip CSRF check
    if (!passcodeHash) return;

    const method = request.method;
    const isMutation = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method);

    if (!isMutation) return;

    // Exempt /api/ack/:token (ntfy sends POST with no body/content-type)
    if (request.url.startsWith('/api/ack/')) return;

    // Exempt /api/auth/login (needs to work before session)
    if (request.url === '/api/auth/login') return;

    // Check content-type for mutations
    const contentType = request.headers['content-type'];
    if (!contentType || !contentType.includes('application/json')) {
      return reply.status(415).send({ error: 'unsupported_media_type' });
    }
    });
  });

  // Error handler
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof NotFoundError) {
      reply.status(404).send({ error: 'not_found', message: error.message });
    } else if (error instanceof VersionConflictError) {
      reply.status(409).send({ error: 'version_conflict', current: error.currentVersion });
    } else if (error instanceof ZodError) {
      reply.status(400).send({ error: 'invalid', issues: error.issues });
    } else if (error && typeof error === 'object' && 'code' in error && error.code === 'last_main_board') {
      reply.status(400).send({ error: 'last_main_board' });
    } else if (error && typeof error === 'object' && 'validation' in error) {
      // Fastify validation error
      reply.status(400).send({ error: 'invalid', message: error instanceof Error ? error.message : 'Validation failed' });
    } else if (error && typeof error === 'object' && 'statusCode' in error && typeof (error as any).statusCode === 'number') {
      // Error with custom status code
      reply.status((error as any).statusCode).send({ error: 'error', message: error instanceof Error ? error.message : 'An error occurred' });
    } else {
      console.error('Unhandled error:', error);
      reply.status(500).send({ error: 'internal_error' });
    }
  });

  // Health check
  app.get('/api/health', async () => {
    return { ok: true, version: deps.config.version };
  });

  // Register route modules
  authRoute.register(app, deps);
  securityRoute.register(app, deps);
  bootstrapRoute.register(app, deps);
  eventsRoute.register(app, deps);
  boardsRoute.register(app, deps);
  sectorsRoute.register(app, deps);
  fieldsRoute.register(app, deps);
  templatesRoute.register(app, deps);
  tasksRoute.register(app, deps);
  alarmsRoute.register(app, deps);
  notificationsRoute.register(app, deps);
  channelsRoute.register(app, deps);
  settingsRoute.register(app, deps);
  demoRoute.register(app, deps);

  // Static file serving
  const webRoot = deps.webRoot || getDefaultWebRoot();
  if (webRoot && existsSync(webRoot)) {
    app.register(fastifyStatic, {
      root: webRoot,
      prefix: '/',
    });

    // SPA fallback: serve index.html for non-API routes
    app.setNotFoundHandler((request, reply) => {
      if (!request.url.startsWith('/api')) {
        reply.sendFile('index.html');
      } else {
        reply.status(404).send({ error: 'not_found' });
      }
    });
  } else {
    // No static files, just handle API 404s
    app.setNotFoundHandler((request, reply) => {
      reply.status(404).send({ error: 'not_found' });
    });

    if (deps.webRoot) {
      console.log(`Static web root not found: ${deps.webRoot}, skipping static file serving`);
    }
  }

  return app;
}

function getDefaultWebRoot(): string {
  // In production (from bundle): dist/../public
  // In development (tsx): server/src/../public (doesn't exist, falls back to no static)
  const thisFile = fileURLToPath(import.meta.url);
  const thisDir = dirname(thisFile);
  return join(thisDir, '..', '..', '..', 'public');
}
