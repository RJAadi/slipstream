/**
 * Archive and trash matches from the server, for what the search field holds:
 * both scopes are asked 200 ms after the query last changed, and an answer to
 * a query that has changed since is dropped.
 */

import type { Task } from '@slipstream/shared';
import { api } from '../lib/api.ts';

export const REMOTE_DELAY_MS = 200;

export interface RemoteResults {
  /** The query these answer (trimmed). */
  q: string;
  archive: Task[];
  trash: Task[];
}

type List = (scope: 'archive' | 'trash', q: string) => Promise<Task[]>;

const fromServer: List = (scope, q) => api.tasks.list({ scope, q });

export function remoteSearch(show: (results: RemoteResults) => void, list: List = fromServer) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped on every change: an answer carries the count it was asked at. */
  let asked = 0;

  function cancel() {
    asked++;
    if (timer) clearTimeout(timer);
    timer = null;
  }

  return {
    /** The query changed: ask once it has been still for 200 ms (a blank one has no results). */
    set(query: string): void {
      cancel();
      const q = query.trim();
      if (!q) {
        show({ q, archive: [], trash: [] });
        return;
      }
      const mine = asked;
      timer = setTimeout(async () => {
        timer = null;
        let results: RemoteResults;
        try {
          const [archive, trash] = await Promise.all([list('archive', q), list('trash', q)]);
          results = { q, archive, trash };
        } catch {
          // Offline or refused: no archive or trash results; the boards' own still show
          results = { q, archive: [], trash: [] };
        }
        if (mine === asked) show(results);
      }, REMOTE_DELAY_MS);
    },
    /** The panel closed: no more asking, and late answers are dropped. */
    stop: cancel,
  };
}
