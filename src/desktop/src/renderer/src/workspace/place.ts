import type { Place } from './layout'

/** The place in CSS. Between two panes it leaves room for their divider. */
export function insetOf({ left, top, right, bottom }: Place): string {
  return [top, 1 - right, 1 - bottom, left].map(edge).join(' ')
}

/** How far an edge is from that of the tab. */
function edge(part: number): string {
  // The sums that places come from can be off by a hair.
  if (part < 1e-6) return '0'
  return `calc(${part * 100}% + var(--size-divider) / 2)`
}
