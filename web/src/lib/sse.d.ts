/**
 * SSE client with reconnect
 */
import type { ServerEvent } from '@slipstream/shared';
export declare function connectEvents(onEvent: (event: ServerEvent) => void, onReconnect: () => void): () => void;
