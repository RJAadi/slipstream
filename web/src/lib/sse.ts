/**
 * SSE client with reconnect. A dropped stream is tried again with a growing
 * backoff; `onReconnect` runs once it is open again (the tab then
 * re-bootstraps for what it missed), not on every try while the server is down.
 */

import type { ServerEvent } from '@slipstream/shared';

export function connectEvents(
  onEvent: (event: ServerEvent) => void,
  onReconnect: () => void
): () => void {
  let eventSource: EventSource | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let backoffMs = 1000;
  const maxBackoffMs = 30000;
  /** The stream dropped since it was last open. */
  let dropped = false;

  function connect() {
    eventSource = new EventSource('/api/events');

    eventSource.onmessage = (e) => {
      if (e.data) {
        const event: ServerEvent = JSON.parse(e.data);
        onEvent(event);
      }
    };

    eventSource.onerror = () => {
      eventSource?.close();
      eventSource = null;
      dropped = true;

      // Reconnect with backoff
      reconnectTimer = setTimeout(() => {
        connect();
        backoffMs = Math.min(backoffMs * 1.5, maxBackoffMs);
      }, backoffMs);
    };

    eventSource.onopen = () => {
      // Reset backoff on successful connection
      backoffMs = 1000;
      if (dropped) {
        dropped = false;
        onReconnect();
      }
    };
  }

  connect();

  // Return cleanup function
  return () => {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  };
}
