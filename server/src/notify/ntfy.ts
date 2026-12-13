/**
 * ntfy channel: publishing and the token-redacted public view of the channel.
 */

import type { Channel } from '../../../shared/src/types.ts';

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface NtfyMessage {
  title: string;
  body: string;
  /** ntfy priority, 1 (min) to 5 (max). */
  priority: number;
  clickUrl?: string;
  ackUrl?: string;
}

export type NtfyResult = { ok: true } | { ok: false; error: string };

export const NTFY_TIMEOUT_MS = 10_000;

/** Shown in place of a stored access token in every API response. */
export const REDACTED_TOKEN = '••••';

/**
 * Whether two ntfy server URLs name the same server (scheme, host and port),
 * however they are written. An access token belongs to its server and never
 * goes to another one.
 */
export function sameNtfyServer(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return a === b;
  }
}

export type PublicChannel = Omit<Channel, 'config'> & {
  config: Channel['config'] & { hasToken: boolean };
};

export function redactChannel(channel: Channel): PublicChannel {
  const hasToken = Boolean(channel.config.token);
  return {
    ...channel,
    config: { ...channel.config, token: hasToken ? REDACTED_TOKEN : null, hasToken },
  };
}

function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = (error as Error & { cause?: unknown }).cause;
  const code = cause && typeof cause === 'object' && 'code' in cause ? String(cause.code) : null;
  return code ? `${error.message} (${code})` : error.message;
}

/**
 * Publish one message as JSON to the server root. Never throws: failures,
 * including non-2xx responses and timeouts, come back as `{ ok: false }`.
 */
export async function sendNtfy(
  cfg: Pick<Channel['config'], 'server' | 'topic' | 'token'>,
  msg: NtfyMessage,
  fetchFn: FetchFn = globalThis.fetch
): Promise<NtfyResult> {
  const payload: Record<string, unknown> = {
    topic: cfg.topic,
    title: msg.title,
    message: msg.body,
    priority: msg.priority,
  };
  if (msg.clickUrl) payload.click = msg.clickUrl;
  if (msg.ackUrl) {
    payload.actions = [
      { action: 'http', label: 'Acknowledge', url: msg.ackUrl, method: 'POST', clear: true },
    ];
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;

  try {
    const res = await fetchFn(cfg.server, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(NTFY_TIMEOUT_MS),
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      const detail = text.trim().slice(0, 200);
      return { ok: false, error: `HTTP ${res.status}${detail ? `: ${detail}` : ''}` };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: describeError(error) };
  }
}
