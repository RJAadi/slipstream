/**
 * SSE client with reconnect
 */
export function connectEvents(onEvent, onReconnect) {
    let eventSource = null;
    let reconnectTimer = null;
    let backoffMs = 1000;
    const maxBackoffMs = 30000;
    function connect() {
        eventSource = new EventSource('/api/events');
        eventSource.onmessage = (e) => {
            if (e.data) {
                const event = JSON.parse(e.data);
                onEvent(event);
            }
        };
        eventSource.onerror = () => {
            eventSource?.close();
            eventSource = null;
            // Reconnect with backoff
            reconnectTimer = setTimeout(() => {
                connect();
                onReconnect();
                backoffMs = Math.min(backoffMs * 1.5, maxBackoffMs);
            }, backoffMs);
        };
        eventSource.onopen = () => {
            // Reset backoff on successful connection
            backoffMs = 1000;
        };
    }
    connect();
    // Return cleanup function
    return () => {
        if (reconnectTimer)
            clearTimeout(reconnectTimer);
        if (eventSource) {
            eventSource.close();
            eventSource = null;
        }
    };
}
