/**
 * The steps a setting offers, with the value it holds added in numeric order
 * when that value isn't one of them (set through the API, or restored from a
 * backup), so the control still shows which is chosen.
 */
export function withCurrent(steps: readonly number[], current: number): readonly number[] {
  return steps.includes(current) ? steps : [...steps, current].sort((a, b) => a - b);
}
