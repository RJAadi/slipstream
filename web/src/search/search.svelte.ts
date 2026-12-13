/**
 * Global search state: the query in the top-bar field, shared across all boards
 * for in-place filtering (dimming misses and ringing hits).
 */

export const searchState = $state({ query: '' });
