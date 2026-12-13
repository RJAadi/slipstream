/**
 * Bootstrap route: initial data load
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import type { Bootstrap } from '../../../../shared/src/types.ts';
import * as boardsRepo from '../../repo/boards.ts';
import * as sectorsRepo from '../../repo/sectors.ts';
import * as fieldsRepo from '../../repo/fields.ts';
import * as tasksRepo from '../../repo/tasks.ts';
import * as alarmsRepo from '../../repo/alarms.ts';
import * as templatesRepo from '../../repo/templates.ts';
import * as channelsRepo from '../../repo/channels.ts';
import * as notificationsRepo from '../../repo/notifications.ts';
import * as settingsRepo from '../../repo/settings.ts';
import * as secretsRepo from '../../repo/secrets.ts';
import { redactChannel } from '../../notify/ntfy.ts';
import { serverTimeZone } from '../../scheduler/clock.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  app.get('/api/bootstrap', async () => {
    const { db, clock, config } = deps;

    // Get board-scoped tasks (not trashed or archived)
    const allTasks = tasksRepo.list(db);
    const boardScopeTasks = allTasks.filter((t) => !t.trashedAt && !t.archivedAt);

    // Get alarms for board-scoped tasks
    const taskIds = new Set(boardScopeTasks.map((t) => t.id));
    const allAlarms = alarmsRepo.list(db);
    const boardScopeAlarms = allAlarms.filter((a) => taskIds.has(a.taskId));

    // Get unacknowledged notifications (≤ 100)
    const allNotifications = notificationsRepo.list(db);
    const unackedNotifications = allNotifications
      .filter((n) => !n.acknowledgedAt)
      .slice(0, 100);

    // Determine auth status
    const passcodeHash = secretsRepo.get(db, 'passcode_hash');
    const required = passcodeHash !== null;

    // Check if exposed without passcode (host is not loopback and no passcode)
    const isLoopback = config.host === '127.0.0.1' || config.host === '::1' || config.host === 'localhost';
    const exposedWithoutPasscode = !isLoopback && !required;

    const bootstrap: Bootstrap = {
      serverTime: new Date(clock.now()).toISOString(),
      serverTimeZone: serverTimeZone(config.tz),
      version: deps.config.version,
      boards: boardsRepo.list(db),
      sectors: sectorsRepo.list(db),
      fields: fieldsRepo.list(db),
      tasks: boardScopeTasks,
      alarms: boardScopeAlarms,
      templates: templatesRepo.list(db),
      channels: channelsRepo.list(db).map(redactChannel),
      settings: settingsRepo.get(db),
      notifications: unackedNotifications,
      auth: {
        required,
        exposedWithoutPasscode,
      },
    };

    return bootstrap;
  });
}
