/**
 * The search the top-bar field holds, shared with the boards: while it holds
 * a query, strips that miss it dim and hits get a ring, open standby boards
 * included. `/` and the `#/search?q=` route reach the field through here.
 */

class SearchState {
  /** What the field holds. */
  query = $state('');
  /** The results panel is showing (it only ever does for a query). */
  open = $state(false);
  /** The field, once it is on the page. */
  field = $state<HTMLInputElement | null>(null);

  /** `/`: put the caret in the field. */
  focus(): void {
    this.field?.focus();
  }

  /** `#/search?q=`: fill the field, show its results and give it focus. */
  fill(q: string): void {
    this.query = q;
    this.open = !!q.trim();
    this.field?.focus();
  }
}

export const search = new SearchState();
