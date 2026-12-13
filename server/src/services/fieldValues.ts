/**
 * Values of url-type fields are links, under the rule `task.link` follows
 * (http, https or mailto). Task and template create and PATCH check them, a
 * field becomes url-type only when its values pass, and restore checks a
 * backup's rows the same way (shared BackupFile).
 */

import { ZodError } from 'zod';
import type { DatabaseSync } from '../db/db.ts';
import type { Id } from '../../../shared/src/types.ts';
import { urlValueIssues } from '../../../shared/src/schemas.ts';
import * as fieldsRepo from '../repo/fields.ts';
import * as tasksRepo from '../repo/tasks.ts';
import * as templatesRepo from '../repo/templates.ts';

function urlFieldIds(db: DatabaseSync): Set<Id> {
  return new Set(fieldsRepo.list(db).filter((f) => f.type === 'url').map((f) => f.id));
}

/** Throws a ZodError (400 invalid) when a url-type field's value in `values` isn't a link. */
export function assertUrlValues(
  db: DatabaseSync,
  values: Record<Id, unknown> | undefined,
  path: (string | number)[]
): void {
  if (!values) return;
  const issues = urlValueIssues(values, urlFieldIds(db), path);
  if (issues.length > 0) throw new ZodError(issues);
}

/**
 * Throws a ZodError (400 invalid, at `type`) when field `id` holds a value that
 * isn't a link on any task or template, so it can't become url-type.
 */
export function assertValuesAreLinks(db: DatabaseSync, id: Id): void {
  const only = new Set([id]);
  const bad =
    tasksRepo.list(db, { scope: 'all' }).some((t) => urlValueIssues(t.values, only, []).length > 0) ||
    templatesRepo.list(db).some((t) => urlValueIssues(t.defaults.values, only, []).length > 0);
  if (bad) {
    throw new ZodError([
      { code: 'custom', path: ['type'], message: 'Some values of this field are not http, https or mailto links' },
    ]);
  }
}
