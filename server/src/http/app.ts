/**
 * Fastify app builder
 */

import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import { ZodError } from 'zod';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from '../db/db.ts';
import type { EventBus } from '../events.ts';
import type { Config, TrustProxy } from '../config.ts';
import { serverTimeZone, type Clock } from '../scheduler/clock.ts';
import { NotFoundError, VersionConflictError } from '../repo/rows.ts';
import { BackupError } from '../backup/backup.ts';
import * as secretsRepo from '../repo/secrets.ts';
import * as settingsRepo from '../repo/settings.ts';
import { validateSession } from './routes/auth.ts';
import { createEventStreamRegistry, type EventStreamRegistry } from './eventStreamRegistry.ts';
import { SESSION_COOKIE_NAME } from '../security/session.ts';
import { hostCheck } from './hostCheck.ts';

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
import * as backupsRoute from './routes/backups.ts';
import * as cleanupRoute from './routes/cleanup.ts';
import * as aboutRoute from './routes/about.ts';

export interface AppDeps {
  db: DatabaseSync;
  bus: EventBus;
  config: Config;
  clock: Clock;
  scheduler?: { poke(): void };
  dispatcher?: unknown;
  webRoot?: string;
  /** The server zone, `serverTimeZone(config.tz)`, as main works it out once; worked out here when left out. */
  tz?: string;
}

/** What route modules get: the app's deps plus what buildApp creates for them. */
export interface RouteDeps extends AppDeps {
  /** The app's open event streams (created here, one per app). */
  eventStreams: EventStreamRegistry;
  /** The server zone (TZ, else the host's), for when Settings has no time zone. */
  tz: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    /**
     * The session cookie the session check verified for this request. Null
     * when no passcode is set or the route doesn't require a session.
     */
    session: string | null;
  }
}

/**
 * Fastify's `trustProxy` for a TRUST_PROXY setting. Fastify 5 trusts nothing
 * for a plain number (a hop count can't vouch for the TCP peer), so a hop
 * count becomes the function that trusts the first `hops` hops: the peer is
 * hop 0, then X-Forwarded-For from the right.
 */
function fastifyTrustProxy(trust: TrustProxy): boolean | string[] | ((address: string, hop: number) => boolean) {
  if (typeof trust === 'boolean') return trust;
  if ('hops' in trust) {
    const { hops } = trust;
    return (_address, hop) => hop < hops;
  }
  return trust.addresses;
}

/** How many validation issues a 400 echoes; a huge bad array would otherwise come back issue for issue. */
export const MAX_ISSUES = 20;

/** The first MAX_ISSUES issues, with `truncated: true` when there were more. */
export function cappedIssues(issues: readonly unknown[]): { issues: unknown[]; truncated?: true } {
  return issues.length > MAX_ISSUES ? { issues: issues.slice(0, MAX_ISSUES), truncated: true } : { issues: [...issues] };
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: false,
    bodyLimit: 1024 * 1024, // 1 MB
    trustProxy: fastifyTrustProxy(deps.config.trustProxy),
  });

  const routeDeps: RouteDeps = {
    ...deps,
    tz: deps.tz ?? serverTimeZone(deps.config.tz),
    eventStreams: createEventStreamRegistry(deps),
  };

  app.decorateRequest('session', null);

  // Cookie support
  app.register(fastifyCookie);

  // Override JSON parser to treat empty body as {}, while preserving prototype-poisoning protection
  const defaultParser = app.getDefaultJsonParser('error', 'error');
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (body === '') {
      done(null, {});
    } else {
      defaultParser(request, body as string, done);
    }
  });

  // No page of another site may frame the app or the API (click-jacking), errors included
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Content-Security-Policy', "frame-ancestors 'none'");
  });

  // Host check (DNS rebinding), before anything else runs: every route, the page and the 404s
  const allowHost = hostCheck(deps.config);
  if (allowHost) {
    app.addHook('onRequest', async (request, reply) => {
      if (!allowHost(request.headers.host)) {
        return reply.status(403).send({ error: 'invalid_host', message: 'This server does not answer to that host name' });
      }
    });
  }

  // Add hooks after cookie plugin is ready
  app.after(() => {
    // Auth hook: check session for protected routes when passcode is set
    app.addHook('onRequest', async (request, reply) => {
      const { db, clock } = deps;

      // Read passcode hash once
      const passcodeHash = secretsRepo.get(db, 'passcode_hash');

      // If no passcode, skip auth
      if (!passcodeHash) return;

      // Decide on the matched route pattern, not the raw URL
      const routeUrl = request.routeOptions.url;

      // undefined (404) or static /* is unprotected
      if (!routeUrl || routeUrl === '/*') return;

      // Exempt specific routes
      const exemptRoutes = new Set([
        '/api/health',
        '/api/auth/status',
        '/api/auth/login',
        '/api/auth/logout',
        '/api/ack/:token',
      ]);

      if (exemptRoutes.has(routeUrl)) return;

      // Require session for all other /api* routes
      if (!routeUrl.startsWith('/api')) return;

      // Validate session
      const cookie = request.cookies[SESSION_COOKIE_NAME];
      const settings = settingsRepo.get(db);
      const isValid = cookie !== undefined && validateSession(db, cookie, clock.now(), settings.security.sessionDays);

      if (!isValid) {
        return reply.status(401).send({ error: 'unauthorized' });
      }

      // Routes that outlive the request (event streams) check it again later
      request.session = cookie;
    });

    // CSRF guard: mutations require application/json content-type (always, per ruling R16)
    app.addHook('onRequest', async (request, reply) => {
      const method = request.method;
      const isMutation = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method);

      if (!isMutation) return;

      // Exempt /api/ack/:token only (R12)
      const routeUrl = request.routeOptions.url;
      if (routeUrl === '/api/ack/:token') return;

      // Check content-type for mutations (exact match)
      const contentType = request.headers['content-type'];
      if (!contentType) {
        return reply.status(415).send({ error: 'unsupported_media_type' });
      }

      const essence = contentType.split(';')[0].trim().toLowerCase();
      if (essence !== 'application/json') {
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
      reply.status(400).send({ error: 'invalid', ...cappedIssues(error.issues) });
    } else if (error instanceof BackupError) {
      // The cause (a filesystem error) is logged, never the backup's contents.
      if (error.statusCode >= 500) console.error(`Backup error: ${error.message}:`, error.cause);
      const issues = error.issues ? cappedIssues(error.issues) : {};
      reply.status(error.statusCode).send({ error: error.code, message: error.message, ...issues });
    } else if (error && typeof error === 'object' && 'validation' in error) {
      // Fastify validation error
      reply.status(400).send({ error: 'invalid', message: error instanceof Error ? error.message : 'Validation failed' });
    } else if (error && typeof error === 'object' && 'statusCode' in error && typeof (error as any).statusCode === 'number') {
      // Error with custom status code: service errors with stable codes send only the code
      const code = stableCode(error);
      if (code) {
        reply.status((error as any).statusCode).send({ error: code });
      } else {
        reply.status((error as any).statusCode).send({
          error: 'error',
          message: error instanceof Error ? error.message : 'An error occurred',
        });
      }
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
  authRoute.register(app, routeDeps);
  securityRoute.register(app, routeDeps);
  bootstrapRoute.register(app, routeDeps);
  eventsRoute.register(app, routeDeps);
  boardsRoute.register(app, routeDeps);
  sectorsRoute.register(app, routeDeps);
  fieldsRoute.register(app, routeDeps);
  templatesRoute.register(app, routeDeps);
  tasksRoute.register(app, routeDeps);
  alarmsRoute.register(app, routeDeps);
  notificationsRoute.register(app, routeDeps);
  channelsRoute.register(app, routeDeps);
  settingsRoute.register(app, routeDeps);
  demoRoute.register(app, routeDeps);
  backupsRoute.register(app, routeDeps);
  cleanupRoute.register(app, routeDeps);
  aboutRoute.register(app, routeDeps);

  // Static file serving
  const webRoot = deps.webRoot || getDefaultWebRoot();
  if (webRoot && existsSync(webRoot)) {
    app.register(fastifyStatic, {
      root: webRoot,
      prefix: '/',
    });

    // SPA fallback: serve index.html for non-API routes
    app.setNotFoundHandler((request, reply) => {
      if (!isApiPath(request.url)) {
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

/**
 * The error's own code when it is one of ours (lowercase snake case, such as
 * `hold_in_past`). Node and Fastify codes (`ERR_…`, `FST_…`, `ENOENT`) are
 * upper case, so they never reach the client as a code.
 */
function stableCode(error: object): string | null {
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && /^[a-z][a-z0-9_]*$/.test(code) ? code : null;
}

/**
 * Whether `url` is under /api, judged on its decoded path as the router
 * matches it, so `/%61pi/…` counts. A path that doesn't decode counts too.
 */
function isApiPath(url: string): boolean {
  const path = url.split('?')[0];
  try {
    return decodeURIComponent(path).startsWith('/api');
  } catch {
    return true;
  }
}

/**
 * The built web app beside this file's directory. From the bundle in
 * server/dist that is server/public, where the build puts it. Under tsx (npm
 * run dev) this file is in server/src/http, so it is server/src/public, which
 * doesn't exist: static serving is skipped, and Vite's dev server serves the app.
 */
function getDefaultWebRoot(): string {
  const thisFile = fileURLToPath(import.meta.url);
  const thisDir = dirname(thisFile);
  return join(thisDir, '..', 'public');
}
